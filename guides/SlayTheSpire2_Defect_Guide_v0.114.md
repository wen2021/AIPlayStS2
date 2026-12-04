# 《杀戮尖塔2》Defect（故障机器人）攻略 — 供 AI Agent 解析

## 0. 元信息与解析约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**；以本机 v0.114.0 反编译 C# 源码为数值基准 |
| 源码根目录 | `D:\makemod\sthes2\docs\full-decomp` |
| 角色主键 | `Defect`；卡牌/遗物/宝珠/状态一律以英文类名为唯一 ID |
| 卡池 | `DefectCardPool`：91 张；基础 4、普通 20、罕见 38、稀有 27、Ancient 2 |
| 专属遗物池 | `DefectRelicPool`：8 件，含起始 `CrackedCore` |
| 宝珠 | `LightningOrb`、`FrostOrb`、`DarkOrb`、`PlasmaOrb`、`GlassOrb` |

标记：`[源码]` 为直接读到的实现；`[推断]` 为由源码公式得到的决策建议；`[待实机确认]` 为文案/时序或版本差异未完全闭环。格式 `基础 → 升级`；未写升级表示源码未改变该数值/效果。`A/S/P` 分别为攻击/技能/能力。

---

## 1. 角色基础与起始牌组 `[源码]`

| 项 | 数值 |
|---|---|
| HP / 金币 | 75 / 99 |
| 初始能量 | 3/回合（`CharacterModel.MaxEnergy`，Defect 未覆写） |
| 起始牌组 | `StrikeDefect`×4、`DefendDefect`×4、`Zap`×1、`Dualcast`×1，共 10 张 |
| 起始遗物 | `CrackedCore`：第 1 回合开始生成 1 个 `LightningOrb` |
| 初始宝珠槽 | **3**；队列容量上限 **10** |

- `StrikeDefect`：1 费，6 伤害（Strike 标签）→ 9。
- `DefendDefect`：1 费，5 格挡（Defend 标签）→ 8。
- `Zap`：1 费，生成 1 个闪电宝珠 → **0 费**；前期优先升级之一。
- `Dualcast`：1 费，触发队首闪电/冰霜等宝珠的激发两次 → **0 费**。源码中第一次 `dequeue:false`、第二次才移除，因此只有 1 个宝珠时是**同一宝珠激发两次**，不是激发前两个不同宝珠。
- 开局流程：`CrackedCore` 先给 1 闪电；首回合结束它被动造成 3 点随机伤害。不要为了等 `Dualcast` 而空过所有防御。

---

## 2. 专属机制：宝珠、集中与槽位

### 2.1 施放、被动与激发 `[源码]`

1. **Channel（生成/充能）**：宝珠进入队尾。队列满时先生效队首的 Evoke，再让新宝珠入队。
2. **Evoke（激发）**：默认结算队首并移除；`EvokeLast` 则结算队尾。激发伤害/格挡属于 `ValueProp.Unpowered`，**不吃力量，也不享受易伤的 1.5 倍攻击增伤**。
3. **被动时点**：闪电、冰霜、黑暗、玻璃在**己方回合结束前**触发；等离子在**回合开始后**产 energy。
4. **集中 `FocusPower`**：允许负数；对自身宝珠调用 `ModifyOrbValue` 时，将数值改为 `max(基础值 + Focus, 0)`。
5. 集中影响：闪电被动/激发、冰霜被动/激发、玻璃当前被动及其激发；黑暗每次被动的**成长量**；**不影响 Plasma**。黑暗初始激发值与已蓄积值中的非集中部分见下表。

### 2.2 全宝珠数值表 `[源码]`

| ID | 被动 | 激发 | 目标/成长细节 |
|---|---|---|---|
| `LightningOrb` | 3 + F：随机敌人 3 伤害 | 8 + F：随机敌人 8 伤害 | 普通被动/激发随机目标；`TeslaCoil` 可把被动指定到其攻击目标 |
| `FrostOrb` | 2 + F：自己 2 格挡 | 5 + F：自己 5 格挡 | 格挡不吃敏捷；`HibernatePower` 下被动/激发也分给队友（多人） |
| `DarkOrb` | 6 + F：使自身 `_evokeVal` 增加该数值，不直接造成伤害 | 初始 **6**，再加上历次被动蓄积值；攻击**当前 HP 最低**的敌人 | 每次回合末只成长、不爆发；集中会加快成长，但初始 6 与已有蓄积不会在激发时再次逐点加 F |
| `PlasmaOrb` | 回合开始获得 **1 能量** | 获得 **2 能量** | 不受 Focus 修正；能量在回合开始阶段结算，注意不要被回合重置吞掉 |
| `GlassOrb`（二代新增） | 初始 4 + F：对**所有可击中敌人**造成该伤害；随后原始 `_passiveVal` −1，最低 0 | 造成当前 `PassiveVal × 2` 的全体伤害 | 每触发一次被动，下一次被动/AoE 与激发倍率基础都会衰减；0 时被动不再造成伤害 |

> `F` = 当前集中。玻璃的衰减是 `_passiveVal - 1`，不是受集中影响后的结果 −1；例如 F=3 时第一次打 7，随后内部基础值变 3，下一次仍打 6。

### 2.3 槽位与集中相关卡牌

| ID | 效果要点 |
|---|---|
| `Capacitor` | 1 费能力：+2 槽 → +3 槽；可叠加，但总上限 10 |
| `Modded` | 0 费：+1 槽、抽 1 → 抽 2；升级**不增加槽位** |
| `BulkUp` | 2 费能力：**移除 1 槽**，获得 2 力量与 2 敏捷 → 3/3；不是纯粹的“+槽”牌 |
| `Defragment` | 1 费能力：永久 +1 Focus → +2 |
| `BiasedCognition` | 1 费 Ancient 能力：+5 Focus → +6，并获得 1 层“每回合开始 −1 Focus”的债务；多次打出会叠加债务 |
| `Hyperbeam` | 2 费全体 24 → 30，随后**临时** −3 Focus，回合结束还原 |
| `Hotfix` | 0 费：临时 +2 Focus，原消耗；升级移除消耗 |
| `FocusedStrike` | 1 费 9 伤害并**临时** +1 Focus → 11 伤害、临时 +2；不是永久成长 |
| `Synchronize` | 1 费：按当前**不同宝珠类型数**获得临时 Focus，每类 +1 → 每类 +2，回合结束还原 |

### 2.4 与一代的主要差异/防幻觉

- 二代有 **GlassOrb**；不要只按“雷/冰/暗/等离子”四种写规划。
- `FocusedStrike`、`Hotfix`、`Synchronize`、`Hyperbeam` 使用 `TemporaryFocusPower`，不是永久集中。
- 黑暗的目标是**当前 HP 最低**，不是固定最高 HP；多敌人时可能收掉残血小怪而非 Boss。
- `CompileDriver` 与 `Synchronize` 数的是**不同宝珠类型数**，不是宝珠总数。
- `MultiCast` 的费用字段为 X；源码按 `ResolveEnergyXValue()` 次激发，升级 +1 次。`Tempest` 同样是 X 费并生成 X（升级 X+1）个闪电。
- 二代卡池中没有一代的 `Glacier` 之外若干同名旧牌并不代表机制相同；本文只以附录中的 91 个 ID 为准。

---

## 3. 核心流派（按实际卡池）

> 通用原则：Defect 的输出来自“宝珠次数 × 集中/槽位”，不是单卡数值。普通卡组控制在 20–28 张；没有对应引擎时不要同时养黑暗、玻璃、Claw 三条成长线。

### 3.1 闪电集中 / 被动触发 — 前期最稳、boss 战可竞速

| 定位 | 核心卡与数值 |
|---|---|
| 充能 | `Zap`、`BallLightning`（7→10 伤害并充闪电）、`Storm`（每打出 1 张能力牌充 1/2 个闪电）、`Voltaic`（按本场已生成闪电数批量充能） |
| 被动加倍 | `Loop`（每回合开始额外触发队首被动 1→2 次）、`TeslaCoil`（0 费 3 伤害；每个闪电各触发 1 次被动，升级 2 次）、`GoldPlatedCables`（队首被动额外 +1 次） |
| 激发终结 | `Dualcast`、`MultiCast`、`Quadcast`、`Thunder`（闪电激发时对同目标额外造成 8/11 伤害） |
| 集中 | `Defragment`、`FocusedStrike`、`BiasedCognition`、`DataDisk` |
| 过牌 | `CompileDriver`（7→10 伤害；按不同宝珠类型数抽牌）、`Skim`、`Coolheaded` |

**强势期**：拿到 `BallLightning`/`Coolheaded` 后即可过渡；`Loop` 或 `TeslaCoil` 上线后，回合末随机伤害明显提高。  
**弱点**：闪电随机点杀，多敌人时不可靠；没有集中/多重触发时后期伤害不足；`Thunder` 只加激发的目标，不加被动。  
**过渡**：先用 `ColdSnap`、`Leap`、`GoForTheEyes` 保血量，不要求第一回合就凑齐体系。

### 3.2 冰霜防御 / Hailstorm 反伤 — 高容错

| 定位 | 核心卡 |
|---|---|
| 冰霜来源 | `Coolheaded`（充冰 + 抽 1→2）、`ColdSnap`（6→9 伤害并充冰）、`Glacier`（6→9 格挡 + 充冰）、`Chill`（0 费充冰，升级去除消耗）、`IceLance`（19→24 伤害并充 3 冰） |
| 防御放大 | `FrostOrb` 每颗被动 2+F、激发 5+F；`Capacitor` 增加容纳数；`Coolant` 每回合按不同宝珠类型数获得 2/3 格挡 |
| 输出转化 | `Hailstorm`：回合末若有至少 1 个冰霜，对全体敌人造成 6→8；可叠加 |
| 应急格挡 | `BootSequence`（0 费 10→13，固有且消耗）、`FightThrough`（1 费 13→17，但塞 2 张 Wound）、`GeneticAlgorithm` |

**强势期**：2–3 颗冰且有 `Hailstorm` 后，敌人攻击回合的格挡与 AoE 都稳定。  
**弱点**：纯冰缺乏主动斩杀，容易被 `TheInsatiable` 的倒计时或 `KnowledgeDemon` 的回血拖死；集中为负时冰霜可能降到 0。  
**过渡**：`Leap`/`BootSequence` 与任一攻击牌即可；`Hailstorm` 不是前期必拿，没有冰体系时它只是一张能力。

### 3.3 Dark 蓄积 / 终结 — 长战与高 HP Boss

| 定位 | 核心卡 |
|---|---|
| 快速蓄积 | `Darkness`：充 1 暗，并触发场上所有暗的被动 1→2 次；`ConsumingShadow`：先充 2/3 暗，回合末自动激发最后方 1 次 |
| 槽位/启动 | `SymbioticVirus`（首回合充 1 暗）、`Rainbow`（雷/冰/暗各 1，升级去消耗）、`Null`（10→13 伤害 + 1 虚弱 + 充暗）、`ShadowShield`（11→15 格挡 + 充暗） |
| 激发 | `Dualcast`、`MultiCast`、`Quadcast`、`Shatter` |
| 保护 | `Buffer`（1/2 次免疫生命损失）、冰霜与普通格挡 |

**操作**：把黑暗放在队尾，避免新宝珠满槽时误激发；需要斩杀时再用激发牌。`Darkness` 先充再触发，因此当回合新暗也会成长。  
**强势期**：4 回合以上的 Boss/精英战；`ConsumingShadow` 提供自动收割。  
**弱点**：前期没有直接伤害，小怪战可能先掉血；激发锁定当前 HP 最低敌人，无法保证打中 Boss；自动激发可能打乱蓄积。

### 3.4 Claw / 0 费攻击循环 — 上限高、吃牌序

| 定位 | 核心卡 |
|---|---|
| 成长 | `Claw`：0 费 3 伤害；每打出 1 张，本场所有 Claw 各 +2，升级基础 4 且每次 +3 |
| 回收 | `Feral`：2→1 费能力，每回合前 1 张 0 费攻击打出后回到手牌（复制体除外） |
| 过牌/能量 | `AllForOne`（10→14 伤害，收回弃牌堆所有当前 0 费攻击/技能/能力）、`Skim`、`Overclock`（0 费抽 2→3，塞 1 Burn）、`Turbo`（0 费 +2→3 能量，塞 1 Void） |
| 多段 | `Barrage`（5 伤害 × 当前宝珠数，升级 7）、`HelixDrill`（0 费 3→5 伤害 × 本回合已消耗能量数，不含自身）、`GunkUp`（4→5×3，塞 Slimed） |
| 免费能力 | `Synthesis`（14→20 伤害，下 1 张能力牌免费）、`EchoForm` |

**强势期**：多张 Claw 与 `Feral`/`AllForOne` 同时到位后；`HelixDrill` 在高费回合可打出多段。  
**弱点**：只有 1–2 张 Claw 时成长慢；`AllForOne` 只收回**弃牌堆**中当前费用为 0 的牌，不回收抽牌堆/手牌；大量状态牌会污染抽牌。  
**纪律**：先算本回合能量，再决定 `Turbo`/`Supercritical`；不要在 `AllForOne` 前把关键 0 费牌消耗掉。

### 3.5 能力/能量引擎与 Glass 混合 — 后期爆发

- **能力引擎**：`Storm` 每打能力牌充雷；`Subroutine`（1 费→0）每打能力牌回 1 能量；`CreativeAi`（3→2 费）每回合生成随机能力；`EchoForm` 复制每回合第一张牌；`SignalBoost` 使下 1 张能力牌额外打出 1 次。
- **能量爆发**：`DoubleEnergy`（1→0 费，获得等同当前剩余能量的能量，消耗）、`Supercritical`（0 费 +4→6，消耗）、`Sunder`（26→34，击杀目标才回 3 能量）、`Fusion`（1 费充 Plasma，升级去消耗）。
- **Glass 流**：`Glasswork`（5→8 格挡 + 充 Glass）、`Refract`（3 费 10×2→13×2，充 2 Glass）、`Spinner`（1 费能力，每回合能量重置时充 1 Glass）。Glass 适合在集中较高时打全体爆发，但会快速衰减，不适合长期囤。
- **状态牌副业**：`Iteration`、`Smokestack`、`TrashToTreasure`、`FlakCannon`、`Compact` 只有在敌人/自身持续产生状态牌时才选，不能为了单张 `FlakCannon` 硬搭。

---

## 4. 选牌、删牌与升级

### 4.1 优先级

| 层级 | 单卡/条件 |
|---|---|
| 看到就拿 | `BallLightning`、`Coolheaded`、`ColdSnap`、`Leap`、`Skim`、`Defragment`（集中体系）、`Capacitor`（宝珠体系）、`Turbo`（需要爆发且能接受 Void） |
| 高优先 | `Loop`、`TeslaCoil`、`CompileDriver`、`Glacier`、`BootSequence`、`Hologram`、`FocusedStrike`、`Darkness`、`Rainbow`、`EchoForm` |
| 体系件 | `Hailstorm`/`Coolant`（冰）、`ConsumingShadow`/`Null`（暗）、`Claw`+`Feral`/`AllForOne`、`Storm`+`Subroutine`、`Spinner`+`Refract`（Glass） |
| 情境牌 | `Sunder`（能斩杀才稳定回能）、`RocketPunch`、`SweepingBeam`、`Shatter`、`Hyperbeam`（需要爆发且能承受 −3 Focus）、`Reboot`、`Scrape`、`Compact` |
| 通常不拿 | 无体系的 `MeteorStrike`（5 费 24→30）、`CreativeAi`（慢且 3 费）、`FightThrough`（塞 2 Wound）、`Overclock`（Burn 污染）、`BulkUp`（会删槽）、纯状态副业件 |

### 4.2 硬规则

1. 卡组 >28 张且不能补引擎时，跳过奖励；Defect 很需要抽到 `Zap`/`Dualcast` 以外的核心。
2. 宝珠套牌至少需要：充能、槽位/被动增益、激发手段中的两项；只有 `Dualcast` 没有宝珠等于空牌。
3. 没有 ≥2 个稳定冰霜来源时，不拿或只拿 1 张 `Hailstorm`；没有黑暗引擎时不囤多张 `Darkness`。
4. `BiasedCognition` 只在能快速结束战斗或能用输出覆盖债务时拿；不能把它当永久 +5 无代价。
5. `Hyperbeam` 后集中 −3 会同时降低雷/冰/玻璃数值；接下来需要防御时，不要把它当作无损 AoE。
6. 多人专属：`EnergySurge`、`Hibernate`、`Ignition`、`ImitationLearning`、`OneForAll`；单人不围绕它们规划。
7. 删牌顺序默认：`StrikeDefect` → 多余 `DefendDefect` → 前期产生的低效攻击/状态回收位。`Zap` 通常保留到有更好充能，`Dualcast` 至少保留 1 张。
8. 升级顺序：`Zap`（0 费）> `Dualcast`（0 费）> 主输出/过牌 > `Defragment`（+2 Focus）> `Capacitor`（+3 槽）> `Loop`（2 次）> `Coolheaded`（抽 2）> `BootSequence`/`Hologram`（去消耗）> 终结牌。

---

## 5. 遗物策略

### 5.1 专属池 8 件 `[源码]`

| ID | 稀有度 | 效果与适配 |
|---|---|---|
| `CrackedCore` | Starter | 第 1 回合充 1 闪电；起始 |
| `DataDisk` | Common | 每场战斗开始 **+1 Focus**；所有宝珠体系通用，优先级高 |
| `GoldPlatedCables` | Uncommon | 己方**队首宝珠**被动触发次数 +1；把雷/暗/冰放在队首可定向增益 |
| `SymbioticVirus` | Uncommon | 第 1 回合充 1 暗；Dark 开局件 |
| `PowerCell` | Rare | 第 1 回合把抽牌堆中至多 2 张当前 0 费牌加入手牌（非固有牌先随机、固有牌后拼接；整体并非严格“固有优先”排序）；Claw/0 费体系强 |
| `Metronome` | Rare | 本场每充 7 个宝珠，对全体敌人造成 30；计数到 7 即触发，源码未见重置循环，按每场一次理解 `[待实机确认]` |
| `RunicCapacitor` | Shop | 第 1 回合 +3 槽；直接缓解满槽误激发 |
| `EmotionChip` | Rare | 上一玩家回合受到未格挡伤害后，下回合开始触发所有宝珠被动各 1 次（受触发次数修正）；受伤后反打 |

> `InfusedCore` 不在 `DefectRelicPool`：它是事件遗物池中的 Starter 稀有度条目，首回合充 **3** 闪电，且己方闪电宝珠数值 **+1**。不要把它写成 Defect 普通专属掉落。

### 5.2 通用关键遗物

| 功能 | 推荐与数值/注意 |
|---|---|
| 能量 | `Lantern`（首回合 +1）、`HappyFlower`（每 3 回合 +1）、`IceCream`（回合开始不重置能量，首回合仍正常）、`Sozu`（+1 最大能量但不能获得药水）、`VelvetChoker`（+1 能量，每回合最多打 6 张牌）、`PhilosophersStone`（+1 能量，敌人 +1 力量） |
| 抽牌 | `UnceasingTop`（手牌打空抽 1）、`GremlinHorn`（击杀敌人 +1 能量并抽 1）、`JossPaper`（每消耗 5 张抽 1） |
| 攻击/多段 | `Nunchaku`（每 10 张攻击 +1 能量）、`PenNib`（每第 10 张攻击伤害 ×2；只强化攻击，不强化宝珠）、`Shuriken`（每 3 张攻击 +1 力量） |
| 防御 | `Anchor`（开局 10 格挡）、`Orichalcum`（回合末格挡为 0 时 +6）、`HornCleat`/`CaptainsWheel`（第 2/3 回合额外格挡）、`SturdyClamp`（格挡保留，上限 10） |
| 集中/宝珠 | 除 `DataDisk`、`GoldPlatedCables`、`RunicCapacitor` 外，注意事件/药剂也可能给 Focus；具体通用遗物加成须以各自源码为准，不能把一代 `FrozenCore` 当作存在 |
| 能力体系 | `FrozenEgg`：获得/商店中的能力牌自动升级；与 `Defragment`、`Loop`、`EchoForm` 很契合 |
| 状态牌 | `Compact`、`FlakCannon`、`Iteration` 与消耗/转化手段；`JossPaper` 不把虚无消耗立即计入，而在回合末统一结算 |

---

## 6. 三幕阶段、商店与休息

### 6.1 第一幕

- 目标：`Zap`/`BallLightning`/`Coolheaded` 中至少一个充能点，加 `Leap`/`BootSequence` 等防御，再加一个可靠攻击。
- 前 3 场不要拿超过 1 张纯能力；Defect 初始 4 打击的前期伤害并不宽裕。
- 精英：有 2 颗以上冰、`BootSequence` 或药水时再打；`DataDisk`/`GoldPlatedCables` 能显著降低后续难度。
- 商店：先删打击，再买能量/槽位遗物；`RunicCapacitor` 与 `PowerCell` 看到时按体系优先。

### 6.2 第二幕

- 确定主轴：雷/集中、冰/ Hailstorm、Dark、Claw 四选一；可保留 `Rainbow` 作为副轴。
- 必须补群攻或多段：`SweepingBeam`、`Hyperbeam`、`Shatter`、`Hailstorm`、Glass AoE 均可。
- 状态牌敌人增多时，优先 `Hologram`、`Compact`、消耗或更多抽牌；不要让 `Burn`/`Wound` 使关键回合断抽。
- HP <45% 或缺少下一大招防御时，休息优先于精英。

### 6.3 第三幕

- 把卡组压缩到约 20–25 张，确保核心能力能在前 2 回合出现；`MachineLearning` 升级后固有可提高稳定性。
- 至少保留：1 个爆发激发手段、1 个紧急格挡、1 个解状态/抽牌手段。
- Boss 前不要把 `Supercritical`、药水和 `Buffer` 全部用于小怪；进阶 10 双 Boss 时分配两轮资源。

---

## 7. Boss 对策（数值沿用 v0.114 源码；HP 为基础 / ToughEnemies）

> 宝珠伤害不吃易伤与力量；下表的“雷抢血、冰防守、暗蓄斩”是 Defect 视角，不是重复通用攻略。

### 7.1 第一幕

| Boss | HP / 关键机制 | Defect 动作 |
|---|---|---|
| `Vantom` | 173/183；Slippery 8/9 使每次受伤最多 1，按未格挡受伤扣层；26/30 斩击 +3 Wound | 用 `Barrage`、`GunkUp`、`TeslaCoil` 与闪电被动快速剥层；不要把大型 Dark 激发当作唯一输出。斩击回合前留冰/格挡，Wound 由抽牌与消耗处理 |
| `CeremonialBeast` | 252/262；HP 触及 Plow 阈值后眩晕并进入二阶段；耳鸣回合只能打 1 张牌 | 阈值前攒 Dark 与 0 费牌，在眩晕回合用 `Dualcast`/`MultiCast` 爆发；耳鸣回合只打 `BootSequence`、`Zap` 或 `Dualcast` 中价值最高的一张 |
| `TheKin` | `KinPriest` 190/199 + 两信徒 58–59/62–63；神官死亡结束战斗 | 黑暗激发会打当前 HP 最低者，可能收信徒；要手动用攻击牌点杀神官，闪电/AoE 只作削减。神官蓄力时铺能力和冰 |
| `WaterfallGiant` | 240/250；死亡后眩晕并按蒸汽层数爆炸、随后自杀 | 击杀回合仍要补满格挡/冰；不要因“已死”停止规划。可提前存 Frost 被动与 `Glacier` |
| `SoulFysh` | 211/221；Beckon 留在手牌会造成不可格挡伤害；FADE 无形 2 回合 | 无形回合用 `Zap`、`Capacitor`、`Defragment`、`Darkness` 铺场；Beckon 必须打出/处理，不能靠 Frost 挡其效果 |
| `LagavulinMatriarch` | 222/233；开局覆甲 12 与沉睡 3 回合，受未格挡伤害立即醒来并移除覆甲；灵魂汲取扣力量/敏捷 | 沉睡 3 回合是 Defect 最佳窗口：铺 `Defragment`、`Loop`、`Storm`、充 Dark；不要用小攻击提前打醒。醒来后 `GoForTheEyes`/`Null` 虚弱，Dualcast 爆发 |

### 7.2 第二幕

| Boss | HP / 关键机制 | Defect 动作 |
|---|---|---|
| `TheInsatiable` | 321/341；Sandpit 每敌方回合 −1，归零即死；塞 FranticEscape 延长倒计时但加费 | 纯竞速：开局 `Supercritical`/`Turbo`、集中与所有雷/暗爆发交出；不要慢叠冰。FranticEscape 会污染手牌，非必要不打 |
| `KnowledgeDemon` | 379/399；周期性诅咒三选一，PONDER 回血 30 并加力量 | 优先选少抽牌/出牌数惩罚中可接受的一项，避免持续掉血；用 Dark 大数字和 `Hyperbeam` 缩短战斗，别让它反复回血。怠惰惩罚下少打低价值牌，改打高费 `Sunder`/Dark 激发 |
| `KaiserCrab` | `Crusher` 209/219 + `Rocket` 199/209；BackAttack 对背后目标 ×1.5；同伴死亡触发 +6 力量 +99 格挡 | 尽量同回合削血/双杀；`Shatter`、`Hyperbeam`、Hailstorm 可压双线。Dark 会自动找残血，可能先杀一只而触发另一只暴走，因此预先留好第二发 AoE |

### 7.3 第三幕

| Boss | HP / 关键机制 | Defect 动作 |
|---|---|---|
| `Queen` | 400/419 + `TorchHeadAmalgam` 199/211；Bound 限制每回合只打 1 张被绑牌；次回合大量虚弱/易伤；聚合体存活时 Queen 多防御/力量 | 先处理聚合体；用 0 费 `Claw`、`Zap` 与能力牌减少 Bound 对展开的影响。99 层易伤期间不依赖攻击，靠冰、`Buffer` 与 `Dualcast` 的未增强激发过渡 |
| `TestSubject` | 100/111 → 200/212 → 300/313；每打 1 张技能牌其 Enrage +2/3 力量；形态 2 塞 Wound，形态 3 有无形与 45 大扑击 | 一阶段少打技能，可用 `Zap`? 注意 Zap 是技能，会触发 Enrage；改用攻击与能力充能。三阶段前囤 Dark/Glass，45 回合前留 `Buffer` 或足够冰霜；Wound 用抽牌/消耗处理 |
| `Aeonglass` | 512/535；Artifact 3；每打 6 张牌塞 Wither；Wither 留手牌回合末造成持续增长的不可格挡伤害；循环 22/26 +33 格挡、11/12×2、强化 | 用 `BeamCell` 等低费减益破 Artifact；控制出牌数量，避免为了触发 Feral 狂打低价值牌。Wither 不能被格挡，须用 `Reboot` 放回抽牌堆、`Hologram` 等抽牌或快速结束；33 格挡回合适合铺能力/充 Dark |

---

## 8. 精英对策

### 8.1 第一幕

| 精英 | HP / 机制 | Defect 动作 |
|---|---|---|
| `BygoneEffigy` | 127/132；每打 1 张牌使其所受攻击伤害 +10%；次回合 +10 力量 | 少打多段小牌，改用 `Sunder`、`Hyperbeam`、大型 Dark 激发；闪电被动不消耗出牌数，可在铺场后补伤 |
| `Byrdonis` | 81–84/90；每回合结束 +1 力量；17/19 俯冲或 3×3 | 虚弱收益高；前期用 `GoForTheEyes`/`Null`，冰霜挡俯冲，尽快用雷与 Dark 结束，不拖入成长 |
| `PhrogParasite` | 61–64/66–68；死亡召唤 4 只 Wriggler | 留 `SweepingBeam`、`Shatter`、Hailstorm 给小虫；本体阶段不要把所有 Dark 激发交给随机/最低 HP 目标而浪费 |
| `PhantasmalGardeners` | 各 26–31/27–32；每回合首次被攻击命中获得等同伤害的格挡 | 避免连续小攻击；用大单发、闪电被动与 AoE 消耗其首次格挡，先杀即将强化的个体 |
| `SkulkingColony` | 75/80；每方回合最多受 20 点未格挡伤害；14/16×2 等 | 不要囤积一次性爆发；按每回合 20 上限稳定输出，Dark 蓄积超过上限会浪费，改用低频激发与冰霜续航 |
| `TerrorEel` | 140/150；HP ≤70/75 时受伤眩晕并施加 99 易伤，随后高伤 | 把 `Dualcast`/`MultiCast`、`Claw` 与能量爆发留在眩晕回合；触发前不要无意义交掉大型 Dark |

### 8.2 第二幕

| 精英 | HP / 机制 | Defect 动作 |
|---|---|---|
| `Decimillipede`×3 | 各 40–46/46–52；死亡后若其他节段存活，下回合末回血 25 复活 | 逐个击杀，不追求 AoE；Dark 会找残血，需防止提前触发复活，保留单体攻击完成最后击杀 |
| `Entomancer` | 145/165；每次被攻击牌命中往抽牌堆塞 Dazed；蜂群 3×7/8 | 少用 `Claw`/`Barrage`/`GunkUp` 等多段攻击；用宝珠被动、`Sunder`、Dark 大数字和技能输出，Dazed 会降低关键牌上手率 |
| `InfestedPrism` | 161/171；给所有技能牌 Tainted；15/17×2、5/6×3 等 | 技能可能带来负面状态，关键格挡不要只依赖技能；优先攻击牌与能力，冰霜被动仍可防御，留药水应对爆发 |

### 8.3 第三幕

| 精英 | HP / 机制 | Defect 动作 |
|---|---|---|
| `KnightGang` | FlailKnight 101/108、SpectralKnight 93/97、MagiKnight 82/89；Spectral 使手牌虚无，Magi 移除牌的升级 | 优先处理 Spectral/Magi；虚无回合先打 `Zap`、0 费与本回合必须打出的牌，能力牌 `EchoForm` 若在手不要留到回合末 |
| `MechaKnight` | 300/320；Artifact 3；8/12 喷火 +4 Burn；蓄力 +15 格挡 +5 力量；重斩 35/40 | 先用低费减益破 Artifact；Burn 会污染手牌，靠抽牌/消耗和速杀处理。重斩前交 `Buffer`、冰与全部格挡 |
| `SoulNexus` | 234/254；29/31 单发、6/7×4、18/19 + 2 易伤/虚弱 | 单发用高格挡/Buffer，多段用冰霜总量；虚弱降低其攻击但不影响你的宝珠，稳定铺场即可 |

---

## 9. Agent 决策规则（if-then）

1. **先算斩杀**：若 `攻击牌直伤 + 可计划激发 + 被动伤害` 能击杀，优先斩杀；注意 Lightning 随机、Dark 打最低 HP，不能假定目标。
2. **若本回合要承受攻击**：先按 `Σ intent − 现有格挡` 估算；Frost 被动在己方回合末才结算，当回合新充的冰不会立即加格挡，但能参与随后敌方回合的防御；需要立刻垫高格挡时仍先打技能。
3. **若宝珠已满**：再充能会先激发队首。想保留 Dark 时，不要把它放队首；可用其它充能前先用 `Dualcast` 主动激发，或拿 `Capacitor`/`RunicCapacitor`。
4. **若 Dark 已蓄积**：估算 `6 + Σ(6+F)`；需要立即斩杀或槽位将满时激发，否则让它继续吃回合末被动。不要在即将死亡、需要 Frost 防守时还囤 Dark。
5. **若 F 很高**：优先 Lightning/Frost/Glass；若 F 为负，先确认 `max(数值+F,0)`，此时 Dark 的成长也会降低，但 Plasma 不受影响。
6. **若考虑 Focus 收益**：粗略把每次雷被动/激发的增量记为 F，把每颗冰每次被动/激发的格挡增量记为 F；Dark 只增加每次被动成长 F，不能按“每次激发额外 +F”高估。
7. **若有 `Loop`/`GoldPlatedCables`**：把需要重复触发的 Lightning 放队首；Dark 队首会加速成长但也更容易被满槽自动激发，Frost 队首则增加防守。
8. **若有 `TeslaCoil`**：先给目标上易伤/虚弱再打 Coil 没有意义，因为宝珠被动不受易伤/力量影响；它的价值是触发所有闪电被动与指定随机目标。
9. **若有 `CompileDriver`/`Synchronize`**：先充不同类型宝珠再结算；`Rainbow` 一次提供 3 种类型，可让抽牌/临时集中最大化。
10. **若打 0 费牌链**：顺序为 `Turbo`/`Supercritical` → 0 费攻击与 `Claw` → `Feral` 回收 → `AllForOne`；先确认 `AllForOne` 能从弃牌堆收回哪些牌，避免提前消耗。
11. **若有 `EchoForm`**：每回合第一张牌会复制；优先复制高价值能力/终结牌，而不是随手打 `Zap`。`SignalBoost` 则专门复制下一张能力牌。
12. **若面对 Slippery**：多段与闪电优于大单发；若面对每回合伤害上限（SkulkingColony），不要一次灌入超额 Dark。
13. **若面对 TestSubject 一阶段**：避免技能牌触发 Enrage，包括 `Zap`、`Dualcast` 等起始技能；先打攻击与能力。
14. **若牌组 >28 或关键牌抽不到**：优先删基础打击、补抽牌，而不是继续拿稀有牌；休息点升级核心通常比再拿一张边缘牌好。
15. **若 HP 危险**：禁止为了 `Turbo`/`Overclock` 的节奏无视新增状态与后续掉血；`Buffer` 优先留给 35+ 单发或不可格挡生命损失。

---

## 10. 附录 A：91 张完整卡池 `[源码元数据]`

格式：`ID | 费用 | 类型 | 稀有度 | 目标 | 关键词`。多人专属在第 6 列额外标注；`X` 表示 X 费。

### Basic（4）
```
StrikeDefect | 1 | Attack | Basic | AnyEnemy |
DefendDefect | 1 | Skill | Basic | Self |
Zap | 1 | Skill | Basic | Self |
Dualcast | 1 | Skill | Basic | Self |
```

### Common（20）
```
BallLightning | 1 | Attack | Common | AnyEnemy |
Barrage | 1 | Attack | Common | AnyEnemy |
BeamCell | 0 | Attack | Common | AnyEnemy |
BoostAway | 0 | Skill | Common | Self |
ChargeBattery | 1 | Skill | Common | Self |
Claw | 0 | Attack | Common | AnyEnemy |
ColdSnap | 1 | Attack | Common | AnyEnemy |
CompileDriver | 1 | Attack | Common | AnyEnemy |
Coolheaded | 1 | Skill | Common | Self |
GoForTheEyes | 0 | Attack | Common | AnyEnemy |
GunkUp | 1 | Attack | Common | AnyEnemy |
Leap | 1 | Skill | Common | Self |
LightningRod | 1 | Skill | Common | Self |
MomentumStrike | 1 | Attack | Common | AnyEnemy |
FocusedStrike | 1 | Attack | Common | AnyEnemy |
SweepingBeam | 1 | Attack | Common | AllEnemies |
Turbo | 0 | Skill | Common | Self |
Uproar | 2 | Attack | Common | AnyEnemy |
Hologram | 1 | Skill | Common | Self | Exhaust
Hotfix | 0 | Skill | Common | Self | Exhaust
```

### Uncommon（38）
```
BootSequence | 0 | Skill | Uncommon | Self | Innate+Exhaust
BulkUp | 2 | Power | Uncommon | Self |
Capacitor | 1 | Power | Uncommon | Self |
Chaos | 1 | Skill | Uncommon | Self |
Chill | 0 | Skill | Uncommon | Self | Exhaust
Compact | 1 | Skill | Uncommon | Self |
Darkness | 1 | Skill | Uncommon | Self |
DoubleEnergy | 1 | Skill | Uncommon | Self | Exhaust
EnergySurge | 1 | Skill | Uncommon | AllAllies | Exhaust; MultiplayerOnly
Feral | 2 | Power | Uncommon | Self |
FightThrough | 1 | Skill | Uncommon | Self |
Ftl | 0 | Attack | Uncommon | AnyEnemy |
Fusion | 1 | Skill | Uncommon | Self | Exhaust
Glacier | 2 | Skill | Uncommon | Self |
Glasswork | 1 | Skill | Uncommon | Self |
Hailstorm | 1 | Power | Uncommon | Self |
Hibernate | 2 | Skill | Uncommon | Self | MultiplayerOnly
Ignition | 1 | Skill | Uncommon | AnyAlly | Exhaust; MultiplayerOnly
Iteration | 1 | Power | Uncommon | Self |
Loop | 1 | Power | Uncommon | Self |
Null | 2 | Attack | Uncommon | AnyEnemy |
Overclock | 0 | Skill | Uncommon | Self |
Refract | 3 | Attack | Uncommon | AnyEnemy |
RocketPunch | 2 | Attack | Uncommon | AnyEnemy |
Scavenge | 1 | Skill | Uncommon | Self |
Scrape | 1 | Attack | Uncommon | AnyEnemy |
ShadowShield | 2 | Skill | Uncommon | Self |
Skim | 1 | Skill | Uncommon | Self |
Smokestack | 1 | Power | Uncommon | Self |
Storm | 1 | Power | Uncommon | Self |
Subroutine | 1 | Power | Uncommon | Self |
Sunder | 3 | Attack | Uncommon | AnyEnemy |
Synchronize | 1 | Skill | Uncommon | Self |
Synthesis | 2 | Attack | Uncommon | AnyEnemy |
Tempest | X(元数据0) | Skill | Uncommon | Self |
TeslaCoil | 0 | Attack | Uncommon | AnyEnemy |
Thunder | 1 | Power | Uncommon | Self |
WhiteNoise | 1 | Skill | Uncommon | Self | Exhaust
```

### Rare（27）
```
AdaptiveStrike | 2 | Attack | Rare | AnyEnemy |
AllForOne | 2 | Attack | Rare | AnyEnemy |
Buffer | 2 | Power | Rare | Self |
ConsumingShadow | 2 | Power | Rare | Self |
Coolant | 1 | Power | Rare | Self |
CreativeAi | 3 | Power | Rare | Self |
Defragment | 1 | Power | Rare | Self |
EchoForm | 3 | Power | Rare | Self | Ethereal
FlakCannon | 2 | Attack | Rare | RandomEnemy |
GeneticAlgorithm | 1 | Skill | Rare | Self | Exhaust
HelixDrill | 0 | Attack | Rare | AnyEnemy |
Hyperbeam | 2 | Attack | Rare | AllEnemies |
IceLance | 3 | Attack | Rare | AnyEnemy |
ImitationLearning | 1 | Skill | Rare | AnyAlly | Exhaust; MultiplayerOnly
MachineLearning | 1 | Power | Rare | Self |
MeteorStrike | 5 | Attack | Rare | AnyEnemy |
Modded | 0 | Skill | Rare | Self |
MultiCast | X(元数据0) | Skill | Rare | Self |
OneForAll | 1 | Power | Rare | AllAllies | MultiplayerOnly
Rainbow | 2 | Skill | Rare | Self | Exhaust
Reboot | 0 | Skill | Rare | Self | Exhaust
Shatter | 1 | Attack | Rare | AllEnemies | Exhaust
SignalBoost | 1 | Skill | Rare | Self | Exhaust
Spinner | 1 | Power | Rare | Self |
Supercritical | 0 | Skill | Rare | Self | Exhaust
TrashToTreasure | 1 | Power | Rare | Self |
Voltaic | 3 | Skill | Rare | Self | Exhaust
```

### Ancient（2）
```
BiasedCognition | 1 | Power | Ancient | Self |
Quadcast | 1 | Skill | Ancient | Self |
```

> 解锁轮次（Defect2/5/7Epoch）可能影响当前存档实际可见卡；完整池 91 张不代表新存档一局内全部可掉落。

---

## 11. 附录 B：关键卡数值（70+ 张）`[源码]`

### 充能 / 宝珠
- `Zap`：1 费充 Lightning → 0 费。
- `Dualcast`：1 费队首 Evoke 两次 → 0 费。
- `BallLightning`：1 费 7 伤害 + 充 Lightning → 10。
- `ColdSnap`：1 费 6 伤害 + 充 Frost → 9。
- `Coolheaded`：1 费充 Frost、抽 1 → 抽 2。
- `Chill`：0 费充 Frost，消耗 → 去除消耗。
- `Darkness`：1 费充 Dark，并触发所有 Dark 被动 1 次 → 2 次。
- `Fusion`：1 费充 Plasma，消耗 → 去除消耗。
- `Rainbow`：2 费依次充 Lightning/Frost/Dark，消耗 → 去除消耗。
- `Chaos`：1 费随机充 1 个宝珠 → 2 个。
- `Tempest`：X 费充 X 个 Lightning → X+1 个。
- `MultiCast`：X 费Evoke X 次 → X+1 次。
- `Quadcast`：1 费 4 次队首 Evoke → 0 费；前几次不 dequeue，按源码重复同一队首。
- `Shatter`：1 费全体 7 → 11，消耗；随后对当前每颗宝珠各执行 2 次 Evoke。
- `Voltaic`：3 费按本场已生成 Lightning 数充 Lightning，消耗 → 去除消耗。
- `IceLance`：3 费 19 伤害并充 3 Frost → 24。
- `Refract`：3 费 10×2 伤害并充 2 Glass → 13×2。
- `Glasswork`：1 费 5 格挡 + 充 Glass → 8。
- `MeteorStrike`：5 费 24 伤害 + 充 Plasma → 30。

### 集中 / 槽位 / 被动
- `Defragment`：1 费永久 +1 Focus → +2。
- `BiasedCognition`：1 费 +5 Focus，每回合开始 −1 → +6。
- `FocusedStrike`：1 费 9 伤害、临时 +1 Focus → 11 伤害、临时 +2。
- `Hotfix`：0 费临时 +2 Focus，消耗 → 去消耗。
- `Synchronize`：1 费按不同宝珠类型数获得临时 Focus，每类 1 → 每类 2。
- `Hyperbeam`：2 费全体 24 → 30，随后临时 −3 Focus。
- `Capacitor`：1 费 +2 槽 → +3。
- `Modded`：0 费 +1 槽、抽 1 → 抽 2。
- `BulkUp`：2 费移除 1 槽，+2 力量/+2 敏捷 → +3/+3。
- `Loop`：1 费每回合开始触发队首被动 1 次 → 2 次。
- `TeslaCoil`：0 费 3 伤害；每个 Lightning 被动 1 次 → 4 伤害且每个触发 2 次。
- `Thunder`：1 费能力，Lightning Evoke 时对同目标追加 8 → 11。
- `Storm`：1 费能力，每打 1 张 Power 充 1 Lightning → 2。
- `Hailstorm`：1 费能力，回合末有 Frost 则全体 6 → 8。
- `Coolant`：1 费能力，回合开始每一种不同宝珠类型给 2 格挡 → 3。
- `ConsumingShadow`：2 费充 2 Dark，回合末 Evoke 最后方 1 次 → 充 3。
- `Spinner`：1 费能力，每回合能量重置时充 1 Glass。
- `LightningRod`：1 费 4 格挡；接下来 2 次能量重置各充 1 Lightning → 7 格挡。

### 攻击 / 过牌 / 能量
- `Barrage`：1 费 5 伤害 × 当前宝珠数 → 7。
- `CompileDriver`：1 费 7 伤害，按不同宝珠类型数抽牌 → 10。
- `BeamCell`：0 费 3 伤害 + 1 易伤 → 4 伤害 + 2 易伤。
- `GoForTheEyes`：0 费 3 伤害 + 1 虚弱 → 4 伤害 + 2 虚弱。
- `Claw`：0 费 3 伤害；所有 Claw 各 +2/次 → 4 伤害、+3/次。
- `HelixDrill`：0 费 3 伤害 × 本回合已用能量数 → 5。
- `Ftl`：0 费 5 伤害；若打出前本回合已完成牌数 <3 则抽 1 → 6 伤害、阈值 <4（通常即前 3/4 张，含当次判定口径以实机为准）。
- `AllForOne`：2 费 10 伤害，收回弃牌堆所有 0 费非 X 攻击/技能/能力 → 14。
- `Sunder`：3 费 26 伤害；击杀目标回 3 能量 → 34。
- `Synthesis`：2 费 14 伤害，下 1 张 Power 免费 → 20。
- `AdaptiveStrike`：2 费 18 伤害，将自身的 0 费复制品放入弃牌堆 → 23。
- `Uproar`：2 费 6×2，并自动打出抽牌堆 1 张随机攻击 → 8×2。
- `GunkUp`：1 费 4×3，塞 1 Slimed → 5×3。
- `FlakCannon`：2 费 8 伤害 × 非消耗堆状态牌数，随机目标，消耗这些状态 → 11。
- `Skim`：1 费抽 3 → 4。
- `Scrape`：1 费 7 伤害、抽 4，弃掉其中所有**非 0 费牌**（源码同时把 X 费牌纳入弃牌条件）→ 10 伤害、抽 5。
- `Overclock`：0 费抽 2，塞 1 Burn → 抽 3。
- `Reboot`：0 费将手牌放回抽牌堆并洗牌，抽 4，消耗 → 抽 6。
- `Hologram`：1 费 3 格挡，从弃牌堆拿 1 张牌到手，消耗 → 5 格挡且去消耗。
- `Turbo`：0 费 +2 能量，塞 1 Void → +3。
- `Supercritical`：0 费 +4 能量，消耗 → +6。
- `DoubleEnergy`：1 费获得等同当前能量的能量，消耗 → 0 费。
- `Scavenge`：1 费消耗 1 张手牌，下回合 +2 能量 → +3。

### 防御 / 能力 / 状态
- `Leap`：1 费 9 格挡 → 12。
- `BootSequence`：0 费 10 格挡，固有+消耗 → 13。
- `Glacier`：2 费 6 格挡 + 充 Frost → 9。
- `ShadowShield`：2 费 11 格挡 + 充 Dark → 15。
- `FightThrough`：1 费 13 格挡，塞 2 Wound → 17。
- `BoostAway`：0 费 6 格挡，塞 1 Dazed → 9。
- `GeneticAlgorithm`：1 费初始 1 格挡，打出后永久 +3（牌组内也成长），消耗 → 每次 +4。
- `Buffer`：2 费 1 次防止生命损失 → 2 次。
- `EchoForm`：3 费虚无；每回合第 1 张牌额外打出 1 次 → 去除虚无。
- `MachineLearning`：1 费每回合多抽 1 → 固有。
- `CreativeAi`：3 费，每回合抽牌前生成 1 张随机 Power 入手 → 2 费。
- `Feral`：2 费，每回合前 1 张 0 费攻击打出后回手 → 1 费。
- `Subroutine`：1 费，每打 1 张 Power 回 1 能量 → 0 费。
- `SignalBoost`：1 费，下 1 张 Power 额外打出 1 次，消耗 → 0 费。
- `Iteration`：1 费，本回合首次抽到 Status 时抽 2 → 3。
- `Smokestack`：1 费，每次生成 Status 对全体 5 → 7。
- `TrashToTreasure`：1 费，每次生成 Status 随机充 1 宝珠 → 0 费。
- `Compact`：1 费 6 格挡，将手中所有 Status 变为 `Fuel`（0 费 +1 能量、消耗）→ 7 格挡且 Fuel 升级为 +2。

---

## 12. 不确定项与一代常见错误

1. **`Metronome` 循环**：源码只在计数等于 7 的当次造成 30，之后未取模/归零；因此本文按“每场第 7 个宝珠触发一次”理解，是否还有未读到的重置钩子待实机确认。
2. **多人时序**：`Hibernate` 的 Frost 分摊、`EnergySurge`/`Ignition`/`ImitationLearning`/`OneForAll` 的目标与数值只在多人环境完整成立；本文不把其作为单人强度依据。
3. **`Dualcast`/`Quadcast`/`MultiCast` 的队首重复语义**来自 `dequeue:false` 与最后一次才移除的实现；若实机动画或牌面文本另有队列规则，以实际牌面为准，但不要默认它们会依次触发不同宝珠。
4. **`Focus` 对 Dark 的表述**：源码只把 `PassiveVal` 交给 `ModifyOrbValue`，而 `EvokeVal` 直接返回蓄积值；因此不能照搬“Focus 同时给 Dark 激发 +F”的一代直觉。
5. **卡牌中文译名不统一**：例如 `Defragment`、`BiasedCognition`、`Coolheaded` 可能有多个译名；Agent 匹配必须使用英文 ID。
6. **不要套用一代不存在/已重做的牌**：一代常见的 `CoreSurge`、`Consume`、`LockOn`、`HelloWorld`、`Amplify`、`Seek` 均不在本版本 91 张 Defect 池中；一代 `FrozenCore` 也不在遗物源码目录。二代 `AllForOne` 是 2 费 10/14 伤害并回收弃牌堆 0 费牌，`GeneticAlgorithm` 是消耗且永久成长格挡，`Claw` 为所有 Claw 成长，`EchoForm` 为每回合第一张牌额外打出 1 次。
7. **不要把状态牌当可打出防御**：`Burn`、`Dazed`、`Wound`、`Void`、`Wither` 等多为 Unplayable；`Void` 还带虚无，`Wither` 在手牌回合末造成不可格挡伤害。`Compact` 可把 Status 转成 Fuel，但并非所有状态都能被任意消耗效果处理。
8. **解锁与版本落后**：社区 wiki 可能停留在旧版本；若实际数值与本文冲突，优先读取对应版本卡牌的 `CanonicalVars`、`OnUpgrade` 与 `OnPlay`，再以实机牌面复核。
