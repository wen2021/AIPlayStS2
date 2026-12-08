import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_GOAL_CHARS, listGoalGuides, loadGoalGuide, readGoal, writeGoal } from './goal.ts';
import { isPaused, setPaused } from './control.ts';
import { loadConfig } from './config.ts';
import { readLessons, rewriteLessons } from './knowledge.ts';
import { LLM } from './llm.ts';
import { consolidateLessons } from './reflect.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOST = '127.0.0.1';
const PORT = Number(process.env.UI_PORT ?? 5590);
const LOG_DIR = join(ROOT, 'logs');
const UI_LOG_FILE = join(LOG_DIR, 'ui-agent.log');
const CONTEXT_FILE = join(LOG_DIR, 'context.jsonl');
const MAX_LINES = 3000;
const MAX_CONTEXT = 300;

interface LogLine {
  n: number;
  text: string;
}

let child: ChildProcess | null = null;
let startedAt = 0;
let seq = 0;
let lines: LogLine[] = [];
let partial = '';
/** 本次模型调用的思考内容（流式拼接）：只给页面底部面板，不进日志列表。 */
let thinkText = '';
let thinkSeq = 0;
let thinkActive = false;
const THINK_TAG = '@@T@@';

function pushLine(text: string): void {
  seq += 1;
  lines.push({ n: seq, text });
  if (lines.length > MAX_LINES) lines = lines.slice(-MAX_LINES);
  try {
    appendFileSync(UI_LOG_FILE, `${text}\n`, 'utf8');
  } catch {
    /* 忽略 */
  }
}

function pump(chunk: Buffer): void {
  partial += chunk.toString('utf8');
  let at = partial.indexOf('\n');
  while (at >= 0) {
    const line = partial.slice(0, at).replace(/\r$/, '');
    partial = partial.slice(at + 1);
    at = partial.indexOf('\n');
    // 思考内容走专用标记：刷新底部面板，不写入日志列表和 ui-agent.log。
    if (line === '@@T_RESET@@') {
      thinkText = '';
      thinkActive = true;
      thinkSeq += 1;
      continue;
    }
    if (line === '@@T_END@@') {
      thinkActive = false;
      thinkSeq += 1;
      continue;
    }
    if (line.startsWith(THINK_TAG)) {
      try {
        thinkText += JSON.parse(line.slice(THINK_TAG.length)) as string;
        thinkSeq += 1;
      } catch {
        /* 忽略坏行 */
      }
      continue;
    }
    pushLine(line);
  }
}

function startAgent(maxSteps: number): { ok: boolean; error?: string } {
  if (child) return { ok: false, error: 'agent 已在运行' };
  mkdirSync(LOG_DIR, { recursive: true });
  setPaused(false);
  thinkText = '';
  thinkSeq = 0;
  thinkActive = false;
  try {
    writeFileSync(CONTEXT_FILE, '');
  } catch {
    /* 忽略 */
  }
  partial = '';
  pushLine(`[ui] 启动 agent（max-steps=${maxSteps}）`);
  const proc = spawn(process.execPath, ['src/index.ts', `--max-steps=${maxSteps}`], {
    cwd: ROOT,
    env: process.env,
    windowsHide: true,
  });
  child = proc;
  startedAt = Date.now();
  proc.stdout?.on('data', pump);
  proc.stderr?.on('data', pump);
  proc.on('exit', (code, signal) => {
    pushLine(`[ui] agent 已退出（code=${code ?? ''}${signal ? `, signal=${signal}` : ''}）`);
    child = null;
    startedAt = 0;
    thinkActive = false;
    thinkSeq += 1;
  });
  proc.on('error', (error) => pushLine(`[ui] 启动失败：${error.message}`));
  return { ok: true };
}

function stopAgent(): { ok: boolean; error?: string } {
  if (!child) return { ok: false, error: 'agent 未运行' };
  pushLine('[ui] 停止 agent');
  setPaused(false);
  child.kill();
  return { ok: true };
}

function readContexts(): unknown[] {
  try {
    if (!statSync(CONTEXT_FILE).size) return [];
    const raw = readFileSync(CONTEXT_FILE, 'utf8');
    const rows: unknown[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line));
      } catch {
        /* 跳过坏行 */
      }
    }
    return rows.slice(-MAX_CONTEXT);
  } catch {
    return [];
  }
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res: ServerResponse, code: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(text);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((done) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 256 * 1024) req.destroy();
      else chunks.push(chunk);
    });
    // 先收齐字节再整体按 UTF-8 解码，避免中文被 chunk 边界截断。
    req.on('end', () => done(Buffer.concat(chunks).toString('utf8')));
  });
}

function serveFile(res: ServerResponse, path: string): void {
  try {
    const body = readFileSync(path);
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? '/', `http://${HOST}:${PORT}`);
  const path = url.pathname;

  if (path === '/api/status') {
    sendJson(res, 200, {
      running: child !== null,
      paused: child !== null && isPaused(),
      pid: child?.pid ?? null,
      startedAt,
      lines: seq,
      logsDir: LOG_DIR,
      defaultMaxSteps: loadConfig().maxSteps,
    });
    return;
  }

  if (path === '/api/goal/guides') {
    if (req.method !== 'GET') {
      sendJson(res, 405, { ok: false, error: '只支持 GET' });
      return;
    }
    sendJson(res, 200, { guides: listGoalGuides() });
    return;
  }

  if (path === '/api/goal/load-guide' && req.method === 'POST') {
    const body = await readBody(req);
    try {
      const parsed = body ? (JSON.parse(body) as { id?: unknown }) : {};
      const id = typeof parsed.id === 'string' ? parsed.id : '';
      const guide = loadGoalGuide(id);
      pushLine(`[ui] 已载入${guide.name}攻略副本（${guide.text.length} 字），源文件未修改`);
      sendJson(res, 200, { ok: true, id: guide.id, name: guide.name, text: guide.text, max: MAX_GOAL_CHARS });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: (error as Error).message });
    }
    return;
  }

  if (path === '/api/goal') {
    if (req.method === 'POST') {
      const body = await readBody(req);
      let text = '';
      try {
        const parsed = body ? (JSON.parse(body) as { text?: unknown }) : {};
        text = typeof parsed.text === 'string' ? parsed.text : '';
      } catch {
        sendJson(res, 400, { ok: false, error: '请求体不是合法 JSON' });
        return;
      }
      const saved = writeGoal(text);
      pushLine(`[ui] 全局提示词已保存（${saved.length} 字）`);
      sendJson(res, 200, { ok: true, text: saved, max: MAX_GOAL_CHARS });
      return;
    }
    sendJson(res, 200, { text: readGoal(), max: MAX_GOAL_CHARS });
    return;
  }

  if (path === '/api/start' && req.method === 'POST') {
    const body = await readBody(req);
    // 未显式指定时以 .env 的 AGENT_MAX_STEPS 为准，避免页面默认值静默覆盖配置。
    let maxSteps = loadConfig().maxSteps;
    try {
      const parsed = body ? (JSON.parse(body) as { maxSteps?: number }) : {};
      if (typeof parsed.maxSteps === 'number' && parsed.maxSteps > 0) maxSteps = Math.floor(parsed.maxSteps);
    } catch {
      /* 用默认值 */
    }
    const result = startAgent(maxSteps);
    sendJson(res, result.ok ? 200 : 409, result);
    return;
  }

  if (path === '/api/stop' && req.method === 'POST') {
    const result = stopAgent();
    sendJson(res, result.ok ? 200 : 409, result);
    return;
  }

  if (path === '/api/pause' && req.method === 'POST') {
    if (!child) {
      sendJson(res, 409, { ok: false, error: 'agent 未运行' });
      return;
    }
    setPaused(true);
    pushLine('[ui] 暂停 agent（当前动作完成后生效）');
    sendJson(res, 200, { ok: true, paused: true });
    return;
  }

  if (path === '/api/resume' && req.method === 'POST') {
    if (!child) {
      sendJson(res, 409, { ok: false, error: 'agent 未运行' });
      return;
    }
    setPaused(false);
    pushLine('[ui] 继续 agent');
    sendJson(res, 200, { ok: true, paused: false });
    return;
  }

  if (path === '/api/thinking') {
    const since = Number(url.searchParams.get('since') ?? -1);
    const body: Record<string, unknown> = { seq: thinkSeq, active: thinkActive };
    if (!Number.isFinite(since) || since !== thinkSeq) body.text = thinkText;
    sendJson(res, 200, body);
    return;
  }

  if (path === '/api/logs') {
    const since = Number(url.searchParams.get('since') ?? 0);
    const fresh = lines.filter((line) => line.n > since);
    sendJson(res, 200, { seq, running: child !== null, lines: fresh });
    return;
  }

  if (path === '/api/context') {
    const rows = readContexts();
    const total = rows.length;
    if (!total) {
      sendJson(res, 200, { total: 0, index: -1, context: null });
      return;
    }
    const raw = Number(url.searchParams.get('index') ?? total - 1);
    const index = Math.min(Math.max(Number.isFinite(raw) ? raw : total - 1, 0), total - 1);
    sendJson(res, 200, { total, index, context: rows[index] });
    return;
  }

  if (path === '/api/knowledge/lessons') {
    const dir = loadConfig().knowledge.dir;
    const character = url.searchParams.get('character');
    const status = url.searchParams.get('status');
    const lessons = readLessons(dir).filter(
      (l) => (!character || l.character === character) && (!status || l.status === status),
    );
    sendJson(res, 200, { ok: true, dir, lessons });
    return;
  }

  if (path === '/api/knowledge/lesson/approve' || path === '/api/knowledge/lesson/reject' || path === '/api/knowledge/lesson/delete') {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只支持 POST' });
      return;
    }
    const body = await readBody(req);
    let id = '';
    try {
      const parsed = body ? (JSON.parse(body) as { id?: unknown }) : {};
      id = typeof parsed.id === 'string' ? parsed.id : '';
    } catch {
      /* 交给下面的空 id 分支 */
    }
    if (!id) {
      sendJson(res, 400, { ok: false, error: '缺少 id' });
      return;
    }
    const dir = loadConfig().knowledge.dir;
    const all = readLessons(dir);
    const target = all.find((l) => l.id === id);
    if (!target) {
      sendJson(res, 404, { ok: false, error: '经验不存在' });
      return;
    }
    const action = path.endsWith('/approve') ? 'approve' : path.endsWith('/reject') ? 'reject' : 'delete';
    if (action === 'approve') target.status = 'active';
    else if (action === 'reject') target.status = 'rejected';
    const next = action === 'delete' ? all.filter((l) => l.id !== id) : all;
    rewriteLessons(dir, next);
    pushLine(`[ui] 知识库 ${action} ${id}（${target.claim}）`);
    sendJson(res, 200, { ok: true, id, status: action === 'delete' ? 'deleted' : target.status });
    return;
  }

  if (path === '/api/knowledge/lesson' && req.method === 'POST') {
    const body = await readBody(req);
    let id = '';
    let claim: string | undefined;
    let detail: string | undefined;
    try {
      const parsed = body ? (JSON.parse(body) as { id?: unknown; claim?: unknown; detail?: unknown }) : {};
      id = typeof parsed.id === 'string' ? parsed.id : '';
      claim = typeof parsed.claim === 'string' ? parsed.claim.slice(0, 60) : undefined;
      detail = typeof parsed.detail === 'string' ? parsed.detail.slice(0, 200) : undefined;
    } catch {
      /* 交给下面的空 id 分支 */
    }
    if (!id) {
      sendJson(res, 400, { ok: false, error: '缺少 id' });
      return;
    }
    const dir = loadConfig().knowledge.dir;
    const all = readLessons(dir);
    const target = all.find((l) => l.id === id);
    if (!target) {
      sendJson(res, 404, { ok: false, error: '经验不存在' });
      return;
    }
    if (claim !== undefined) target.claim = claim;
    if (detail !== undefined) target.detail = detail;
    rewriteLessons(dir, all);
    pushLine(`[ui] 知识库编辑 ${id}`);
    sendJson(res, 200, { ok: true, id });
    return;
  }

  if (path === '/api/knowledge/runs') {
    const dir = join(loadConfig().knowledge.dir, 'runs');
    const runs: Record<string, unknown>[] = [];
    try {
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.json')) continue;
        try {
          const summary = JSON.parse(readFileSync(join(dir, name), 'utf8')) as Record<string, unknown>;
          runs.push({
            runId: summary.runId,
            result: summary.result,
            endReason: summary.endReason,
            character: summary.character,
            floorReached: summary.floorReached,
            actReached: summary.actReached,
            netMode: summary.netMode,
            knowledgeMode: summary.knowledgeMode,
            endedAt: summary.endedAt,
          });
        } catch {
          /* 跳过坏文件 */
        }
      }
    } catch {
      /* 目录不存在 */
    }
    runs.sort((a, b) => String(b.endedAt ?? '').localeCompare(String(a.endedAt ?? '')));
    sendJson(res, 200, { ok: true, runs });
    return;
  }

  if (path === '/api/knowledge/run') {
    const id = url.searchParams.get('id') ?? '';
    if (!/^[\w.-]+$/.test(id)) {
      sendJson(res, 400, { ok: false, error: '非法 id' });
      return;
    }
    const file = join(loadConfig().knowledge.dir, 'runs', `${id}.json`);
    try {
      sendJson(res, 200, { ok: true, run: JSON.parse(readFileSync(file, 'utf8')) });
    } catch {
      sendJson(res, 404, { ok: false, error: '对局记录不存在' });
    }
    return;
  }

  if (path === '/api/knowledge/consolidate' && req.method === 'POST') {
    const body = await readBody(req);
    let character: string | undefined;
    try {
      const parsed = body ? (JSON.parse(body) as { character?: unknown }) : {};
      character = typeof parsed.character === 'string' && parsed.character ? parsed.character : undefined;
    } catch {
      /* 忽略 */
    }
    const config = loadConfig();
    if (!config.apiKey) {
      sendJson(res, 400, { ok: false, error: '缺少 DEEPSEEK_API_KEY' });
      return;
    }
    pushLine(`[ui] 开始合并经验${character ? `（${character}）` : ''}`);
    try {
      const result = await consolidateLessons(new LLM(config), config.knowledge, character);
      pushLine(`[ui] 合并完成：新增 ${result.created} 条，归档 ${result.archived} 条`);
      sendJson(res, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(res, 500, { ok: false, error: (error as Error).message });
    }
    return;
  }

  if (path === '/api/files') {
    try {
      sendJson(res, 200, { files: readdirSync(LOG_DIR).filter((name) => name.endsWith('.log') || name.endsWith('.jsonl')) });
    } catch {
      sendJson(res, 200, { files: [] });
    }
    return;
  }

  if (path === '/' || path === '/index.html') {
    serveFile(res, join(ROOT, 'public', 'index.html'));
    return;
  }
  if (path === '/context' || path === '/context.html') {
    serveFile(res, join(ROOT, 'public', 'context.html'));
    return;
  }
  serveFile(res, join(ROOT, 'public', path.replace(/^\/+/, '')));
}

const server = createServer((req, res) => {
  void route(req, res).catch((error: Error) => {
    sendJson(res, 500, { error: error.message });
  });
});

server.listen(PORT, HOST, () => {
  console.log(`控制台: http://${HOST}:${PORT}/`);
  console.log(`上下文: http://${HOST}:${PORT}/context`);
});
