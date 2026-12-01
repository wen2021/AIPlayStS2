import type { ObserveSnapshot } from './types.ts';

/** 回合计划里的一步：出牌 + 目标（可为 null）。 */
export interface PlanStep {
  id: string;
  target: string | null;
}

export type Decision =
  | { kind: 'act'; id: string; target: string | null; reason: string }
  | { kind: 'plan'; plays: PlanStep[]; endturn: boolean; reason: string }
  | { kind: 'call'; api: 'piles'; reason: string }
  | { kind: 'wait'; ms: number; reason: string };

/** 从模型输出里取出 JSON 对象（容忍 ```json 围栏与前后废话，只取第一个完整对象）。 */
export function extractJsonObject(content: string): string {
  const trimmed = content.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : trimmed;
  const start = body.indexOf('{');
  if (start < 0) {
    throw new Error(`输出里没有 JSON 对象: ${content.slice(0, 120)}`);
  }

  // 平衡扫描：跳过字符串里的括号与转义，避免被第二个对象或文本里的括号带偏。
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < body.length; i += 1) {
    const ch = body[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return body.slice(start, i + 1);
    }
  }

  throw new Error(`JSON 对象未闭合: ${content.slice(0, 120)}`);
}

export function parseDecision(content: string): Decision {
  const raw = JSON.parse(extractJsonObject(content)) as Record<string, unknown>;
  const kind = String(raw.kind ?? '').toLowerCase();
  const reason = typeof raw.reason === 'string' ? raw.reason : '';

  if (kind === 'call') {
    const api = String(raw.api ?? '').toLowerCase();
    if (api !== 'piles') throw new Error(`不支持的其他接口: ${api}`);
    return { kind: 'call', api: 'piles', reason };
  }

  if (kind === 'wait') {
    const ms = Number(raw.ms);
    return { kind: 'wait', ms: Number.isFinite(ms) ? ms : 500, reason };
  }

  if (kind === 'plan') {
    const playsRaw = Array.isArray(raw.plays) ? raw.plays : [];
    const plays: PlanStep[] = [];
    for (const item of playsRaw) {
      if (typeof item !== 'object' || item === null) continue;
      const step = item as Record<string, unknown>;
      const id = typeof step.id === 'string' ? step.id.trim() : '';
      if (!id) continue;
      const targetRaw = typeof step.target === 'string' ? step.target.trim() : '';
      plays.push({ id, target: targetRaw && targetRaw !== 'null' ? targetRaw : null });
    }
    return { kind: 'plan', plays, endturn: raw.endturn !== false, reason };
  }

  if (kind === 'act' || (!kind && typeof raw.id === 'string')) {
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!id) throw new Error('act 决策缺少 id');
    const targetRaw = typeof raw.target === 'string' ? raw.target.trim() : '';
    const target = targetRaw && targetRaw !== 'null' ? targetRaw : null;
    return { kind: 'act', id, target, reason };
  }

  throw new Error(`无法识别的决策类型: ${String(raw.kind ?? '(空)')}`);
}

/** 模型输出不可用时的保守兜底：选第一个可用选项；没有就等。 */
export function fallbackDecision(snapshot: ObserveSnapshot, why: string, blocked?: Set<string>): Decision {
  const selectable = [...(snapshot.options ?? []), ...(snapshot.also ?? [])].filter(
    (o) => o.enabled !== false && !(blocked?.has(o.id) ?? false),
  );
  if (selectable.length === 0) {
    return { kind: 'wait', ms: 600, reason: `兜底等待：${why}` };
  }
  const first = selectable[0];
  const targetType = typeof first.data?.target === 'string' ? first.data.target : '';
  const needsTarget = first.id.startsWith('play:')
    ? targetType === 'enemy'
    : first.id.startsWith('potion:use:');
  const target = needsTarget ? (snapshot.targets?.[0]?.id ?? null) : null;
  return { kind: 'act', id: first.id, target, reason: `兜底选择（${why}）` };
}
