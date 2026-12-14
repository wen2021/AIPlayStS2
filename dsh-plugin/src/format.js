/** 把语义快照压缩成模型容易比较的文本；所有数值均来自桥，不补造未知值。 */

import { cardIdFromOption, cleanText } from './texts.js';

/**
 * @param {any} value
 * @param {number} [max]
 */
function oneLine(value, max = 180) {
  const text = cleanText(value);
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** @param {any} data */
function compactData(data) {
  /** @type {string[]} */
  const parts = [];
  for (const [key, value] of Object.entries(data ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    if (key === 'powers' && Array.isArray(value)) {
      parts.push(`powers=${value.map((p) => `${p.id}:${p.amount ?? 0}`).join(',')}`);
      continue;
    }
    if (Array.isArray(value)) {
      if (value.length === 0) continue;
      const inner = value
        .map((item) => (item && typeof item === 'object' ? compactData(item) : String(item)))
        .filter(Boolean)
        .join(',');
      if (inner) parts.push(`${key}=[${inner}]`);
      continue;
    }
    if (typeof value === 'object') {
      const inner = compactData(value);
      if (inner) parts.push(`${key}={${inner}}`);
      continue;
    }
    parts.push(`${key}=${String(value)}`);
  }
  return parts.join(' ');
}

/**
 * @param {any} option
 * @param {{ byUid?: Record<string, any>, byId?: Record<string, any>, potions?: Record<string, any> }} texts
 */
function optionDescription(option, texts) {
  /** @type {any} */
  let card;
  if (option.id?.startsWith('play:')) card = texts.byUid?.[option.id.slice(5)];
  if (option.id?.startsWith('select:') && option.data?.uid !== undefined) {
    card = texts.byUid?.[String(option.data.uid)];
  }
  if (!card && !option.id?.startsWith('relic:') && !option.id?.startsWith('treasure:relic:')) {
    const id = cardIdFromOption(option);
    const upgraded = option.data?.upgraded === true || option.label?.endsWith('+');
    card = texts.byId?.[`${id}${upgraded ? '+' : ''}`] ?? texts.byId?.[id];
  }
  if (card?.found) {
    const title = card.title && card.title !== card.id ? `${card.title}：` : '';
    const partial = card.textPartial ? '（含未解析变量，具体数值以当前 UI/选项 data 为准）' : '';
    return `${title}${oneLine(card.description, 300)}${partial}`;
  }

  const potionId = typeof option.data?.potion === 'string'
    ? option.data.potion
    : option.id?.startsWith('potion:') && !option.label?.startsWith('丢弃')
      ? option.label
      : '';
  const potion = potionId ? texts.potions?.[potionId] : null;
  if (potion?.title || potion?.description) {
    return `${potion.title ? `${potion.title}：` : ''}${oneLine(potion.description, 220)}`;
  }

  const relicId = option.data?.relic
    ?? ((option.kind === 'relic_choice' || option.id?.startsWith('relic:') || option.id?.startsWith('treasure:relic:'))
      ? option.data?.id
      : undefined);
  const relic = relicId ? texts.relics?.[relicId] : null;
  if (relic?.title || relic?.description) {
    return `${relic.title ? `${relic.title}：` : ''}${oneLine(relic.description, 260)}`;
  }

  if (option.data?.textKey || option.data?.titleKey) {
    const title = texts.events?.[option.data.titleKey] ?? '';
    const description = texts.events?.[`${option.data.textKey}.description`] ?? '';
    return [title, description].filter(Boolean).join('：');
  }
  return '';
}

/**
 * @param {any} option
 * @param {any} ctx
 */
function formatOption(option, ctx) {
  const enabled = option.enabled === false ? ' [不可选]' : '';
  const data = compactData(option.data);
  const description = optionDescription(option, ctx.texts);
  const label = option.label && option.label !== option.id ? ` ${option.label}` : '';
  return `- ${option.id}${label}${enabled}${data ? ` | ${data}` : ''}${description ? ` | ${description}` : ''}`;
}

/**
 * @param {{ id: string, title?: string, description?: string }} text
 * @param {number} [max]
 */
function namedText(text, max = 90) {
  if (!text) return '';
  const title = text.title || '';
  const description = text.description ? oneLine(text.description, max) : '';
  if (!title && !description) return '';
  return `${title}${description ? `：${description}` : ''}`;
}

/**
 * @param {any[]} powers
 * @param {Record<string, any>} catalog
 */
function formatPowers(powers, catalog) {
  return (powers ?? []).map((power) => {
    const text = namedText(catalog[power.id], 65);
    return `${power.id} ${power.amount ?? 0}${text ? `（${text}）` : ''}`;
  }).join('、') || '无';
}

/**
 * @param {any} snapshot
 * @param {{
 *   texts?: {
 *     byUid?: Record<string, any>, byId?: Record<string, any>,
 *     relics?: Record<string, any>, powers?: Record<string, any>, potions?: Record<string, any>,
 *     events?: Record<string, string>,
 *   },
 *   warnings?: string[],
 * }} [options]
 */
export function formatObserve(snapshot, options = {}) {
  if (!snapshot || typeof snapshot !== 'object') return String(snapshot);
  const texts = options.texts ?? {};
  const lines = [];
  lines.push(`phase=${snapshot.phase} | interactive=${snapshot.interactive === true}`);
  if (snapshot.interactive !== true) {
    lines.push(`waiting=${snapshot.waiting === true} | reason=${snapshot.waitingReason ?? 'unknown'} | retryAfterMs=${snapshot.retryAfterMs ?? 'null'}`);
    lines.push('当前不可操作：不要猜测选项或反复执行旧动作；等待后重新 observe。');
  }
  if (snapshot.error) lines.push(`bridgeError=${snapshot.error}`);
  if (snapshot.note) lines.push(`note=${snapshot.note}`);
  if (snapshot.screen) lines.push(`screen=${snapshot.screen}`);
  if (snapshot.stateVersion) lines.push(`stateVersion=${snapshot.stateVersion}`);

  const eventKeys = Object.keys(texts.events ?? {});
  const eventTitleKey = eventKeys.find((key) => key.endsWith('.title') && !key.includes('.pages.'));
  const eventDescriptionKey = eventKeys.find((key) => key.endsWith('.pages.INITIAL.description'))
    ?? eventKeys.find((key) => key.includes('.pages.') && key.endsWith('.description'));
  if (eventTitleKey && texts.events[eventTitleKey]) lines.push(`eventTitle=${texts.events[eventTitleKey]}`);
  if (eventDescriptionKey && texts.events[eventDescriptionKey]) {
    lines.push(`eventDescription=${oneLine(texts.events[eventDescriptionKey], 1200)}`);
  }

  const run = snapshot.run;
  if (run) {
    lines.push(
      `run=${run.seed ?? '?'} | act=${typeof run.actIndex === 'number' ? run.actIndex + 1 : '?'} | ` +
      `floor=${run.actFloor ?? '?'} | ascension=${run.ascension ?? '?'} | mode=${run.netMode ?? run.gameModeName ?? '?'}`,
    );
  }

  const player = snapshot.player;
  if (player) {
    lines.push(
      `player=${player.character ?? '?'} HP=${player.hp ?? '?'}/${player.maxHp ?? '?'} ` +
      `block=${player.block ?? 0} gold=${player.gold ?? '?'} deck=${player.deckCount ?? '?'}`,
    );
    const relics = (player.relics ?? []).map((relic) => {
      const count = relic.stack > 1 ? `×${relic.stack}` : '';
      const text = namedText(texts.relics?.[relic.id], 75);
      return `${relic.id}${count}${text ? `（${text}）` : ''}`;
    }).join('、');
    if (relics) lines.push(`relics=${relics}`);
    const potions = (player.potions ?? []).map((potion) => {
      const text = namedText(texts.potions?.[potion.id], 90);
      return `slot${potion.slot}:${potion.id}${text ? `（${text}）` : ''}`;
    }).join('、');
    if (potions) lines.push(`potions=${potions}`);
    if (snapshot.phase !== 'combat' && player.deck?.length) {
      lines.push(`deckDetail=${player.deck.map((card) => `${card.id}${card.upgraded ? '+' : ''}`).join('、')}`);
    }
  }

  if (snapshot.combat) {
    const combat = snapshot.combat;
    const piles = combat.piles ?? {};
    lines.push(
      `combat=turn ${combat.turn ?? '?'} | energy ${combat.energy ?? '?'}/${combat.maxEnergy ?? '?'} | ` +
      `draw ${piles.draw ?? '?'} discard ${piles.discard ?? '?'} exhaust ${piles.exhaust ?? '?'} | ` +
      `playerPowers ${formatPowers(combat.powers, texts.powers ?? {})}`,
    );
  }

  for (const [index, ally] of (snapshot.allies ?? []).entries()) {
    if (ally.alive === false) {
      lines.push(`ally${index + 1}=${ally.character ?? '?'} DEAD HP=${ally.hp ?? '?'}/${ally.maxHp ?? '?'}`);
    } else {
      lines.push(
        `ally${index + 1}=${ally.character ?? '?'} HP=${ally.hp ?? '?'}/${ally.maxHp ?? '?'} ` +
        `block=${ally.block ?? 0} powers=${formatPowers(ally.powers, texts.powers ?? {})}`,
      );
    }
  }

  if (snapshot.phase === 'map_choice' || snapshot.graph) {
    const graph = snapshot.graph;
    if (graph) {
      const reachable = (graph.nodes ?? []).filter((node) => node.reachable === true);
      lines.push(`map current=${graph.current ?? '?'} boss=${graph.boss ?? '?'}`);
      for (const node of reachable) {
        lines.push(`- ${node.id} | ${node.type} | children=${(node.children ?? []).join(',')}`);
      }
      if (reachable.length === 0) lines.push('- 当前没有 reachable=true 的节点；若处于等待/投票，不要自行拼地图 id。');
    }
  }

  if (snapshot.menu) {
    lines.push(`menu=${compactData(snapshot.menu)}`);
  }

  lines.push('options（只可使用 enabled 不为 false 的完整 id）:');
  const mainOptions = snapshot.options ?? [];
  if (mainOptions.length === 0) lines.push('- 无');
  for (const option of mainOptions) lines.push(formatOption(option, { texts }));
  if ((snapshot.also ?? []).length > 0) {
    lines.push('also:');
    for (const option of snapshot.also) lines.push(formatOption(option, { texts }));
  }
  if ((snapshot.targets ?? []).length > 0) {
    lines.push('targets:');
    for (const target of snapshot.targets) {
      const data = target.data ?? {};
      const attack = data.intent === 'attack' || data.intent === 'multi-attack';
      const intent = data.intent
        ? `${data.intent}${attack ? ` value=${data.intentValue ?? '?'} hits=${data.intentHits ?? '?'} total=${data.intentTotal ?? '?'}` : ''}`
        : 'unknown';
      lines.push(
        `- ${target.id} ${target.label ?? ''} | hp=${data.hp ?? '?'}/${data.maxHp ?? '?'} ` +
        `block=${data.block ?? '?'} slot=${data.slot ?? '?'} | intent=${intent} | ` +
        `powers=${formatPowers(data.powers, texts.powers ?? {})}`,
      );
    }
  }

  if (snapshot.end?.hasRunEnded) {
    lines.push(`runEnded=true | win=${snapshot.end.win === true}`);
  }
  for (const warning of options.warnings ?? []) lines.push(`textWarning=${warning}`);
  return lines.join('\n');
}

/**
 * @param {any} outcome
 * @param {any} [observed]
 */
export function formatActOutcome(outcome, observed) {
  const lines = [
    `status=${outcome.status ?? (outcome.ok ? 'applied' : 'failed')} | ok=${outcome.ok === true}`,
  ];
  if (outcome.code) lines.push(`code=${outcome.code}`);
  if (outcome.error) lines.push(`error=${outcome.error}`);
  if (outcome.reason) lines.push(`reason=${outcome.reason}`);
  if (outcome.screenBefore || outcome.screenAfter) {
    lines.push(`screen=${outcome.screenBefore ?? '?'} -> ${outcome.screenAfter ?? '?'}`);
  }
  if (outcome.retryAfterMs !== undefined && outcome.retryAfterMs !== null) {
    lines.push(`retryAfterMs=${outcome.retryAfterMs}`);
  }

  const state = outcome.state ?? observed;
  if (['applied', 'selected', 'played', 'clicked', 'confirmed', 'opened'].includes(outcome.status)
    || (outcome.ok === true && !['skipped', 'not_ready', 'stale_choice'].includes(outcome.status))) {
    lines.push('动作已被桥声明的状态转换验证；下一步重新 observe，不要沿用旧选项。');
  } else if (outcome.status === 'skipped') {
    lines.push('桥判定当前不是可执行该动作的回合，未按预期执行；以最新状态为准，不要重复发送。');
  } else if (outcome.status === 'applied_but_unverified') {
    lines.push('输入可能已经发出但未验证：必须先 observe 核对，禁止直接重试同一动作。');
  } else if (outcome.status === 'not_ready') {
    lines.push('没有发出输入：按 retryAfterMs 等待后 observe，再决定是否使用原选项。');
  } else if (outcome.status === 'stale_choice') {
    lines.push('旧选择已失效：丢弃它，按返回的最新状态重新决策。');
  } else if (outcome.status === 'failed') {
    lines.push('动作失败：不要连续重试同一 id；先读取最新状态，必要时换动作或向用户报告桥错误。');
  }
  if (state) lines.push('', formatObserve(state));
  return lines.join('\n');
}

/** @param {any} payload */
export function formatPiles(payload) {
  const format = (cards) => (cards ?? [])
    .map((/** @type {any} */ card) => `${card.id}${card.upgraded ? '+' : ''}`)
    .join('、') || '空';
  return [
    `ok=${payload.ok === true}${payload.error ? ` error=${payload.error}` : ''}`,
    `draw（第 1 项为下一张）: ${format(payload.draw)}`,
    `discard: ${format(payload.discard)}`,
    `exhaust: ${format(payload.exhaust)}`,
  ].join('\n');
}
