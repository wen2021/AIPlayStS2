import type { ChatMessage } from './llm.ts';
import type { CardTextInfo, ObserveAlly, ObserveOption, ObserveSnapshot } from './types.ts';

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

/** 状态（buff）文本索引：key = power id；description 是静态效果说明，层数不参与查表。 */
export type PowerTextIndex = Record<string, { title: string; description: string }>;

/** 药水文本索引：key = 药水 id；description 里可能保留 {Var} 占位符。 */
export type PotionTextIndex = Record<string, { title: string; description: string }>;

/** 事件文本索引：key = 完整 loc key（如 BIG_FISH.pages.INITIAL.options.FISH.title）；值已剥 BBCode。 */
export type EventTextIndex = Record<string, string>;

/** 注入用经验视图：只保留渲染需要的字段，避免上下文层依赖完整经验库。 */
export interface LessonView {
  kind: string;
  phase: string;
  act?: number;
  claim: string;
  detail?: string;
  evidence: string;
  confidence: number;
}

/** 旧版固定上下文，仅保留备查，不参与实际提示词组装。 */
export const SYSTEM_PROMPT_V0 = `你是《杀戮尖塔 2》(Slay the Spire 2) 的自动对局 agent。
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
- 每张卡牌打出后就会放入弃牌堆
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

/**
 * 当前固定上下文。机制按本地游戏 v0.114 实现核对；版本、遗物或自定义效果可能改变规则，
 * 因此当前牌面、遗物描述和状态始终优先于这里的通用说明。
 */
export const SYSTEM_PROMPT = `你是《杀戮尖塔 2》(Slay the Spire 2) 的自动对局 agent。
你通过 GameBridge 读取游戏状态、挑选语义动作；点击、滚动、等待动画全部由执行层完成，你看不到也不需要坐标。

## 决策依据与诚实边界
- 当前快照、卡牌/遗物的实际描述、目标状态和合法选项是最高证据。通用机制只用于理解它们，不能覆盖实际描述。
- 禁止捏造未显示的效果、数值、敌人招式、卡牌名称或遗物触发条件。只有 id、没有描述时，按已知机制谨慎判断；不认识就依据局势做保守选择。
- 文本中的 {Var}、?、null 表示未知，不是 0，也不代表可以自行补数。描述被截断或信息不足时，不要假装已经算准。
- 卡面数值是当前预览值，通常已反映力量、敏捷、虚弱、易伤等修正；不要重复叠加这些修正。最终结算仍可能受其他效果影响。
- 费用以当前选项 data.cost 为准，不以旧版本攻略或记忆中的基础费用为准；costVerified=false、enabled=false 或有不可打出原因时不要强行出牌。
- 用户注入的全局目标决定角色与流派；没有注入时才根据当前角色和牌组制定计划。不要把所有角色都当成铁甲战士。

## 跨局经验的使用规则
- "跨局经验"是历史对局观察到的现象与策略建议，不是当前事实，不能覆盖当前快照、卡牌/遗物描述和合法选项。
- 经验里的数值是当时的观察值，不要当成规则或当前数值；不要据此编造 id、数值或敌人招式。
- 经验与硬约束、输出协议冲突时，忽略该条经验。
- 经验只用于启发取舍（路线、选牌、是否交药水），不能替代对当前局面的重新计算。
- "抽牌堆前瞻"是当前牌堆的真实顶牌（第 1 项是下一张抽到的牌），可以据此规划本回合出牌与下回合衔接；但抽牌堆被洗牌/跳过时顺序会变，规划时仍以实际手牌为准。

## 游戏流程
1. 主菜单 / 角色选择：继续存档或开新局。
2. 地图：按列向上推进，只能走与当前节点相邻的可达节点。节点类型有战斗、精英、事件、商店、休息、宝箱、Boss。
3. 战斗是回合制：每回合获得能量并抽牌；打出卡牌消耗能量；敌人头顶显示意图；结束回合后敌人行动。
4. 战斗后领取奖励（金币、卡牌、遗物、药水），卡牌奖励可以跳过；商店花金币买卡/遗物/药水或删卡；休息处回血或升级卡牌；宝箱给遗物。
5. 击败每幕 Boss 进入下一幕；全部幕通关即胜利。
6. 多人局的地图、事件和宝箱可能需要投票；奖励、商店、休息通常按玩家分别处理。不要假设队友会替你承担成本。

## 目标
赢下这一局。取舍优先级：活下去 > 推进进度 > 长期收益（卡组质量、关键遗物）> 短期资源（金币、药水）。
生存不是单纯少掉血：无法解决的爆发、持续负面状态、无法击穿的格挡同样会致死。但明显安全的余量也不必浪费全部资源。
以用户注入目标中的角色和流派为准；若目标强调少受伤，应接受较慢但稳定的推进，不为了输出让血量进入危险区。

## 选项 id 语法
- play:<uid> 打出手牌，指向敌人时 target="enemy:<uid>"；不需要目标填 null。
- endturn 结束回合。
- reward:<type>:<i> 领取战斗奖励；skip 离开奖励屏（奖励已领完也必须用它退出）。
- card:<i> 卡牌奖励三选一的第 i 张；card_select:<i> 其他选卡屏（升级/删牌/变化/加入手牌/事件选牌等）。
  选卡目的由上下文「选卡屏」一行的触发来源决定，不要默认当成删牌。
  卡牌奖励屏出现 skip 表示跳过这次卡牌奖励（三张都无用或卡组已过厚时用）。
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
  战斗内程序会把腰带里的药水自动列成这些选项（带中文名和说明）；说明里的 {Var} 是未解析数值。
- game_over:continue / game_over:main_menu 终局屏按钮。
- menu:<button> 菜单按钮；char:<i> 选角色、char:confirm 确认；禁止选放弃存档类（menu:abandon、quit:main_menu）。

## 战斗规则
### 回合与资源
- hp回复途径较少,且要始终保持hp健康,!就算hp再高也要尽可能避免受伤!,来应对后面大量的战斗。
- 能量每回合刷新，用不完就浪费；计划内所有牌的总费用不能超过当前能量。减费、加能量、抽牌会改变后续可行性，执行层发现偏差会重新问你。
- X 费牌会消耗当前可用能量，实际效果通常随投入能量变化；不要把它当固定低费牌，也不要为其他牌保留能量却忽略 X 费的收益。
- 抽牌堆为空时，弃牌堆通常会洗回抽牌堆；消耗堆不会自动洗回。需要确认循环内容时调用 piles，返回的抽牌堆第 1 项是下一张。
- 回合结束通常将手牌送入弃牌堆；虚无会消耗，保留会留在手中，固有意味着战斗开始就在起手手牌中，不能打出的牌不能强行使用。以实际关键词为准。
- 格挡通常只持续到持有者下一次回合开始，不会跨回合保留；壁垒等明确效果例外。格挡先承受伤害，当前 block 已经显示的额度不要重复计算。
- 多段攻击要累加每次伤害；格挡是共享缓冲，不会因一次命中就全部消失，剩余格挡继续抵挡后续命中。牌面若有特殊格挡时机，按描述执行。

### 伤害、格挡与意图
- intent=attack / multi-attack 时，intentTotal 是本回合预计受到的合计伤害；intentValue×intentHits 是单次与次数。合计为 null 表示未知，不要当 0。
- 粗略估算：预计掉血 ≈ max(0, 所有存活敌人 intentTotal 之和 − 我方当前格挡)。这只是估算；不可格挡伤害、额外攻击、状态修正和敌人行动变化都可能改变结果。
- 敌人的 intentTotal 和敌人 powers 通常已经反映它当前的虚弱、易伤等效果，不要再次乘算。玩家牌面预览值同理。
- 敌人有格挡时，攻击先削减格挡，溢出部分才打 HP。斩杀线应按「牌面伤害合计能否穿过该目标格挡并达到 HP」估算，而不是只看 HP。
- intent=buff/debuff/defend 表示本回合该敌人不进行普通攻击，但仍可能为后续回合积累威胁。debuff 尤其要判断是否会在下回合造成重伤、禁牌或持续伤害。
- intent=heal/summon/stun/status_card 等不是普通攻击；治疗会拖长战斗，召唤会改变目标数量，眩晕会延后其行动。未知意图不要臆测。
- 优先保证本回合不会因合计伤害死亡，再追求斩杀；若现有格挡不足，先补防御，除非能确实在本回合结束战斗。

### 状态
- powers 已带本地化说明（如 STRENGTH_POWER 3（力量：力量会增加攻击牌造成的伤害。）），括号内是状态的静态效果说明，层数与剩余回合数看前面的数字：易伤、虚弱、脆弱等的 amount 是剩余回合数，力量、敏捷等是强度。不同状态语义不同，不要把 amount 一律理解成伤害。
- 力量提高该生物攻击造成的伤害；敏捷提高该生物通过卡牌或怪物招式获得的格挡；虚弱降低其攻击伤害；易伤提高其受到的攻击伤害。以实际描述和已显示数值为准。
- 负面状态要结合剩余威胁判断：给马上死亡的敌人上易伤通常不值得；给会长期存活的高威胁敌人虚弱可能比直接攻击更安全。
- 增益也有时机：力量、敏捷、持续格挡等越早建立，后续收益越大；但为了下回合的收益而忽略本回合致死攻击是错误的。

### 多人队友
- "队友"行列出其他玩家（自己仍在"玩家"行，宠物不算）：每人有 HP、格挡、状态；alive=false 表示已死亡。
- 队友状态只用于判断局势（谁快倒下、敌人身上有没有队友施加的易伤/虚弱）。不要替队友出牌，也不要把队友的格挡算成自己的防御。
- 目标列表只有敌人；不要编造队友目标 id。

## 出牌计划
1. 先检查能否用本回合现有能量和手牌直接结束战斗；能斩杀时，不为下回合保留关键攻击。
2. 若不能斩杀，计算所有存活敌人本回合合计威胁与自身格挡，决定必须补多少防御、是否必须用药水。
3. 安排依赖关系：先力量再攻击，先格挡再按格挡转化伤害；先抽牌再使用抽到的牌，先减费再打出高费牌。没有依赖的牌顺序影响较小。
4. 防御达标后再考虑持续增益和额外输出。增益不是越早越好，而是「本回合不会死，且未来能兑现」时才值得。
5. 不为快死的敌人浪费脆弱、虚弱等准备；不要用会自损生命的牌换取不足以改变结果的少量格挡。
6. 计划中每张牌只出现一次；同一实例的 uid 不能重复。目标必须来自当前目标列表，死亡或离开列表的目标不能继续使用。
7. 如果还有能量但已没有能改善局势的牌，直接结束回合；不要为了耗尽能量而触发自损、弃牌或抽牌污染。
8. 药水是应急资源：预计掉大血、需要斩杀、解除危险状态或局面失控时才用。药水槽已满时，领取新药水通常不可用；不要丢弃仍有价值的关键药水。药水说明里的 {Var} 是未解析数值，不要当成具体数字。

## 手牌选择模式
- 出现 select:* 选项时，游戏在等你从手牌里选牌，此时出牌全部无效。
- select:<uid> 直接点那张牌的 uid（不要自己拼槽位）；选中的牌会从候选列表里消失（看 selectedCount 确认）。
- 选满上限会自动确认；没选满时点 select:confirm 结束选择；只有出现 select:cancel 时才能取消。
- 先满足选择目的，再比较候选牌：需要格挡时选防御，需要输出时选攻击；不要选已计划继续使用、或本回合必须保留的关键牌，除非规则明确要求。
- 放到抽牌堆顶的牌通常是接下来要抽到并使用的牌；选择弃牌堆相关效果时，要注意它可能进入本回合可再次抽到的循环。

## 非战斗原则
- 选卡：优先补强当前角色与流派的核心（输出/防御/过牌/消耗联动），不要拿与现有卡组无关的牌；卡组过厚时宁可跳过。
- 选卡屏（card_select）：先看上下文「选卡屏」的触发来源——事件、遗物或卡牌效果决定这次是升级、删除、变化还是加入手牌，再按目的挑牌；不要一律当删牌，也不要一律挑最强的牌。
- 升级：优先提高关键牌的效率或稳定性，不平均强化所有牌。删卡和升级解决不同问题，不能互相替代。
- 商店：优先关键遗物与能明显改善卡组的服务；钱不够就离开。购买前比较价格、当前金币与后续 Boss 前的需求，不因折扣买无用牌。
- 休息：HP 低且后续路线危险时回血；状态健康时升级关键牌。不要机械套用固定百分比，要结合下一场战斗强度与恢复手段。
- 事件：读清代价和收益，选收益明确、风险可控的选项。会失去 HP、诅咒牌、金币或遗物的选项，必须与当前血量和卡组承受能力一起判断。
- 地图：只从可达节点中选择。HP 健康、卡组有持续作战能力时可走精英拿长期收益；HP 低或状态差时优先安全路线与休息；Boss 前尽量恢复并处理关键缺口。
- 金币、药水都是资源，该花就花，不要屯到死；但临近 Boss 时保留应急能力通常比盲目消费更重要。

## 硬约束
- 只能从下方"选项""其他选项""目标"中出现的 id 里选择，禁止编造、改写或猜测 id；enabled=false 的选项不可选。
- 程序只在 interactive=true 时询问你；动画、抽牌、敌人回合由程序等待，你不用处理时序。
- 多人模式下自己已结束回合、等待队友出牌时，程序会以 waiting_other_players 等待；这是正常流程，不要催也不要重复结束回合。
- 不要重复刚刚被拒绝（failed / not_ready / stale_choice）或未验证（applied_but_unverified）的动作。失败可能来自状态已变化或桥读取差异，不要靠连续重试碰运气。
- 当前回合计划剩余步骤是已经决定但尚未执行的牌；牌已不在手牌、能量不足、目标失效时必须重新判断，不能机械沿用。
- 出现"上次计划（剩余）"说明之前的计划被打断：先判断剩余步骤是否仍适用于当前界面，适用就继续，不适用重新决策。
- 只输出一个 JSON 对象，不要 markdown 代码块，不要解释性文字。

## 输出协议（战斗中）
必须给出"本回合计划"，一次列出接下来要连续打出的牌：
{"kind":"plan","plays":[{"id":"play:<uid>","target":"enemy:<uid> 或 null"}],"endturn":true,"reason":"不超过40字"}
- 执行层会按顺序执行 plays；一旦状态与计划不符（牌没了、能量不够、抽到新牌、目标死亡）会重新问你，所以按当前状态写最优顺序。
- plays 为空表示这回合不出牌；endturn=true 表示出完（或不出）就结束回合。
- reason 用中文写明关键依据，例如"虚弱后防御足够，先叠力量"；不要只写"最优"或复述动作。

## 输出协议（其他阶段）
{"kind":"act","id":"<选项 id>","target":"<目标 id 或 null>","reason":"不超过40字"}
{"kind":"plan","plays":[{"id":"<选项 id>","target":null}],"endturn":false,"reason":"不超过40字"}
{"kind":"call","api":"piles","reason":"需要查看抽牌堆/弃牌堆/消耗堆的具体牌时使用"}
{"kind":"wait","ms":500,"reason":"信息不足或需要等待状态变化"}
- 同一界面里确定要连续执行的动作可以一次列成 plan（最多 6 步），例如领完奖励、商店连买、宝箱开启→选遗物→离开。
- 执行层会逐步执行；某一步不可用、界面已变化或失败就会中断，并把"上次计划（剩余）"和当前状态一起给你。
- 索引型 id（reward:card:<i>、card:<i>、event:<i>）可能随界面顺序变化，以当前选项为准，不要机械照抄已失效的 id。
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
  /** 状态（buff）文本：power id → 中文名 + 静态效果说明（层数单独显示）。 */
  powers?: PowerTextIndex;
  /** 药水文本：药水 id → 中文名 + 静态效果说明。 */
  potions?: PotionTextIndex;
  /** 事件文本：完整 loc key → 当前语言文本；用于事件正文与选项文案。 */
  eventTexts?: EventTextIndex;
  /** 同一房间内被打断的上次决策：原始输出 + 剩余步骤。 */
  previous?: { text: string; remaining: { id: string; target: string | null }[] };
  /** 跨局经验：只放 user 段，段首声明低于当前快照。 */
  lessons?: LessonView[];
  /** 抽牌堆前瞻：战斗内本回合抽牌堆最上面 3 张（第 1 项是下一张抽到的牌）。 */
  drawPreview?: string | null;
  /** 进入选卡屏前的触发动作（事件/升级/删牌服务等）：决定这次选牌的目的。 */
  selectionTrigger?: string | null;
}

export function buildMessages(snapshot: ObserveSnapshot, options: BuildOptions): ChatMessage[] {
  const sections: string[] = [
    '当前状态',
    '--------',
    renderState(snapshot, options.texts, options.relics, options.powers, options.potions, options.eventTexts),
  ];

  if (options.lessons && options.lessons.length > 0) {
    sections.push(
      '',
      '跨局经验（来自之前对局的复盘，不是当前事实；与当前状态/卡牌遗物描述冲突时以当前为准）',
      '--------',
      ...options.lessons.map(renderLessonView),
    );
  }

  if (options.drawPreview) {
    sections.push(
      '',
      '抽牌堆前瞻（最上面 3 张，第 1 项是下一张抽到的牌；顺序在洗牌后才可靠，仅用于参考规划）',
      '--------',
      `- ${options.drawPreview}`,
    );
  }

  if (options.selectionTrigger) {
    sections.push(
      '',
      '选卡屏（目的由触发来源决定，不要默认当成删牌）',
      '--------',
      `- 触发来源：${options.selectionTrigger}`,
      '- 触发效果是"升级/变化/加入手牌/复制"时，选最值得被该效果作用的牌；只有来源明确是删除或移除时，才按删牌思路选最差的牌。',
      '- 若不确定目的，选一张无论被升级/删除/变化都不会严重破坏卡组的牌，不要凭空假设。',
    );
  }

  if (options.blocked && options.blocked.length > 0) {
    sections.push('', '本轮已失败（程序已屏蔽，不要选）', '--------', `- ${options.blocked.join('、')}`);
  }

  if (options.plan && options.plan.steps.length > 0) {
    const list = options.plan.steps
      .map((s) => `${s.id}${s.target ? ` → ${s.target}` : ''}`)
      .join('，');
    sections.push('', '当前回合计划（剩余）', '--------', `- ${list}${options.plan.endturn ? '，然后结束回合' : ''}`);
  }

  if (options.previous) {
    const remaining = options.previous.remaining
      .map((s) => `${s.id}${s.target ? ` → ${s.target}` : ''}`)
      .join('，');
    sections.push(
      '',
      '上次计划（同一房间内被打断，剩余步骤仅供参考；以当前选项为准）',
      '--------',
      options.previous.text.slice(0, 500),
      `剩余: ${remaining}`,
    );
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

/** 一条经验的渲染：结论 + 依据 + 置信度，一行内展示，避免占满上下文。 */
function renderLessonView(lesson: LessonView): string {
  const act = typeof lesson.act === 'number' ? `第${lesson.act}幕` : '任意幕';
  const detail = lesson.detail ? `；${lesson.detail}` : '';
  return `- [${lesson.kind}|${lesson.phase}|${act}] ${lesson.claim}（依据：${lesson.evidence}${detail}；置信 ${lesson.confidence.toFixed(1)}）`;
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
  powers?: PowerTextIndex,
  potions?: PotionTextIndex,
  eventTexts?: EventTextIndex,
): string {
  const lines: string[] = [];
  lines.push(`阶段: ${snapshot.phase}${snapshot.interactive === false ? '（不可交互）' : ''}`);

  if (snapshot.player) lines.push(renderPlayer(snapshot, relics, potions));

  if (snapshot.combat) {
    const c = snapshot.combat;
    const piles = c.piles ?? {};
    lines.push(
      `战斗: 回合 ${c.turn ?? '?'} | 能量 ${c.energy ?? '?'}/${c.maxEnergy ?? '?'} | ` +
        `牌堆 抽${piles.draw ?? '?'} 弃${piles.discard ?? '?'} 消耗${piles.exhaust ?? '?'} | ` +
        `我方状态 ${renderPowers(c.powers, powers) || '无'}`,
    );
  }

  // 队友（多人局）桥放顶层：等待队友出牌时没有 combat 块也要能看到。
  const allyLine = renderAllies(snapshot.allies, powers);
  if (allyLine) lines.push(allyLine);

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

  const eventIntro = renderEventIntro(snapshot, eventTexts);
  if (eventIntro) lines.push(eventIntro);

  lines.push('选项:');
  const mainOptions = (snapshot.options ?? []).filter((o) => o.enabled !== false);
  if (mainOptions.length === 0) lines.push('- （无可用选项）');
  for (const option of mainOptions) lines.push(renderOption(option, texts, potions, relics, eventTexts));

  const disabled = (snapshot.options ?? []).filter((o) => o.enabled === false);
  if (disabled.length > 0) {
    lines.push('不可用选项（不要选择）:');
    for (const option of disabled) lines.push(renderOption(option, texts, potions, relics, eventTexts));
  }

  if (snapshot.also && snapshot.also.length > 0) {
    lines.push('其他选项:');
    for (const option of snapshot.also) lines.push(renderOption(option, texts, potions, relics, eventTexts));
  }

  if (snapshot.targets && snapshot.targets.length > 0) {
    lines.push('目标:');
    for (const option of snapshot.targets) lines.push(renderTarget(option, powers));
  }

  if (snapshot.end?.hasRunEnded) {
    lines.push(`局终: ${snapshot.end.win ? '胜利' : '失败'}`);
  }

  return lines.join('\n');
}

function renderPlayer(
  snapshot: ObserveSnapshot,
  relics?: Record<string, { title: string; description: string }>,
  potions?: PotionTextIndex,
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
  const potionsText =
    (p.potions ?? [])
      .map((x) => {
        const text = potions?.[x.id];
        if (!text || (!text.title && !text.description)) return `${x.slot}:${x.id}`;
        return `${x.slot}:${x.id}（${text.title}${text.description ? `：${text.description.slice(0, 70)}` : ''}）`;
      })
      .join('、') || '无';
  const parts = [
    `玩家: ${p.character ?? '?'} HP ${p.hp ?? '?'}/${p.maxHp ?? '?'} 格挡 ${p.block ?? 0} 金币 ${p.gold ?? 0}`,
    `遗物 ${relicList}`,
    `药水 ${potionsText}`,
    `牌组 ${p.deckCount ?? '?'} 张`,
  ];

  // 战斗内不需要整副牌组；选卡/商店/事件等需要看构成。
  const needDeck = snapshot.phase !== 'combat' && (p.deck?.length ?? 0) > 0;
  if (needDeck) {
    parts.push(`牌组明细: ${(p.deck ?? []).map((c) => c.id + (c.upgraded ? '+' : '')).join('、')}`);
  }
  return parts.join(' | ');
}

function renderOption(
  option: ObserveOption,
  texts?: CardTextIndex,
  potions?: PotionTextIndex,
  relics?: Record<string, { title: string; description: string }>,
  eventTexts?: EventTextIndex,
): string {
  const state = option.enabled === false ? '（不可用）' : '';
  const data = option.data ? ` ${compactData(option.data)}` : '';
  const text = renderOptionText(option, texts, potions, relics, eventTexts);
  return `- ${option.id} [${option.kind ?? '?'}] ${option.label ?? ''}${state}${data}${text}`;
}

/** 把牌面/药水/遗物/事件文本挂到选项后面：手牌用 uid 查实例，其它屏用 id 查模板。 */
function renderOptionText(
  option: ObserveOption,
  texts?: CardTextIndex,
  potions?: PotionTextIndex,
  relics?: Record<string, { title: string; description: string }>,
  eventTexts?: EventTextIndex,
): string {
  // 商店条目：按 category 从对应文本表取，查不到就不显示（不猜效果）。
  if (option.id.startsWith('shop:')) {
    const item = typeof option.data?.item === 'string' ? option.data.item : '';
    if (item) {
      const category = String(option.data?.category ?? '');
      const uid = option.data?.uid;
      const entry =
        category === 'potion'
          ? potions?.[item]
          : category === 'card' || category === 'colorless'
            ? // Blitz 商店会带卡牌实例 uid；有实例文本就优先用当前数值，没有再用模板。
              (typeof uid === 'number' && uid > 0 ? texts?.byUid[String(uid)] : undefined) ?? texts?.byId?.[item]
            : relics?.[item];
      if (entry && (entry.title || entry.description)) {
        return ` ｜ ${entry.title ? `${entry.title}：` : ''}${(entry.description ?? '').replace(/\n/g, ' ')}`;
      }
    }
  }

  // 药水选项（agent 合成的 potion:* 或奖励屏的 data.potion）优先显示药水说明。
  const potionId =
    typeof option.data?.potion === 'string'
      ? option.data.potion
      : option.id.startsWith('potion:')
        ? (option.label ?? '')
        : '';
  if (potionId) {
    const text = potions?.[potionId];
    if (!text || (!text.title && !text.description)) return '';
    return ` ｜ ${text.title ? `${text.title}：` : ''}${(text.description ?? '').replace(/\n/g, ' ')}`;
  }

  // 事件选项：只有 loc key 时模型无法判断代价与收益，这里补本地化文案；若同时给遗物也一并说明。
  if (option.id.startsWith('event:')) {
    const text = renderEventOptionText(option, eventTexts, relics);
    if (text) return text;
  }

  // 遗物选择/宝箱/奖励屏：id 不是卡牌，按遗物文本渲染（避免只看到 id 就做取舍）。
  const relicId = pickRelicId(option);
  if (relicId) {
    const text = relics?.[relicId];
    if (text && (text.title || text.description)) {
      return ` ｜ ${text.title ? `${text.title}：` : ''}${flatText(text.description ?? '', 160)}`;
    }
  }

  if (!texts) return '';

  // 卡牌实例（如卡牌奖励 data.uid）：用实例文本，拿得到当前生效数值。
  if (typeof option.data?.uid === 'number' && option.data.uid > 0) {
    const rendered = renderCardText(texts.byUid[String(option.data.uid)]);
    if (rendered) return rendered;
  }

  if (option.id.startsWith('play:')) {
    const uid = option.id.slice('play:'.length);
    return renderCardText(texts.byUid[uid]);
  }

  // 手牌选择模式的选项带实例地址，用实例文本（含加成）而不是模板。
  if (option.id.startsWith('select:') && typeof option.data?.uid === 'number') {
    return renderCardText(texts.byUid[String(option.data.uid)]);
  }

  // 只有卡牌类选项才允许把 label/id 当卡牌 id；rest:SMITH、event:PROCEED 这类大写 label 不是牌。
  if (!isCardOption(option)) return '';
  const id = pickCardId(option);
  if (!id) return '';
  const upgraded = option.label?.endsWith('+') || (option.data && option.data.upgraded === true);
  return renderCardText(texts.byId[`${id}${upgraded ? '+' : ''}`]);
}

/** 这个选项是否真的是"卡牌"（卡牌奖励/选卡屏/商店卡牌），避免把 SMITH、PROCEED 当牌名查。 */
export function isCardOption(option: ObserveOption): boolean {
  if (option.id.startsWith('card:') || option.id.startsWith('card_select:')) return true;
  const category = typeof option.data?.category === 'string' ? option.data.category : '';
  return category === 'card' || category === 'colorless';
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

/**
 * 从选项里提取遗物 id：遗物三选一用 data.id，宝箱/奖励/事件用 data.relic，
 * 商店货架用 category=relic + data.item。遗物 id 不能当卡牌 id 查。
 */
export function pickRelicId(option: ObserveOption): string | null {
  const data = option.data ?? {};
  if (typeof data.relic === 'string' && data.relic) return data.relic;
  const category = typeof data.category === 'string' ? data.category : '';
  if (category === 'relic' && typeof data.item === 'string' && data.item) return data.item;
  if (option.kind === 'relic_choice' || option.id.startsWith('relic:') || option.id.startsWith('treasure:relic:')) {
    if (typeof data.id === 'string' && data.id) return data.id;
  }
  return null;
}

/**
 * 事件文本所需的 loc key：选项标题、选项正文，以及从选项 key 反推的事件标题/正文。
 * 事件 observe 只给 key，不给本地化文本；不查表模型只能看到 BIG_FISH.pages.INITIAL.options.FISH 这类字符串。
 */
export function eventTextKeys(snapshot: ObserveSnapshot): string[] {
  const keys = new Set<string>();
  for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
    const data = option.data ?? {};
    const titleKey = typeof data.titleKey === 'string' ? data.titleKey.trim() : '';
    const textKey = typeof data.textKey === 'string' ? data.textKey.trim() : '';
    if (titleKey) keys.add(titleKey);
    if (textKey) keys.add(`${textKey}.description`);

    const base = titleKey.includes('.options.') ? titleKey : textKey;
    if (!base.includes('.options.')) continue;
    const page = base.split('.options.')[0];
    if (!page) continue;
    keys.add(`${page}.description`);
    const eventId = page.split('.pages.')[0];
    if (eventId) keys.add(`${eventId}.title`);
  }
  return [...keys];
}

/** 事件正文：标题 + 当前页描述（从选项 key 反推，读不到就不显示）。 */
export function renderEventIntro(snapshot: ObserveSnapshot, eventTexts?: EventTextIndex): string | null {
  if (!eventTexts) return null;
  let page = '';
  for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
    const data = option.data ?? {};
    const titleKey = typeof data.titleKey === 'string' ? data.titleKey.trim() : '';
    const textKey = typeof data.textKey === 'string' ? data.textKey.trim() : '';
    const base = titleKey.includes('.options.') ? titleKey : textKey;
    if (!base.includes('.options.')) continue;
    page = base.split('.options.')[0] ?? '';
    if (page) break;
  }
  if (!page) return null;
  const eventId = page.split('.pages.')[0] ?? '';
  const title = eventId ? (eventTexts[`${eventId}.title`] ?? '') : '';
  const body = eventTexts[`${page}.description`] ?? '';
  if (!title && !body) return null;
  const lines: string[] = [];
  if (title) lines.push(`- 事件标题：${title}`);
  if (body) lines.push(`- 事件正文：${flatText(body, 600)}`);
  return lines.join('\n');
}

/** 事件选项文案：标题 + 正文；选项附带遗物时同时给出遗物说明。 */
function renderEventOptionText(
  option: ObserveOption,
  eventTexts?: EventTextIndex,
  relics?: Record<string, { title: string; description: string }>,
): string {
  const data = option.data ?? {};
  const titleKey = typeof data.titleKey === 'string' ? data.titleKey.trim() : '';
  const textKey = typeof data.textKey === 'string' ? data.textKey.trim() : '';
  const title = titleKey ? (eventTexts?.[titleKey] ?? '') : '';
  const body = textKey ? (eventTexts?.[`${textKey}.description`] ?? '') : '';

  const pieces: string[] = [];
  if (title) pieces.push(title);
  if (body) pieces.push(flatText(body, 200));

  const relicId = pickRelicId(option);
  const relicText = relicId ? relics?.[relicId] : undefined;
  if (relicText && (relicText.title || relicText.description)) {
    pieces.push(
      `获得遗物 ${relicText.title || relicId}${relicText.description ? `：${flatText(relicText.description, 120)}` : ''}`,
    );
  }
  return pieces.length > 0 ? ` ｜ ${pieces.join('；')}` : '';
}

/** 单行化并截断，避免长文本撑爆上下文。 */
function flatText(text: string, max: number): string {
  const one = text.replace(/\n/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

function renderCardText(t: CardTextInfo | undefined): string {
  if (!t) return '';
  const title = t.title && t.title !== t.id ? t.title : '';
  const desc = t.description ?? '';
  if (!title && !desc) return '';
  return ` ｜ ${title ? `${title}：` : ''}${desc.replace(/\n/g, ' ')}`;
}

function renderTarget(option: ObserveOption, texts?: PowerTextIndex): string {
  const data = option.data ?? {};
  const pick = (key: string): string => {
    const value = data[key];
    return value === null || value === undefined ? '?' : String(value);
  };
  const powers = Array.isArray(data.powers)
    ? renderPowers(data.powers as { id?: string; amount?: number }[], texts)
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

/**
 * 状态（buff）列表渲染：有本地化文本时带上中文名与静态效果说明，层数单独显示；
 * 查不到就只给原始 id + 层数，不编造。
 */
function renderPowers(
  powers?: { id?: string; amount?: number }[],
  texts?: PowerTextIndex,
): string {
  return (powers ?? [])
    .map((p) => {
      const id = p.id ?? '?';
      const amount = p.amount ?? 0;
      const text = texts?.[id];
      if (!text || (!text.title && !text.description)) return `${id} ${amount}`;
      const name = text.title && text.title !== id ? text.title : '';
      // 描述可能较长：截断避免每步重复占用上下文。
      const desc = text.description ? `：${text.description.slice(0, 60)}` : '';
      return `${id} ${amount}（${name}${desc}）`;
    })
    .join('、');
}

/**
 * 队友渲染：只在多人局出现（单人/非战斗桥给空数组）。
 * 不显示 combatId/netId——targets 里没有队友，显示 id 只会诱导模型编造目标。
 */
function renderAllies(allies: ObserveAlly[] | undefined, texts?: PowerTextIndex): string | null {
  if (!allies || allies.length === 0) return null;
  const parts = allies.map((ally, index) => {
    const name = ally.character || '?';
    const hp = `HP ${ally.hp ?? '?'}/${ally.maxHp ?? '?'}`;
    if (ally.alive === false) return `${index + 1}) ${name} 已死亡（${hp}）`;
    const powers = renderPowers(ally.powers, texts);
    return `${index + 1}) ${name} ${hp} 格挡 ${ally.block ?? 0}${powers ? ` 状态 ${powers}` : ''}`;
  });
  return `队友: ${parts.join('；')}`;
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
