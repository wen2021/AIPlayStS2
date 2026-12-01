import { spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_GOAL_CHARS, readGoal, writeGoal } from './goal.ts';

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
    pushLine(partial.slice(0, at).replace(/\r$/, ''));
    partial = partial.slice(at + 1);
    at = partial.indexOf('\n');
  }
}

function startAgent(maxSteps: number): { ok: boolean; error?: string } {
  if (child) return { ok: false, error: 'agent 已在运行' };
  mkdirSync(LOG_DIR, { recursive: true });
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
  });
  proc.on('error', (error) => pushLine(`[ui] 启动失败：${error.message}`));
  return { ok: true };
}

function stopAgent(): { ok: boolean; error?: string } {
  if (!child) return { ok: false, error: 'agent 未运行' };
  pushLine('[ui] 停止 agent');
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
      if (size > 64 * 1024) req.destroy();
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
      pid: child?.pid ?? null,
      startedAt,
      lines: seq,
      logsDir: LOG_DIR,
    });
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
    let maxSteps = 400;
    try {
      const parsed = body ? (JSON.parse(body) as { maxSteps?: number }) : {};
      if (typeof parsed.maxSteps === 'number' && parsed.maxSteps > 0) maxSteps = parsed.maxSteps;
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
