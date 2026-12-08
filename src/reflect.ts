import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { extractJsonObject } from './decision.ts';
import {
  appendLessons,
  archiveLessons,
  clampNewConfidence,
  readLessons,
  recomputeConfidence,
  rewriteLessons,
  sanitizeTags,
  shouldArchive,
  type KnowledgeConfig,
  type Lesson,
  type LessonKind,
} from './knowledge.ts';
import type { LLM } from './llm.ts';
import type { RunSummary } from './runlog.ts';
import { log, short } from './util.ts';

/** 复盘器专用系统提示词：只做事实复盘，不参与决策，也不改写决策提示词。 */
export const REFLECT_SYSTEM_PROMPT = `你是《杀戮尖塔 2》自动对局 agent 的复盘器。你只依据用户提供的"本局事实"总结可迁移的经验，不做决策、不补全不可知内容。

## 硬约束
- 只输出一个 JSON 对象，不要 markdown 代码块，不要解释性文字。
- 只写有证据的结论；evidence 必须引用本局的具体楼层/现象，数值写明"观察值"。
- 禁止写任何 uid 或索引型 id（如 play:123、card:2、shop:1）；只能写卡牌/遗物/药水/状态的稳定 id 或名称。
- 禁止"永远/必定/一定"这类绝对化断言；策略类必须写清触发条件（血量、能量、敌人意图、阶段）。
- mechanic 只描述观察到的现象；strategy 只写可复用的取舍规则。
- 最多 8 条新经验；没有可靠结论就返回空数组。confidence 不超过 0.9。
- 事实有歧义或缺失时直接跳过该条，不要反复推理其含义，也不要据此补全。

## 输出格式
{"lessons":[{"character":"IRONCLAD","kind":"mechanic|strategy|route|deck|anomaly","scope":{"phase":"combat|map|shop|reward|event|rest|any","act":1,"tags":["enemy:...","card:..."]},"claim":"一句话结论（≤60字）","detail":"补充说明（≤200字，可空）","evidence":"第X幕第Y层：观察到的现象（≤120字）","confidence":0.6}],"verdicts":[{"id":"L-20261201-003","verdict":"confirm|contradict|irrelevant","note":"依据"}]}

verdicts 只针对用户给出的"既有经验"列表；没有对应经验时返回空数组。`;

export interface ReflectLessonInput {
  character: string;
  kind: LessonKind;
  scope: { phase: string; act?: number; tags: string[] };
  claim: string;
  detail: string;
  evidence: string;
  confidence: number;
}

export interface ReflectVerdict {
  id: string;
  verdict: 'confirm' | 'contradict' | 'irrelevant';
  note: string;
}

export interface ReflectResult {
  lessons: ReflectLessonInput[];
  verdicts: ReflectVerdict[];
}

const KINDS = new Set<LessonKind>(['mechanic', 'strategy', 'route', 'deck', 'anomaly']);
const PHASES = new Set(['combat', 'map', 'shop', 'reward', 'event', 'rest', 'any']);

function clip(text: unknown, max: number): string {
  if (typeof text !== 'string') return '';
  return text.trim().slice(0, max);
}

/**
 * 校验复盘输出（纯函数）：JSON 非法或整体结构错误返回 null；单条字段非法则丢弃该条。
 */
export function validateReflect(raw: string): ReflectResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(raw));
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const obj = parsed as { lessons?: unknown; verdicts?: unknown };
  if (!Array.isArray(obj.lessons)) return null;

  const lessons: ReflectLessonInput[] = [];
  for (const item of obj.lessons.slice(0, 8)) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const claim = clip(row.claim, 60);
    const evidence = clip(row.evidence, 120);
    const kind = typeof row.kind === 'string' ? (row.kind as LessonKind) : null;
    if (!claim || !evidence || !kind || !KINDS.has(kind)) continue;
    const scopeRaw = (row.scope ?? {}) as Record<string, unknown>;
    const phase = typeof scopeRaw.phase === 'string' && PHASES.has(scopeRaw.phase) ? scopeRaw.phase : 'any';
    const act = typeof scopeRaw.act === 'number' && scopeRaw.act > 0 ? Math.floor(scopeRaw.act) : undefined;
    lessons.push({
      character: typeof row.character === 'string' && row.character ? row.character : '*',
      kind,
      scope: { phase, act, tags: sanitizeTags(scopeRaw.tags) },
      claim,
      detail: clip(row.detail, 200),
      evidence,
      confidence: clampNewConfidence(typeof row.confidence === 'number' ? row.confidence : 0.5),
    });
  }

  const verdicts: ReflectVerdict[] = [];
  if (Array.isArray(obj.verdicts)) {
    for (const item of obj.verdicts.slice(0, 30)) {
      if (typeof item !== 'object' || item === null) continue;
      const row = item as Record<string, unknown>;
      const id = typeof row.id === 'string' ? row.id : '';
      const verdict = row.verdict;
      if (!id) continue;
      if (verdict !== 'confirm' && verdict !== 'contradict' && verdict !== 'irrelevant') continue;
      verdicts.push({ id, verdict, note: clip(row.note, 80) });
    }
  }

  return { lessons, verdicts };
}

/** 当天经验编号：读现有文件里的最大序号 +1。 */
function nextLessonId(dir: string): () => string {
  const date = new Date();
  const prefix = `L-${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  let seq = 0;
  for (const lesson of readLessons(dir)) {
    if (!lesson.id.startsWith(`${prefix}-`)) continue;
    const n = Number(lesson.id.slice(prefix.length + 1));
    if (Number.isFinite(n)) seq = Math.max(seq, n);
  }
  return () => `${prefix}-${String(++seq).padStart(3, '0')}`;
}

/**
 * 局末复盘：一次 LLM 调用，写入 pending 经验并更新既有经验 verdict。
 * 任何失败都只打日志，绝不影响对局收尾。
 */
export async function reflectOnRun(
  llm: LLM,
  summary: RunSummary,
  cfg: KnowledgeConfig,
): Promise<void> {
  const all = readLessons(cfg.dir);
  const existing = all
    .filter((l) => l.status === 'active' || l.status === 'pending')
    .slice(0, 30)
    .map((l) => ({ id: l.id, claim: l.claim, kind: l.kind }));

  const factsText = renderFacts(summary);
  const messages = [
    { role: 'system' as const, content: REFLECT_SYSTEM_PROMPT },
    {
      role: 'user' as const,
      content:
        `本局事实\n--------\n${factsText}\n\n` +
        (existing.length > 0
          ? `既有经验（判断确认/推翻/无关）\n--------\n${existing.map((e) => `- ${e.id} [${e.kind}] ${e.claim}`).join('\n')}`
          : '既有经验：无'),
    },
  ];

  let raw = '';
  try {
    raw = await llm.chat(messages, { json: true, maxTokens: cfg.reflectMaxTokens, maxTokenCap: 16000 });
  } catch (error) {
    log(`复盘失败（不影响对局结束）：${short((error as Error).message)}`);
    return;
  }

  const result = validateReflect(raw);
  if (!result) {
    log('复盘输出非法，已丢弃（原始输出写入 knowledge/runs）');
    saveRaw(cfg.dir, summary.runId, raw);
    return;
  }

  // 1) 新经验：默认 pending，AUTO_APPROVE 才直接生效。
  const idOf = nextLessonId(cfg.dir);
  const createdAt = new Date().toISOString();
  const created: Lesson[] = result.lessons.map((item) => ({
    id: idOf(),
    createdAt,
    runId: summary.runId,
    character: item.character,
    netMode: summary.netMode ?? 'single',
    gameVersion: 'unknown',
    kind: item.kind,
    scope: item.scope,
    claim: item.claim,
    detail: item.detail,
    evidence: item.evidence,
    confidence: item.confidence,
    confirm: 0,
    contradict: 0,
    status: cfg.autoApprove ? 'active' : 'pending',
    mergedInto: null,
    lastUsedAt: null,
  }));
  appendLessons(cfg.dir, created);

  // 2) verdicts：确认/推翻既有经验，必要时归档。
  if (result.verdicts.length > 0) {
    // 重新读取（含刚追加的新条目），避免用追加前的旧快照整体重写把新经验覆盖丢失。
    const current = readLessons(cfg.dir);
    const byId = new Map(current.map((l) => [l.id, l]));
    const archived: Lesson[] = [];
    for (const verdict of result.verdicts) {
      const lesson = byId.get(verdict.id);
      if (!lesson) continue;
      if (verdict.verdict === 'confirm') lesson.confirm += 1;
      else if (verdict.verdict === 'contradict') lesson.contradict += 1;
      else continue;
      lesson.confidence = recomputeConfidence(lesson.confirm, lesson.contradict);
      if (shouldArchive(lesson)) {
        lesson.status = 'archived';
        archived.push(lesson);
      }
    }
    if (archived.length > 0) archiveLessons(cfg.dir, archived);
    rewriteLessons(cfg.dir, current.filter((l) => l.status !== 'archived' || !archived.includes(l)));
  }

  log(`复盘完成：新增 ${created.length} 条经验（${cfg.autoApprove ? 'active' : 'pending'}），处理 ${result.verdicts.length} 条反馈`);
}

function saveRaw(dir: string, runId: string, raw: string): void {
  try {
    const target = join(dir, 'runs');
    mkdirSync(target, { recursive: true });
    writeFileSync(join(target, `${runId}.reflect-raw.txt`), raw, 'utf8');
  } catch {
    /* 忽略 */
  }
}

/** 失败动作聚类：同一 id 只保留最后一次，减少复盘输入噪声（多次失败同因只算一次）。 */
export function clusterFailures(failures: RunSummary['failures']): RunSummary['failures'] {
  const map = new Map<string, RunSummary['failures'][number]>();
  for (const f of failures) map.set(f.id, f);
  return [...map.values()];
}

/** 复盘输入：把 RunSummary 压成有界文本，避免把整局日志塞给模型。 */
export function renderFacts(summary: RunSummary): string {
  const decisions = summary.keyDecisions.slice(-20).map((d) => `- 层${d.floor ?? '?'} ${d.kind}: ${d.label}${d.reason ? `（${d.reason}）` : ''}`);
  const failures = clusterFailures(summary.failures.slice(-40)).slice(-10).map((f) => `- 层${f.floor ?? '?'} ${f.id} → ${f.status}${f.reason ? `（${f.reason}）` : ''}`);
  const hp = summary.hpTimeline.slice(-12).map((h) => `第${h.act ?? '?'}幕层${h.floor ?? '?'}:${h.hp}`);
  const choices = (summary.eventChoices ?? [])
    .slice(-15)
    .map((c) => `- 层${c.floor ?? '?'} 选择「${c.option}」${c.result ? ` → ${c.result}` : ' → 结果未读到'}`);
  return [
    `结果: ${summary.result}（${summary.endReason}）`,
    `角色: ${summary.character ?? '?'} | 模式: ${summary.netMode ?? '?'} | 种子: ${summary.seed ?? '?'}`,
    `到达: 第 ${summary.actReached} 幕 第 ${summary.floorReached} 层（层数为幕内层） | 最终 HP ${summary.finalHp ?? '?'}/${summary.maxHp ?? '?'}`,
    `牌组(${summary.deck.length}): ${summary.deck.map((c) => c.id + (c.upgraded ? '+' : '')).join('、') || '无'}`,
    `遗物: ${summary.relics.join('、') || '无'}`,
    `药水: ${summary.potions.join('、') || '无'}`,
    `HP 轨迹（幕内层）: ${hp.join(' ') || '无'}`,
    `事件选择（选择的选项 → 选择后观察到的变化）:\n${choices.join('\n') || '无'}`,
    `关键决定:\n${decisions.join('\n') || '无'}`,
    `失败动作:\n${failures.join('\n') || '无'}`,
    `异常:\n${summary.anomalies.slice(-5).map((a) => `- ${a}`).join('\n') || '无'}`,
  ].join('\n');
}

/** 合并：同角色同 scope+kind 活跃条目 ≥3 或活跃超限时，调一次 LLM 压成 ≤2 条。 */
export async function consolidateLessons(
  llm: LLM,
  cfg: KnowledgeConfig,
  character?: string,
): Promise<{ created: number; archived: number }> {
  const all = readLessons(cfg.dir);
  const active = all.filter(
    (l) => l.status === 'active' && (!character || l.character === character),
  );
  if (active.length < 3) return { created: 0, archived: 0 };

  const groups = new Map<string, Lesson[]>();
  for (const lesson of active) {
    const key = `${lesson.character}|${lesson.scope.phase}|${lesson.kind}`;
    const list = groups.get(key) ?? [];
    list.push(lesson);
    groups.set(key, list);
  }
  const overLimit = [...groups.values()].some((list) => list.length >= 3) || active.length > cfg.maxActive;
  if (!overLimit) return { created: 0, archived: 0 };

  const prompt = [
    '把下列同角色经验合并成不超过 2 条更通用、仍带证据的条目。',
    '每条必须保留可追溯的来源 id 列表（sourceIds），证据合并写，禁止新增未出现的事实。',
    '输出 JSON：{"merged":[{"character":"","kind":"","scope":{"phase":"","act":0,"tags":[]},"claim":"","detail":"","evidence":"","confidence":0.6,"sourceIds":["L-..."]}]}',
    '',
    ...active.map((l) => `- ${l.id} [${l.kind}|${l.scope.phase}] ${l.claim}｜${l.evidence}`),
  ].join('\n');

  let raw = '';
  try {
    raw = await llm.chat(
      [
        { role: 'system', content: REFLECT_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      { json: true, maxTokens: cfg.reflectMaxTokens, maxTokenCap: 16000 },
    );
  } catch (error) {
    log(`合并失败：${short((error as Error).message)}`);
    return { created: 0, archived: 0 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(extractJsonObject(raw));
  } catch {
    log('合并输出非法，已跳过');
    return { created: 0, archived: 0 };
  }
  const mergedRaw = (parsed as { merged?: unknown }).merged;
  if (!Array.isArray(mergedRaw)) return { created: 0, archived: 0 };

  const idOf = nextLessonId(cfg.dir);
  const createdAt = new Date().toISOString();
  const created: Lesson[] = [];
  const archivedIds = new Set<string>();
  for (const item of mergedRaw.slice(0, 2)) {
    if (typeof item !== 'object' || item === null) continue;
    const row = item as Record<string, unknown>;
    const claim = clip(row.claim, 60);
    const evidence = clip(row.evidence, 120);
    const kind = typeof row.kind === 'string' ? (row.kind as LessonKind) : null;
    if (!claim || !evidence || !kind || !KINDS.has(kind)) continue;
    const scopeRaw = (row.scope ?? {}) as Record<string, unknown>;
    const sourceIds = Array.isArray(row.sourceIds)
      ? (row.sourceIds as unknown[]).filter((x): x is string => typeof x === 'string')
      : [];
    const newId = idOf();
    created.push({
      id: newId,
      createdAt,
      runId: 'consolidate',
      character: typeof row.character === 'string' && row.character ? row.character : (character ?? '*'),
      netMode: '*',
      gameVersion: 'unknown',
      kind,
      scope: {
        phase: typeof scopeRaw.phase === 'string' && PHASES.has(scopeRaw.phase) ? scopeRaw.phase : 'any',
        act: typeof scopeRaw.act === 'number' && scopeRaw.act > 0 ? Math.floor(scopeRaw.act) : undefined,
        tags: sanitizeTags(scopeRaw.tags),
      },
      claim,
      detail: clip(row.detail, 200),
      evidence,
      confidence: clampNewConfidence(typeof row.confidence === 'number' ? row.confidence : 0.5),
      confirm: 0,
      contradict: 0,
      status: 'active',
      mergedInto: null,
      lastUsedAt: null,
    });
    for (const id of sourceIds) archivedIds.add(id);
  }

  if (created.length === 0) return { created: 0, archived: 0 };

  const archived = all.filter((l) => archivedIds.has(l.id));
  for (const lesson of archived) {
    lesson.status = 'archived';
    lesson.mergedInto = created[0].id;
  }
  archiveLessons(cfg.dir, archived);
  appendLessons(cfg.dir, created);
  rewriteLessons(cfg.dir, all.filter((l) => l.status !== 'archived'));
  log(`合并完成：新增 ${created.length} 条，归档 ${archived.length} 条`);
  return { created: created.length, archived: archived.length };
}

export interface KnowledgeStatsRow {
  character: string;
  total: number;
  win: number;
  lose: number;
  abort: number;
  avgFloor: number;
  byMode: Record<string, { total: number; win: number }>;
}

/** 统计：按角色与知识模式汇总胜率、平均到达层数。 */
export function computeStats(dir: string): KnowledgeStatsRow[] {
  const runsDir = join(dir, 'runs');
  if (!existsSync(runsDir)) return [];
  const rows = new Map<string, KnowledgeStatsRow>();
  for (const name of readdirSync(runsDir)) {
    if (!name.endsWith('.json')) continue;
    let summary: RunSummary;
    try {
      summary = JSON.parse(readFileSync(join(runsDir, name), 'utf8')) as RunSummary;
    } catch {
      continue;
    }
    const character = summary.character ?? 'UNKNOWN';
    const row =
      rows.get(character) ??
      ({ character, total: 0, win: 0, lose: 0, abort: 0, avgFloor: 0, byMode: {} } as KnowledgeStatsRow);
    row.total += 1;
    if (summary.result === 'win') row.win += 1;
    else if (summary.result === 'lose') row.lose += 1;
    else row.abort += 1;
    row.avgFloor += summary.floorReached ?? 0;
    const mode = summary.knowledgeMode ?? 'off';
    row.byMode[mode] = row.byMode[mode] ?? { total: 0, win: 0 };
    row.byMode[mode].total += 1;
    if (summary.result === 'win') row.byMode[mode].win += 1;
    rows.set(character, row);
  }
  const out = [...rows.values()];
  for (const row of out) row.avgFloor = row.total > 0 ? Math.round((row.avgFloor / row.total) * 10) / 10 : 0;
  return out.sort((a, b) => a.character.localeCompare(b.character));
}
