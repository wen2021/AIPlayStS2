/**
 * DSH host plugin：把 GameBridge 的语义化爬塔接口注册为模型工具。
 * 不注册任何坐标/截图接口，也不修改 GameBridge 或游戏文件。
 */

import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GameBridge, BridgeError } from './bridge.js';
import { formatActOutcome, formatObserve, formatPiles } from './format.js';
import { listGuides, readGuide } from './guides.js';
import { TextCatalog } from './texts.js';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SKILL_DIR = join(PLUGIN_ROOT, 'skills', 'sts2-climb');

/** 默认禁止的毁档/放弃动作；game_over:main_menu 是结算后的正常离开，不在此列。 */
const DESTRUCTIVE_IDS = new Set([
  'menu:abandon',
  'quit:main_menu',
  'pause:give_up',
  'menu:delete_save',
]);

/** @param {any} definition */
function stringTool(definition) {
  return {
    ...definition,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
  };
}

/**
 * @param {any} snapshot
 * @param {string} id
 */
function findOption(snapshot, id) {
  return [...(snapshot?.options ?? []), ...(snapshot?.also ?? [])].find((option) => option.id === id);
}

/**
 * 战斗内药水是 agent 侧合成选项，桥 observe 不直接列出；按腰带真实槽位校验。
 * @param {any} snapshot
 * @param {string} id
 */
function syntheticPotionOption(snapshot, id) {
  const match = /^potion:(use|discard):(\d+)$/.exec(id);
  if (!match || snapshot?.phase !== 'combat') return null;
  const slot = Number(match[2]);
  const potion = (snapshot?.player?.potions ?? []).find((item) => item.slot === slot);
  if (!potion?.id) return null;
  return {
    id,
    kind: 'potion',
    label: potion.id,
    enabled: true,
    data: { slot, potion: potion.id },
  };
}

/**
 * 执行前校验：只允许当前快照中的语义 id；调用方不得编 id。
 * @param {any} snapshot
 * @param {string} id
 * @param {string | null | undefined} target
 * @param {{ allowDestructive?: boolean }} options
 */
export function validateAction(snapshot, id, target, options = {}) {
  if (!snapshot?.ok) {
    return { allowed: false, status: 'failed', error: `observe 不可用：${snapshot?.error ?? 'unknown'}` };
  }
  if (snapshot.interactive !== true) {
    return {
      allowed: false,
      status: 'not_ready',
      error: `当前不可交互（${snapshot.waitingReason ?? snapshot.phase}），没有发送动作`,
    };
  }
  if (DESTRUCTIVE_IDS.has(id) && options.allowDestructive !== true) {
    return {
      allowed: false,
      status: 'failed',
      error: `动作 ${id} 可能放弃/删除当前存档，默认禁止；如用户明确知情并同意，可在插件配置中开启 allowDestructive`,
    };
  }

  const option = findOption(snapshot, id) ?? syntheticPotionOption(snapshot, id);
  if (!option) {
    return { allowed: false, status: 'stale_choice', error: `当前 options/also 中不存在 id=${id}` };
  }
  if (option.enabled === false) {
    return {
      allowed: false,
      status: 'not_ready',
      error: `选项 ${id} 当前 enabled=false${option.data?.playableReason ? `（${option.data.playableReason}）` : ''}`,
    };
  }

  if (target?.startsWith('enemy:')) {
    const enemy = (snapshot.targets ?? []).find((item) => item.id === target);
    if (!enemy) {
      return { allowed: false, status: 'stale_choice', error: `目标 ${target} 不在当前存活敌人列表中` };
    }
  }
  if (id.startsWith('play:') && option.data?.target === 'enemy' && !target) {
    return {
      allowed: false,
      status: 'failed',
      error: '这张牌需要明确的敌人目标：请传当前 targets 中的 enemy:<uid>，不要依赖桥的默认目标',
    };
  }
  if (target && target !== 'none' && /^\d+$/.test(target) && !id.startsWith('potion:')) {
    return { allowed: false, status: 'failed', error: '数字 target 只用于药水槽位；卡牌请使用 enemy:<uid>、none 或省略' };
  }
  return { allowed: true, option };
}

/**
 * 战斗内把腰带药水合成为可选语义动作；桥的 observe 只给药水库存。
 * 仅在当前可交互的战斗回合添加，避免等待态出现“可点”的假象。
 * @param {any} snapshot
 */
export function withPotionOptions(snapshot) {
  if (snapshot?.phase !== 'combat' || snapshot.interactive !== true) return snapshot;
  const potions = snapshot.player?.potions ?? [];
  if (potions.length === 0) return snapshot;
  const existing = new Set([...(snapshot.options ?? []), ...(snapshot.also ?? [])].map((option) => option.id));
  const extra = [];
  for (const potion of potions) {
    if (typeof potion.slot !== 'number' || !potion.id) continue;
    const useId = `potion:use:${potion.slot}`;
    const discardId = `potion:discard:${potion.slot}`;
    if (!existing.has(useId)) {
      existing.add(useId);
      extra.push({ id: useId, kind: 'potion', label: potion.id, data: { slot: potion.slot, potion: potion.id } });
    }
    if (!existing.has(discardId)) {
      existing.add(discardId);
      extra.push({ id: discardId, kind: 'potion', label: `丢弃 ${potion.id}`, data: { slot: potion.slot, potion: potion.id } });
    }
  }
  if (extra.length === 0) return snapshot;
  return { ...snapshot, options: [...(snapshot.options ?? []), ...extra] };
}

/**
 * 注册全部工具。测试可直接调用本函数并注入 fake bridge。
 * @param {any} ctx
 * @param {GameBridge} bridge
 * @param {{ language?: string, guideDir?: string, allowDestructive?: boolean }} [options]
 */
export function registerTools(ctx, bridge, options = {}) {
  const catalog = new TextCatalog(bridge, { language: options.language ?? 'zhs' });
  const guideDir = options.guideDir ? resolve(options.guideDir) : undefined;

  /** @param {any} rawSnapshot */
  const observeView = async (rawSnapshot) => {
    if (!rawSnapshot || rawSnapshot.ok === false) return formatObserve(rawSnapshot ?? { ok: false });
    const snapshot = withPotionOptions(rawSnapshot);
    const texts = await catalog.enrich(snapshot);
    return formatObserve(snapshot, { texts });
  };

  ctx.tools.register(stringTool({
    name: 'sts2_status',
    description: '检查 GameBridge 与游戏进程是否已连接。开始爬塔或 observe 连续失败时先调用；不读取坐标、不操作游戏。',
    parameters: {},
    isConcurrencySafe: () => true,
    async execute() {
      try {
        const status = await bridge.status();
        return [
          `ok=${status.ok === true} found=${status.found === true}`,
          `title=${status.title ?? '?'} pid=${status.pid ?? '?'} foreground=${status.foreground === true}`,
          `dryRun=${status.dryRun === true}`,
          status.found ? '桥已找到游戏，可以调用 sts2_observe。' : '未找到游戏窗口：请先启动 Slay the Spire 2，并确认 GameBridge 已附加。',
        ].join('\n');
      } catch (error) {
        return `status=error\n${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_observe',
    description: '读取当前爬塔局面：阶段、interactive/waitingReason、玩家与队友、能量和牌堆、敌人意图、合法选项 id，并自动补充卡牌/遗物/药水/状态中文文本。每次决策前调用；只在 interactive=true 时选择动作。',
    parameters: {
      raw: { type: 'boolean', description: '为 true 时返回裁剪后的原始快照 JSON（调试用，可能很长）；默认返回可读文本。' },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      try {
        const snapshot = await bridge.observe();
        if (args.raw === true) {
          return JSON.stringify(snapshot, null, 2);
        }
        return await observeView(snapshot);
      } catch (error) {
        return `observe=error\n${error instanceof Error ? error.message : String(error)}\n先调用 sts2_status；不要凭旧状态动作。`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_act',
    description: '执行一个当前 observe 中真实存在的语义动作。id 必须完整照抄，例如 play:<uid>、endturn、map:<col>,<row>、card:<i>、event:<i>、reward:<type>:<i>、shop:<i>、rest:HEAL。工具会先重读并拒绝失效/禁用 id；不要编造 id。target 对敌人牌和指向性药水传 enemy:<uid>，无需目标传 none 或省略。失败或 applied_but_unverified 后禁止直接重试同一动作。',
    parameters: {
      id: { type: 'string', required: true, description: '当前 options/also 中的完整语义 id。' },
      target: { type: 'string', description: '目标：enemy:<uid>、none；药水也接受桥文档中的整数敌人槽位。' },
      reason: { type: 'string', description: '一句话说明决策依据，供本次会话复盘；不会发送给游戏。' },
      version: { type: 'string', description: '可选 stateVersion（0x…）。通常省略，工具会使用执行前重读得到的最新版本。' },
    },
    isConcurrencySafe: () => false,
    async execute(args) {
      let before;
      try {
        before = withPotionOptions(await bridge.observe());
      } catch (error) {
        return `act=not_sent\n读取执行前状态失败：${error instanceof Error ? error.message : String(error)}`;
      }

      const validation = validateAction(before, args.id, args.target, {
        allowDestructive: options.allowDestructive === true,
      });
      if (!validation.allowed) {
        const stateText = await observeView(before).catch(() => formatObserve(before));
        return [
          `status=${validation.status} | ok=false | action=${args.id}`,
          validation.error,
          '没有向游戏发送动作；请按最新状态重新决策。',
          '',
          stateText,
        ].join('\n');
      }
      if (args.version && before.stateVersion && args.version !== before.stateVersion) {
        return `status=stale_choice | ok=false\n传入 version=${args.version} 与最新 stateVersion=${before.stateVersion} 不一致；没有发送动作。请丢弃旧选择并重新 observe。`;
      }

      try {
        const outcome = await bridge.act({
          id: args.id,
          target: args.target ?? null,
          version: before.stateVersion ?? null,
        });
        let state = outcome.state ?? null;
        // 桥未附最新状态时补一次只读观察；这不是重试动作。
        if (!state) {
          state = await bridge.observe().catch(() => null);
        }
        let stateText;
        if (state) stateText = await observeView(state).catch(() => formatObserve(state));
        return `${formatActOutcome(outcome)}${stateText ? `\n\n${stateText}` : ''}`;
      } catch (error) {
        return `act=error | action=${args.id}\n${error instanceof Error ? error.message : String(error)}\n不要连续重试；先 sts2_observe 核对是否实际生效。`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_wait',
    description: '不发送游戏输入，等待动画/敌人回合/队友投票后重新读取状态。仅在 not_ready、interactive=false、event_dialogue 或需要给界面一点结算时间时使用；等待后仍需按新状态决策。',
    parameters: {
      ms: { type: 'number', description: '等待毫秒数，100–5000；默认采用桥的 retryAfterMs（限制在 100–5000），否则 600。' },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      let waitMs = args.ms;
      if (waitMs === undefined) {
        try {
          const current = await bridge.observe();
          waitMs = current.retryAfterMs ?? 600;
        } catch {
          waitMs = 600;
        }
      }
      const delay = Math.max(100, Math.min(5000, Number(waitMs) || 600));
      await new Promise((resolvePromise) => setTimeout(resolvePromise, delay));
      try {
        return `waited=${delay}ms（未发送输入）\n\n${await observeView(await bridge.observe())}`;
      } catch (error) {
        return `waited=${delay}ms，但 observe 失败：${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_piles',
    description: '查看当前战斗抽牌堆、弃牌堆、消耗堆的逐张卡牌 id 与升级状态。需要判断下一张抽牌、洗牌或消耗循环时调用；抽牌堆第一项是下一张。',
    parameters: {},
    isConcurrencySafe: () => true,
    async execute() {
      try {
        return formatPiles(await bridge.piles());
      } catch (error) {
        return `piles=error\n${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_card_text',
    description: '按卡牌模型 id 或手牌实例 uid 查询中文卡名与描述。observe 已自动携带当前选项文本；仅在需要查牌组外卡牌、核对升级模板或排查文本时单独调用。文本中的 {Var} 表示变量未解析，不能当作 0。',
    parameters: {
      ids: { type: 'string', description: '逗号分隔的卡牌 id，例如 BASH,DEFEND_IRONCLAD。' },
      uids: { type: 'string', description: '逗号分隔的卡牌实例 uid；用于读取当前生效数值。' },
      upgraded: { type: 'boolean', description: '按升级版模板查询 ids；默认 false。' },
      raw: { type: 'boolean', description: '返回原始描述模板与 missing 变量，排查时使用。' },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      const ids = String(args.ids ?? '').split(',').map((value) => value.trim()).filter(Boolean);
      const uids = String(args.uids ?? '').split(',').map((value) => value.trim()).filter(Boolean);
      if (ids.length === 0 && uids.length === 0) return '请至少提供 ids 或 uids。';
      try {
        const response = await bridge.cardText({ ids, uids, upgraded: args.upgraded === true, raw: args.raw === true });
        if (!response.ok) return `card-text error: ${response.error ?? 'unknown'}`;
        return (response.texts ?? []).map((card) => {
          if (!card.found) return `${card.id}: found=false${(card.missing ?? []).length ? ` missing=${card.missing.join(',')}` : ''}`;
          const description = args.raw === true ? card.descriptionTemplate : card.description;
          return [
            `${card.id}${card.title ? `（${card.title}）` : ''}`,
            description ?? '',
            card.textPartial ? `[textPartial; missing=${(card.missing ?? []).join(',')}]` : '',
          ].filter(Boolean).join('\n');
        }).join('\n\n') || '桥没有返回文本。';
      } catch (error) {
        return `card-text=error\n${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_text',
    description: '按 loc key 查询遗物、药水、能力、事件、角色、按钮等本地化文本。keys 传完整键并包含 .title/.description 后缀，例如 BURNING_BLOOD.title,BURNING_BLOOD.description。observe 已自动查询当前遗物/药水/能力；事件正文可用 data.textKey/titleKey 拼接查询。',
    parameters: {
      table: { type: 'string', required: true, description: '表名：relics / potions / powers / events / characters / card_reward_ui / rest_site_ui 等桥支持的表。' },
      keys: { type: 'string', required: true, description: '逗号分隔的完整 loc key。' },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      const table = String(args.table ?? '').trim();
      const keys = String(args.keys ?? '').split(',').map((value) => value.trim()).filter(Boolean);
      if (!table || keys.length === 0) return 'table 与 keys 均不能为空。';
      try {
        const response = await bridge.text(table, keys, options.language ?? 'zhs');
        if (!response.ok) return `text error: ${response.error ?? 'unknown'}`;
        return (response.texts ?? []).map((item) => (
          `${item.key} | found=${item.found}${item.textPartial ? ' | textPartial=true' : ''}\n${item.text ?? ''}`
        )).join('\n\n');
      } catch (error) {
        return `text=error\n${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_map',
    description: '读取当前地图全图：当前点、boss、已访问节点，以及每个节点的类型、children 和 reachable。规划路线时调用；实际移动仍只能对 observe 中 reachable 的当前可选节点调用 sts2_act。',
    parameters: {},
    isConcurrencySafe: () => true,
    async execute() {
      try {
        const snapshot = await bridge.observe();
        const graph = snapshot.graph;
        if (!graph) return `phase=${snapshot.phase}；当前快照没有地图图数据。先打开地图或推进到 map_choice。`;
        const lines = [
          `current=${graph.current ?? '?'} start=${graph.start ?? '?'} boss=${graph.boss ?? '?'}`,
          `visited=${(graph.visited ?? []).join(',') || '无'}`,
        ];
        for (const node of graph.nodes ?? []) {
          lines.push(
            `${node.id} | ${node.type} | reachable=${node.reachable === true} | visited=${node.visited === true}` +
            ` | children=${(node.children ?? []).join(',') || '无'}`,
          );
        }
        return lines.join('\n');
      } catch (error) {
        return `map=error\n${error instanceof Error ? error.message : String(error)}`;
      }
    },
  }));

  ctx.tools.register(stringTool({
    name: 'sts2_guide',
    description: '列出或读取本仓库内置的角色爬塔攻略。未传 id 时列出六个可用角色；传 ironclad/silent/defect/regent/necrobinder/fool（或角色 id）读取正文。攻略只提供策略参考，当前卡牌、遗物、敌人意图与桥状态始终优先。',
    parameters: {
      id: { type: 'string', description: '攻略 id 或角色名；省略则只列出可用攻略。' },
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      if (!args.id) return JSON.stringify(listGuides(guideDir), null, 2);
      return JSON.stringify(await readGuide(String(args.id), guideDir), null, 2);
    },
  }));
}

/** 从 SKILL.md 读取 name/description 和正文，避免维护两份技能内容。 */
function loadSkillRegistration() {
  const path = join(SKILL_DIR, 'SKILL.md');
  const source = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) throw new Error(`技能文件缺少 YAML frontmatter：${path}`);
  const frontmatter = match[1];
  const readField = (key) => {
    const found = new RegExp(`^${key}:\\s*(.+)$`, 'm').exec(frontmatter);
    return found ? found[1].trim().replace(/^['"]|['"]$/g, '') : undefined;
  };
  const name = readField('name') ?? 'sts2-climb';
  const description = readField('description');
  if (!description) throw new Error(`技能文件缺少 description：${path}`);
  return {
    name,
    description,
    content: source.slice(match[0].length).trim(),
    source: 'bundled',
    path,
    resourceBase: { kind: 'directory', path: SKILL_DIR },
  };
}

export const name = 'sts2-gamebridge';
// skills? 表示存在时等待其就绪，不存在时插件仍可加载（精简 profile 只有工具）。
export const inject = ['tools', 'skills?'];

/**
 * @param {any} ctx
 * @param {{
 *   baseUrl?: string, timeoutMs?: number, language?: string,
 *   guideDir?: string, allowDestructive?: boolean,
 * }} [config]
 */
export function apply(ctx, config = {}) {
  const bridge = new GameBridge({
    baseUrl: config.baseUrl ?? process.env.GAMEBRIDGE_URL ?? 'http://127.0.0.1:5587',
    timeoutMs: config.timeoutMs ?? 20_000,
  });
  registerTools(ctx, bridge, config);

  const skills = ctx.get?.('skills') ?? ctx.skills;
  if (skills && typeof skills.register === 'function') {
    try {
      const registration = loadSkillRegistration();
      const dispose = skills.register(registration);
      if (typeof dispose === 'function' && typeof ctx.effect === 'function') {
        ctx.effect(() => () => dispose(), 'sts2-gamebridge: skill');
      }
    } catch (error) {
      ctx.logger?.warn?.(`sts2-gamebridge: 技能注册失败：${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

export { BridgeError };
