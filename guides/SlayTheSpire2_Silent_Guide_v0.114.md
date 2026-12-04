# 《杀戮尖塔2》静默猎手（Silent）攻略 — 供 AI Agent 解析

## 0. 元信息与主键约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**，本机反编译源码数据 |
| 数据基准 | `D:\makemod\sthes2\docs\full-decomp` 中 v0.114.0 卡牌、能力、遗物源码；卡池费用/类型/稀有度/目标取 `_meta\Silent.txt` |
| 角色 | Silent（静默猎手/沉默者），HP 70，初始金币 99，每回合 3 能量 |
| 卡池 | **91 张**：Basic 4 / Common 20 / Uncommon 38 / Rare 27 / Ancient 2；Attack 27 / Skill 46 / Power 18 |
| 专属遗物 | 8 件，其中 RingOfTheSnake 为起始遗物 |
| 共享战斗事实 | 伤害倍率、格挡清空、幕结构、Boss HP 等与[铁甲篇](file:///d:/Trae%20CN/outputs/temp_20261204_01/SlayTheSpire2_Ironclad_Guide_v0.114.md)一致 |

**解析约定**

1. **英文 ID 是唯一主键**；中文译名仅作辅助，不用于匹配。
2. 数值统一写成 `基础 → 升级后`；`X` 表示 X 费，`X(0)` 表示基础费用为 0 的 X 费牌。
3. `[源码]` = 已直接核对 v0.114.0 源码；`[社区]` = 未逐项核实的社区经验；`[待实机确认]` = 源码无法确定的时序、UI 或实机差异。未逐句标注的构筑、地图、商店建议均为 `[社区/决策先验]`，敌人机制与数值为 `[源码]`。
4. 附录 A 是**卡池元数据全量**，附录 B 是关键卡数值；未在 B 中列出的卡，不要凭一代记忆补数值。
5. 英文 ID 在本文中是数据键，不是文件链接；所有效果判断以对局实际牌面为最高优先级。

---

## 1. 角色基础数据与起始牌 `[源码]`

| 项 | 数值 / 行为 |
|---|---|
| 初始生命 / 金币 / 能量 | 70 / 99 / 3 |
| 初始牌组 | StrikeSilent ×5、DefendSilent ×5、Neutralize ×1、Survivor ×1，共 **12 张** |
| 起始遗物 | RingOfTheSnake：**第一回合额外抽 2 张**；只检查 `TurnNumber == 1`，不是每回合 +2 |
| 初始角色标签 | 多段攻击、弃牌、Poison、Shiv、虚弱、敏捷 |

| 起始牌 | 费用 | 准确效果与升级 |
|---|---:|---|
| `StrikeSilent` | 1 | 6 伤害 → 9；带 Strike 标签 |
| `DefendSilent` | 1 | 5 格挡 → 8；带 Defend 标签 |
| `Neutralize` | 0 | **3 伤害 + 1 虚弱** → **4 伤害 + 2 虚弱** |
| `Survivor` | 1 | **8 格挡，然后弃 1 张手牌** → **11 格挡**；升级不改变弃牌数量 |

**开局结论**

- Neutralize 是 0 费输出兼虚弱，前期质量高于普通 Strike；但它不是一代的“2 费、3 层虚弱”，不要按旧数值估算。
- Survivor 的弃牌是**主动从手牌选择并执行弃牌**，因此能触发 Sly、Tingsha、ToughBandages；不是回合末自动弃牌。
- 前几回合通常先打 Neutralize 减攻，再用 Survivor / Defend 防御；不要为了触发一次 Sly 而在没有防御时弃掉关键格挡牌。

---

## 2. 角色专属机制与共享规则
### 2.1 Poison（中毒）：递减层数的不可格挡伤害 `[源码]`

- PoisonPower 是 Counter 型减益。敌方在**自己一方回合开始**时结算；伤害为 `当前层数`，属性为 `Unblockable | Unpowered`，**无视格挡、不吃力量/虚弱/易伤等攻击修正**。
- 每次造成伤害后层数 −1；若伤害使目标死亡，则停止后续触发。
- 设当前毒层为 `N`，所有存活对手的 Accelerant 总和为 `A`，本次触发次数：

```text
T = min(N, 1 + A)
下一次结算总伤害 = N + (N-1) + ... + (N-T+1)
结算后剩余毒层 = N - T
```

- 例：`N=10, A=0` 时受到 10，剩 9；`A=1` 时受到 `10+9=19`，剩 8；`A≥9` 时受到 `10+9+...+1=55`，毒清空。
- `Accelerant` 本身不造成伤害，只增加 Poison 的触发次数，且最多触发到层数耗尽。
- `Outbreak` 会在施加后**立即调用一次 Poison 结算**，不等敌人回合；其他“立即触发”效果同理。
- 毒是 Silent 的独立斩杀乘区：不要把“毒层 ×1”误算成总伤害，也不要把毒伤当成攻击命中来触发 Envenom、Kunai 或 PersonalHive。
### 2.2 Shiv（小刀）：0 费、消耗的衍生攻击 `[源码]`

- `Shiv`：0 费 Attack / Token，基础 **4 伤害 → 6**，固有 **Exhaust**，默认指定单敌。
- 生成后加入**手牌**，不是抽牌堆；当回合不用，回合末通常进入弃牌堆而非自动消耗，除非被其他效果赋予虚无等关键词。
- `Accuracy`：每张 Shiv 伤害 +4/+6（力量等攻击修正另算）。
- `PhantomBlades`：所有 Shiv 获得 **Retain**；每回合第一张 Shiv 额外造成 8/11 伤害，之后本回合的 Shiv 不再吃该加成。
- `FanOfKnives`：Shiv 的目标类型变为 **AllEnemies**，即小刀成为群体攻击；能力还立即给 4/5 张。
- `HelicalDart`：每打出一张 Shiv，获得 **1 点临时敏捷**，按临时敏捷规则在回合结束返还。
- `KnifeTrap`：自动打出消耗堆中的所有 Shiv；升级后先将它们升级。目标由 KnifeTrap 指定，自动打出的 Shiv 可集中攻击该目标。
### 2.3 Sly（狡猾）：被主动弃掉时免费自动打出 `[源码]`

- 触发条件严格为：牌当前在**手牌**，并通过弃牌流程被弃掉，且具有 Sly。
- 弃牌后先执行弃牌相关钩子；若同一次弃牌还包含抽牌，则先完成抽牌，再依次自动打出 Sly 牌。
- 自动打出**不消耗能量**；X 费牌按自动打出时的当前能量处理。AnyEnemy 目标未指定时**随机选择存活敌人**，不能替它点名。
- **回合末手牌清空不是 `CardCmd.Discard`**：源码直接把牌移入弃牌堆，只调用 AfterFlush。因此不要默认“结束回合弃掉所有 Sly 牌并触发”。
- 被弃的 Sly 牌仍先进入弃牌堆，再自动打出并按牌本身规则结算；若被其他效果阻止打出，则不会产生牌面效果。
- `MasterPlanner` 会在技能牌被打出后赋予该牌本场战斗的 Sly；`HandTrick` 只给一张技能牌**本回合** Sly。
- Agent 注意：`Tactician / Reflex / MementoMori / Abrasive` 的费用很高，价值主要在“被弃掉时自动打出”，不要把它们当作正常出牌的高费牌。
### 2.4 弃牌收益与抽牌时序 `[源码]`

- `Survivor / DaggerThrow / Acrobatics`：先获得格挡或抽牌，再选 1 张弃掉。
- `Prepared`：抽 1 弃 1，升级为抽 2 弃 2。
- `HiddenDaggers`：弃 2，生成 2 张 Shiv；升级生成的 Shiv 为已升级。
- `StormOfSteel`：弃掉**全部手牌**，按弃牌数量生成 Shiv；升级生成 6 伤 Shiv。
- `CalculatedGamble`：弃掉手牌并抽等量牌；升级获得 Retain。它在牌本身已进入打出区后结算，因此“等量”不包含正在打出的这张牌。
- `ShadowStep`：弃掉全部手牌，下回合获得 1 层 DoubleDamage；升级 1 费 → 0 费。
- `ToolsOfTheTrade`：每回合开始多抽 1，然后选 1 张弃掉；该弃牌可触发 Sly 和遗物。
- 通用遗物 `Tingsha`：己方回合内每弃 1 张牌，对随机敌人造成 3 伤害；`ToughBandages`：同样条件获得 3 格挡。多张牌批量弃置时逐张触发。
### 2.5 虚弱、易伤、敏捷与防御 `[源码]`

- 虚弱：攻击者造成的**攻击伤害 ×0.75**；易伤：目标受到的**攻击伤害 ×1.5**。层数是持续时间，不改变倍率；均在敌方回合结束时递减。
- `Tracking`：攻击虚弱目标时伤害 ×1.5（能力数值 50%），与易伤、力量等乘区叠加。
- `PaperKrane`：你施加虚弱后，虚弱攻击倍率从 0.75 进一步降至 **0.60**（源码修正 −0.15）。
- 敏捷：每点使你打出的卡牌格挡按源码加法修正；`Footwork` 是永久敏捷，`Anticipate` 是回合末返还的临时敏捷。
- 格挡通常在自己回合开始清空；Silent 的特色替代方案：
  - `Blur`：保留当回合格挡到下一次清空结算，1 层即可阻止清空，随后递减。
  - `DodgeAndRoll`：格挡在下一次清空后重新获得等量格挡。
  - `Shadowmeld`：本回合所有格挡获取 ×2，回合结束移除。
  - `ShadowStep` 不是防御牌，而是弃手牌后的下回合双倍攻击。
- `Intangible`：把实际生命损失/伤害上限压到 1；`WraithForm` 提供 2/3 层，但每回合开始 −1 敏捷，且减益会累积。

---

## 3. 核心流派与构筑

> Silent 的构筑不是“毒、刀、弃牌三选一”那么简单：**毒是终结与不可格挡伤害，Shiv 是攻击频次，Sly/弃牌是发动机，敏捷/虚弱是生存**。一套牌通常以一条主线为主，再用另一条线补前期。
### 3.1 中毒消耗 / 爆发斩杀

| 定位 | 核心卡与数值 |
|---|---|
| 前期施毒 | `DeadlyPoison` 5→7；`PoisonedStab` 6+3 → 8+4；`Snakebite` 7→10 且 Retain；`BubbleBubble` 已有毒时 9→12 |
| 群体毒 | `Haze` 全体 4 毒 +1 虚弱 → 6 毒 +2 虚弱；`NoxiousFumes` 每回合全体 2→3 毒；`Outbreak` 全体 9→12 并立即结算 |
| 引擎 | `Accelerant` 1→2：每个敌方回合额外触发 1/2 次毒；`Envenom` 每次未格挡攻击命中附加 1→2 毒；`CorrosiveWave` 本回合每抽 1 张牌全体施 2→3 毒 |
| 防御转化 | `Mirage`：获得等同所有存活敌人毒层总和的格挡；升级去掉 Exhaust |
| 终结 | `Outbreak` 立即触发；高层毒配合 `Accelerant` 可在敌人回合前估算斩杀 |

**强势期**：第一幕拿到 2–3 张施毒牌后稳定；第二幕 NoxiousFumes / Accelerant 成型；第三幕 Outbreak 可处理多目标。  
**弱点**：单次施毒需要时间；高血量、多段状态或会清 Debuff 的战斗可能拖慢；没有 Accelerant 时高层毒是逐回合递减，不是一次爆发。  
**过渡**：PoisonedStab + Neutralize/SuckerPunch 同时解决输出与减攻；不要前期只拿 DeadlyPoison 而没有攻击和格挡。
### 3.2 Shiv 小刀 / 攻击频次

| 定位 | 核心卡与数值 |
|---|---|
| 生成 | `BladeDance` 3→4 张，消耗；`CloakAndDagger` 6 格挡 +1→2 张；`LeadingStrike` 3 伤害 +2 张（升级伤害 6）；`UpMySleeve` 3→4 张且每打一次本场费用 −1 |
| 质量 | `Accuracy` 每张 +4→6；`PhantomBlades` 首张 +8→11 且 Shiv Retain；`BladeOfInk` 2→3 张并赋予 Inky（打出时附加 1 虚弱） |
| 群体 | `FanOfKnives` 2 费，立即 4→5 张，之后 Shiv 打全体；`FlickFlack` 7→9 全体且 Sly；`Ricochet` 3 伤 ×4→5 且 Sly |
| 回收/爆发 | `StormOfSteel` 按手牌数生成 Shiv；`KnifeTrap` 自动打出消耗堆全部 Shiv，升级并强化；`SerpentForm` 每打一张牌随机造成 4→6 伤害 |
| 遗物 | `NinjaScroll` 首回合 3 张；`HelicalDart` 每张 Shiv +1 临时敏捷；`Kunai` 每 3 张攻击 +1 敏捷；`Shuriken` 每 3 张攻击 +1 力量 |

**强势期**：第一幕 BladeDance / CloakAndDagger 即可形成频率；第二幕 Accuracy、PhantomBlades 后每张刀质量显著提高。  
**弱点**：Shiv 本身 4 伤，未成长前怕高格挡；大量生成会爆手牌、污染抽牌；随机目标的 Sly Ricochet 不宜用于精确点杀。  
**过渡**：保留 Slice、DaggerThrow、PoisonedStab 等普通攻击，不要把输出全押在尚未生成的 Shiv 上。
### 3.3 弃牌 / Sly 引擎

| 定位 | 核心卡与数值 |
|---|---|
| 弃牌入口 | `Survivor`、`Prepared` 抽 1 弃 1、`Acrobatics` 抽 3→4 弃 1、`DaggerThrow` 9→12 伤害并抽 1 弃 1 |
| 批量弃牌 | `CalculatedGamble` 0 费弃全手抽等量，消耗，升级 Retain；`StormOfSteel` 弃全手换 Shiv；`ShadowStep` 弃全手换下回合双倍伤害 |
| Sly 收益 | `Tactician` 被弃时自动获得 1→2 能量；`Reflex` 被弃时抽 2→3；`MementoMori` 被弃时随机造成 19→23；`Untouchable` 被弃时获得 6→9 格挡；`Abrasive` 被弃时自动打出 +1 敏捷、4→6 荆棘能力 |
| 额外 Sly | `HandTrick` 7→10 格挡，并使一张技能本回合 Sly；`MasterPlanner` 每打出技能赋予其本场 Sly |
| 持续价值 | `ToolsOfTheTrade` 每回合多抽 1 再弃 1；`Tingsha` 每次弃牌随机 3 伤；`ToughBandages` 每次弃牌 3 格挡 |

**强势期**：第一幕有 Survivor + Prepared/Acrobatics 即可启动；第二幕 Tactician/Reflex 与弃牌遗物成型后资源循环最强。  
**弱点**：没有弃牌入口时，高费 Sly 牌卡手；随机自动出牌会破坏点杀与出牌顺序；CalculatedGamble/ShadowStep 可能弃掉关键防御。  
**过渡**：先把 FlickFlack、Ricochet、Untouchable 当作“可正常打出的牌”，不要为了 Sly 强行构筑；等有 2 个以上弃牌入口再拿 Tactician/Reflex。
### 3.4 虚弱控制 / 敏捷格挡

| 定位 | 核心卡与数值 |
|---|---|
| 虚弱 | `Neutralize` 1→2；`SuckerPunch` 8+1 → 10+2；`LegSweep` 11 格挡 +2 → 14+3；`Haze` 群体 1→2；`Malaise` X 费：目标 −X 力量并 +X 虚弱，升级 X+1，消耗 |
| 力量削减 | `PiercingWail` 全体临时 −6→−8 力量，消耗；`Malaise` 的力量削减按层数，不是临时标签 |
| 敏捷 | `Footwork` +2→3；`Anticipate` 本回合 +2→4；`Abrasive` +1；`Kunai` 攻击频次提供 |
| 防御 | `Backflip` 5→8 格挡抽 2；`Dash` 10→13 伤害 +10→13 格挡；`Blur`、`DodgeAndRoll`、`Shadowmeld`、`Afterimage` |
| 输出放大 | `Tracking` 对虚弱目标 +50% 攻击伤害，升级 1 费；`PaperKrane` 提高虚弱减伤 |

**强势期**：第一幕靠 Neutralize/SuckerPunch/LegSweep 显著降低精英战伤害；Footwork 在长战收益高。  
**弱点**：纯控制缺少终结，会被回血、成长或限时 Boss 拖死；敏捷被灵魂汲取等效果削减后需要重新启动。  
**过渡**：这是最适合“无核心时”的保底路线；至少保留 1 个虚弱源和 2 个稳定格挡源，再补毒或 Shiv 输出。
### 3.5 技能/手牌质量与特殊终结（可选支线）

- `Flechettes`：1 费 5→7 伤害，命中次数等于手牌中的技能牌数；适合技能密度高的卡组，先留技能再打出。
- `Finisher`：1 费 6→8 伤害，命中次数等于本回合此前已完成的攻击牌数量；**没有前置攻击时为 0 次**，不要裸打。
- `PreciseCut`：0 费，基础 13，每有 1 张其他手牌 −2 伤害；升级基础 16。手牌越少越强。
- `Murder`：3→2 费，伤害 = **1 + 本场战斗已抽牌总数**（源码统计 CardDrawnEntry，未限定回合），是长期抽牌流的大终结。
- `GrandFinale`：0 费全体 60→75，仅当**抽牌堆为 0** 时可打出；不是弃牌堆为空。
- `Pinpoint`：3 费 15→19，本回合每打出 1 张技能牌费用 −1；入手时也按本回合已打技能数减费。
- `BulletTime`：3→2 费，使当前手牌所有非 X 费牌本回合免费，但本回合不能再进行非回合抽牌；适合一次性打出多核爆发，不应与需要继续抽牌的组合同回合使用。
- `Nightmare`：3→2 费并消耗，选 1 张手牌，下回合开始生成 **3 张复制**；复制不是本场永久牌。优先复制关键技能/Shiv 生成牌，而非普通 Strike。

---

## 4. 选牌优先级、删牌与升级
### 4.1 选牌表（按“无明确体系”的默认优先级）

| 层级 | 卡牌 | 判断理由 |
|---|---|---|
| 看到就拿 / 极高优先 | `Backflip`、`DeadlyPoison`、`PoisonedStab`、`Footwork`、`Adrenaline`、`LegSweep`、`NoxiousFumes`（毒线）、`Accuracy`（刀线）、`CalculatedGamble`（弃牌线） | 分别提供抽牌格挡、前期毒、稳定减伤、能量或体系发动机；但 Adrenaline 只有在需要能量/抽牌时仍属优质稀有 |
| 通常可拿 | `Neutralize`（起始已有）、`SuckerPunch`、`Deflect`、`Survivor`、`Prepared`、`Acrobatics`、`DaggerThrow`、`Snakebite`、`Haze`、`Dash`、`Predator`、`CloakAndDagger`、`LeadingStrike`、`Blur`、`DodgeAndRoll`、`BouncingFlask`、`BubbleBubble`（已有毒）、`Accelerant`（毒线） | 数值或功能直接，能补足前期输出/防御/循环 |
| 视体系拿 | `BladeDance`、`UpMySleeve`、`HiddenDaggers`、`StormOfSteel`、`PhantomBlades`、`FanOfKnives`、`BladeOfInk`、`Envenom`、`CorrosiveWave`、`Mirage`、`Tactician`、`Reflex`、`MementoMori`、`Untouchable`、`HandTrick`、`MasterPlanner`、`ToolsOfTheTrade`、`SerpentForm`、`Tracking`、`ShadowStep`、`Shadowmeld`、`Afterimage`、`Outbreak`、`Malaise`、`PiercingWail`、`Nightmare`、`BulletTime`、`KnifeTrap`、`GrandFinale` | 必须已有对应引擎、弃牌入口、毒层或手牌规划，否则容易卡手 |
| 通常不拿 / 高条件 | `Abrasive`（手动 3 费）、`Reflex`（手动 3 费）、`Tactician`（手动 3 费）、`MementoMori`（手动 3 费且随机）、`Pinpoint`（无技能数量）、`Finisher`（不先打攻击）、`GrandFinale`（无法抽空牌库）、`WellLaidPlans`（牌组过厚）、`Burst`（没有可复制的高价值技能）、`TheHunt`（需要击杀才赚）、`EchoingSlash`（待确认额外段数） | 稳定性或触发条件不足；稀有度高不等于适合当前卡组 |
### 4.2 选牌硬规则

1. **第一幕前 3 次选牌**：至少补 1 个直接伤害源和 1 个格挡/虚弱源；纯能力牌、纯 Shiv 生成牌不宜超过 1 张。
2. 卡组目标 **20–28 张**；超过 28 张后，非核心、非高效牌一律跳过。Silent 很容易因生成 Shiv 和抽牌而“看似牌多”，但 Shiv 不永久加入牌组，不要把衍生牌算进卡组厚度。
3. **同一条主线优先集中**：毒线至少有 2 个施毒源再拿 Accelerant/Envenom；刀线至少有 2 个生成源再拿 Accuracy/FanOfKnives；弃牌线至少有 2 个弃牌入口再拿 Tactician/Reflex。
4. **没有弃牌入口，不主动拿高费 Sly 收益牌**；只有 FlickFlack/Ricochet/Untouchable 这类正常费用也能打的牌可以先拿。
5. **没有毒层基础，不拿 BubbleBubble / Mirage**；BubbleBubble 对无毒目标等于空打。
6. 多目标需求：第一幕 Boss 前至少准备 `DaggerSpray / FlickFlack / Ricochet / Haze / Outbreak / FanOfKnives` 之一；但 Decimillipede、Gardeners 等战斗又要优先单体，不要为了 AoE 牺牲全部点杀。
7. 能力牌数量控制：每回合最多稳定打出 1–2 张能力；3 费 SerpentForm/Abrasive 不要在没有能量支撑时连续拿。
8. 药水保留：毒爆发、能量、格挡药水留给 Boss/精英；不要在普通战斗为省牌而随意交掉。
### 4.3 删牌与升级

- **商店删牌顺序**：StrikeSilent ×5（先删到 2–3 张）→ 多余 DefendSilent → 后期重复的低质量攻击。Neutralize、Survivor 是起始优质功能牌，不删。
- 第一幕若商店同时出现关键遗物与删牌：75 金以上且没有必需能量遗物时，通常先删 Strike；卡组已 <18 张时可优先遗物。
- **默认升级顺序**：
  1. `Survivor`：8 → 11 格挡，前期最稳定；
  2. `Neutralize`：3/1 → 4/2，虚弱多 1 回合；
  3. `Backflip`：5 → 8；`DeadlyPoison`：5 → 7；`PoisonedStab`：6/3 → 8/4；
  4. 体系质变：`Accuracy` +2、`Footwork` +1 敏捷、`Accelerant` +1 触发、`NoxiousFumes` +1 毒、`CalculatedGamble` 获得 Retain、`Mirage` 去除消耗；
  5. 终结牌：`Outbreak` 9→12、`Skewer` 每段 8→11、`GrandFinale` 60→75、`Murder` 3 费→2 费。
- 升级优先级不是固定榜单：即将面对高攻击精英时先升格挡/虚弱；需要抢杀限时 Boss 时先升毒和输出。
### 4.4 多人专属卡（单人不要规划）`[源码]`

Silent 池中以下 **5 张**带 `MultiplayerOnly`：`BladeSymphony`、`Concoct`、`Fade`、`Flanking`、`Sneaky`。单人奖励/对战中不要把它们当作可用组件；若实际出现，以游戏是否允许打出为准。

---

## 5. 遗物搭配
### 5.1 Silent 专属遗物（8 件）`[源码]`

| 遗物 | 稀有度 | 准确效果 | 适配流派 |
|---|---|---|---|
| `RingOfTheSnake` | Starter | 第一回合额外抽 2 | 全流派；更容易首回合找到 Neutralize/防御/核心 |
| `SneckoSkull` | Common | 你给予的 Poison **+1 层**（加法修正） | 所有毒线，包括 Envenom 与 NoxiousFumes |
| `Tingsha` | Uncommon | 己方回合每弃 1 张牌，随机敌人受 3 伤害 | 弃牌/Sly、Shiv 批量弃牌 |
| `TwistedFunnel` | Uncommon | 第一回合开始时，对所有存活敌人施加 **4 毒** | 毒线、速攻、多目标战 |
| `HelicalDart` | Rare | 每打出一张 Shiv，获得 1 点临时敏捷 | Shiv 频次；多刀回合可叠很高格挡 |
| `PaperKrane` | Rare | 你造成的虚弱使攻击伤害倍率再 −0.15（0.75 → 0.60） | 虚弱控制、Tracking、高压 Boss |
| `ToughBandages` | Rare | 己方回合每弃 1 张牌获得 3 格挡 | 弃牌/Sly；与 Tingsha 同时存在时攻防兼备 |
| `NinjaScroll` | Shop | 第一回合将 **3 张 Shiv** 加入手牌 | 刀线、前期补输出；非每回合 |
### 5.2 通用关键遗物（按功能）`[源码/共享事实]`

| 功能 | 优先遗物与要点 |
|---|---|
| 能量 | `Lantern` 首回合 +1；`HappyFlower` 每 3 回合 +1；`IceCream` 可跨回合保留能量；`ChemicalX` 使 X 值 +2，特别强化 Skewer/Malaise |
| 抽牌/资源 | `GremlinHorn` 敌人死亡时 +1 能量并抽 1，多目标战极强；`UnceasingTop` 手牌打空抽 1；`MummifiedHand` 打出能力后随机手牌本回合减费 |
| 攻击频次 | `Kunai` 每回合每 3 张攻击 +1 敏捷；`Shuriken` 每 3 张攻击 +1 力量；`Nunchaku` 每累计 10 张攻击 +1 能量；`OrnamentalFan` 每 3 张攻击 +4 格挡；`PenNib` 第 10 张攻击伤害 ×2 |
| 技能频次 | `LetterOpener` 每回合每 3 张技能对全体 5 伤害；与毒/弃牌技能流相容，但不能替代主输出 |
| 开局格挡 | `Anchor` 开战 10 格挡；`Vambrace` 每场战斗首次由卡牌获得的格挡 ×2；`HornCleat` 第 2 回合 +14；`CaptainsWheel` 第 3 回合 +18 |
| 格挡保留 | `SturdyClamp` 格挡不清空，但保留上限 10；与 Blur/DodgeAndRoll 叠加前先计算实际保留量 |
| 弃牌/消耗 | `JossPaper` 每累计消耗 5 张牌抽 1；Silent 的 Shiv 自带消耗，可稳定计数，但虚无消耗在回合末统一结算 |
| 生存 | `TungstenRod` 生命损失 −1；`MeatOnTheBone` 战斗结束低 HP 回血；`BloodVial` 开局回复；`BronzeScales` 荆棘；`MercuryHourglass` 每回合开始全体 3 伤害 |
| 力量/输出 | `Vajra` 开战 +1 力量；`Girya` 休息站举重成长；`SlingOfCourage` 精英战 +2 力量；`Akabeko` 首回合 +8 Vigor；`PaperPhrog` 使易伤倍率 +0.25 |

**毒/弃牌遗物检索结论**：通用遗物中没有查到其他直接增幅 Poison 的常规遗物；`RoyalPoison` 是 Event 稀有度，效果为第一回合开始自伤 4，不是 Silent 专属稳定毒装。不要把一代的剧毒遗物名称当作 v0.114 必掉装。

---

## 6. 前中后期、地图、休息与商店
### 6.1 第一幕：先活下来，再决定流派

- **第 1–3 场普通战**：优先拿直接输出/格挡。Neutralize 与 Survivor 已提供基础功能，因此第一张奖励可以偏向 PoisonedStab、Backflip、DeadlyPoison、SuckerPunch。
- **精英判断**：Silent 前期有虚弱和 0 费 Neutralize，比铁甲更适合打“靠普攻的精英”；但 HP <50%、没有格挡牌或药水时不要连续挑战。
- **地图**：前期优先普通战与问号，确保 1 个 AoE；若已有 2 个毒源或 Shiv 引擎，可在 HP 健康时打精英找遗物。商店优先删 Strike，其次买能量遗物/关键牌。
- **Boss 前检查**：至少 1 个稳定防御 combo（Survivor/Backflip/LegSweep/Dash 等）、1 个能处理多目标或召唤物的手段、1 瓶应急药水。
- **升级**：默认先 Survivor/Neutralize；若走毒且防御充足，先升级 DeadlyPoison/PoisonedStab。
### 6.2 第二幕：让引擎闭环并删基础牌

- 优先补抽牌与弃牌入口：Acrobatics、Prepared、DaggerThrow、CalculatedGamble、ToolsOfTheTrade；毒线补 Accelerant/NoxiousFumes，刀线补 Accuracy/PhantomBlades。
- 第二幕精英会惩罚错误出牌：Entomancer 怕多段攻击生成 Dazed；InfestedPrism 给技能附加 Tainted；Decimillipede 需要点杀。保留单张大伤害与毒伤，不要只留 AoE。
- 商店开始批量删 Strike，再删多余 Defend；卡组目标逐步压到 22–26 张。
- HP <45% 或面对高爆发精英时优先休息；若关键牌差一次升级且下一场不是危险精英，可升级。
- 状态牌/苦难处理：CalculatedGamble、Survivor、Acrobatics 等可弃掉手牌中的状态，但它们不是“净化”，被弃的 Sly 状态也不会自动打出。
### 6.3 第三幕：把资源转成每回合斩杀/防御

- 删掉不进入主循环的边缘牌，保留 1–2 张应急防御、1 个虚弱源和爆发终结。
- 针对 Boss 准备：Aeonglass 需要少打牌并处理 Wither；Queen 需要先处理聚合体；TestSubject 一阶段不能乱打技能；TheInsatiable 需要竞速。
- 不要把所有药水交给第三幕第一个 Boss（进阶 10 可能连续 Boss）。WraithForm、Shadowmeld、Intangible 与药水应留给 35–45 级单发或处决回合。
- 休息决策：HP 低于下一次 Boss 预计爆发阈值时回血；否则优先升级 Outbreak、Accuracy、Footwork、Accelerant、Mirage 等能改变 Boss 战的牌。

---

## 7. Boss 对策（Silent 视角）

> HP、阶段与通用机制详见铁甲篇第 7 节；以下不再重复长 HP 表，只列该场必须执行的 Silent 动作。数值若需复核，以铁甲篇 `[源码]` 表为准。
### 7.1 Overgrowth

| Boss | Silent 针对要点 |
|---|---|
| `Vantom` | Slippery 使每次受伤最多掉 1 HP，**多段攻击/多张小刀优于单发大伤害**；FlickFlack、Ricochet、Skewer、DaggerSpray 可快速剥层。毒的每次结算也受该机制限制，不要把高层毒当作一次爆发。肢解回合前留格挡；准备回合铺 NoxiousFumes/Footwork 等能力。 |
| `CeremonialBeast` | 二阶段 Ringing 回合只能打 1 张牌：优先 Outbreak、Malaise、LegSweep 或当前最高价值牌，不要规划“先抽牌再打多张”。一阶段可靠毒和虚弱压血，把爆发留在 Plow 触发眩晕后的窗口；Survivor/Backflip 应对踩踏。 |
| `TheKin` | 单体伤害与毒集中神官，信徒只在不浪费输出时用 AoE 清理。Neutralize/SuckerPunch/LegSweep 降低神官与信徒攻击；不要平均给三个敌人挂毒，除非有 Outbreak 全体结算。 |
### 7.2 Underdocks

| Boss | Silent 针对要点 |
|---|---|
| `WaterfallGiant` | 蒸汽层数随时间提高，必须速杀；击杀后仍会爆发，**击杀回合仍要留格挡/Blur/DodgeAndRoll**。毒可在击杀后继续结算，但不要误以为死亡立刻结束战斗。 |
| `SoulFysh` | Beckon 在手牌会造成回合末不可格挡损失，优先用出牌/弃牌流程处理，不要让 CalculatedGamble 在没有后续抽牌时把关键牌一并弃光。FADE 的无形回合铺能力、挂毒或保留手牌；SCREAM 前用虚弱与格挡。 |
| `LagavulinMatriarch` | 沉睡 3 回合是布置 NoxiousFumes、Footwork、InfiniteBlades、Accuracy 的窗口；不要用小攻击直接惊醒。毒的持续伤害也可能提前触发苏醒，应把它视作唤醒风险。灵魂汲取会削力量/敏捷，之后优先靠毒、Tracking 和数量，而非继续依赖敏捷格挡。 |
### 7.3 Hive

| Boss | Silent 针对要点 |
|---|---|
| `TheInsatiable` | Sandpit 归零即死，格挡价值很低，全力构筑最快斩杀：Outbreak 立即引爆、Skewer、Murder、PenNib/双伤害窗口。FranticEscape 会增加费用，非必要不打；不要把回合浪费在 Footwork/多段防御上。 |
| `KnowledgeDemon` | 回血 30 会拖慢消耗战，优先选抽牌惩罚而非持续掉血，保证能找到毒爆发/格挡。Malaise/PiercingWail 可削弱 PONDER 后的攻击；若被限制每回合出牌数，改打高单发与 Outbreak，少打低价值小刀。 |
| `KaiserCrab` | 两只都有 BackAttack 与同伴死亡后的 +6 力量、+99 格挡。尽量同回合双杀：先给两只挂毒，再用 Outbreak/AoE 与小刀频率压血；做不到时先杀激光目标，并准备应对另一只的 99 格挡与力量成长。 |
### 7.4 Glory

| Boss | Silent 针对要点 |
|---|---|
| `Queen` | 先杀 TorchHeadAmalgam 才进入真正输出阶段；用单体毒/ KnifeTrap 点杀聚合体，AoE 只作辅助。Bound 会限制每回合打出的 Bound 牌数量，不要依赖“抽很多牌就能全打”；保留 0 费 Neutralize/Deflect 与高价值单牌。99 层虚弱/易伤到来时，用 Blur、Shadowmeld、WraithForm 或药水存活。 |
| `TestSubject` | 一阶段**不要打技能牌**，否则每张开技能都会给它 +力量；改用 PoisonedStab、Skewer、Finisher、Shiv 等攻击，Envenom 可在攻击中施毒。二阶段后再用毒技能/格挡。三阶段 Nemesis 交替无形时，把大伤害和 Outbreak 留在非无形窗口；Wound/Burn 可用弃牌流程处理。 |
| `Aeonglass` | 自带 3 层 Artifact，`Expose` 可一次移除 Artifact、清空目标格挡并施加易伤，是极佳开局。Wither 会占手牌并在回合末掉血，可用 Survivor/Acrobatics/CalculatedGamble 弃掉；少打低价值牌以减少生成。22/26 的消退附带 33 格挡，先用 Expose 或多段伤害处理，再交爆发。 |

---

## 8. 精英对策（Silent 视角）
### 8.1 第一幕

| 精英 | Silent 针对要点 |
|---|---|
| `BygoneEffigy` | Slow 使你每打一张牌后本回合攻击伤害提高 10%，不是“多段攻击次数”叠加；用少量高质量攻击，避免把一回合拆成大量低收益牌。首回合沉睡可铺 Footwork/NoxiousFumes；毒结算不消耗出牌数。 |
| `Byrdonis` | 每回合结束成长力量，必须 3–4 回合速杀；Neutralize、SuckerPunch、LegSweep、Malaise 都能降低俯冲/啄击伤害，Tracking 可把虚弱转为输出。 |
| `PhrogParasite` | 本体感染牌与死亡召唤 4 只 Wriggler：保留 DaggerSpray/FlickFlack/Ricochet/Outbreak 处理二阶段。感染牌可用弃牌入口丢掉；不要把全部单体爆发在本体死亡前交完。 |
### 8.2 Underdocks

| 精英 | Silent 针对要点 |
|---|---|
| `PhantasmalGardeners` | Skittish 使每回合首次被攻击命中获得格挡，高频小刀会被大量浪费；优先毒与大单发，逐个击杀即将强化的个体。虚弱可显著降低四只的总攻击。 |
| `SkulkingColony` | HardenedShell 限制每方回合最多承受 20 点未格挡生命损失，且源码在玩家方与敌方回合开始都会重置计数；不要一回合交完所有爆发。用每回合稳定毒层、攻击和虚弱打 5–6 回合，避免追求单次 60+ 斩杀。 |
| `TerrorEel` | HP 降到 70/75 后触发眩晕与 99 易伤；把 Skewer、Murder、KnifeTrap、ShadowStep 双伤等爆发留在该窗口。未触发前用虚弱/格挡维持，不要提前交出全部药水。 |
### 8.3 Hive

| 精英 | Silent 针对要点 |
|---|---|
| `Decimillipede` ×3 | 节段死亡后若其他节段存活会回血复活，AoE 同时击杀可能制造混乱；集中单体毒与攻击逐个处理。不要把每段小刀平均分散到三个目标。 |
| `Entomancer` | PersonalHive 在它受到攻击命中时往你抽牌堆洗 Dazed，**每次命中都可能触发**；因此多段攻击不如大单发。毒伤与 SerpentForm 等非攻击伤害不触发该能力。速杀并用弃牌处理抽到的 Dazed。 |
| `InfestedPrism` | 所有技能牌会被附加 Tainted，打出后获得 TaintedPower；少用 DeadlyPoison 等技能，改用 PoisonedStab、攻击牌和能力牌。需要格挡时优先高价值 Backflip/Dash，而不是连续打多张低费技能。 |
### 8.4 Glory

| 精英 | Silent 针对要点 |
|---|---|
| `KnightGang` | SpectralKnight 存活时你的牌获得 Ethereal，不能把希望放在“保留一手关键牌”上；优先秒杀 SpectralKnight 与 MagiKnight，再处理 FlailKnight。Innate 牌可在首回合打出，毒与单体集中火力比分散 AoE 更稳。 |
| `MechaKnight` | 300/320 HP 的准 Boss 战；开场用虚弱，喷火后处理 Burn，蓄力回合预留大额格挡。PenNib、ShadowStep、Outbreak 等爆发留给重斩前的输出窗口，不要为清理 Burn 耗尽所有能量。 |
| `SoulNexus` | 灵魂灼烧 29/31、大漩涡 6/7×4、汲取生命附带易伤/虚弱；保持虚弱与敏捷格挡，多段攻击应对大漩涡的连续命中，毒可绕过其回复/格挡节奏。没有特殊机制捷径，重点是血线与药水。 |

---

## 9. Agent 战斗决策规则（if-then）
### 9.1 斩杀与输出

1. **先算毒斩**：读取目标毒层 `N`、己方存活角色 Accelerant 总和 `A`，用 `T=min(N,1+A)` 和等差求和估算下一次毒结算；若 `sum ≥ 目标 HP`，且目标会在毒结算前死亡，则可以把毒视为斩杀。不要把格挡算进毒伤。
2. `Outbreak` 在手且目标已有毒时，把“新毒层 + 立即毒结算”一起算入本回合斩杀；不要只计算 9/12 层施毒。
3. 普通攻击斩杀按 `每段基础伤害 + 力量/敏捷等修正`，再乘易伤 1.5、虚弱 0.75、Tracking 1.5、DoubleDamage 2；多段攻击逐段扣目标格挡。
4. `Finisher` 只有在此前本回合已有攻击牌时才有命中数；`Flechettes` 先数手牌技能；`PreciseCut` 先数其他手牌；`Murder` 数本场已抽牌；`GrandFinale` 检查抽牌堆是否为 0。
5. 对 Slippery 目标，优先多段；对 Skittish，优先大单发/毒；对 HardenedShell，不把超过 20 的单回合爆发当作有效输出；对 Entomancer，避免用多段攻击制造大量 Dazed。
6. TestSubject 一阶段若即将行动，禁止为了施毒/格挡打出多张技能而养大它的力量；优先攻击与能力。
### 9.2  Shiv 与弃牌

7. 若手中 Shiv 数量 ≥3 且有 Accuracy/HelicalDart，先打生成牌再打 Shiv；若只有 1–2 张且本回合需要防御，不要为了“凑频次”打空能量。
8. `FanOfKnives` 已在场时，Shiv 可全体输出；否则自动打出的 Shiv 会随机选敌，不能用于保证斩杀特定目标。
9. `KnifeTrap` 前先数消耗堆 Shiv；若为 0–1 张，通常不如直接打其他攻击。升级后的 KnifeTrap 会升级这些 Shiv。
10. 有 Survivor/Prepared/Acrobatics 时，优先弃掉**本回合无法使用、且不是关键防御**的牌；若弃牌候选中有 Sly，先确认其自动打出的随机目标不会浪费斩杀。
11. 若 `Tactician` 被弃可获得能量，应在弃牌链之前保留其他可出牌，以便使用自动获得的能量；但自动打出的 Tactician 本身不消耗能量。
12. 若 `CalculatedGamble` 会弃掉手中全部关键格挡且无法抽回，HP 危险时禁止使用；`ShadowStep` 同理，除非本回合可靠其他方式防御或下回合双倍伤害能直接结束战斗。
13. **不要把回合末弃牌当作 Sly 触发**。需要触发时，必须使用 Survivor、Prepared、Acrobatics、DaggerThrow、HiddenDaggers、StormOfSteel、CalculatedGamble、ShadowStep、ToolsOfTheTrade 等主动弃牌效果。
14. 手牌中有 Wither、Wound、Burn、Dazed 等负面牌时，若需要控制牌数或避免回合末伤害，优先用可选择的弃牌效果处理；但先确认弃掉后仍有足够手牌应对敌人。
### 9.3 防御与 Boss 时序

15. 先计算 `Σ(存活敌人当前意图伤害 × 段数 × 0.75[若其虚弱])`，再减去当前格挡与本回合可获得的格挡；预计失血 > 可接受阈值时，先补防御。
16. 高单发回合优先 LegSweep、Malaise、Shadowmeld、Blur、WraithForm；多段攻击回合优先敏捷、Afterimage、OrnamentalFan 与总计格挡，而不是只看单张格挡数值。
17. `Blur` 适合把本回合多余格挡留给下回合；`DodgeAndRoll` 适合下回合首次清空后重建格挡；两者都不是“本回合免伤”的替代，仍需先获得格挡。
18. 对 TheInsatiable：若剩余回合可能触发 Sandpit 即死，放弃防御规划，全部资源用于斩杀；对 WaterfallGiant：击杀后仍预留爆发后的格挡。
19. 对 Queen 的 99 易伤/虚弱回合、TestSubject 三阶段猛扑、MechaKnight 重斩，提前留 Intangible/大额格挡，不要把药水全用于输出。
20. `BulletTime` 后不能靠常规抽牌继续找牌；先确认手中已有完整爆发链，再打出。`Nightmare` 要在仍有所需牌的回合使用，下回合才生成复制。
### 9.4 非战斗决策

21. 卡组 >28 张时只拿核心；毒/刀/弃牌三条线都想要时，选择一条主线，另一条只拿高质量过渡牌。
22. 商店：先删 Strike，再删多余 Defend；关键能量遗物 > 边缘卡牌。HP 危险且下一场为 Boss/精英时，休息优先于升级。
23. 地图：HP 健康且有虚弱/爆发时可打精英；HP <40–50%、无药水且精英为多段高攻击时，走普通战/休息。不要用固定百分比替代下一场意图与地图距离判断。
24. 药水：毒药水用于补齐斩杀，能量药水用于爆发回合，格挡药水用于秒杀级意图；进阶 10 第三幕双 Boss 时保留至少一瓶给第二个 Boss。

---

## 10. 附录 A：91 张完整卡池元数据 `[源码]`

格式：`英文ID | 费用 | 类型 | 稀有度 | 目标 | 关键词`  
类型 A=Attack，S=Skill，P=Power；关键词按元数据原样保留，`Innate+Exhaust` 等顺序不代表机制差异。
### Basic（4）

```text
DefendSilent | 1 | S | Basic | Self |
Neutralize | 0 | A | Basic | AnyEnemy |
StrikeSilent | 1 | A | Basic | AnyEnemy |
Survivor | 1 | S | Basic | Self |
```
### Common（20）

```text
Anticipate | 0 | S | Common | Self |
Backflip | 1 | S | Common | Self |
BladeDance | 1 | S | Common | Self | Exhaust
CloakAndDagger | 1 | S | Common | Self |
DaggerSpray | 1 | A | Common | AllEnemies |
DaggerThrow | 1 | A | Common | AnyEnemy |
DeadlyPoison | 1 | S | Common | AnyEnemy |
Deflect | 0 | S | Common | Self |
DodgeAndRoll | 1 | S | Common | Self |
FlickFlack | 1 | A | Common | AllEnemies | Sly
LeadingStrike | 1 | A | Common | AnyEnemy |
PiercingWail | 1 | S | Common | AllEnemies | Exhaust
PoisonedStab | 1 | A | Common | AnyEnemy |
Predator | 2 | A | Common | AnyEnemy |
Prepared | 0 | S | Common | Self |
Ricochet | 2 | A | Common | RandomEnemy | Sly
Slice | 0 | A | Common | AnyEnemy |
Snakebite | 2 | S | Common | AnyEnemy | Retain
SuckerPunch | 1 | A | Common | AnyEnemy |
Untouchable | 2 | S | Common | Self | Sly
```
### Uncommon（38）

```text
Accelerant | 1 | P | Uncommon | Self |
Accuracy | 1 | P | Uncommon | Self |
Acrobatics | 1 | S | Uncommon | Self |
Backstab | 0 | A | Uncommon | AnyEnemy | Exhaust+Innate
BladeSymphony | 2 | S | Uncommon | AllAllies |
Blur | 1 | S | Uncommon | Self |
BouncingFlask | 2 | S | Uncommon | RandomEnemy |
BubbleBubble | 1 | S | Uncommon | AnyEnemy |
CalculatedGamble | 0 | S | Uncommon | Self | Exhaust
Concoct | 0 | S | Uncommon | AnyAlly |
Dash | 2 | A | Uncommon | AnyEnemy |
EchoingSlash | 1 | A | Uncommon | AllEnemies |
EscapePlan | 0 | S | Uncommon | Self |
Expertise | 1 | S | Uncommon | Self |
Expose | 0 | S | Uncommon | AnyEnemy | Exhaust
Fade | 0 | S | Uncommon | AnyAlly | Retain
Finisher | 1 | A | Uncommon | AnyEnemy |
Flechettes | 1 | A | Uncommon | AnyEnemy |
Footwork | 1 | P | Uncommon | Self |
HandTrick | 1 | S | Uncommon | Self |
Haze | 2 | S | Uncommon | AllEnemies |
HiddenDaggers | 0 | S | Uncommon | Self |
InfiniteBlades | 1 | P | Uncommon | Self |
LegSweep | 2 | S | Uncommon | AnyEnemy |
MementoMori | 3 | A | Uncommon | RandomEnemy | Sly
Mirage | 1 | S | Uncommon | Self | Exhaust
NoxiousFumes | 1 | P | Uncommon | Self |
PhantomBlades | 1 | P | Uncommon | Self |
Pinpoint | 3 | A | Uncommon | AnyEnemy |
Pounce | 2 | A | Uncommon | AnyEnemy |
PreciseCut | 0 | A | Uncommon | AnyEnemy |
Reflex | 3 | S | Uncommon | Self | Sly
Sidestep | 0 | S | Uncommon | Self |
Skewer | 0 | A | Uncommon | AnyEnemy |
Speedster | 2 | P | Uncommon | Self |
Strangle | 1 | A | Uncommon | AnyEnemy |
Tactician | 3 | S | Uncommon | Self | Sly
UpMySleeve | 2 | S | Uncommon | Self |
```
### Rare（27）

```text
Abrasive | 3 | P | Rare | Self | Sly
Adrenaline | 0 | S | Rare | Self | Exhaust
Afterimage | 1 | P | Rare | Self |
Assassinate | 0 | A | Rare | AnyEnemy | Innate+Exhaust
BladeOfInk | 1 | S | Rare | Self |
BulletTime | 3 | S | Rare | Self |
Burst | 1 | S | Rare | Self |
CorrosiveWave | 1 | S | Rare | Self |
Envenom | 2 | P | Rare | Self |
FanOfKnives | 2 | P | Rare | Self |
Flanking | 2 | S | Rare | AnyEnemy |
GrandFinale | 0 | A | Rare | AllEnemies |
KnifeTrap | 2 | S | Rare | AnyEnemy |
Malaise | 0 | S | Rare | AnyEnemy | Exhaust
MasterPlanner | 2 | P | Rare | Self |
Murder | 3 | A | Rare | AnyEnemy |
Nightmare | 3 | S | Rare | Self | Exhaust
Outbreak | 3 | S | Rare | AllEnemies |
SerpentForm | 3 | P | Rare | Self |
ShadowStep | 1 | S | Rare | Self |
Shadowmeld | 1 | S | Rare | Self |
Sneaky | 2 | P | Rare | Self | Sly
StormOfSteel | 1 | S | Rare | Self |
TheHunt | 1 | A | Rare | AnyEnemy | Exhaust
ToolsOfTheTrade | 1 | P | Rare | Self |
Tracking | 2 | P | Rare | Self |
WellLaidPlans | 2 | P | Rare | Self |
```
### Ancient（2，远古者相关）

```text
Suppress | 0 | A | Ancient | AnyEnemy | Innate
WraithForm | 3 | P | Ancient | Self |
```

---

## 11. 附录 B：关键卡准确数值 `[源码]`

格式：`ID | 费用 | 效果 | 升级后`。
### 11.1 前期攻击、防御与弃牌

- `StrikeSilent` | 1 | 6 伤害 | 9。
- `DefendSilent` | 1 | 5 格挡 | 8。
- `Neutralize` | 0 | 3 伤害 + 1 虚弱 | 4 伤害 + 2 虚弱。
- `Survivor` | 1 | 8 格挡，弃 1 | 11 格挡。
- `Slice` | 0 | 6 伤害 | 9。
- `Deflect` | 0 | 4 格挡 | 7。
- `Anticipate` | 0 | 本回合 +2 临时敏捷 | +4。
- `Prepared` | 0 | 抽 1、弃 1 | 抽 2、弃 2。
- `Backflip` | 1 | 5 格挡、抽 2 | 8 格挡。
- `DaggerThrow` | 1 | 9 伤害、抽 1、弃 1 | 12 伤害。
- `PoisonedStab` | 1 | 6 伤害 +3 毒 | 8 伤害 +4 毒。
- `SuckerPunch` | 1 | 8 伤害 +1 虚弱 | 10 伤害 +2 虚弱。
- `LeadingStrike` | 1 | 3 伤害，生成 2 张 Shiv | 6 伤害。
- `CloakAndDagger` | 1 | 6 格挡，生成 1 张 Shiv | 生成 2 张。
- `DaggerSpray` | 1 | 全体 4 伤害 ×2 | 6 伤害 ×2。
- `FlickFlack` | 1 | 全体 7 伤害，Sly | 9 伤害。
- `Ricochet` | 2 | 随机敌人 3 伤害 ×4，Sly | 3 伤害 ×5。
- `Predator` | 2 | 15 伤害，下回合多抽 2 | 20 伤害。
- `Dash` | 2 | 10 伤害 +10 格挡 | 13/13。
- `LegSweep` | 2 | 11 格挡 +2 虚弱 | 14 格挡 +3 虚弱。
- `DodgeAndRoll` | 1 | 4 格挡；格挡清空后重新获得等量格挡 | 6 格挡。
- `Blur` | 1 | 5 格挡；保留格挡至下次清空 | 8 格挡。
- `EscapePlan` | 0 | 抽 1；若抽到技能，获得 3 格挡 | 5 格挡。
- `Acrobatics` | 1 | 抽 3、弃 1 | 抽 4。
- `Expertise` | 1 | 抽 2，本回合保留手牌 | 抽 3。
### 11.2 毒与虚弱

- `DeadlyPoison` | 1 | 5 毒 | 7 毒。
- `Snakebite` | 2 | 7 毒，Retain | 10 毒。
- `BubbleBubble` | 1 | 目标已有毒时施加 9 毒；否则无施毒 | 12 毒。
- `BouncingFlask` | 2 | 随机敌人 3 毒 ×3 次 | ×4 次。
- `Haze` | 2 | 全体 4 毒 +1 虚弱 | 6 毒 +2 虚弱。
- `NoxiousFumes` | 1 | 每回合开始给全体 2 毒 | 3 毒。
- `Accelerant` | 1 | Poison 每回合额外触发 1 次 | 额外 2 次。
- `Envenom` | 2 | 每次未格挡攻击命中 +1 毒 | +2 毒。
- `CorrosiveWave` | 1 | 本回合每抽 1 张牌，给全体 2 毒 | 3 毒。
- `Outbreak` | 3 | 全体 9 毒，并立即触发 Poison | 12 毒。
- `Mirage` | 1 | 获得等同所有敌人毒层总和的格挡，Exhaust | 去掉 Exhaust。
- `Expose` | 0 | 清空目标格挡、移除 Artifact，施加 2 易伤，Exhaust | 3 易伤。
- `PiercingWail` | 1 | 全体临时 −6 力量，Exhaust | −8。
- `Malaise` | X(0) | 目标 −X 力量并 +X 虚弱，Exhaust | X+1。
- `Tracking` | 2 | 对虚弱目标攻击伤害 +50% | 1 费。
- `Strangle` | 1 | 8 伤害 +2 Strangle；此后本回合你每打一张牌，目标受 2 点不可格挡伤害，敌方回合末移除 | 10 伤害 +3。

### 11.3 Shiv、攻击频次与特殊攻击

- `Shiv`（衍生） | 0 | 4 伤害，Exhaust | 6 伤害。
- `BladeDance` | 1 | 生成 3 张 Shiv，Exhaust | 4 张。
- `HiddenDaggers` | 0 | 弃 2，生成 2 张 Shiv | 生成的 Shiv 升级为 6 伤。
- `UpMySleeve` | 2 | 生成 3 张；每打出一次，本场战斗费用 −1 | 4 张。
- `BladeOfInk` | 1 | 生成 2 张带 Inky 的 Shiv；Inky 打出时附加 1 虚弱 | 3 张。
- `Accuracy` | 1 | Shiv 伤害 +4 | +6。
- `PhantomBlades` | 1 | Shiv 获得 Retain；每回合第一张 Shiv +8 伤害 | +11。
- `FanOfKnives` | 2 | 立即生成 4 张 Shiv；之后 Shiv 打全体 | 5 张。
- `StormOfSteel` | 1 | 弃全部手牌，按数量生成 Shiv | 生成升级 Shiv。
- `KnifeTrap` | 2 | 自动打出消耗堆所有 Shiv，攻击指定目标 | 先升级这些 Shiv。
- `Finisher` | 1 | 6 伤害 ×本回合此前攻击牌数 | 8 伤害。
- `Flechettes` | 1 | 5 伤害 ×手牌技能数 | 7 伤害。
- `PreciseCut` | 0 | 13 伤害，每有 1 张其他手牌 −2 | 基础 16。
- `Skewer` | X(0) | 8 伤害 ×X 次 | 11 伤害。
- `Pounce` | 2 | 14 伤害；下一张技能免费 | 20 伤害。
- `Pinpoint` | 3 | 15 伤害；本回合每打 1 张技能费用 −1 | 19 伤害。
- `Murder` | 3 | 1 + 本场已抽牌总数的伤害 | 2 费。
- `GrandFinale` | 0 | 全体 60 伤害；仅抽牌堆为空可打出 | 75。
- `SerpentForm` | 3 | 每打出一张牌，随机敌人受 4 伤害 | 6。
- `EchoingSlash` | 1 | 全体 10 伤害；每击杀一个敌人便再全体重复一次，直到没有新击杀 | 13 伤害。
### 11.4 弃牌、能力与爆发

- `Tactician` | 3 | Sly：被弃时获得 1 能量 | 2 能量。
- `Reflex` | 3 | Sly：被弃时抽 2 | 3。
- `MementoMori` | 3 | Sly：被弃时随机造成 19 伤害 | 23。
- `Untouchable` | 2 | 6 格挡，Sly | 9。
- `Abrasive` | 3 | Sly；+1 敏捷、+4 荆棘 | 荆棘 6。
- `HandTrick` | 1 | 7 格挡；使 1 张技能本回合获得 Sly | 10 格挡。
- `MasterPlanner` | 2 | 每打出 1 张技能，赋予该牌本场 Sly | 1 费。
- `CalculatedGamble` | 0 | 弃全部手牌并抽等量，Exhaust | Retain。
- `ShadowStep` | 1 | 弃全部手牌；下回合 +1 DoubleDamage | 0 费。
- `ToolsOfTheTrade` | 1 | 每回合多抽 1，再弃 1 | 0 费。
- `WellLaidPlans` | 2 | 回合末不再清空手牌 | 1 费。
- `Expertise` | 1 | 抽 2；本回合保留全部手牌 | 抽 3。
- `Nightmare` | 3 | 选 1 张手牌；下回合开始复制 3 张，Exhaust | 2 费。
- `Adrenaline` | 0 | 获得 1 能量、抽 2，Exhaust | 2 能量。
- `Burst` | 1 | 下一张技能牌额外打出 1 次，随后层数消耗；回合末移除 | 2 层。
- `BulletTime` | 3 | 当前手牌非 X 牌本回合免费；本回合不能再非回合抽牌 | 2 费。
- `Shadowmeld` | 1 | 本回合格挡获取 ×2，回合结束移除 | 0 费。
- `Afterimage` | 1 | 每打出 1 张牌获得 1 格挡 | Innate。
- `Footwork` | 1 | +2 敏捷 | +3。
- `Speedster` | 2 | 非常规回合抽牌时，对全体造成 3 伤害 | Innate（伤害不变）。
- `InfiniteBlades` | 1 | 每回合开始将 1 张 Shiv 加入手牌 | Innate。
- `WraithForm` | 3 | +2 Intangible；每回合开始 −1 敏捷 | +3 Intangible。
- `Suppress`（Ancient） | 0 | 11 伤害 +3 虚弱，Innate | 17 伤害 +5 虚弱。

---

## 12. 已知不确定项与一代常见错误

1. **解锁_epoch 门控**：SilentCardPool 有 Silent2Epoch / Silent5Epoch / Silent7Epoch 过滤；未达到对应解锁进度时，部分 91 张卡可能不会出现在奖励池。源码没有在本文逐一列出这些 epoch 的 ID，因此“卡池存在”不等于“新档 immediately 可掉落”。
2. **中文译名未统一核对**：本文不提供强制中文卡名；Agent 必须使用英文 ID。
3. **多人卡**：第 4.4 节 5 张卡带多人限制；单人实际是否完全不出现、出现后能否使用，以 v0.114 实机为准，不要围绕其构筑。
4. `EchoingSlash` 已核实：全体 10/13 伤害，**每击杀一个敌人便再重复一次全体伤害**，循环直到没有新击杀；对单目标未击杀时只有一段。
5. `Pinpoint` 的费用减到 0 以下时如何夹紧、`BulletTime` 对 X 牌与衍生牌的完整交互，属于费用规则边界，`[待实机确认]`。
6. `GrandFinale` 的可打条件在源码中明确是**抽牌堆为 0**；不要按一代“抽牌堆没有牌时”之外的弃牌堆条件理解。
7. **一代不存在于本角色常规池的常见牌**：`Catalyst`、`Concentrate`、`Bane`、`FlyingKnee`、`Eviscerate`、`MasterfulStab`、`RiddleWithHoles`、`Terror`、`CorpseExplosion`、`CripplingCloud`、`EndlessAgony` 均不在上述 91 张 SilentCardPool；不要按一代效果或掉落规划。`Outmaneuver`、`Distraction` 等虽能在反编译全量卡牌中找到，但不在 Silent 常规池，可能属于其他池/事件，本文不按常规奖励处理。
8. **一代数值幻觉**：Neutralize 不是 3 费或 3 层虚弱；Survivor 基础格挡是 8；NoxiousFumes 基础为 2 毒；Accuracy 基础为每张 Shiv +4；WraithForm 是 Ancient 且每回合 −1 敏捷；RingOfTheSnake 只在第一回合额外抽 2。
9. **Sly 幻觉**：不要把回合末弃牌当作自动触发；不要把自动打出的随机目标当作可点名；也不要把 Tactician/Reflex 的 3 费当作正常出牌费用。
10. **毒伤幻觉**：毒不是“每层每回合单独跳一次且全部无视递减”，而是按当前层数结算后递减；Accelerant 增加次数但受毒层总数限制。毒伤不吃易伤、虚弱和力量，也不触发攻击命中类遗物/能力。
11. 各幕敌人出现权重、精英数量、事件收益与中文文本不在本文源码核验范围；地图和商店策略属于 `[社区/决策先验]`，不是固定刷新规则。
