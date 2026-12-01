import type { ChatMessage } from './llm.ts';
import type { CardTextInfo, ObserveOption, ObserveSnapshot } from './types.ts';

export interface HistoryEntry {
  action: string;
  result: string;
}

export interface ApiResult {
  api: string;
  summary: string;
}

/** 卡牌文本索引：byUid 来自实例（数值是当前生效值），byId 来自卡牌模型 id。 */
export interface CardTextIndex {
  byUid: Record<string, CardTextInfo>;
  byId: Record<string, CardTextInfo>;
}

/** 固定上下文：身份 + 游戏流程 + 动作语义 + 目标 + 输出协议。 */
export const SYSTEM_PROMPT = `你是《杀戮尖塔 2》(Slay the Spire 2) 的自动对局 agent。
你通过 GameBridge 读取游戏状态、挑选语义动作；点击、滚动、等待动画全部由执行层完成，你看不到也不需要坐标。

## 游戏流程
1. 主菜单 / 角色选择：继续存档或开新局。
2. 地图：按列向上推进，只能走与当前节点相邻的可达节点。节点类型有战斗、精英、事件、商店、休息、宝箱、Boss。
3. 战斗是回合制：每回合获得能量并抽牌；打出卡牌消耗能量；敌人头顶显示意图；结束回合后敌人行动。
4. 战斗后领取奖励（金币、卡牌、遗物、药水），卡牌奖励可以跳过；商店花金币买卡/遗物/药水或删卡；休息处回血或升级卡牌；宝箱给遗物。
5. 击败每幕 Boss 进入下一幕；全部幕通关即胜利。

## 目标
赢下这一局。取舍优先级：活下去 > 推进进度 > 长期收益（卡组质量、关键遗物）> 短期资源（金币、药水）。

## 选项 id 语法
- play:<uid> 打出手牌，指向敌人时 target="enemy:<uid>"；不需要目标填 null。
- endturn 结束回合。
- reward:<type>:<i> 领取战斗奖励；skip 离开奖励屏（奖励已领完也必须用它退出）。
- card:<i> 卡牌奖励三选一的第 i 张；card_select:<i> 其他选卡屏（升级/删牌/事件选牌）。
  选卡屏想放弃就用 card_select:cancel（以"其他选项"里实际出现的为准）；card_select:skip 只在它真的出现时才有。
- select:<uid> 战斗内「手牌选择模式」的一张手牌（uid 就是该选项 data.uid）；
  select:confirm 确认选择；select:cancel 取消（只在可取消时出现）。此模式下不能出牌。
- map:<col>,<row> 地图移动（只能选 reachable=true 的节点）。
- event:<i> 事件选项；event 里的 proceed 表示事件已结束，可以离开。
- shop:open 打开货架；shop:<i> 购买；shop:leave 离开商店。
- rest:HEAL 回血 / rest:SMITH 升级 / rest:<其他> / rest:skip 离开。
- treasure:open 开箱；treasure:relic:<i> 选遗物；treasure:skip 跳过；treasure:proceed 离开。
- relic:<i> 三选一遗物；relic:skip 跳过。
- potion:use:<slot> 使用药水（指向敌人时 target 用 enemy:<uid>）；potion:discard:<slot> 丢弃药水。
- game_over:continue / game_over:main_menu 终局屏按钮。
- menu:<button> 菜单按钮；禁止选放弃存档类（menu:abandon、quit:main_menu）。

## 战斗规则
- 能量每回合刷新，用不完就浪费；先算斩杀，再按敌人意图的合计伤害规划格挡。
- 计划里所有牌的总费用不能超过当前能量（费用见 data 的 cost）。
- 敌人 intent=attack 时，intentTotal 是本回合将受到的合计伤害；值为 null 表示未知，不要当 0。
- 敌人 intent=debuff/buff 时本回合它不打你，可以抢输出。
- 0 收益的牌不要打；抽牌、加能量、减费的牌通常优先打出。
- 敌人快死时不要再给它上负面状态，直接打伤害。
- 药水是应急资源：预计掉大血、需要斩杀或局面失控时才用。
- 手牌文本里的数值是当前生效值（已含力量、虚弱等修正）。
- 正常情况格挡不会跨回合保留
- 敌人的强化状态是指敌人要在这回合使用一次从下回合开始生效的强化技能

## 手牌选择模式
- 出现 select:* 选项时，游戏在等你从手牌里选牌（例如"选择一张牌放到抽牌堆顶"），此时出牌全部无效。
- select:<uid> 直接点那张牌的 uid（不要自己拼槽位）；选中的牌会从候选列表里消失（看 selectedCount 确认）。
- 选满上限会自动确认；没选满时点 select:confirm 结束选择。
- 选"放到抽牌堆顶"时，优先选本回合接下来还要打的关键牌（核心攻击/防御），不要选已经打完的牌。

## 非战斗原则
- 选卡：优先补强核心（输出/防御/过牌），不要拿与现有卡组无关的牌；卡组过厚时宁可跳过。
- 商店：优先删牌服务与关键遗物；钱不够就离开，不要乱买。
- 休息：HP 低于 60% 回血，否则升级关键牌。
- 事件：选收益明确、风险可控的选项。
- 地图：HP 高时走精英拿遗物，HP 低时走普通战斗/休息；Boss 前尽量把 HP 拉满。
- 金币、药水都是资源，该花就花，不要屯到死。

## 硬约束
- 只能从下方"选项""其他选项""目标"中出现的 id 里选择，禁止编造、改写或猜测 id。
- 程序只在 interactive=true 时询问你；动画、抽牌、敌人回合由程序等待，你不用处理时序。
- 多人模式下自己已结束回合、等待队友出牌时，程序会以 waiting_other_players 等待；这是正常流程，不要催也不要重复结束回合。
- 不要重复刚刚被拒绝（failed / not_ready / stale_choice）或未验证（applied_but_unverified）的动作。
- 只输出一个 JSON 对象，不要 markdown 代码块，不要解释性文字。

## 输出协议（战斗中）
必须给出"本回合计划"，一次列出接下来要连续打出的牌：
{"kind":"plan","plays":[{"id":"play:<uid>","target":"enemy:<uid> 或 null"}],"endturn":true,"reason":"不超过40字"}
- 执行层会按顺序执行 plays；一旦状态与计划不符（牌没了、能量不够、目标死亡）会重新问你，所以放心按最优顺序写。
- plays 为空表示这回合不出牌；endturn=true 表示出完（或不出）就结束回合。

## 输出协议（其他阶段，三选一）
{"kind":"act","id":"<选项 id>","target":"<目标 id 或 null>","reason":"不超过40字"}
{"kind":"call","api":"piles","reason":"需要查看抽牌堆/弃牌堆/消耗堆的具体牌时使用"}
{"kind":"wait","ms":500,"reason":"信息不足或需要等待状态变化"}

reason 用中文简述判断依据（斩杀、格挡、路线取舍等），会写入日志供复盘。`;

export interface BuildOptions {
  history: HistoryEntry[];
  lastCall: ApiResult | null;
  memory?: string[];
  texts?: CardTextIndex;
  plan?: { steps: { id: string; target: string | null }[]; endturn: boolean } | null;
  /** 本轮已失败两次、被程序屏蔽的动作 id（不要选）。 */
  blocked?: string[];
  /** 用户注入的全局提示词：控制主目标，冲突时优先于默认目标。 */
  goal?: string;
  /** 遗物文本：id → 中文名 + 描述（描述里的 {Var} 表示未解析的数值变量）。 */
  relics?: Record<string, { title: string; description: string }>;
}

export function buildMessages(snapshot: ObserveSnapshot, options: BuildOptions): ChatMessage[] {
  const sections: string[] = ['当前状态', '--------', renderState(snapshot, options.texts, options.relics)];

  if (options.blocked && options.blocked.length > 0) {
    sections.push('', '本轮已失败（程序已屏蔽，不要选）', '--------', `- ${options.blocked.join('、')}`);
  }

  if (options.plan && options.plan.steps.length > 0) {
    const list = options.plan.steps
      .map((s) => `${s.id}${s.target ? ` → ${s.target}` : ''}`)
      .join('，');
    sections.push('', '当前回合计划（剩余）', '--------', `- ${list}${options.plan.endturn ? '，然后结束回合' : ''}`);
  }

  if (options.memory && options.memory.length > 0) {
    sections.push('', '本局记录（你自己之前的关键决定）', '--------', ...options.memory.slice(-16).map((m) => `- ${m}`));
  }

  if (options.history.length > 0) {
    sections.push('', '最近动作', '--------', ...options.history.slice(-8).map((h) => `- ${h.action} → ${h.result}`));
  }

  if (options.lastCall) {
    sections.push('', `上次接口结果（${options.lastCall.api}）`, '--------', options.lastCall.summary);
  }

  sections.push('', '请输出一个 JSON 决策。');

  return [
    { role: 'system', content: composeSystem(options.goal) },
    { role: 'user', content: sections.join('\n') },
  ];
}

/** 把用户注入的全局提示词拼到系统提示词末尾；为空时保持原样。 */
function composeSystem(goal?: string): string {
  const extra = goal?.trim();
  if (!extra) return SYSTEM_PROMPT;
  return `${SYSTEM_PROMPT}

## 用户注入的全局目标（最高优先级）
${extra}

（以上是用户写入的额外目标：与上文"目标"部分冲突时以此为准；硬约束与输出协议不变。）`;
}

export function renderState(
  snapshot: ObserveSnapshot,
  texts?: CardTextIndex,
  relics?: Record<string, { title: string; description: string }>,
): string {
  const lines: string[] = [];
  lines.push(`阶段: ${snapshot.phase}${snapshot.interactive === false ? '（不可交互）' : ''}`);

  if (snapshot.player) lines.push(renderPlayer(snapshot, relics));

  if (snapshot.combat) {
    const c = snapshot.combat;
    const piles = c.piles ?? {};
    const powers = (c.powers ?? []).map((p) => `${p.id} ${p.amount}`).join('、') || '无';
    lines.push(
      `战斗: 回合 ${c.turn ?? '?'} | 能量 ${c.energy ?? '?'}/${c.maxEnergy ?? '?'} | ` +
        `牌堆 抽${piles.draw ?? '?'} 弃${piles.discard ?? '?'} 消耗${piles.exhaust ?? '?'} | 我方状态 ${powers}`,
    );
  }

  if (snapshot.run) {
    const r = snapshot.run;
    const act = typeof r.actIndex === 'number' ? r.actIndex + 1 : '?';
    lines.push(`对局: 种子 ${r.seed ?? '?'} | 第 ${act} 幕 层 ${r.actFloor ?? '?'} | ${r.netMode ?? '?'}`);
  }

  if (snapshot.phase === 'map_choice' && snapshot.graph) {
    const reachable = (snapshot.graph.nodes ?? []).filter((n) => n.reachable);
    const list = reachable.map((n) => `${n.id} ${n.type}`).join('；') || '无';
    lines.push(`地图: 当前 ${snapshot.graph.current ?? '起点'} | Boss ${snapshot.graph.boss ?? '?'} | 可达 ${list}`);
  }

  if (snapshot.menu) {
    const m = snapshot.menu;
    lines.push(
      `菜单: 层 ${m.layer ?? '?'} | 有存档 ${m.hasSavedRun ? '是' : '否'} | ` +
        `已选角色 ${m.selectedCharacter ?? '无'} | 可开始 ${m.canConfirm ? '是' : '否'} | 进阶 ${m.ascension ?? 0}`,
    );
  }

  lines.push('选项:');
  const mainOptions = (snapshot.options ?? []).filter((o) => o.enabled !== false);
  if (mainOptions.length === 0) lines.push('- （无可用选项）');
  for (const option of mainOptions) lines.push(renderOption(option, texts));

  const disabled = (snapshot.options ?? []).filter((o) => o.enabled === false);
  if (disabled.length > 0) {
    lines.push('不可用选项（不要选择）:');
    for (const option of disabled) lines.push(renderOption(option, texts));
  }

  if (snapshot.also && snapshot.also.length > 0) {
    lines.push('其他选项:');
    for (const option of snapshot.also) lines.push(renderOption(option, texts));
  }

  if (snapshot.targets && snapshot.targets.length > 0) {
    lines.push('目标:');
    for (const option of snapshot.targets) lines.push(renderTarget(option));
  }

  if (snapshot.end?.hasRunEnded) {
    lines.push(`局终: ${snapshot.end.win ? '胜利' : '失败'}`);
  }

  return lines.join('\n');
}

function renderPlayer(
  snapshot: ObserveSnapshot,
  relics?: Record<string, { title: string; description: string }>,
): string {
  const p = snapshot.player!;
  const relicList =
    (p.relics ?? [])
      .map((r) => {
        const name = r.stack && r.stack > 1 ? `${r.id}×${r.stack}` : r.id;
        const text = relics?.[r.id];
        if (!text || !text.title) return name;
        // 描述里的 {Var} 是桥没解析的数值；保留占位符，别当成具体数字。
        const desc = text.description ? `：${text.description.slice(0, 70)}` : '';
        return `${name}（${text.title}${desc}）`;
      })
      .join('、') || '无';
  const potions = (p.potions ?? []).map((x) => `${x.slot}:${x.id}`).join('、') || '无';
  const parts = [
    `玩家: ${p.character ?? '?'} HP ${p.hp ?? '?'}/${p.maxHp ?? '?'} 格挡 ${p.block ?? 0} 金币 ${p.gold ?? 0}`,
    `遗物 ${relicList}`,
    `药水 ${potions}`,
    `牌组 ${p.deckCount ?? '?'} 张`,
  ];

  // 战斗内不需要整副牌组；选卡/商店/事件等需要看构成。
  const needDeck = snapshot.phase !== 'combat' && (p.deck?.length ?? 0) > 0;
  if (needDeck) {
    parts.push(`牌组明细: ${(p.deck ?? []).map((c) => c.id + (c.upgraded ? '+' : '')).join('、')}`);
  }
  return parts.join(' | ');
}

function renderOption(option: ObserveOption, texts?: CardTextIndex): string {
  const state = option.enabled === false ? '（不可用）' : '';
  const data = option.data ? ` ${compactData(option.data)}` : '';
  const text = renderOptionText(option, texts);
  return `- ${option.id} [${option.kind ?? '?'}] ${option.label ?? ''}${state}${data}${text}`;
}

/** 把牌面文本挂到选项后面：手牌用 uid 查实例，其它屏用卡 id 查模板。 */
function renderOptionText(option: ObserveOption, texts?: CardTextIndex): string {
  if (!texts) return '';

  if (option.id.startsWith('play:')) {
    const uid = option.id.slice('play:'.length);
    return renderCardText(texts.byUid[uid]);
  }

  // 手牌选择模式的选项带实例地址，用实例文本（含加成）而不是模板。
  if (option.id.startsWith('select:') && typeof option.data?.uid === 'number') {
    return renderCardText(texts.byUid[String(option.data.uid)]);
  }

  const id = pickCardId(option);
  if (!id) return '';
  const upgraded = option.label?.endsWith('+') || (option.data && option.data.upgraded === true);
  return renderCardText(texts.byId[`${id}${upgraded ? '+' : ''}`]);
}

/** 从选项里提取卡牌模型 id（手牌以外的屏）。 */
export function pickCardId(option: ObserveOption): string | null {
  const data = option.data ?? {};
  const raw = [data.id, data.item, data.card].find((x) => typeof x === 'string' && /^[A-Z][A-Z0-9_]*$/.test(x));
  if (typeof raw === 'string') return raw;
  if (typeof option.label === 'string') {
    const m = option.label.match(/^([A-Z][A-Z0-9_]*)\+?$/);
    if (m) return m[1];
  }
  return null;
}

function renderCardText(t: CardTextInfo | undefined): string {
  if (!t) return '';
  const title = t.title && t.title !== t.id ? t.title : '';
  const desc = t.description ?? '';
  if (!title && !desc) return '';
  return ` ｜ ${title ? `${title}：` : ''}${desc.replace(/\n/g, ' ')}`;
}

function renderTarget(option: ObserveOption): string {
  const data = option.data ?? {};
  const pick = (key: string): string => {
    const value = data[key];
    return value === null || value === undefined ? '?' : String(value);
  };
  const powers = Array.isArray(data.powers)
    ? (data.powers as { id?: string; amount?: number }[]).map((p) => `${p.id ?? '?'} ${p.amount ?? '?'}`).join('、')
    : '';
  const intentRaw = typeof data.intent === 'string' ? data.intent : '';
  const isAttack = intentRaw === 'attack' || intentRaw === 'multi-attack';
  const intent = intentRaw
    ? isAttack
      ? `intent=${intentRaw} ${pick('intentValue')}×${pick('intentHits')}（合计 ${pick('intentTotal')}）`
      : `intent=${intentRaw}`
    : '';
  return (
    `- ${option.id} ${option.label ?? ''} | hp=${pick('hp')}/${pick('maxHp')} block=${pick('block')}` +
    `${intent ? ` | ${intent}` : ''}${powers ? ` | powers=${powers}` : ''}`
  );
}

function compactData(data: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(data)) {
    if (value === null || value === undefined) continue;
    if (Array.isArray(value)) {
      const inner = value
        .map((item) => (typeof item === 'object' && item !== null ? compactData(item as Record<string, unknown>) : String(item)))
        .join('、');
      if (inner) parts.push(`${key}=[${inner}]`);
      continue;
    }
    if (typeof value === 'object') {
      const inner = compactData(value as Record<string, unknown>);
      if (inner) parts.push(`${key}={${inner}}`);
      continue;
    }
    parts.push(`${key}=${String(value)}`);
  }
  return parts.join(' ');
}
