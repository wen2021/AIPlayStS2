# 《杀戮尖塔2》Necrobinder（缚亡者/死灵缚者）攻略 — 供 AI Agent 解析

## 0. 元信息与解析约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**；数值以本机反编译源码为准 |
| 源码根目录 | `D:\makemod\sthes2\docs\full-decomp` |
| 角色主键 | `Necrobinder`；能量色 `necrobinder`；初始 HP **66**、金币 **99** |
| 卡池 | `NecrobinderCardPool`：**91 张**＝Basic 4 / Common 20 / Uncommon 38 / Rare 27 / Ancient 2 |
| 专属遗物 | `NecrobinderRelicPool`：**8 件**（含起始 `BoundPhylactery`） |
| 解锁 | 源码 `Necrobinder.UnlocksAfterRunAs => Regent`；部分卡/遗物受 Epoch 解锁限制，见 2.6 |

**解析规则**：英文类名/ID 是唯一主键，中文译名仅供检索；数值统一写作 `基础 → 升级后`，费用写在 ID 后。`[源码]` 为直接核对构造函数、Vars、OnPlay/OnUpgrade/Power；`[推断]` 为由源码行为得到的战术结论；`[待实机确认]` 为源码未能完全确定的表现。一切以对局实际牌面描述为最高优先级，禁止把一代死灵/观者机制套到本角色。

---

## 1. 角色基础与起始组件 `[源码]`

| 项 | 数值 / 行为 |
|---|---|
| 初始生命 | **66**（低于 Ironclad 80）；初始金币 99；每回合仍为 3 能量 |
| 初始牌组 | `StrikeNecrobinder` ×4、`DefendNecrobinder` ×4、`Bodyguard` ×1、`Unleash` ×1，共 10 张 |
| 起始遗物 | `BoundPhylactery`：战斗开始召唤 **1 HP** Osty；第 1 回合之外的每次玩家回合能量重置后再召唤/续 1 |
| 初始召唤 | 因而多数战斗开局即有 Osty；它不是每回合自动攻击的传统随从，详见 2.1 |

| 起始卡 | 费/类型 | 准确效果与升级 |
|---|---|---|
| `StrikeNecrobinder` | 1 / 攻击 | 6 伤害（Strike 标签）→ **9** |
| `DefendNecrobinder` | 1 / 技能 | 5 格挡（Defend 标签）→ **8** |
| `Bodyguard` | 1 / 技能 | 召唤或增加 Osty **5 → 7 最大生命**；已存活时改为 +5/+7 最大生命并回等量血 |
| `Unleash` | 1 / Osty 攻击 | 基础 **6 → 9**，另加 `1 × Osty 当前生命` 的伤害；无 Osty 时只播放缺失提示，不造成伤害 |

**起始升级/删牌**：优先 `Bodyguard+`（7 HP 平台）或 `Unleash+`（基础 9），二者随构筑选择；`Unleash` 的额外伤害看**当前 HP**，不是最大 HP，故 Osty 受伤后不要默认它仍有满额爆发。`StrikeNecrobinder` 是首选删除对象；`DefendNecrobinder` 可在有足够防御/召回流后再删。

---

## 2. 专属机制（源码事实）

### 2.1 Osty：召唤物、承伤与死亡 `[源码]`

| 问题 | 答案 |
|---|---|
| 初始属性 | `Osty : MonsterModel`，`MinInitialHp=MaxInitialHp=1`；不会自己行动，移动状态只有 `NOTHING_MOVE`，**没有每回合自动攻击意图** |
| 召唤数值 | `OstyCmd.Summon(amount)`：不存在则创建；死亡实例可复活；存活时 `GainMaxHp(amount)`，即**最大 HP 与当前 HP 都增加 amount**；新召唤/复活设最大 HP=amount 并回满 |
| 占不占敌人位 | 是 `PlayerCmd.AddPet<Osty>` 添加的**玩家方宠物/盟友**，不是敌人，不占敌方输出位；多人时每名玩家可有自己的 Osty |
| 能否被攻击 | 不是被敌人自由选择的普通目标；其核心机制是 `DieForYouPower`：玩家受到的**未格挡、有力量的攻击伤害**改由存活 Osty 承接 |
| 格挡如何计算 | `CreatureCmd.GetDamageResults` 先按**玩家本体**计算格挡，再把剩余未格挡伤害转给 Osty。因此玩家格挡仍先挡；Osty 不是另一层独立格挡，也不会替玩家挡生命流失/非攻击伤害 |
| 死亡 | 伤害超过其 HP 会死亡；`ShouldCreatureBeRemovedFromCombatAfterDeath=false`，尸体保留，不触发玩家死亡/fatal；`Unleash`、`Poke`、`Snap` 等会因缺失而哑火，`Sacrifice` 不能使用 |
| 死亡后 | 不会每回合自动复活；需要再次召唤。`BoundPhylactery` 在非第 1 回合的玩家回合开始会再续 1，故至少下回合有 1 HP；其他来源见下表 |
| 攻击属性 | Osty 攻击使用 `OstyDamageVar`，会读取 **Osty 自身的力量/虚弱**；但 `CalcifyPower` 等也能为其加伤。玩家自己的力量不直接等于 Osty 的力量，除非卡牌/效果另有说明 |
| AoE 行为 | `BoneShards`、`HighFive` 等以 Osty 为攻击者攻击全体；`LegionOfBone` 是多人给所有存活玩家召唤，**单人无收益且 MultiplayerOnly** |

**关键推论**：Osty 的 HP 既是“召唤物血池”，也是 `Unleash`/`Protector`/`Sacrifice` 的资源。不要把所有回血都当作输出：`Spur` 加最大 HP 并治疗，`Bodyguard`/`Afterlife` 等在存活时本质是“增厚”；`BoneShards` 会主动杀死 Osty，`Sacrifice` 也会杀死它。

主要召唤/修复卡：`Bodyguard` 5/7；`PullAggro` 4/5 并给玩家 7/9 格挡；`Afterlife` 6/9（消耗）；`Cleanse` 3/5 并消耗抽牌堆顶 1 张；`Dirge` X 费、每次 +3/+4 并生成 X 张 Soul；`Invoke` 下回合召唤 2/3、下回合 +2/+3 能量；`Reanimate` 20/25（3 费、消耗）；`Spur` +3/+5 最大 HP 并回 5/7（保留）；`NecroMastery` 进场 +5/+8；`DevourLife` 每打出 1 张 Soul 召唤 1/2。

### 2.2 Soul（灵魂）不是独立资源条 `[源码]`

`Soul` 是 **0 费、Token、技能、消耗**牌：打出后抽 **2 → 3** 张；升级只改抽牌数。它没有“灵魂值”计数器，也不是怪物掉落物。

- 生成后通常洗入抽牌堆：`CaptureSpirit`（1 费，3 点**不可格挡、无力量**伤害 + 3/4 张洗入）、`GraveWarden`（8/11 格挡 + 1 张）、`Reave`（10/13 伤害 + 1 张；升级生成的 Soul 已升级）、`Severance`（13/18 + 3 张，分别进抽牌堆/弃牌堆/手牌）、`Dirge`。
- `Seance`：把抽牌堆中至多 1 张牌转化为 Soul；升级 0 费。转化会减少原牌，不是复制。
- 弃牌/消耗收益：`SoulStorm` 造成 **9 + 4×消耗堆中 Soul 数 → 9 + 6×**；`Haunt` 每打 1 张 Soul，随机敌人受 7/9 不可格挡、无力量伤害；`DevourLife` 每打 Soul 召唤 1/2 HP；`NecroMastery` 是 Osty 受伤时对全体反伤。
- 不要为“囤灵魂”而不打 Soul：它本身是 0 费抽 2，通常应立即用来找关键牌；只有需要控制消耗堆数量/等 `SoulStorm` 时才保留顺序。

### 2.3 Doom（末日）：阈值斩杀，不是持续伤害 `[源码]`

`DoomPower` 是可叠加 debuff；判定为 **目标当前 HP ≤ Doom 层数**时死亡。它不是“每层每回合掉 X 血”，也没有固定倒计时数字。

- 敌方 Doom 在**敌方回合结束**结算（`BeforeSideTurnEnd` 检查并 `DoomKill`）；满足条件即直接击杀，绕过普通 HP 伤害与格挡。多名同侧面目标会一起处理。
- 因此一般流程是：叠 Doom → 敌人完成本轮行动 → 回合末若仍满足 `HP ≤ Doom` 才死。**不要默认它在回合开始斩杀**；若要避免本回合攻击，需在其行动前用普通伤害压到阈值，或直接用 `EndOfDays` 立即处决。`UndyingSigil` 的提前触发未见代码实现。
- `EndOfDays` 是例外：施加 29/37 后立即对已满足阈值者执行 `DoomKill`，不是纯等待。
- `BlightStrike`：造成 8/10 伤害，并施加等于本次 `TotalDamage`（含被格挡部分）的 Doom；是最稳定的“攻击转 Doom”。
- `Scourge` 13/16 + 抽 1/2；`NegativePulse` 全体 7/11 + 自身 5/6 格挡；`Deathbringer` 全体 21/26 Doom + 1 虚弱；`Oblivion` 3/4，并给目标同层 `OblivionPower`：本回合你每打 1 张牌后，按打牌前记录的层数再追加一次 Doom，敌方回合结束移除。
- `Countdown`：每回合开始向随机存活敌人施加 6/9 Doom（不是所有敌人）。`ReaperForm`：你的攻击与 Osty 攻击造成实际 `TotalDamage > 0` 时，施加“该次总伤害 ×1”的 Doom；能力量为 1，未见升级倍率提升，升级为保留。
- `TimesUp`：2 费，造成 `0 + 1×目标当前 Doom 层数` 的伤害（升级获得保留）；它是普通攻击，不会清空 Doom。
- `NoEscape`：1 费，实际施加 `10 + 5×floor(目标当前 Doom/10)` 层；升级把基础值 10→15，即 `15 + 5×floor(...)`。例：目标已有 30 Doom 时，基础/升级分别再 +25/+30。它是额外 Doom，不是直接伤害，也不清空原层数。
- `BookRepairKnife`：每个被 Doom 击杀且允许触发 fatal 的敌人回 3 HP；`UndyingSigil`：商店专属，使你对“当前 HP ≤ 其 Doom”的敌人所受攻击伤害 ×0.5。其源码注释还称会让 Doom 提前到敌方回合开始，但 v0.114 全源码除该遗物自身外无调用点，`DoomPower` 也只在敌方回合结束检查，**当前反编译实现未见提前触发**。

### 2.4 墓地、虚无、弃牌与“Debilitate” `[源码]`

- 本角色没有独立“墓地资源条”。所谓墓地实际是 **弃牌堆 + 消耗堆 + 本场历史记录**：`Dredge` 从弃牌堆选至多 3 张入手、自身消耗，升级获得保留；`Graveblast` 4/6 伤害并从弃牌堆选 1 张入手，**升级移除消耗**；`Fetch` 是 Osty 3/6 伤害，本回合首次打出时抽 1；`DeathMarch` 每“非起手抽到”的牌 +4/+6 伤害（基础 8/9）；`PullFromBelow` 每本场已打出的虚无牌增加 1 段 5/7 伤害。
- `Bury` 只是 4 费 52/63 伤害，**不埋葬、不操作墓地**；不要按名字脑补。
- `Debilitate` 不是“虚弱化”新状态：造成 10/12 伤害并施加 2/3 层 `DebilitatePower`。持续期间，目标的易伤倍率变为 `1.5 + (1.5−1)=2.0`，目标造成的虚弱倍率变为 `0.75−(1−0.75)=0.5`；在目标回合结束递减。即**敌人更吃易伤、敌人的虚弱更弱？注意：该效果作用于“目标造成的攻击”，目标是敌人，所以是敌人自己的虚弱从 0.75 进一步降到 0.5**。
- 常规易伤仍为 ×1.5、虚弱仍为 ×0.75，持续层数在敌方回合结束递减。`Putrefy` 同时施加 2/3 虚弱与易伤并消耗；`Fear` 7/8 + 1/2 易伤但虚无；`HighFive` 全体 Osty 11/13 + 2/3 易伤。
- `SculptingStrike` 会把手中 1 张非虚无牌变为虚无；`Veilpiercer` 10/13 伤害并给 1 层效果，使手牌/出牌区虚无牌费用变 0，每打 1 张虚无牌减 1 层。`SpiritOfAsh` 在打出虚无牌时给 4/5 格挡；`Pagestorm` 每抽到 1 张虚无牌抽 1 张；`Eidolon` 自动打出消耗堆中所有带虚无且非不可打出的牌，升级减 1 费。

### 2.5 其他容易误读的机制 `[源码]`

- `Eradicate` 是 **X 费、保留、11/14 伤害 ×X 段**，不是 0 费固定伤害。
- `Dirge` 同样为 X 费；`BansheesCry` 初始 9 费、全体 33，每场历史中每打出 1 张虚无牌，其费用 −2（打出虚无牌后也继续 −2），升级变 7 费。
- `Sacrifice` 1 费（升级 0）、保留：杀死 Osty，获得 **Osty 最大 HP ×3** 格挡；不看当前 HP。
- `NecroMastery`：Osty 每次失去 HP，对全体敌人造成等量 ×1 的不可格挡、无力量伤害；不是“Osty 攻击时”。
- `SicEm`：Osty 5/6 伤害，并给目标 3/4 层；此期间 Osty 每次攻击该目标，就给 Osty 回/加 3/4 最大 HP（通过 `Summon`），目标回合结束移除。
- `Friendship`：-2 力量（升级 -1），换 **+1 最大能量（本场持续）**；不是每回合临时能量。
- `Neurosurge`：0 费能力，立即 +3/+4 能量、抽 2；每回合开始给自己施加 3 层 Doom。属于高风险资源牌，不能在低 HP 时无脑打。
- `ForbiddenGrimoire`（Ancient）：2 费（升级 1）、Eternal；战斗结束额外给 1 次删牌奖励，可重复拿取的收益按层数累计。
- `Protector`（Ancient）：1 费，`10/15 + 1×Osty 最大 HP` 的 Osty 伤害；升级还减 1 费。

### 2.6 多人限制与解锁 `[源码]`

- **MultiplayerOnly，单人不要规划**：`LegionOfBone`、`Soulbound`、`GlimpseBeyond`、`Underworld`、`Cacophony`。
- Epoch 未解锁时从卡池移除：`Scourge`、`Oblivion`、`Countdown`；`Afterlife`、`Sacrifice`、`Calcify`；`SculptingStrike`、`Veilpiercer`、`BansheesCry`。对应专属遗物锁：`BoneFlute`、`FuneraryMask`、`BookRepairKnife`；`IvoryTile`、`BigHat`、`Bookmark`。若账号进度不足，奖励中不会出现。
- 与一代差异：没有一代死灵的疾病/尸爆/亡灵大军体系，也没有观者的姿态/杂念/神格；Soul 是具体 token，Doom 是阈值处决，Osty 是承伤宠物，三者不能混为“灵魂数/召唤物数量”。

---

## 3. 核心流派（按实际卡池）

> 通用原则：66 HP 不支持长期卖血；最好围绕“**Osty 血池与输出 / Doom 阈值 / 虚无与 Soul 循环**”选一条主线，副线只拿高质量单卡。卡组先保持 20–26 张。

### 3.1 Osty 养成 / 召唤输出流 — 最贴合角色

**核心**：`Bodyguard`、`PullAggro`、`NecroMastery`、`Calcify`、`SicEm`、`Reanimate`；终结为 `Protector`、`Unleash`、`Squeeze`、`Rattle`。

| 位置 | 单卡与数值 |
|---|---|
| 血池基石 | `Bodyguard` 5/7、`PullAggro` 4/5 + 7/9 格挡、`Spur` 3/5 + 回 5/7、`Reanimate` 20/25 |
| 输出放大 | `Calcify`：Osty 攻击 +4/+6 伤害；`NecroMastery` 2 费 + 5/8 HP，Osty 受伤反伤全体；`SicEm` 攻击后每次 Osty 命中回血 |
| 攻击牌 | `Poke` 0 费 6/9；`Snap` 7/10 并给 1 张手牌保留；`Flatten` 12/16，Osty 攻击过则本回合 0 费；`Rattle` 7/9，段数为 `1 + 本回合 Osty 已攻击次数`；`Fetch` 3/6，首次打出抽 1；`Squeeze` 25/30 + 5/6×牌组其他 Osty 攻击牌数 |
| 群攻/终结 | `BoneShards` 全体 9/12 + 自身 9/12 格挡，随后杀死 Osty；`HighFive` 全体 11/13 + 2/3 易伤；`Protector` 按最大 HP 加伤；`Unleash` 按当前 HP 加伤 |

**节奏**：前期用 `Bodyguard`/`PullAggro` 把 Osty 堆到 10–20 HP，再用 0 费 `Poke`、`Fetch`、`Flatten` 触发 `Calcify`/`SicEm`。`Rattle` 在连续 Osty 攻击后段数快速增加，应放在最后。`BoneShards` 是“AOE + 格挡 + 自杀”的爆发，打完要接重新召唤；不要在没有召唤牌时先交。

**弱点**：Osty 死亡后一半攻击牌哑火；高段多段攻击会快速消耗其 HP（伤害由 Osty 承接）；`Squeeze` 需要牌组构建而非随手拿。**过渡**：`Poke`/`Snap`/`Unleash` + 普通防御；没有 `Calcify`/`NecroMastery` 时不要拿太多高费 Osty 牌。

### 3.2 Doom 处决 / 减益压制流 — 对高 HP Boss 最有价值

**核心**：`BlightStrike`、`Scourge`、`NegativePulse`、`Deathbringer`、`Countdown`；终结 `EndOfDays`、`TimesUp`、`ReaperForm`、`Oblivion`。

- 普通叠层：`Scourge` 13/16 带抽牌，`NegativePulse` 全体 7/11 并给 5/6 格挡，`Deathbringer` 全体 21/26 + 虚弱，`BlightStrike` 将本次总伤害转 Doom。
- 成长：`Countdown` 每回合随机 6/9；`ReaperForm` 把你和 Osty 的攻击总伤害转 Doom，适合多段；`Shroud` 在你施加 Doom 时给 3/4 格挡。
- 斩杀：`EndOfDays` 3 费全体 29/37 并立即处决已达标者；`TimesUp` 2 费按目标 Doom 层数打伤害；`NoEscape` 追加 `10/15 + 5×floor(Doom/10)`，是高效再叠层而非斩杀线倍数。
- 扩散：`Misery` 7/9 伤害，把目标身上的**所有非临时 debuff 层数复制给其他敌人**（不复制到主目标），升级保留。可把 Doom、虚弱、易伤等一起扩散，是多敌人战的稀有核心。
- 防御：`DeathsDoor` 6/7 格挡 1 次；若本回合你施加过 Doom，则改为共 3 次（18/21）。先 `Scourge`/`BlightStrike` 再打等于高额防御。

**强势期**：拿到 `BlightStrike` + 任一 Doom 源即可启动；`Countdown`/`ReaperForm` 后长战很强。**弱点**：Doom 通常等敌方回合末才处决，面对限时/吞噬机制不能只等阈值；对免疫/特殊复活 Boss 需确认。**过渡**：用 `Putrefy`、`Fear`、`Debilitate` 的易伤提高普通伤害，Doom 作为副输出，不强求每张牌都叠层。

### 3.3 虚无 / 多段连打流 — 高操作上限

**核心**：`SculptingStrike`、`Veilpiercer`、`Pagestorm`、`SpiritOfAsh`、`CallOfTheVoid`、`Eidolon`；输出 `PullFromBelow`、`BansheesCry`、`Eradicate`、`Lethality`。

- `Veilpiercer` 让虚无牌免费，是启动器；`Pagestorm` 抽到虚无牌时继续抽，形成连锁；`SpiritOfAsh` 提供每次打虚无牌 4/5 格挡。
- `CallOfTheVoid` 每回合开始把 1 张随机非基础/非 Ancient 牌变为虚无加入手牌；升级固有。它提供燃料但也会让牌在回合末消耗，需用 `SpiritOfAsh`/`Eidolon` 回收价值。
- `PullFromBelow` 的段数按**本场已打出的虚无牌总数**成长，不是本回合；`BansheesCry` 的费用按本场虚无出牌数下降；`Eidolon` 重做消耗堆中的虚无牌，适合在多张 `Defile`/`Fear`/`EnfeeblingTouch` 被消耗后清场。
- `Lethality` 1 费能力、虚无：本回合第一张攻击牌伤害 +50%/+75%（源码按本回合攻击出牌历史判断，重复打出/回放有额外限制）。应把最大单发放在它之后、其他攻击之前。

**弱点**：虚无牌回合末未打出会消耗，随机生成可能失控；`Eidolon` 会自动打出，不能指定目标/顺序。**过渡**：只拿 `Fear`、`Defile`、`Parse` 等高质量虚无牌，不硬凑数量；没有 `Veilpiercer`/`Pagestorm` 时按普通节奏打。

### 3.4 Soul 循环 / 消耗爆发流

**核心**：`CaptureSpirit`、`GraveWarden`、`Reave`、`Severance` 生成 Soul；`DevourLife`、`Haunt`、`SoulStorm` 转化；`Dredge`、`Graveblast` 做弃牌堆回收。

- Soul 本身 0 费抽 2/3，因此这是“生成牌 → 过牌 → 触发消耗”的引擎，不是攒某种资源条。
- `DevourLife` 1 费能力：每打 Soul 给 Osty +1/2；与 `Severance` 一次给 3 张、`Dirge` 一次生成 X 张配合最好。
- `Haunt` 每打 Soul 随机 7/9 不可格挡伤害；多 Soul 时相当于连续随机补刀，不能指定残血。
- `SoulStorm` 按**消耗堆中的 Soul 数**加伤，基础 9，每张 +4/+6。Soul 打出后消耗，故先打 Soul 再打它；它不吃“手牌/牌组 Soul 数”。
- `SpiritOfAsh`、`ForgottenSoul`（通用事件遗物）可把消耗转为防御/伤害；`Dredge+` 保留可回收关键牌，但会消耗自身。

**弱点**：生成牌污染牌组/抽牌堆，没抽到 Soul 时引擎停转；`Seance` 转化原生牌会进一步压缩非 Soul 牌。**过渡**：`CaptureSpirit` 前期兼有 3 点不可格挡伤害与过牌，单卡可用；不要为了 `SoulStorm` 提前拿大量生成牌。

### 3.5 能量 / 大后期控制流（混合体系）

**核心**：`Friendship`、`Demesne`、`Neurosurge`、`BorrowedTime`、`Delay`、`IvoryTile`；终端 `Bury`、`Reap`、`Eradicate`、`TheScythe`、`Transfigure`。

- `Friendship` 用 2/1 永久力量换每回合 +1 能量，适合多段/高费牌组；`Demesne` 3 费（升级 2）、虚无，出场后每回合 +1 最大能量且多抽 1。
- `BorrowedTime` 1 费立即 +4/+6 能量，但本回合其余所有牌费用 +1，回合末移除；适合当回合打一套，而不是先打其他牌再开。
- `Neurosurge` 0 费 +3/+4 能量、抽 2，却每回合给自己 3 Doom；只适合能快速结束或能处理自身血量的阵容。
- `Transfigure` 选 1 张手牌：本战斗费用 +1、回放次数 +1；升级移除消耗。适合给 0 费高频攻击/`Soul` 增加回放，但 +1 费可能破坏 0 费组合。
- `TheScythe` 2 费 13 伤害、消耗；每次打出后本场永久 +5/+7 伤害，并同步到牌组版本。属于长线成长，不是每局必拿。
- `Bury` 4 费 52/63、`Reap` 3 费 27/33 且保留，是简单高效的高费终结；没有能量支撑时会卡手。

---

## 4. 选牌、升级、删牌硬规则

### 4.1 优先级

| 层级 | 卡牌 |
|---|---|
| 看到就拿/高优先 | `CaptureSpirit`、`Scourge`、`BlightStrike`、`Bodyguard`、`PullAggro`、`GraveWarden`、`DrainPower`、`Putrefy`、`Deathbringer`、`NegativePulse` |
| 流派核心 | `Calcify`、`NecroMastery`、`SicEm`、`Countdown`、`ReaperForm`、`EndOfDays`、`Veilpiercer`、`Pagestorm`、`DevourLife`、`Haunt`、`Friendship`、`Demesne` |
| 高质量功能 | `Dredge`、`Graveblast`（升级后）、`DanseMacabre`、`Shroud`、`DeathsDoor`、`Delay`、`Wisp`、`Undeath`、`Misery`、`TimesUp`、`SpiritOfAsh` |
| 视牌组拿 | `Bury`、`Reap`、`TheScythe`、`SoulStorm`、`Squeeze`、`Rattle`、`BoneShards`、`Sacrifice`、`Reanimate`、`Eidolon`、`Seance`、`Transfigure`、`BansheesCry` |
| 通常不拿/谨慎 | `Neurosurge`（自 Doom）、`SharedFate`（自己也掉力量）、`EnfeeblingTouch`（仅临时减攻且虚无）、`Cleanse`（随机消耗抽牌堆顶）、`Cacophony` 等多人牌、过多纯生成 Soul 牌 |

### 4.2 可执行规则

1. **先保证前期公式**：1 张直接伤害 + 1 张格挡 + 1 个召唤/Doom 来源。第 1 幕前中期不要拿 3 张以上高费能力。
2. 牌组 >26 张后，只拿能明确替代现有卡或形成引擎的牌；>30 张时普通奖励基本跳过。Soul 是 token，不计入初始牌组厚度的长期问题，但会稀释当回合抽牌。
3. `Bodyguard`、`PullAggro` 同类召唤牌合计约 2–4 张；`Scourge`/`BlightStrike` 等 Doom 源约 2–3 张；不要 5 张以上却没有终结。
4. 没有 Osty 回复/再召唤时，最多 1 张 `BoneShards`/`Sacrifice`；两者同时多时先确保 `Bodyguard`/`Reanimate`/`Spur`。
5. **删除顺序**：`StrikeNecrobinder` → 多余 `DefendNecrobinder` → 后期低效 `Poke`/`Fear`/重复功能牌。商店删 Strike 优先于买边缘卡；`ForbiddenGrimoire` 的额外删牌奖励优先用于删基础攻击。
6. **升级默认顺序**：`Bodyguard` 或 `Unleash`（按流派）→ `BlightStrike`/`Scourge` → `CaptureSpirit` → 主防御牌 → 流派引擎。
   - 召唤流：`Bodyguard+`、`PullAggro+`、`Calcify+`、`SicEm+`、`Rattle+`、`Protector+`。
   - Doom 流：`Scourge+`、`NegativePulse+`、`Deathbringer+`、`EndOfDays+`、`Countdown+`、`BlightStrike+`。
   - Soul/虚无：`CaptureSpirit+`、`GraveWarden+`、`Dredge+`（保留）、`Seance+`（0 费）、`Veilpiercer` 升级只加伤害，`Pagestorm+`（1 费）。
   - 能量流：`Friendship+`（少扣力量）、`Demesne+`（2 费）、`BorrowedTime+`（+6）、`Neurosurge+`（+4 能量）。
7. **血量纪律**：66 HP 且没有 Ironclad 的战后 6 回血；HP <35% 时优先休息/防御，`Neurosurge`、`SharedFate` 只在本回合能终结或已确认致死伤害可承受时使用。Doom 处决不回血，除非有 `BookRepairKnife`。

---

## 5. 遗物

### 5.1 专属 8 件 `[源码]`

| 遗物 | 稀有度 | 准确效果 / 评价 |
|---|---|---|
| `BoundPhylactery` | Starter | 开战 1 HP Osty；非第 1 回合的玩家回合开始再召唤/续 1。保证下限，但 1 HP 很快会死 |
| `BoneFlute` | Common | 你的 Osty 攻击命令完成后，你获得 **2** 格挡（无力量）；源码按整张攻击牌的 `AttackCommand` 触发，不是每段伤害都触发。召唤流优质防御 |
| `BookRepairKnife` | Uncommon | 每个被 Doom 击杀且允许 fatal 的敌人回 **3** HP；多目标可叠加。Doom 流续航核心 |
| `FuneraryMask` | Uncommon | 第 1 回合抽牌前，把 **3 张 Soul** 洗入抽牌堆。提供开局过牌与 Soul 触发，但不是直接入手 |
| `IvoryTile` | Rare | 打出时费用值 **≥3** 的牌后 +1 能量；按牌打出时的费用而非实际支付能量，自动打出 3 费牌也计入。高费/大卡组收益高 |
| `BigHat` | Rare | 第 1 回合开始时，随机把 **2 张**本角色虚无牌加入手牌。开局引擎强，但随机且可能回合末消耗 |
| `Bookmark` | Rare | 回合弃牌/保留结算后，若保留了费用 >0 的牌，随机 1 张本次费用 −1（直到打出）。配合 `Sacrifice`、`Spur`、`Reap`、`Eradicate` 等保留牌 |
| `UndyingSigil` | Shop | 对当前 HP ≤ 其 Doom 层数的敌人，你受到的攻击伤害 ×**0.5**；注释所称“Doom 提前到敌方回合开始”未见调用，见 12.1。Doom 流减伤可用 |

> 另有事件遗物 `PhylacteryUnbound`：开战 **5** HP、每回合开始 **2** HP 召唤/增厚；它**不在** `NecrobinderRelicPool`，由 `TouchOfOrobas` 等事件把 `BoundPhylactery` 替换而来，不要当作普通专属掉落。

### 5.2 通用关键遗物（按功能）

| 功能 | 优先遗物与理由 |
|---|---|
| 能量 | `Lantern`（首回合 +1）、`HappyFlower`（每 3 回合 +1）、`IceCream`（能量保留）、`ChemicalX`（X 费牌 +2 段/次，`Dirge`/`Eradicate`）；`IvoryTile` 见上 |
| 防御/血量 | `Anchor` 开局 10 格挡、`Orichalcum` 回合末无格挡 +6、`HornCleat` 第 2 回合 +14、`CaptainsWheel` 第 3 回合 +18、`BloodVial`、`MeatOnTheBone`、`LizardTail` |
| 多段/攻击 | `PenNib` 每第 10 次攻击伤害 ×2、`Nunchaku` 每 10 张攻击牌 +1 能量、`OrnamentalFan` 每 3 张攻击牌 +4 格挡、`Shuriken` 每 3 张攻击 +1 力量；Osty 攻击是否计入按具体 relic hook，勿默认全部触发 |
| 抽牌/出牌 | `UnceasingTop` 手牌打空抽 1、`MummifiedHand` 打能力后随机手牌本回合免费、`BagOfPreparation` 首回合多抽、`GremlinHorn` 敌人死亡 +1 能量并抽 1 |
| 消耗/虚无 | `JossPaper` 每消耗 5 张抽 1、`BurningSticks`、`ForgottenSoul`（事件，每消耗 1 张随机敌人受 1 无力量伤害）、`CharonsAshes` 若在当前共享池可用则按其原效果 |
| 生命流失 | `TungstenRod`：你受到的 HP 流失/伤害在 Osty 结算后 −1（最低 0），可减轻自伤；`BeatingRemnant`：你每回合未格挡 HP 损失最多 20（按回合累计），对 66 HP 是防秒杀保险 |
| 力量 | `Vajra` 开战 +1、`Girya` 休息举重、`SlingOfCourage` 精英战后/战前效果、`Akabeko` 首回合 +8 Vigor；Osty 是否享受玩家力量须看具体来源 |

---

## 6. 三幕阶段、商店、休息与地图

### 6.1 第一幕：先活下来，再确定引擎

1. 前 3 战拿 `CaptureSpirit`/`BlightStrike`/`Scourge` + `GraveWarden`/`PullAggro` 等；不要同时铺 Soul、虚无、Doom、Osty 四条线。
2. Osty 初始仅 1 HP，`BoundPhylactery` 的续 1 不能当作可靠承伤；前期仍按玩家自己的格挡计算伤害。`Bodyguard` 后再考虑卖 Osty 承伤。
3. 精英：HP ≥70%、有 2 张以上有效防御与明确输出时再打；66 HP 不适合连续卖血。`BookRepairKnife` 只有 Doom 能稳定击杀时才提高优先级。
4. 商店：删 1–2 张 Strike；其次买能量遗物/高质量核心。`UndyingSigil`、`VitruvianMinion` 等商店货先看是否匹配，后者只增幅 `CardTag.Minion` 牌，而本角色常规 Osty 攻击多为 `OstyAttack`，**不要误买为召唤流翻倍**。
5. Boss 前：至少 1 个群攻/多目标答案（`NegativePulse`、`Deathbringer`、`HighFive`、`BoneShards`、`Sow`），并保留一张高费防御。

### 6.2 第二幕：压缩牌组，补齐 AoE 与爆发

- 把前期低效攻击替换为 Doom/Osty/虚无其中一条线的核心；商店继续删 Defend/Strike，目标 22–26 张。
- 第二幕多目标与召唤物战增多：`Misery` 复制 debuff、`NegativePulse` 全体 Doom、`HighFive`/`BoneShards` 的价值上升。
- 面对塞状态牌/抽牌惩罚，保留 `Dredge`、`Graveblast`、`CaptureSpirit` 等少量过滤；不要把 Soul 生成当成净化状态。
- HP <45% 且下一场是精英/Boss 前，优先休息；有 `BookRepairKnife` 且能稳定 Doom 击杀时可更激进。

### 6.3 第三幕：引擎闭环与药水保留

- 至少要有：稳定召唤/再召唤、每回合防御、可在 2–3 回合内打出的斩杀。`EndOfDays`、`TimesUp`、`Squeeze`、`Protector`、高成长 `TheScythe` 都可承担终结，但不要全拿。
- 对 Boss 的单次 35–45 伤害，提前留 `DeathsDoor`（先施加 Doom 可 18/21 格挡）、`Sacrifice`（高 Osty 最大 HP 时）、`Melancholy`（13/17 格挡；进入弃牌堆后本场费用 −1）或药水。
- 进阶 10 的第三幕双 Boss 要分摊药水；`Neurosurge` 的自 Doom 在连续 Boss 中尤其危险。

---

## 7. Boss 的 Necrobinder 向对策

> HP 为 `基础 / ToughEnemies`，均核对怪物源码；机制为精简版。通用：Osty 只承接玩家**未格挡的攻击伤害**，所以“玩家格挡 + Osty 血池”要一起算；AoE 若规则上直接攻击玩家，同样先过玩家格挡，不能假定 Osty 替所有目标各挡一次。

### 7.1 第一幕

| Boss | HP | 本角色动作建议 |
|---|---|---|
| `Vantom` | 173/183 | `Slippery` 使每伤最多掉 1 HP：用 `Poke`、`Rattle`、`Eradicate` 等多段，而非只靠 `Bury`。Osty 多段攻击也能剥层；第 3 回合前留满玩家格挡，别指望 1 HP Osty 救命。准备回合铺 `Calcify`/`Countdown`。 |
| `CeremonialBeast` | 252/262 | 二阶段 `Ringing` 每回合只能打 1 张牌：提前把能量集中到一张高价值牌（`EndOfDays`/`Bury`/`Sacrifice`），不要规划多段连打。`Doom` 可在其眩晕/阶段转换前后压血，但阶段机制可能限制直接击杀，留 `BoneShards` 作爆发。 |
| `TheKin` | 神官 190/199 + 信徒 | 用 `TimesUp`、`Squeeze`、`BlightStrike` 直杀神官；`NegativePulse`/`Deathbringer` 只负责群体 Doom/虚弱。信徒死亡不结束，别把 `EndOfDays` 浪费在可复活/非主目标上。Osty 承伤可帮吃神官攻击，但玩家仍需挡多段。 |
| `WaterfallGiant` | 240/250 | 击杀后仍有爆炸/眩晕流程：**杀死那一回合仍要留格挡或高 Osty HP**。Doom 处决不能省略后续防御；`Sacrifice` 可在确认不需要 Osty 输出时提供大格挡。 |
| `SoulFysh` | 211/221 | `Beckon` 留在手牌会造成不可格挡伤害，不能靠 Osty 承接；用打出/消耗处理。`FADE` 无敌/无形窗口铺 `Countdown`、`NecroMastery`、`Friendship`，Doom 层数是否保留以实际状态为准。 |
| `LagavulinMatriarch` | 222/233 | 沉睡期不要用小攻击误醒；可铺 `NecroMastery`/`Calcify`/`ReaperForm`。醒来后她会削力量，Osty 攻击同样可能被削弱；用 Doom 与固定伤害降低对力量的依赖。 |

### 7.2 第二幕

| Boss | HP | 本角色动作建议 |
|---|---|---|
| `TheInsatiable` | 321/341 | `Sandpit` 归零即吞噬，格挡和 Osty 都不能救；纯竞速。`Countdown` 的随机 Doom 不可靠，优先 `BlightStrike`/`ReaperForm`/`EndOfDays` 的直接阈值与高爆发。`FranticEscape` 会涨价，非必要不打。 |
| `KnowledgeDemon` | 379/399 | 其 30 回血会拖长战，利于 `Countdown`/`ReaperForm` 但不利于耗尽资源；惩罚选少抽牌而非持续掉血。被限制出牌数时改用 `Bury`、`EndOfDays`、`Sacrifice` 等少而高价值的牌。 |
| `KaiserCrab` | 209/219 + 199/209 | 尽量同回合双杀：`NegativePulse` + `Deathbringer` + `EndOfDays` 或 `HighFive`/`BoneShards`。若先杀一只，另一只 +6 力量/+99 格挡，下回合不要省防御；Osty 可能承接激光的未格挡部分。 |

### 7.3 第三幕

| Boss | HP | 本角色动作建议 |
|---|---|---|
| `Queen` | 400/419 + 聚合体 199/211 | 先杀聚合体；它是敌方 Minion，不是 Osty。`Bound` 限制每回合 Bound 牌打出数，Soul 若是在被施加 Bound 后生成也可能受限；用 0 费 Soul/`Wisp` 前先看词缀。99 层易伤期间用 `DeathsDoor`/`Sacrifice`/`BoneFlute` 保住本体与 Osty。 |
| `TestSubject` | 100/111 → 200/212 → 300/313 | 一阶段少打技能（`Enrage` 每技能 +力量），多用 `BlightStrike`/`Poke`/`Unleash`。二三阶段留 `EndOfDays`/`Squeeze`；无形窗口铺能力。Wound/Burn 是牌组/生命问题，Osty 不能替你承受手牌状态伤害。 |
| `Aeonglass` | 512/535 | `Artifact` 3 先用 `Scourge`/`Putrefy`/`Fear` 等多段/多来源 debuff 破；`Doom` 能否被 Artifact 挡以实际施加日志为准。少打低价值牌控制 Wither，`Dredge`/`Graveblast` 不能消耗手牌 Wither；需要真正的消耗/弃牌手段。长战适合 `Countdown`，但 512 HP 仍需普通输出补足。 |

---

## 8. 精英对策

| 精英（幕） | HP | Necrobinder 动作 |
|---|---|---|
| `BygoneEffigy`（1） | 127/132 | `Slow` 使每打 1 牌后本回合攻击受伤增加：少打多段小牌，把 `Squeeze`/`Bury`/`TimesUp` 放前面；`Debilitate` + 易伤可放大单发。 |
| `Byrdonis`（1） | 81–84/90 | 每回合成长，优先 `Scourge`+`BlightStrike` 快速压血；虚弱降低其俯冲伤害，Osty 可吃未格挡部分但别让它无召唤地死掉。 |
| `PhrogParasite`（1） | 61–64/66–68 | 留 `NegativePulse`/`HighFive`/`BoneShards` 给死亡后的小 Wriggler；Doom 可同时给本体与小怪叠，但别让随机 `Haunt` 伤害浪费在小怪上。 |
| `PhantasmalGardeners` ×4（1 码头） | 各 26–31/27–32 | 首击获格挡，多用多段剥层再用大伤害；`Misery` 可把 Doom 扩散到多只，`NegativePulse` 是高效全体来源。 |
| `SkulkingColony`（1 码头） | 75/80 | 每方回合最多受 20 未格挡伤害，别交 `Squeeze`/`Eradicate` 全部爆发；`BlightStrike` 的 Doom 按总伤害计算但普通伤害被 cap，Doom 仍可按回合累积，具体阈值收益优先。 |
| `TerrorEel`（1 码头） | 140/150 | HP ≤70/75 受伤后眩晕并给 99 易伤：把 `Squeeze`/`EndOfDays` 留在该窗口；若未斩杀，接下来的攻击可能致命，提前用 `Sacrifice` 或保留召唤牌。 |
| `Decimillipede` ×3（2） | 各 40–46/46–52 | 死亡后可复活，不必追求平均群伤；逐个用 `TimesUp`/`BlightStrike` 压杀，Doom 处决与复活交互需以实战为准，预留单体伤害处理复活节段。 |
| `Entomancer`（2） | 145/165 | 攻击命中会塞 Dazed：少用 `Rattle`/`Eradicate` 多段，改用 `Bury`/`Squeeze`/`TimesUp` 或少次高伤；`Countdown`/`Haunt` 的非攻击伤害不依赖攻击牌命中。 |
| `InfestedPrism`（2） | 161/171 | 技能牌被 `Tainted`，多走攻击与能力；但 `Scourge`/`NegativePulse` 仍是 Doom 源，需评估污染代价。`Doom` 可绕过其部分攻击反击。 |
| `KnightGang`（3） | 101/108、93/97、82/89 | 先处理 SpectralKnight 的全体 Hexed（虚无）与 MagiKnight 的升级移除；`Eidolon` 在全牌虚无时可能提前耗掉关键牌，不要盲目打出。`Misery` 扩散 debuff 很强。 |
| `MechaKnight`（3） | 300/320 | 当 Boss 打：重斩前留 `DeathsDoor`/`Sacrifice`/药水；Burn 直接进手牌，不能由 Osty 承接。`Countdown`/`ReaperForm` 适合长战，但要在蓄力回合爆出足够伤害。 |
| `SoulNexus`（3） | 234/254 | 多段法术伤害较高，保持玩家格挡而非只堆 Osty；`Putrefy`/`Debilitate` 降低其输出，`BookRepairKnife` 若 Doom 击杀可回血。没有特殊机制，按正常资源循环打。 |

---

## 9. Agent 决策规则（if-then）

### 战斗中

1. **if 目标 HP ≤ 当前 Doom**：不要继续无意义叠 Doom；判断能否用 `EndOfDays` 立即处决，否则规划本回合防御，按当前源码等其回合末死亡；`UndyingSigil` 的提前触发未证实。
2. **if 目标 HP > Doom**：`TimesUp` 可按 Doom 层打直接伤害；需要快速抬高斩杀线时用 `NoEscape`（基础/升级 `10/15 + 5×floor(Doom/10)`）。Doom 斩杀线按**当前 HP**，不是最大 HP，也不看格挡。
3. **if Osty 不存在/死亡**：优先 `Bodyguard`/`PullAggro`/`Spur`/`Reanimate`；此时 `Unleash`、`Poke`、`Fetch`、`Snap`、`Flatten`、`Rattle`、`Squeeze`、`Protector` 都无伤害，`Sacrifice` 不可用。不要把这些牌计入斩杀。
4. **if Osty 存活但 HP 很低**：先区分“需要它承伤”还是“准备引爆”。需要承伤则 `Bodyguard`/`Spur`/`SicEm` 增厚；要打 `BoneShards`/`Sacrifice` 则必须预留再召唤，且不要在 Osty 死后继续规划依赖它的连击。
5. **if 玩家有格挡**：格挡先于 Osty 承伤结算；预估 `剩余未格挡伤害 = 总攻击伤害 − 玩家格挡`，只有这部分会转给 Osty。不要把 Osty HP 与玩家格挡简单相加为一个始终有效的总盾。
6. **if 本回合已对目标施加 Doom**：`DeathsDoor` 从 6/7 格挡变为 3 次；顺序应为先 Doom 源、后 `DeathsDoor`。
7. **if 走 Osty 连击**：顺序 `Flatten` 入场/首次攻击减费 → 0 费 `Poke`/`Fetch` → 多次 Osty 命中触发 `Calcify`/`SicEm`，每张 Osty 攻击牌触发一次 `BoneFlute` → 最后 `Rattle`（段数随已攻击次数增加）。`Squeeze` 只看牌组其他 Osty 攻击牌数量，不看本回合连击数。
8. **if 手中有 Soul**：通常 0 费先打以抽 2/3；但若计划 `SoulStorm`，先确认消耗堆 Soul 数再决定何时打。`Haunt`/`DevourLife` 在场时更应打出。
9. **if 虚无牌将在回合末消耗**：优先用 `Veilpiercer` 免费打出，或在 `SpiritOfAsh`/`Pagestorm` 已上线时打出换取格挡/抽牌；无法打出且无需保留时，不要为了“避免消耗”而浪费能量。
10. **if 想用 `Eidolon`**：先检查消耗堆是否有关键虚无牌及自动打出是否会误耗；它不能回收非虚无牌。
11. **if HP <35% 且本回合不能斩杀**：禁止 `Neurosurge`、非必要 `SharedFate`；优先玩家格挡/回复。Osty 不能挡 `Haunt`、`CaptureSpirit` 等效果产生的生命流失，也不能挡状态牌伤害。
12. **if 敌人有限时/吞噬/即死机制**：放弃等待 Doom 回合末触发，改用直接伤害与 `EndOfDays`；若 `EndOfDays` 施加后仍未达阈值，也不会自动击杀。
13. **if 多敌人**：优先 `Misery` 扩散已叠高的 Doom/易伤，其次 `NegativePulse`/`Deathbringer`；`Countdown` 与 `Haunt` 随机选敌，不能用于精确斩杀。
14. **if 能量不足**：`BorrowedTime` 应在本回合其他牌之前开；`Friendship`/`Demesne` 是长期能量，不要在即将结束的战斗中为它们延误防御；`Wisp` 0 费 +1 能量但消耗，升级保留。

### 非战斗

1. 选牌先问“它启动哪条线、何时能打、没有 Osty/Doom 时是否仍有效”；三问有两问答不上就跳过。
2. 商店优先级：删 Strike > 当前流派核心 > 能量遗物 > 回复；66 HP 时可买药水，但不要把金币全压在高费稀有牌。
3. 休息：Boss/精英前 HP 不足或没有关键防御时优先回血；牌组核心已成型且 HP 安全才升级。`Dredge+`、`Seance+`、`Graveblast+` 属于功能性质变。
4. 地图：HP ≥70% 且关键牌/药水齐全可打精英；HP 40–60% 以普通战和休息为主；不要因 Osty 能承伤就连续卖血。
5. 事件中的删牌、最大 HP、遗物替换优先评估长期收益；`PhylacteryUnbound` 明显改善 Osty 前期生存，但涉及具体代价时仍按事件文本计算。

---

## 10. 附录 A：91 张完整卡池 `[源码：_meta/Necrobinder.txt + 卡牌构造函数]`

格式：`ID | 费 | 类型 | 稀有度 | 目标 | 关键词`。A=Attack，S=Skill，P=Power；X 费在费列标 X（元数据原值 0 费的 `Dirge`/`Eradicate` 已据源码更正）。多人牌在表末注明。

### Basic（4）
```text
Bodyguard | 1 | S | Basic | Self |
DefendNecrobinder | 1 | S | Basic | Self |
StrikeNecrobinder | 1 | A | Basic | AnyEnemy |
Unleash | 1 | A | Basic | AnyEnemy | OstyAttack
```

### Common（20）
```text
Afterlife | 1 | S | Common | Self | Exhaust
BlightStrike | 1 | A | Common | AnyEnemy | Strike
Defile | 1 | A | Common | AnyEnemy | Ethereal
Defy | 1 | S | Common | AnyEnemy | Ethereal
DrainPower | 1 | A | Common | AnyEnemy |
Fear | 1 | A | Common | AnyEnemy | Ethereal
Flatten | 2 | A | Common | AnyEnemy | OstyAttack
GraveWarden | 1 | S | Common | Self |
Graveblast | 1 | A | Common | AnyEnemy | Exhaust
Invoke | 1 | S | Common | Self |
NegativePulse | 1 | S | Common | AllEnemies |
Poke | 0 | A | Common | AnyEnemy | OstyAttack
PullAggro | 2 | S | Common | Self |
Reap | 3 | A | Common | AnyEnemy | Retain
Reave | 1 | A | Common | AnyEnemy |
Scourge | 1 | S | Common | AnyEnemy |
SculptingStrike | 1 | A | Common | AnyEnemy | Strike
Snap | 1 | A | Common | AnyEnemy | OstyAttack
Sow | 1 | A | Common | AllEnemies | Retain
Wisp | 0 | S | Common | Self | Exhaust
```

### Uncommon（38）
```text
BoneShards | 1 | A | Uncommon | AllEnemies | OstyAttack
BorrowedTime | 1 | S | Uncommon | Self |
Bury | 4 | A | Uncommon | AnyEnemy |
Calcify | 1 | P | Uncommon | Self |
CaptureSpirit | 1 | S | Uncommon | AnyEnemy |
Cleanse | 1 | S | Uncommon | Self |
Countdown | 1 | P | Uncommon | Self |
DanseMacabre | 1 | P | Uncommon | Self |
DeathMarch | 1 | A | Uncommon | AnyEnemy |
Deathbringer | 2 | S | Uncommon | AllEnemies |
DeathsDoor | 1 | S | Uncommon | Self |
Debilitate | 1 | A | Uncommon | AnyEnemy |
Delay | 2 | S | Uncommon | Self |
Dirge | X | S | Uncommon | Self | Exhaust
Dredge | 1 | S | Uncommon | Self | Exhaust
EnfeeblingTouch | 1 | S | Uncommon | AnyEnemy | Ethereal
Fetch | 0 | A | Uncommon | AnyEnemy | OstyAttack
Friendship | 1 | P | Uncommon | Self |
Haunt | 1 | P | Uncommon | Self |
HighFive | 2 | A | Uncommon | AllEnemies | OstyAttack
LegionOfBone | 2 | S | Uncommon | AllAllies | MultiplayerOnly
Lethality | 1 | P | Uncommon | Self | Ethereal
Melancholy | 3 | S | Uncommon | Self |
NoEscape | 1 | S | Uncommon | AnyEnemy |
Pagestorm | 1 | P | Uncommon | Self |
Parse | 1 | S | Uncommon | Self | Ethereal
PullFromBelow | 1 | A | Uncommon | AnyEnemy |
Putrefy | 1 | S | Uncommon | AnyEnemy | Exhaust
Rattle | 1 | A | Uncommon | AnyEnemy | OstyAttack
RightHandHand | 0 | A | Uncommon | AnyEnemy | OstyAttack
Severance | 2 | A | Uncommon | AnyEnemy |
Shroud | 1 | P | Uncommon | Self |
SicEm | 1 | A | Uncommon | AnyEnemy | OstyAttack
SleightOfFlesh | 2 | P | Uncommon | Self |
Soulbound | 1 | P | Uncommon | AnyAlly | MultiplayerOnly
Spur | 1 | S | Uncommon | Self | Retain
Underworld | 2 | S | Uncommon | Self | Exhaust; MultiplayerOnly
Veilpiercer | 1 | A | Uncommon | AnyEnemy |
```

### Rare（27）
```text
BansheesCry | 9→7 | A | Rare | AllEnemies | Ethereal联动
Cacophony | 2 | P | Rare | Self | MultiplayerOnly
CallOfTheVoid | 1 | P | Rare | Self |
Demesne | 3 | P | Rare | Self | Ethereal
DevourLife | 1 | P | Rare | Self |
Eidolon | 2→1 | S | Rare | Self | Exhaust
EndOfDays | 3 | S | Rare | AllEnemies |
Eradicate | X | A | Rare | AnyEnemy | Retain
GlimpseBeyond | 1 | S | Rare | AllAllies | Exhaust; MultiplayerOnly
Hang | 1 | A | Rare | AnyEnemy |
Misery | 0 | A | Rare | AnyEnemy |
NecroMastery | 2 | P | Rare | Self |
Neurosurge | 0 | P | Rare | Self |
Oblivion | 0 | S | Rare | AnyEnemy |
Reanimate | 3 | S | Rare | Self | Exhaust
ReaperForm | 3 | P | Rare | Self |
Sacrifice | 1→0 | S | Rare | Self | Retain
Seance | 1→0 | S | Rare | Self | Ethereal
SentryMode | 2→1 | P | Rare | Self |
SharedFate | 0 | S | Rare | AnyEnemy | Exhaust
SoulStorm | 1 | A | Rare | AnyEnemy |
SpiritOfAsh | 1 | P | Rare | Self |
Squeeze | 3 | A | Rare | AnyEnemy | OstyAttack
TheScythe | 2 | A | Rare | AnyEnemy | Exhaust
TimesUp | 2 | A | Rare | AnyEnemy | 升级 Retain
Transfigure | 1 | S | Rare | Self | Exhaust（升级移除）
Undeath | 0 | S | Rare | Self |
```

### Ancient（2）
```text
ForbiddenGrimoire | 2→1 | P | Ancient | Self | Eternal
Protector | 1 | A | Ancient | AnyEnemy | OstyAttack
```

---

## 11. 附录 B：≥40 张关键卡数值速查 `[源码]`

> 只列实战最常用/最容易误算者；`→` 后为升级。未特别注明“全体”均为单体。

| ID | 费用 | 基础 → 升级效果摘要 |
|---|---:|---|
| `Bodyguard` | 1 | Osty +5 → +7 HP |
| `Unleash` | 1 | 6 → 9 + 1×Osty 当前 HP |
| `StrikeNecrobinder` | 1 | 6 → 9 |
| `DefendNecrobinder` | 1 | 5 → 8 格挡 |
| `Poke` | 0 | Osty 6 → 9 |
| `Fetch` | 0 | Osty 3 → 6；本回合首次打出抽 1（升级不加抽牌） |
| `RightHandHand` | 0 | Osty 4 → 6；若打出费用值 ≥2 则从弃牌堆回手 |
| `Snap` | 1 | Osty 7 → 10；随机选 1 张非保留手牌赋予保留 |
| `Flatten` | 2 | Osty 12 → 16；本回合 Osty 攻击过后费用变 0 |
| `Rattle` | 1 | Osty 7 → 9；段数 1 + 本回合 Osty 已攻击次数 |
| `SicEm` | 1 | Osty 5 → 6；目标 3 → 4 层，Osty 命中时加等量 HP |
| `BoneShards` | 1 | 全体 Osty 9 → 12；自身 9 → 12 格挡；随后杀死 Osty |
| `HighFive` | 2 | 全体 Osty 11 → 13 + 2 → 3 易伤 |
| `Squeeze` | 3 | 25 → 30 +（5 → 6）×牌组其他 Osty 攻击牌数 |
| `Protector` | 1 | 10 → 15 + 1×Osty 最大 HP；升级费用 0 |
| `Sacrifice` | 1→0 | 杀死 Osty，获得其最大 HP×3 格挡；保留 |
| `PullAggro` | 2 | Osty +4 → +5；自身 7 → 9 格挡 |
| `Spur` | 1 | Osty +3 → +5 最大 HP，回 5 → 7；保留 |
| `Afterlife` | 1 | Osty +6 → +9；消耗 |
| `Reanimate` | 3 | Osty +20 → +25；消耗 |
| `Invoke` | 1 | 下回合 Osty +2 → +3、能量 +2 → +3 |
| `Dirge` | X | 每次 Osty +3 → +4，生成 X 张 Soul；升级 Soul 已升级；消耗 |
| `NecroMastery` | 2 | 进场 Osty +5 → +8；Osty 受伤时对全体反伤等量 ×1 |
| `Calcify` | 1 | Osty 攻击 +4 → +6 伤害 |
| `DevourLife` | 1 | 每打 Soul 给 Osty +1 → +2 |
| `CaptureSpirit` | 1 | 3 → 4 不可格挡/无力量伤害；生成 3 → 4 张 Soul 洗入抽牌堆 |
| `Soul` | 0 | 消耗；抽 2 → 3 |
| `GraveWarden` | 1 | 8 → 11 格挡；生成 1 张 Soul 洗入抽牌堆 |
| `Reave` | 1 | 10 → 13；生成 1 张 Soul（升级为 Soul+） |
| `Severance` | 2 | 13 → 18；生成 3 张 Soul，分别进抽牌堆、弃牌堆、手牌 |
| `SoulStorm` | 1 | 9 +（4 → 6）×消耗堆 Soul 数 |
| `Haunt` | 1 | 每打 Soul，随机敌人受 7 → 9 不可格挡/无力量伤害 |
| `Scourge` | 1 | 13 → 16 Doom；抽 1 → 2 |
| `BlightStrike` | 1 | 8 → 10；施加等于本次总伤害的 Doom（Strike） |
| `NegativePulse` | 1 | 自身 5 → 6 格挡；全体 7 → 11 Doom |
| `Deathbringer` | 2 | 全体 21 → 26 Doom + 1 虚弱 |
| `Oblivion` | 0 | 3 → 4 Doom；本回合打牌后按记录层数追加 Doom |
| `Countdown` | 1 | 每回合开始随机敌人 6 → 9 Doom |
| `EndOfDays` | 3 | 全体 29 → 37 Doom，并立即处决当前 HP ≤ Doom 者 |
| `TimesUp` | 2 | 伤害 = 目标当前 Doom 层数；升级获得保留 |
| `NoEscape` | 1 | 追加 `10 → 15 + 5×floor(目标当前 Doom/10)` Doom |
| `DeathsDoor` | 1 | 6 → 7 格挡；本回合施加过 Doom 则共获得 3 次 |
| `Shroud` | 1 | 每次你施加 Doom 获得 3 → 4 格挡 |
| `ReaperForm` | 3 | 你/Osty 攻击造成总伤害后，附加等量 Doom；升级保留 |
| `Putrefy` | 1 | 目标 2 → 3 虚弱与易伤；消耗 |
| `Debilitate` | 1 | 10 → 12 + 2 → 3 层 Debilitate（易伤 ×2.0、其虚弱 ×0.5） |
| `Fear` | 1 | 7 → 8 + 1 → 2 易伤；虚无 |
| `Misery` | 0 | 7 → 9；将目标所有 debuff 层数复制给其他敌人；升级保留 |
| `Dredge` | 1 | 从弃牌堆选至多 3 张入手；消耗；升级保留 |
| `Graveblast` | 1 | 4 → 6；从弃牌堆选 1 张入手；升级移除消耗 |
| `DeathMarch` | 1 | 8 → 9 +（4 → 6）×本回合非起手抽牌数 |
| `PullFromBelow` | 1 | 5 → 7 伤害 ×本场已完成的虚无牌打出数；源码无最低 1 段保底 |
| `Parse` | 1 | 抽 3 → 4；虚无 |
| `Seance` | 1 | 将抽牌堆 1 张牌变为 Soul；升级 0 费；虚无 |
| `Veilpiercer` | 1 | 10 → 13；1 层效果使手牌/出牌区虚无牌免费，每打 1 张虚无牌减 1 |
| `Pagestorm` | 1 | 每抽到虚无牌抽 1；升级 1 费 |
| `SpiritOfAsh` | 1 | 每次打出虚无牌获得 4 → 5 格挡 |
| `Eidolon` | 2→1 | 自动打出消耗堆所有虚无且非不可打出的牌；消耗 |
| `BansheesCry` | 9→7 | 全体 33；每本场/打出虚无牌降低 2 费（见 2.5） |
| `Eradicate` | X | 保留；11 → 14 伤害 ×X 段 |
| `Friendship` | 1 | 自身 -2 → -1 力量；+1 最大能量 |
| `Demesne` | 3→2 | 每回合 +1 最大能量、多抽 1；虚无 |
| `BorrowedTime` | 1 | 立即 +4 → +6 能量；本回合其余牌 +1 费 |
| `Neurosurge` | 0 | 立即 +3 → +4 能量、抽 2；每回合开始给自己 3 Doom |
| `Bury` | 4 | 52 → 63 伤害；无墓地效果 |
| `Reap` | 3 | 27 → 33 伤害；保留 |
| `TheScythe` | 2 | 13 起步；每次打出后永久 +5 → +7 伤害；消耗 |
| `Undeath` | 0 | 7 → 9 格挡；将一张自身复制加入弃牌堆 |
| `Wisp` | 0 | +1 能量；消耗；升级保留 |
| `Transfigure` | 1 | 手牌 1 张费用 +1、回放 +1；消耗，升级移除消耗 |

---

## 12. 不确定项与常见错误

### 12.1 待实机确认 / 源码边界

1. `UndyingSigil` 的“Doom 提前到敌方回合开始”仅见于注释，当前反编译代码没有对应调用；实战若确有提前，可能来自程序集其他未反编译部分或版本差异。
2. `PullFromBelow` 的段数公式为 `0 + 1×本场已完成的虚无牌打出数`，没有最低 1 段的源码保底；第一次未打出虚无牌时可能为 0 段，牌面预览优先。
3. `BoneFlute` 的 `AfterAttack` 以整个 `AttackCommand` 为单位，而非每一段伤害；一张多段 Osty 攻击牌通常只给一次 2 格挡。其他攻击计数遗物仍需逐个核对。
4. 中文译名不统一；本文不提供可靠官方中文牌名映射，务必用英文 ID。部分 Epoch 锁定卡在低进度账号中不会出现。
5. Boss 机制说明沿用 v0.114 怪物源码与参考攻略的精简结论；进阶/多人数值、Dread Dominion 和特殊复活可能改变 Doom 处决交互，未逐项模拟。

### 12.2 常见错误

- 把 Osty 当成每回合自动攻击的随从：它不会自己行动，伤害来自你的 Osty 攻击牌。
- 以为 Osty 是独立肉盾，能替你挡所有 AoE、生命流失和状态牌伤害：它只承接特定的未格挡攻击伤害，玩家格挡仍先计算。
- Osty 死后继续交 `Unleash`/`Squeeze`/`Protector`/`BoneShards`/`Sacrifice`；或先打 `BoneShards` 再想打依赖 Osty 的连击。
- 把 Doom 当持续 dot，或在敌人行动前默认其已死；通常要等敌方回合末，`EndOfDays` 才可立即处决达标者。
- 把 Soul 当可储存的“灵魂数值”：它是 0 费抽牌 token；`SoulStorm` 数消耗堆 Soul，`DevourLife`/`Haunt` 数打出的 Soul。
- 把 `Bury` 当墓地机制、把 `Debilitate` 当全新易伤状态、把 `Eradicate` 当 0 费固定伤害、把 `NoEscape` 当只按 `floor(Doom/10)` 追加而漏掉基础 10 层。
- 套用一代死灵的尸爆/疾病、观者姿态，或认为 `LegionOfBone`/`Soulbound`/`GlimpseBeyond`/`Underworld`/`Cacophony` 单人可用。
- 66 HP 下把 `Neurosurge` 当纯免费能量：它每回合给自己 3 Doom，血量 ≤3 时会直接触发死亡判定。
