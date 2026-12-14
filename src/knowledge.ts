import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isCardOption, pickCardId } from './context.ts';
import type { CardTextIndex } from './context.ts';
import type { ObserveSnapshot } from './types.ts';

export type LessonKind = 'mechanic' | 'strategy' | 'route' | 'deck' | 'anomaly';
export type LessonStatus = 'pending' | 'active' | 'archived' | 'rejected';

export interface LessonScope {
  phase: string;
  act?: number;
  tags: string[];
}

export interface Lesson {
  id: string;
  createdAt: string;
  runId: string;
  character: string;
  netMode: string;
  gameVersion: string;
  kind: LessonKind;
  scope: LessonScope;
  claim: string;
  detail: string;
  evidence: string;
  confidence: number;
  confirm: number;
  contradict: number;
  status: LessonStatus;
  mergedInto: string | null;
  lastUsedAt: string | null;
}

export interface KnowledgeConfig {
  enabled: string;
  dir: string;
  maxChars: number;
  topN: number;
  minConfidence: number;
  autoApprove: boolean;
  maxActive: number;
  keepRuns: number;
  reflectMaxTokens: number;
}

/** 标签合法形态：白名单前缀 + 冒号后有实体名；TAG_PREFIX 只用于快速初筛。 */
const TAG_PREFIX = /^(enemy|card|relic|potion|event|power):/;

export function lessonsFile(dir: string): string {
  return join(dir, 'lessons.jsonl');
}

export function readLessons(dir: string): Lesson[] {
  const file = lessonsFile(dir);
  if (!existsSync(file)) return [];
  try {
    return readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => {
        try {
          return JSON.parse(line) as Lesson;
        } catch {
          return null;
        }
      })
      .filter((x): x is Lesson => x !== null);
  } catch {
    return [];
  }
}

export function appendLessons(dir: string, list: Lesson[]): void {
  if (list.length === 0) return;
  mkdirSync(dir, { recursive: true });
  const text = list.map((l) => JSON.stringify(l)).join('\n') + '\n';
  try {
    appendFileSync(lessonsFile(dir), text, 'utf8');
  } catch {
    /* fail-open */
  }
}

/** 整体重写（控制台编辑/批准用）：先写临时文件再 rename，避免半截文件。 */
export function rewriteLessons(dir: string, list: Lesson[]): void {
  mkdirSync(dir, { recursive: true });
  const file = lessonsFile(dir);
  const tmp = `${file}.tmp`;
  const text = list.map((l) => JSON.stringify(l)).join('\n') + (list.length > 0 ? '\n' : '');
  writeFileSync(tmp, text, 'utf8');
  renameSync(tmp, file);
}

/** 归档：追加到 archive/lessons-YYYYMM.jsonl，调用方负责从主文件移除。 */
export function archiveLessons(dir: string, list: Lesson[]): void {
  if (list.length === 0) return;
  const now = new Date();
  const name = `lessons-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}.jsonl`;
  const archiveDir = join(dir, 'archive');
  mkdirSync(archiveDir, { recursive: true });
  try {
    appendFileSync(join(archiveDir, name), list.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  } catch {
    /* fail-open */
  }
}

/** 从快照提取标签；敌人身份字段未在桥输出中确认，只使用 intent 与 powers，不猜 id。 */
export function buildTags(snapshot: ObserveSnapshot, texts: CardTextIndex): Set<string> {
  const tags = new Set<string>();
  const addCard = (id: string | null | undefined): void => {
    if (id && /^[A-Z][A-Z0-9_]*$/.test(id)) tags.add(`card:${id}`);
  };

  for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
    if (option.id.startsWith('play:')) {
      addCard(texts.byUid[option.id.slice('play:'.length)]?.id);
    } else if (option.id.startsWith('select:') && typeof option.data?.uid === 'number') {
      addCard(texts.byUid[String(option.data.uid)]?.id);
    } else if (isCardOption(option)) {
      addCard(pickCardId(option));
    }
    if (typeof option.data?.titleKey === 'string') tags.add(`event:${option.data.titleKey}`);
    if (typeof option.data?.textKey === 'string') tags.add(`event:${option.data.textKey}`);
  }

  for (const card of snapshot.player?.deck ?? []) addCard(card.id);
  for (const relic of snapshot.player?.relics ?? []) tags.add(`relic:${relic.id}`);
  for (const potion of snapshot.player?.potions ?? []) tags.add(`potion:${potion.id}`);

  const addPowers = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const item of list as { id?: unknown }[]) {
      if (typeof item?.id === 'string') tags.add(`power:${item.id}`);
    }
  };
  addPowers(snapshot.combat?.powers);
  for (const ally of snapshot.allies ?? []) addPowers(ally.powers);
  for (const target of snapshot.targets ?? []) {
    addPowers(target.data?.powers);
    if (typeof target.data?.intent === 'string' && target.data.intent) {
      tags.add(`intent:${target.data.intent}`);
    }
  }

  return tags;
}

/** 检索上下文：当前角色 / 模式 / 阶段 / 幕。 */
export interface SelectContext {
  character: string | null;
  netMode: string | null;
  phase: string;
  act: number;
}

function recencyScore(createdAt: string): number {
  const t = Date.parse(createdAt);
  if (!Number.isFinite(t)) return 0;
  const days = (Date.now() - t) / 86_400_000;
  if (days <= 7) return 1;
  if (days <= 30) return 0.5;
  return 0;
}

/**
 * 纯函数检索：过滤 → 打分 → 预算裁剪。同分按 id 排序，保证提示词稳定。
 */
export function selectLessons(all: Lesson[], tags: Set<string>, ctx: SelectContext, cfg: KnowledgeConfig): Lesson[] {
  const scored: { lesson: Lesson; score: number }[] = [];

  for (const lesson of all) {
    if (lesson.status !== 'active') continue;
    if (!(lesson.confidence >= cfg.minConfidence)) continue;
    if (lesson.character !== '*' && lesson.character !== (ctx.character ?? '')) continue;
    if (lesson.netMode !== '*' && lesson.netMode !== (ctx.netMode ?? '')) continue;

    const overlap = (lesson.scope.tags ?? []).filter((t) => tags.has(t)).length;
    const phaseMatch = lesson.scope.phase === 'any' || lesson.scope.phase === ctx.phase ? 1 : 0;
    const actMatch = typeof lesson.scope.act === 'number' && lesson.scope.act === ctx.act ? 1 : 0;
    const score = 3 * overlap + 2 * phaseMatch + 1 * actMatch + 2 * lesson.confidence + recencyScore(lesson.createdAt);
    scored.push({ lesson, score });
  }

  scored.sort((a, b) => b.score - a.score || a.lesson.id.localeCompare(b.lesson.id));

  const picked: Lesson[] = [];
  let chars = 0;
  for (const { lesson } of scored) {
    if (picked.length >= cfg.topN) break;
    const cost = lesson.claim.length + lesson.evidence.length + 40;
    if (chars + cost > cfg.maxChars) continue;
    picked.push(lesson);
    chars += cost;
  }
  return picked;
}

/** 渲染成提示词片段：每条一行，带依据与置信度。 */
export function renderLessons(list: Lesson[]): string {
  return list
    .map((l) => {
      const act = typeof l.scope.act === 'number' ? `第${l.scope.act}幕` : '任意幕';
      const detail = l.detail ? `；${l.detail}` : '';
      return `- [${l.kind}|${l.scope.phase}|${act}] ${l.claim}（依据：${l.evidence}${detail}；置信 ${l.confidence.toFixed(1)}）`;
    })
    .join('\n');
}

/** 新条目置信度：模型值裁到 [0.2, 0.9]，不允许满置信。 */
export function clampNewConfidence(value: number): number {
  const n = Number.isFinite(value) ? value : 0.5;
  return Math.min(0.9, Math.max(0.2, n));
}

/** 既有条目置信度：0.5 + 0.15×confirm − 0.25×contradict，限制在 [0.05, 0.95]。 */
export function recomputeConfidence(confirm: number, contradict: number): number {
  return Math.min(0.95, Math.max(0.05, 0.5 + 0.15 * confirm - 0.25 * contradict));
}

export function shouldArchive(lesson: Lesson): boolean {
  return lesson.contradict >= 2 || lesson.confidence < 0.3;
}

/** 过滤模型给出的标签：只保留白名单前缀且冒号后有实体名，去重，最多 8 个。 */
export function sanitizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const tag = item.trim();
    const m = /^(enemy|card|relic|potion|event|power):(.+)$/.exec(tag);
    if (!m) continue;
    const entity = m[2].trim();
    if (!entity || entity === '.') continue;
    if (!out.includes(tag)) out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}
