# 《杀戮尖塔2》Regent（摄政/君王）攻略 — 供 AI Agent 解析

## 0. 元信息与解析约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**；源码基准为本机完整反编译 C# 源码 |
| 源码根 | `D:\makemod\sthes2\docs\full-decomp` |
| 角色类 | `MegaCrit.Sts2.Core.Models.Characters\Regent.cs` |
| 卡池 | `RegentCardPool.cs`：**91 张**；Common 20 / Uncommon 38 / Rare 27 / Basic 4 / Ancient 2 |
| 专属遗物 | `RegentRelicPool.cs`：**8 件**（含起始 DivineRight） |
| 主键 | **英文类名/卡牌 ID**；中文译名不统一，不得仅凭名字检索 |
| 数值格式 | `基础 → 升级`；`E`=能量费，`S`=星费；`A/S/P`=攻击/技能/能力 |

标记：`[源码]` 已核对类、变量与 Power；`[社区]` 仅社区经验，本文很少使用；`[待实机确认]` 为时序、文本或表现层不确定项。所有机制数值若无另行说明均为 `[源码]`。敌人 HP 与共享规则沿用同版本铁甲篇核对结果，本文补写 Regent 决策。**版本变化后以牌面实际文本为最高优先级。**

---

## 1. 角色基础与起始牌 `[源码]`

| 项 | 数值/行为 |
|---|---|
| 初始 HP / 金币 / 能量 | **75 / 99 / 3 能量每回合** |
| 解锁 | `UnlocksAfterRunAs = Silent`；使用 Silent 完成一局后解锁 |
| 起始卡组 | `StrikeRegent`×4、`DefendRegent`×4、`FallingStar`、`Venerate`，共 10 张 |
| 起始遗物 | `DivineRight`：进入每个战斗房间时获得 **3 星** |
| 其他 | `ShouldAlwaysShowStarCounter=true`；有独立的 sovereign blade 动画触发 |

| 起始卡 | 费用 | 准确效果 | 升级 |
|---|---|---|---|
| `StrikeRegent` | 1E | 6 伤害，Strike 标签 | 9 伤害 |
| `DefendRegent` | 1E | 5 格挡，Defend 标签 | 8 格挡 |
| `FallingStar` | **0E + 2S** | 8 伤害；施加 **1 虚弱 + 1 易伤** | 12 伤害，状态层数不变 |
| `Venerate` | 1E | 获得 **2 星** | 获得 **3 星** |

开局循环：DivineRight 给 3 星，可立刻打 FallingStar（2S）并剩 1 星；Venerate 可补 2/3 星。FallingStar 是前期罕见的 0 能量双减益，不要把它当成普通 Strike 删除。

---

## 2. 专属资源与核心机制

### 2.1 Stars（星数）：独立资源，不是能量

1. `PlayerCombatState.Stars` 是独立整数；`GainStars` 增加、`LoseStars` 扣减，最低 0。**没有查到上限**，也不在回合结束清零；每场战斗 `ResetCombatState()` 创建新状态，因此**跨战斗归零**。`[源码]`
2. 星费与能量费**同时存在**。例如 `FallingStar` 是 0E+2S，不是“2 星替代能量”，也不是二选一。
3. 代码虽有“能量不足时每缺 1E 付 2S”的通用分支，但需 `ShouldPayExcessEnergyCostWithStars` 开启；本版本全仓未查到 Regent 相关开启实现，**默认不要规划能量换星**。`[源码/待实机确认是否存在其他来源]`
4. `Stardust` 是 **X 星费**：打出时消耗当前全部星，造成 5/7 伤害×X 次，目标为随机敌人；`ChemicalX` 可使 X 结算值 +2，但不改变实际支付星数。
5. 获星与耗星会触发不同效果：`BlackHole` 两者都利用；`ChildOfTheStars`、`GalacticDust`、`MiniRegent` 只看**耗星**；`Radiate` 看本回合正数**获星记录**。
6. `StarPotion`：战斗中获得 **3 星**（普通药水，非专属遗物）。

### 2.2 Forge（锻造）与 Sovereign Blade（王者之剑）

**Forge 不是给卡组里的攻击牌永久加伤，而是锻造同一把/同一批战斗内生成的 `SovereignBlade`。**

| 项 | 准确规则 |
|---|---|
| 首次锻造 | 若没有未消耗的剑，生成 1 张 `SovereignBlade` 加入手牌；随后本次 forge 数值加到剑上 |
| 剑基础面板 | **2E，10 伤害，Retain（保留）**，Token 攻击；升级只做 **费用 2E→1E**，不加基础伤害 |
| 成长 | `AddDamage(amount)` 增加伤害；已生成的剑在抽牌堆、弃牌堆、手牌均保留成长。增伤循环也包含消耗堆中的剑 |
| 多段 | 基础 `HitCount=1`；力量在每段命中上生效 |
| 召回 | `SummonForth` 把不在手牌的剑加入手牌；源码过滤条件未排除消耗堆 |
| 战斗结束 | 剑是战斗生成牌，不进入玩家永久卡组；下一场重新锻造 |
| 视觉 | 角色旁的剑 VFX 与卡牌伤害预览同步；不代表额外独立宠物或单位 |

关键联动：

- `Conqueror`：先 forge 3/5，并给目标 1 层 `ConquerorPower`；该目标受到的 `SovereignBlade` 攻击伤害 **×2**，在敌人一方回合结束时递减。
- `SeekingEdge`：forge 7/11；此后剑的目标类型变为 **AllEnemies**，即一剑对所有敌人结算。
- `Parry`：获得 10/16 层 `ParryPower`；每次打出剑并完成该次出牌结算后获得等同当前层数的格挡，**不消耗层数**。
- `SwordSage`：1 层；给每张剑 `BaseReplayCount += 1`，新生成的剑也获得 replay；升级 2E→1E。
- `Furnace`：每个己方回合开始 forge 5/7。
- `HammerTime`：forge 后使其他存活队友也获得同量 forge；**MultiplayerOnly**，单人忽略。
- `Arsenal` 与锻造不同：它在你每生成一张战斗牌时给你 1 力量；剑生成也属于生成事件。

### 2.3 其他专属状态/Token

- **没有名为 Authority 的可叠资源**：`ManifestAuthority` 只是“格挡 + 生成随机无色牌”，不要望文生义。
- `Vigor`：下一次攻击获得对应加值（通用状态）；`Terraforming` 给 7/10，`Patter` 给 2/3。
- `TemporaryStrengthPower`：`DyingStar`、`CrushUnder`、`MonarchsGaze` 给敌人的是临时减力量，在该敌人一方回合结束返还；不是永久 −力量。
- `Minion` 是 Token 牌标签，不是召唤物宠物：`MinionStrike`、`MinionDiveBomb`、`MinionSacrifice` 均为 0 费、消耗牌；`VitruvianMinion` 使你的 Minion 牌伤害与格挡 ×2。
- `Debris`：1 费状态牌、不可打出、消耗；`CrashLanding` 会把手中空格全部塞满。

### 2.4 沿用的通用规则

力量每段攻击 +1；易伤使攻击伤害 ×1.5，虚弱使攻击伤害 ×0.75，层数主要决定持续时间；格挡在自己回合开始清空，`Plating` 在回合结束给格挡并随后衰减。Exhaust/Ethereal/Innate/Retain/Sly/Eternal 定义同共享篇。Regent 没有常驻壁垒，不能默认“格挡留住”。

---

## 3. 核心流派与构筑

> 建议 22–28 张，围绕一条主引擎加少量通用防牌；不要同时支付高星、高能量与多套生成体系。

### 3.1 锻造剑单核 — 稳定成长、单体终结

| 定位 | 卡牌与数值 |
|---|---|
| 启动 | `WroughtInWar` 7/9 伤害+forge 7/9；`RefineBlade` forge 8/12、下回合 +1E；`SpoilsOfBattle` forge 6/9、抽 2 |
| 中期 | `Bulwark` 12/15 格挡+forge 10/13；`Conqueror` forge 3/5 且剑伤 ×2；`SummonForth` forge 8/11 并召回剑 |
| 终结 | `TheSmith` 4S、forge 30/40；`SeekingEdge` forge 7/11 并让剑群攻；`SwordSage` 剑额外 replay；`BeatIntoShape` 按本回合命中数forge |
| 防御 | `Parry` 10/16，使每剑附带等额格挡；`Bulwark`、`Reflect` |
| 遗物 | `FencingManual` 首回合 forge 10、`Furnace` 每回合成长、`MiniRegent` 耗星时 +1 力量 |

**节奏**：第一次 forge 拿剑 → 剑保留在手中，继续 forge → 上 Conqueror/Parry/SwordSage → 低费剑反复打出。**强势期**为第 2 幕与长 Boss 战；**弱点**是第一把剑前没有额外输出、未拿 SeekingEdge 前缺群攻、剑成长需要多张技能牌。TestSubject 一阶段少用 RefineBlade 等技能，改用 WroughtInWar 攻击锻造。

### 3.2 星系爆发 — 星数运营、BlackHole/AoE

| 定位 | 卡牌与数值 |
|---|---|
| 获星 | `Venerate` 2/3；`SolarStrike` 9/10 伤害+1/2S；`ShiningStrike` 8/11 伤害+2S；`Glow` 1/2S+抽 1、下回合抽 1；`HiddenCache` 即得 1S、下回合 3/4S |
| 持续 | `Genesis` 每回合 +2/3S；`TheSealedThrone` 每打一张牌 +1S；`BigBang` 抽 1、+1E/+1S/forge 5 |
| 收益 | `BlackHole` 每次获星或打出耗星牌后全体 3/4 伤害；`Comet` 33/44、5S、3 虚弱/易伤；`Devastate` 35/45、4S；`SevenStars` 7×7、7S、2E→1E |
| 群攻/段数 | `AstralPulse` 全体 6×2/8×2、3S；`Radiate` 全体 3/4×本回合获星量；`Stardust` 5/7×X；`MeteorShower` 全体 14/21+2 双减益、2S |
| 防御 | `ChildOfTheStars` 每耗 1S 获 2/3 格挡；`GalacticDust` 每累计耗 10S 给 10 格挡；`CloakOfStars` 7/10 格挡、1S |

**节奏**：先 BlackHole/Genesis，再用低费获星牌，最后把星投入终结牌。`RoyalGamble` 是 0E+5S、得 9S、消耗；升级后额外 Retain，净赚 4S，但不能当启动获星。**强势期**为拿到 Genesis 或 BlackHole 后；**弱点**是前期星不足时高星牌卡手、星费与能量费双重限制、Stardust 随机目标。不要为了“清空星”把 Comet 等交给免疫/无敌窗口。

### 3.3 力量/Vigor 与多段攻击 — 少而精或连续命中

| 组件 | 说明 |
|---|---|
| `Monologue` | 0E；本局回合内每打一张牌后 +1 力量，回合结束扣回累计值；升级 Retain。**第一张攻击不吃当次后加的力量**，先铺低费牌再终结 |
| `Resonance` | 1E+2S；自己 +1/2 力量，所有敌人 −1 力量（永久力量变化） |
| `Terraforming` / `Patter` | 分别给 7/10、2/3 Vigor；Patter 另有 8/10 格挡 |
| `KinglyPunch` | 8 伤害；**每次抽到该牌** +4 伤害；升级 10 伤害、每次 +6 |
| `CelestialMight` | 6×3，升级 6×4；多段吃力量/Vigor |
| `HeavenlyDrill` | X 费，8/10 伤害×X；若 X≥4，命中数翻倍为 2X |
| `Supermassive` | 5+3×本场战斗你的生成牌次数；升级 5+4× |
| `CrushUnder` / `DyingStar` | 全体 8/9 与 9/11 伤害，并临时 −1/2 或 −9/11 敌力量，用于高压回合 |

`Tyranny` 是成长辅助：1E 能力，手牌抽取 +1，每个玩家回合开始自选消耗 1 张手牌；能力牌本身不消耗，升级获得 Innate。它可处理 Wound/Debris，但也可能被迫烧关键牌，**不要在空手牌或核心牌多时盲目保持高层数**。

### 3.4 技能连打 / 无色生成 / Minion 工具 — 组合技而非单卡质量

- **技能计数**：`LunarBlast` 0E，4/5 伤害×本回合已完成结算的技能牌数（不含自身）；`MakeItSo` 0E，6/9 伤害，本回合每第 3 张技能打出后回到手牌；`PaleBlueDot` 在本回合打到第 5 张牌后，下回合抽 1/2；`Glimmer` 抽 3/4 并把 1 张手牌放回抽牌堆顶。
- **能量/保留**：`Alignment` 0E+2S 得 2/3E；`Hegemony` 15/18 伤害，下回合 +2/3E；`Convergence` 保留手牌 1 回合，下回合 +1E、+1/2S；`Orbit` 每累计花费 4E 返 1E，升级 1E 能力。
- **无色牌生成**：`ManifestAuthority` 7/8 格挡并生成 1 张随机无色牌（升级为已升级）；`Quasar` 2S，从 3 张无色牌选 1（升级选项均升级）；`BundleOfJoy` 消耗并加 3/4 张不同无色牌；`SpectrumShift` 每回合抽牌前随机加 1 张无色牌入手，升级只把 2E 降为 1E。配合 `Arsenal` 每张生成牌 +1 力量、`PillarOfCreation` 每张生成牌 +2/3 格挡、`Regalite` 每回合首次生成牌 +4 格挡。
- **Minion 变形**：`Begone` 把 1 张手牌变为 `MinionStrike`（0E，6/9 伤+抽 1，消耗）；`Charge` 把至多 2 张抽牌堆牌变为 `MinionDiveBomb`（0E，11/13 伤，消耗）；`Guards` 把任意数量手牌变为 `MinionSacrifice`（0E，7/10 格挡，消耗），自身 2E、消耗。`VitruvianMinion` 使这些 token 的伤害/格挡翻倍。

**弱点**：随机无色牌不稳定；Guards 会把关键手牌也变形；Charge 未升级时由系统选择抽牌堆牌，可能命中核心件。以上包宜作为副引擎，不宜见一张稀有牌就强行转型。

---

## 4. 选牌、升级、删牌硬规则

### 4.1 无流派优先级

| 层级 | 卡牌 |
|---|---|
| 高通用 | `SolarStrike`、`ShiningStrike`、`GatherLight`、`Glow`、`SpoilsOfBattle`、`WroughtInWar`、`RefineBlade`、`GuidingStar`、`Patter`、`Bulwark` |
| 方向核心 | `Furnace`、`SeekingEdge`、`SwordSage`、`Parry`、`Genesis`、`BlackHole`、`ChildOfTheStars`、`Monologue`、`Arsenal`、`TheSmith` |
| 情境强牌 | `KnowThyPlace`（升级去消耗）、`CosmicIndifference`（格挡+回抽牌堆顶）、`PhotonCut`（抽 1/2 并放回 1）、`Prophesize`（抽 6/9）、`CrushUnder`、`DyingStar`、`Resonance` |
| 谨慎选取 | `RoyalGamble`、`DecisionsDecisions`、`NeutronAegis`、`Comet`、`SevenStars`、`VoidForm`、`Guards`、`CrashLanding`、`Bombardment`；需要对应资源或牌组控制 |
| 通常跳过 | 无生成体系时的 `Supermassive`、无技能计数时的 `LunarBlast`、无获星规划时的 `Radiate`、后期仍拿大量普通攻击、卡组已 >28 张时的非核心牌 |

### 4.2 可执行规则

1. 先保证“**1 个输出核心 + 2–4 张防御 + 1–2 个抽牌/资源点**”，再追求稀有组合。
2. 高星牌数量按获星密度决定：没有 Genesis/HiddenCache/Venerate/SolarStrike 等来源时，5S 以上牌最多 1 张。
3. 同一持续能力通常 1 张即可；`Genesis`、`BlackHole`、`Furnace` 可因叠层提高收益，但不要在未成型时重复拿。
4. 删牌：优先多余 `StrikeRegent`，其次多余 `DefendRegent`；**保留至少 1 张 FallingStar 与可靠获星手段**。商店删牌通常优先于买第二张低收益攻击。
5. 默认升级顺序：`Venerate`（2→3S）≈ `FallingStar`（8→12）> `RefineBlade`/`SpoilsOfBattle` > `SolarStrike`/`GuidingStar` > 流派核心。
   - 锻造流：`RefineBlade` 12、`Spoils` 9、`Bulwark` 15、`SeekingEdge` 11；`SwordSage` 与 `MonarchsGaze` 升到 1E。
   - 星系流：`Glow` 2S、`HiddenCache` 下回合 4S、`GammaBlast` 18 伤、`Comet` 44 伤；`SevenStars` 与 `TheSealedThrone` 减费。
   - Minion 流：`Begone` 生成 9 伤版本、`Charge` 生成 13 伤版本、`Guards` 生成 10 格挡版本。
6. `VoidForm` 升级只移除 Ethereal；其能力是**每回合前 2 张牌能量和星费变 0，计数每回合重置**，且打出后立即结束回合。不要在还想继续出牌的回合打。`[源码]`

### 4.3 解锁与多人限制

- 时间线未解锁时，以下牌/遗物不会进入可用池：`SpoilsOfBattle`、`SwordSage`、`Furnace`；`Begone`、`Arsenal`、`Supermassive`；`Patter`、`HeavenlyDrill`、`LunarBlast`；遗物 `FencingManual`、`GalacticDust`、`LunarPastry`、`Regalite`、`MiniRegent`、`OrangeDough`。
- **MultiplayerOnly（单人不出现/不应规划）**：`Constellation`、`HammerTime`、`Largesse`、`Plot`、`Tutor`。附录仍列出以保持 91 张完整。

---

## 5. 遗物策略

### 5.1 Regent 专属 8 件 `[源码]`

| 遗物 | 稀有度 | 准确效果 | 用途 |
|---|---|---|---|
| `DivineRight` | Starter | 进入战斗房间 +3S | 全流派；首回合即可支付 1–3S |
| `FencingManual` | Common | 第一回合开始 forge 10 | 最快启动剑；首回合锻造后剑入手 |
| `GalacticDust` | Uncommon | 每累计消耗 10S，给 10 格挡（每满 10 触发，余数保留；计数未见战后重置） | 星系流防牌；不吃力量，`ValueProp.Unpowered` |
| `LunarPastry` | Rare | 每个己方回合结束 +1S | 跨回合攒星；不能当回合立即使用 |
| `MiniRegent` | Rare | 每回合首次耗星后 +1 力量 | 任意耗星牌触发；多段攻击收益高 |
| `OrangeDough` | Rare | 第一回合开始把 2 张随机无色牌加入手牌 | 生成流、Arsenal/Pillar；补首回合动作 |
| `Regalite` | Uncommon | 每回合首次由你生成战斗牌时 +4 格挡 | 剑/无色/Minion 生成都可触发 |
| `VitruvianMinion` | Shop | 你的 Minion 牌伤害与格挡 ×2 | 仅 Minion 变形流核心，否则价值低 |

### 5.2 通用关键遗物（按功能）`[源码/共享篇]`

| 功能 | 优先遗物 | Regent 用法 |
|---|---|---|
| 能量 | `Lantern`、`HappyFlower`、`IceCream`、`ChemicalX` 等能量/X 费件 | 高费 HeavenlyDrill、Bombardment、KinglyKick 与 SevenStars 更需要能量；ChemicalX 同时强化 Stardust/HeavenlyDrill 的 X 结算 |
| 力量/攻击段数 | `Vajra`、`Girya`、`SlingOfCourage`、`Shuriken`、`Nunchaku`、`PenNib`、`Kunai` | 多段 CelestialMight、AstralPulse、SevenStars、剑 replay 快速计数；PenNib 给第 10 次攻击翻倍 |
| 格挡 | `Anchor`、`Orichalcum`、`HornCleat`、`CaptainsWheel`、`Vambrace`、`SturdyClamp`、`ParryingShield` | Regent 缺常驻壁垒；Vambrace 使每场战斗第一张提供格挡的牌格挡翻倍，优先给 Bulwark/Reflect；SturdyClamp 最多保留 10 格挡到下回合 |
| 抽牌/出牌 | `BagOfPreparation`、`MummifiedHand`、`UnceasingTop`、`GremlinHorn` | 找 Venerate/锻造件；MummifiedHand 可减免费能力/星费牌，但随机手牌 |
| 卡牌奖励 | `Orrery` | 获得时提供 5 组三选一卡牌奖励，用于补齐流派件，不是战斗内抽牌 |
| 生成/消耗 | `JossPaper`、`BurningSticks`、`Toolbox` | 生成流与消耗牌较多时使用；Toolbox 在首回合从 3 张无色牌选 1，BurningSticks 每局战斗首次消耗技能时复制回手；不要为了 JossPaper 强行消耗核心技能 |
| 生存 | `BloodVial`、`MeatOnTheBone`、`TungstenRod`、`LizardTail`、`Pantograph` | 75 HP 低于铁甲，精英连发前优先生存；没有铁甲的战后回血 |
| 金币/地图 | `RoyalStamp`、`MembershipCard`、`TheCourier`、`WhiteStar`、`BlackStar` | 删牌与商店成型重要；WhiteStar 精英后额外 Boss 牌奖励，BlackStar 额外遗物 |

---

## 6. 三幕阶段、商店、休息与地图

### 6.1 第一幕：过渡优先

- 目标：FallingStar 双减益 + 1 个高效攻击 + 1 个可靠格挡；找到第一张 forge 或获星牌。
- 前 3 战不要硬等 Genesis/TheSmith。`SolarStrike`、`ShiningStrike`、`GatherLight`、`WroughtInWar` 都是即战力。
- 有 DivineRight 的 3S，可在首回合打 FallingStar + 1S 攻击；若拿了 GuidingStar/CrescentSpear，注意保留足够星。
- HP 健康且有 1 瓶药水/清晰格挡计划时再打精英；Regent 没有 BurningBlood 式战后回复。
- Boss 前准备群体手段：AstralPulse、SevenStars、Radiate、SeekingEdge 后的剑、CrushUnder/DyingStar，或至少足够单体爆发处理 Kin 神官。

### 6.2 第二幕：确定主引擎并压缩牌组

- 锻造流补 Furnace/Bulwark/Parry/SummonForth；星系流补 Genesis/BlackHole/ChildOfTheStars；力量流补 Monologue/Resonance/多段攻击。
- 开始批量删 Strike，其次 Defend；把抽牌从“偶发”补到每回合能找核心。
- 第二幕精英多带状态牌/多段惩罚：避免在 Entomancer 前用大量低段攻击，InfestedPrism 前少依赖技能。
- HP <45% 或下一间为高伤精英时优先休息；不要为了贪一件遗物进入无法承受的斩杀线。

### 6.3 第三幕：终结与药水管理

- 牌组控制在约 20–26 张，确保关键引擎可抽到；至少 1 个爆发终结与 1 个应急格挡。
- 针对 TestSubject 保留攻击型获星（SolarStrike/ShiningStrike）与 WroughtInWar；针对 Queen/Aeonglass 保留大单招和状态处理。
- 进阶 10 双 Boss 时，不要把全部药水交给第一个 Boss；VoidForm 后的每回合 2 张免费牌是长期爆发，不是一次性谢幕。

**商店**：删 Strike > 买能量/核心遗物 > 买关键牌；RoyalGamble、TheSmith 等先看现有星源。**休息**：危险前回血，牌组成型且 HP 安全时升级；不要机械执行“永远升级”。**地图**：前期战斗与精英取决于血量和药水，Boss 前尽量保留药水，商店与休息点按删牌需求规划。

---

## 7. 全部 Boss 的 Regent 向对策

> HP 格式为基础 / ToughEnemies；具体招式数值与完整循环见同版本铁甲篇共享第 7 节。以下每条都给出本角色动作。

### 7.1 第一幕 Boss（Overgrowth / Underdocks）

| Boss | HP / 机制摘要 | Regent 具体动作 |
|---|---|---|
| **Vantom** | 173/183；Slippery 使每次受伤最多 1，肢解 26/30 并塞 Wound | 用 Stardust 多段、AstralPulse、CelestialMight、Radiate 剥层；剑的单招效率低。第 3 回合留格挡，准备阶段铺 Genesis/forge |
| **CeremonialBeast** | 252/262；150/160 阈值后眩晕并转阶段；Ringing 回合只能打 1 张牌 | 把 Comet/SevenStars/锻造剑等爆发留在眩晕窗口；Ringing 回合只打一张最高价值牌，优先免费/0E 大效果，不搞多张小牌连打 |
| **TheKin** | 神官 190/199 + 2 信徒；神官死亡结束战斗 | Conqueror 剑、Comet、Devastate 全交神官；SevenStars/AstralPulse 只在需要清信徒时用，避免把单体爆发摊开 |
| **WaterfallGiant** | 240/250；击杀后仍有 Explode 收尾 | 蒸汽层高时速杀，但“击杀回合”仍留格挡/药水；Parry 剑与 ChildOfTheStars 可提供额外缓冲，不要以为杀死即结束 |
| **SoulFysh** | 211/221；Beckon 在手牌回合末 6 不可格挡伤害；FADE 获无形 | 无形回合不把 Comet/Devastate 交给减伤窗口，改 forge、Genesis、Venerate、格挡；尽快打出/处理 Beckon，避免长期留在手里 |
| **LagavulinMatriarch** | 222/233；沉睡 3 回合，受击醒并清覆甲；后续抽力量 | 沉睡时只放能力/锻造/获星，不用小攻击磨醒；醒后用 FallingStar/GammaBlast 减益和剑爆发。灵魂汲取后靠 Resonance/Monologue 重新起步 |

### 7.2 第二幕 Boss（Hive）

| Boss | HP / 机制摘要 | Regent 具体动作 |
|---|---|---|
| **TheInsatiable** | 321/341；Sandpit 归零即死，FranticEscape 会不断加费 | 纯竞速，不攒“完美锻造”到 10 回合；Genesis+BlackHole 可边获星边输出，星全部换爆发。格挡不能阻止归零 |
| **KnowledgeDemon** | 379/399；周期诅咒，PONDER 回 30 并加力量 | 优先速杀，别让回复拖成长；若抽牌惩罚，保留 0 费 MakeItSo/剑并减少对 Prophesize 的依赖；若限出 3 张，改打 HeavenlyDrill、Comet、高锻造剑等少而重的牌 |
| **KaiserCrab** | Crusher 209/219 + Rocket 199/209；背击 ×1.5，同伴死亡 +6 力量+99 格挡 | 尽量同回合双杀：SevenStars/AstralPulse/Radiate 或 SeekingEdge 剑；做不到则先杀激光威胁高的 Rocket，并保留应对另一只暴走的格挡 |

### 7.3 第三幕 Boss（Glory）

| Boss | HP / 机制摘要 | Regent 具体动作 |
|---|---|---|
| **Queen** | 400/419 + TorchHeadAmalgam 199/211；Bound 限制每张被绑牌每回合 1 次，随后高额虚弱与易伤（共享篇记录为虚弱、易伤、易伤各 99 层） | 先杀聚合体再进入女王输出阶段；Bound 不是“整回合只能出一张牌”，仍可打其他牌。虚弱会降低你的攻击伤害，先以 forge/格挡/能力过渡，不要把大攻击浪费在自己的虚弱期 |
| **TestSubject** | 100/111→200/212→300/313；一阶段每打技能 +2/3 力量；后续 Wound、Burn、无形与 45 猛扑 | 一阶段优先 SolarStrike/ShiningStrike 获星、WroughtInWar 锻造，非必要不打 Venerate/RefineBlade；致命攻击前仍可用技能格挡。Begone/Guards 可转化部分负面手牌；三阶段无形时铺能力，45 攻击前留大格挡 |
| **Aeonglass** | 512/535；Artifact 3；每打 6 张牌塞 Wither，Wither 在手牌回合末造成伤害并可升级 | 用 FallingStar/KnowThyPlace/MeteorShower 的多次减益或低费减益破 Artifact；少打无价值生成牌以控制 Wither。若有 Begone，可把 Wither 变为 MinionStrike；别让 Wither 留在手中升级 |

---

## 8. 全部精英的 Regent 向对策

| 精英 | HP / 机制摘要 | Regent 动作 |
|---|---|---|
| **BygoneEffigy** | 127/132；每张牌使其受攻击伤害 +10%，次回合 +10 力量 | 一张牌内多段或大单招最优：CelestialMight、HeavenlyDrill、高锻造剑；不要为了叠 Monologue 打过多低价值牌反而助长机制 |
| **Byrdonis** | 81–84/90；每回合结束 +1 力量，17/19 俯冲 | 3–4 回合内结束；FallingStar/GammaBlast 的虚弱显著降低压力，Resonance 可抵消成长 |
| **PhrogParasite** | 61–64/66–68；感染与 4×5/4×4 甩动，死亡召唤 4 只 Wriggler | 留 AstralPulse/Radiate/SeekingEdge 剑给小虫子；Begone 可处理手中 Infection，本体阶段别把 AoE 全交完 |
| **PhantasmalGardeners** ×4 | 各 26–31/27–32；首次受击获格挡，会加力量 | 用高伤单体而不是低段数乱刮；Conqueror 剑、Comet、Devastate 优先秒即将强化的单位，AoE 注意被格挡稀释 |
| **SkulkingColony** | 75/80；每方回合最多受 20 点未格挡伤害，14/16×2 | 不要交 SevenStars/Stardust 等爆发；forge 可跨回合慢慢成长但每回合伤害有上限。重点放在格挡与减力量，按 5–6 回合规划 |
| **TerrorEel** | 140/150；HP≤70/75 时眩晕并给 99 易伤 | 把高锻造剑、Comet、SevenStars 留在阈值后的眩晕窗口；不要在触发前把星和剑 replay 全部用完 |
| **Decimillipede** ×3 | 各 40–46/46–52；节段死亡后可复活 | 避免用 AoE 同时压多节；逐个击杀，单体剑/Comet/Devastate 更合适，留伤害处理复活节段 |
| **Entomancer** | 145/165；每次被攻击命中往抽牌堆塞 Dazed，3×7/8 群体攻击 | 不用 Stardust/SevenStars/CelestialMight 等多段攻击；用单次高锻造剑、Comet、Devastate，速杀并减少 Dazed 污染 |
| **InfestedPrism** | 161/171；给所有技能牌 Tainted，15/17×2 后 5/6×3 | 少打技能，改攻击型获星与 WroughtInWar；能力牌仍可铺，但不要把关键 Venerate/RefineBlade 在 Tainted 期间随意打出 |
| **KnightGang** | Flail 101/108 + Spectral 93/97 + Magi 82/89；Spectral 使牌虚无，Magi 移除升级 | 先 Spectral 再 Magi，最后 Flail；虚无会危及保留的剑与手中核心，尽快击杀。Magi 存活时升级被移除，勿把所有强度押在升级牌上 |
| **MechaKnight** | 300/320；Artifact 3、Burn、+5 力量+15 格挡蓄力、35/40 重斩 | 当 Boss 打并交药水；先破 Artifact 再上关键减益。Begone 可把手中 Burn 转为 MinionStrike；重斩前用 Bulwark/Reflect/Parry 剑与药水 |
| **SoulNexus** | 234/254；29/31 单体重击、6/7×4、18/19+双减益 | 多段回合靠格挡，单体重击前交防御；FallingStar/GammaBlast 提供虚弱，节奏稳定，无特殊爆发阈值 |

---

## 9. Agent 战斗决策规则（if-then）

1. **先算斩杀**：比较目标 HP、格挡、易伤与各段命中；若可斩杀，优先支付星费终结，而不是继续 forge 或攒星。Stardust 会清空全部星，必须按 X 全部命中估算。
2. **检查双资源**：若能量或星不足，牌不可打出；没有确认开启能量付星前，不做“缺 E 用 S 补”的规划。
3. **星数不重置**：若 1–2 回合内能启动 Genesis/BlackHole 或打出 5S/7S 终结，可保留星；若本回合有致死伤害，则优先把星用于 CloakOfStars/ParticleWall/Reflect 等防御，不机械囤积。
4. ** forge 顺序**：没有剑时，先让 WroughtInWar/RefineBlade/Bulwark/Spoils 等产生剑；剑已在手且能量足够时，再打 Conqueror/SeekingEdge/Parry/SwordSage 后出剑。剑 Retain，不需要当回合强行打出。
5. **剑的费用**：未升级 2E、升级 1E；计算力量时按每段 +1，不要把 forge 数值误当力量。Conqueror 的 ×2 只作用于被标记目标。
6. **BlackHole**：先放能力；获星与耗星都会触发 3/4 全体伤害。Genesis 获星、Venerate 获星和高星牌消耗可在同一回合形成多次触发。
7. **Radiate**：先获得星再打出，伤害段数看本回合正数获星总量，不是当前剩余星，也不是耗星量。
8. **LunarBlast / MakeItSo**：先打技能。LunarBlast 看此前技能数；MakeItSo 在每第 3 张技能结算后回手。
9. **CrescentSpear**：伤害为 `8 + 2×当前战斗所有牌堆中星费牌数量`，升级系数 3；数的是本场牌，不是卡池 91 张，也不是当前星数。
10. **BeatIntoShape**：先对同一目标打多段前置攻击，再用它；forge 为 `5/7 + 5/7×此前命中数`（基础/升级），不要当固定 forge 5。
11. **Monologue**：先打低费牌叠力量，再打多段/高伤攻击；第一张牌不吃后加力量。回合结束会扣回，不要按永久力量计算。
12. **Resonance / DyingStar / CrushUnder**：敌人临时减力量覆盖其攻击回合；不要把返还后的力量当成永久削减。
13. **Reflect**：只有实际格挡掉攻击伤害才按 `BlockedDamage` 反伤；不能用它反不可格挡伤害。
14. **VoidForm**：打出即结束回合；之后每回合前 2 张牌免费（能量与星费均为 0）。不要把它当“本回合再打两张”的增益。
15. **特殊敌人**：Vantom 用多段；SkulkingColony/Entomancer 不用多段；TestSubject 一阶段非必要不打技能（致命格挡除外）；TheInsatiable 全力竞速；Queen 先聚合体；KaiserCrab 尽量双杀；Aeonglass 控制出牌数并处理 Wither。
16. **状态处理**：Begone 可把选定手牌变为 MinionStrike，包括负面状态的用法值得优先考虑；Guards 是全手牌变形，执行前确认不会牺牲关键牌；Charge 未升级不能自选抽牌堆目标。
17. **能量分配**：Alignment 是 0E+2S 换 2/3E；没有星时不能救能量。Hegemony/RefineBlade/Convergence 的能量是下回合收益，不能当回合支付。
18. **药水**：星药水用于补关键星费或 BlackHole 触发；防御/爆发药水留给 Boss 斩杀线。进阶 10 双 Boss 保留至少一瓶到第二场。

**非战斗**：卡组超过 28 张时只拿核心；商店优先删多余 Strike；HP 低于当前 Boss/精英预期爆发线时休息；精英路线需同时考虑药水与战后无固定回血的问题。

---

## 10. 附录 A：91 张完整卡池元数据 `[源码/_meta/Regent.txt]`

格式：`ID | E费用/S星费 | 类型 | 稀有度 | 目标 | 关键词/限制`。未标 S 表示无星费；`X-S` 为耗尽当前星。多人专属在末尾标注。

**Basic（4）**
```text
DefendRegent | 1E | Skill | Basic | Self |
FallingStar | 0E/2S | Attack | Basic | AnyEnemy |
StrikeRegent | 1E | Attack | Basic | AnyEnemy |
Venerate | 1E | Skill | Basic | Self |
```

**Common（20）**
```text
AstralPulse | 0E/3S | Attack | Common | AllEnemies |
Begone | 1E | Skill | Common | Self |
CelestialMight | 2E | Attack | Common | AnyEnemy |
CloakOfStars | 0E/1S | Skill | Common | Self |
CollisionCourse | 0E | Attack | Common | AnyEnemy | 生成 Debris
CosmicIndifference | 1E | Skill | Common | Self |
CrescentSpear | 1E/1S | Attack | Common | AnyEnemy |
CrushUnder | 1E | Attack | Common | AllEnemies |
GatherLight | 1E | Skill | Common | Self |
Glitterstream | 2E | Skill | Common | Self |
Glow | 1E | Skill | Common | Self |
GuidingStar | 1E/1S | Attack | Common | AnyEnemy |
HiddenCache | 1E | Skill | Common | Self |
KnowThyPlace | 0E | Skill | Common | AnyEnemy | Exhaust；升级移除
Patter | 1E | Skill | Common | Self |
PhotonCut | 1E | Attack | Common | AnyEnemy |
RefineBlade | 1E | Skill | Common | Self |
SolarStrike | 1E | Attack | Common | AnyEnemy |
SpoilsOfBattle | 1E | Skill | Common | Self |
WroughtInWar | 1E | Attack | Common | AnyEnemy |
```

**Uncommon（38）**
```text
Alignment | 0E/2S | Skill | Uncommon | Self |
BlackHole | 1E | Power | Uncommon | Self |
Bulwark | 2E | Skill | Uncommon | Self |
Charge | 1E | Skill | Uncommon | Self |
ChildOfTheStars | 1E | Power | Uncommon | Self |
Conqueror | 1E | Skill | Uncommon | AnyEnemy |
Constellation | 0E/2S | Skill | Uncommon | AnyAlly | MultiplayerOnly
Convergence | 1E | Skill | Uncommon | Self |
Devastate | 1E/4S | Attack | Uncommon | AnyEnemy |
Furnace | 1E | Power | Uncommon | Self |
GammaBlast | 0E/3S | Attack | Uncommon | AnyEnemy |
Glimmer | 1E | Skill | Uncommon | Self |
Hegemony | 2E | Attack | Uncommon | AnyEnemy |
KinglyKick | 4E | Attack | Uncommon | AnyEnemy |
KinglyPunch | 1E | Attack | Uncommon | AnyEnemy |
KnockoutBlow | 3E | Attack | Uncommon | AnyEnemy |
Largesse | 0E | Skill | Uncommon | AnyAlly | MultiplayerOnly
LunarBlast | 0E | Attack | Uncommon | AnyEnemy |
ManifestAuthority | 1E | Skill | Uncommon | Self |
Monologue | 0E | Skill | Uncommon | Self | 升级 Retain
Orbit | 2E | Power | Uncommon | Self |
PaleBlueDot | 1E | Power | Uncommon | Self |
Parry | 1E | Power | Uncommon | Self |
ParticleWall | 0E/2S | Skill | Uncommon | Self |
Plot | 1E | Skill | Uncommon | AllAllies | MultiplayerOnly
PillarOfCreation | 1E | Power | Uncommon | Self |
Prophesize | 2E | Skill | Uncommon | Self |
Quasar | 0E/2S | Skill | Uncommon | Self |
Radiate | 0E | Attack | Uncommon | AllEnemies |
Reflect | 1E/3S | Skill | Uncommon | Self |
Resonance | 1E/2S | Skill | Uncommon | AllEnemies |
RoyalGamble | 0E/5S | Skill | Uncommon | Self | Exhaust；升级 Retain
ShiningStrike | 1E | Attack | Uncommon | AnyEnemy |
SpectrumShift | 2E | Power | Uncommon | Self |
Stardust | 0E/XS | Attack | Uncommon | RandomEnemy | X 星
SummonForth | 1E | Skill | Uncommon | Self |
Supermassive | 1E | Attack | Uncommon | AnyEnemy |
Terraforming | 1E | Skill | Uncommon | Self |
```

**Rare（27）**
```text
Arsenal | 1E | Power | Rare | Self | 升级 Innate
BeatIntoShape | 1E | Attack | Rare | AnyEnemy |
BigBang | 0E | Skill | Rare | Self | Exhaust；升级 Innate
Bombardment | 3E | Attack | Rare | AnyEnemy | Exhaust
BundleOfJoy | 1E | Skill | Rare | Self | Exhaust
Comet | 0E/5S | Attack | Rare | AnyEnemy |
CrashLanding | 1E | Attack | Rare | AllEnemies |
DecisionsDecisions | 0E/6S | Skill | Rare | Self | Exhaust
DyingStar | 1E/3S | Attack | Rare | AllEnemies | Ethereal
ForegoneConclusion | 1E | Skill | Rare | Self |
Genesis | 2E | Power | Rare | Self |
Guards | 2E | Skill | Rare | Self | Exhaust
HammerTime | 2E | Power | Rare | Self | MultiplayerOnly；升级 1E
HeavenlyDrill | XE | Attack | Rare | AnyEnemy | X 能量
HeirloomHammer | 2E | Attack | Rare | AnyEnemy |
IAmInvincible | 1E | Skill | Rare | Self |
MakeItSo | 0E | Attack | Rare | AnyEnemy |
MonarchsGaze | 2E | Power | Rare | Self | 升级 1E
NeutronAegis | 1E/5S | Power | Rare | Self |
Royalties | 1E | Power | Rare | Self |
SeekingEdge | 1E | Power | Rare | Self |
SevenStars | 2E/7S | Attack | Rare | AllEnemies | 升级 1E
SwordSage | 2E | Power | Rare | Self | 升级 1E
TheSmith | 1E/4S | Skill | Rare | Self |
Tutor | 1E | Skill | Rare | AnyAlly | MultiplayerOnly；升级 0E
Tyranny | 1E | Power | Rare | Self | 升级 Innate
VoidForm | 3E | Power | Rare | Self | Ethereal；升级移除
```

**Ancient（2）**
```text
MeteorShower | 0E/2S | Attack | Ancient | AllEnemies |
TheSealedThrone | 1E/3S | Power | Ancient | Self |
```

**不属于 91 张奖励池的剑/Token**
```text
SovereignBlade | 2E | Attack | Token | AnyEnemy/SeekingEdge 时 AllEnemies | Retain；升级 1E
MinionStrike | 0E | Attack | Token | AnyEnemy | Exhaust；6/9 伤、抽 1
MinionDiveBomb | 0E | Attack | Token | AnyEnemy | Exhaust；11/13 伤
MinionSacrifice | 0E | Skill | Token | Self | Exhaust；7/10 格挡
Debris | 1E | Status | Token | None | Exhaust、不可打出
```

---

## 11. 附录 B：关键卡准确数值（60+ 张）`[源码]`

格式：`英文ID | 费用 | 效果 | 升级`。“—”表示非卡牌遗物；未写数值变化时以该行关键词说明为准，具体见前节/源码。

**资源 / 抽牌 / 能量**

| 英文ID | 费用 | 效果 | 升级 |
|---|---|---|---|
| `Venerate` | 1E | +2S | +3S |
| `Alignment` | 0E+2S | +2E | +3E |
| `SolarStrike` | 1E | 9 伤+1S | 10 伤+2S |
| `ShiningStrike` | 1E | 8 伤+2S | 11 伤，星数不变 |
| `GatherLight` | 1E | 8 格挡+1S | 11 格挡 |
| `Glow` | 1E | +1S、抽 1、下回合抽 1 | +2S |
| `HiddenCache` | 1E | +1S，下回合 +3S | 下回合 +4S |
| `Convergence` | 1E | 保留手牌 1 回合，下回合 +1E/+1S | 下回合 +2S |
| `Genesis` | 2E 能力 | 每次能量重置 +2S | +3S |
| `BigBang` | 0E，消耗 | 抽 1、+1E、+1S、forge 5 | Innate |
| `DecisionsDecisions` | 0E+6S，消耗 | 抽 3；选 1 张手牌技能并自动打出 3 次 | 抽 5 |
| `RoyalGamble` | 0E+5S，消耗 | +9S | Retain |
| `KnockoutBlow` | 3E | 30 伤；若击杀 +5S | 38 伤 |
| `GuidingStar` | 1E+1S | 12 伤，下回合抽 2 | 13 伤、抽 3 |
| `Prophesize` | 2E | 抽 6 | 抽 9 |
| `Glimmer` | 1E | 抽 3，选 1 张放回顶 | 抽 4 |
| `PhotonCut` | 1E | 10 伤、抽 1、选 1 张放回顶 | 13 伤、抽 2 |
| `CosmicIndifference` | 1E | 6 格挡，从弃牌堆选 1 张放抽牌堆顶 | 9 格挡 |
| `ForegoneConclusion` | 1E | 下一次抽牌前从抽牌堆选至多 2 张入手 | 至多 3 张 |
| `Hegemony` | 2E | 15 伤，下回合 +2E | 18 伤、+3E |
| `Orbit` | 2E 能力 | 每累计花 4E 返 1E | 1E |
| `PaleBlueDot` | 1E 能力 | 本回合第 5 张牌后下回合抽 1 | 抽 2 |
| `TheSealedThrone` | 1E+3S 能力 | 每打一张牌 +1S | 0E |
| `LunarPastry` | 遗物 | 每个己方回合结束 +1S | — |

**锻造 / 剑**

| 英文ID | 费用 | 效果 | 升级 |
|---|---|---|---|
| `RefineBlade` | 1E | forge 8，下回合 +1E | forge 12 |
| `WroughtInWar` | 1E | 7 伤+forge 7 | 9 伤+forge 9 |
| `SpoilsOfBattle` | 1E | forge 6、抽 2 | forge 9 |
| `Bulwark` | 2E | 12 格挡+forge 10 | 15 格挡+forge 13 |
| `Conqueror` | 1E | forge 3；目标受剑伤害 ×2，持续其本回合 | forge 5 |
| `SummonForth` | 1E | 召回不在手牌的剑并 forge 8；Retain 提示针对剑 | forge 11 |
| `SeekingEdge` | 1E 能力 | forge 7；剑变群攻 | forge 11 |
| `TheSmith` | 1E+4S | forge 30 | forge 40 |
| `Furnace` | 1E 能力 | 每回合开始 forge 5 | forge 7 |
| `BeatIntoShape` | 1E | 5 伤；forge=5+5×此前本回合对该目标命中数 | 7 伤；基数/系数均为 7 |
| `Parry` | 1E 能力 | 每次打出剑并完成结算后获得 10 格挡，不消耗层数 | 16 格挡 |
| `SwordSage` | 2E 能力 | 剑 replay +1，新剑同样获得 | 1E |
| `SovereignBlade` | 2E | 10 伤、Retain；伤害由 forge 成长 | 1E |
| `FencingManual` | 遗物 | 第一回合开始 forge 10 | — |

**星费攻击 / 群体**

| 英文ID | 费用 | 效果 | 升级 |
|---|---|---|---|
| `FallingStar` | 0E+2S | 8 伤+1 虚弱+1 易伤 | 12 伤 |
| `CrescentSpear` | 1E+1S | 8+2×本场牌堆星费牌数 | 系数 3 |
| `AstralPulse` | 0E+3S | 全体 6×2 | 8×2 |
| `GammaBlast` | 0E+3S | 13 伤+2 虚弱+2 易伤 | 18 伤 |
| `Devastate` | 1E+4S | 35 伤 | 45 伤 |
| `Comet` | 0E+5S | 33 伤+3 虚弱+3 易伤 | 44 伤 |
| `SevenStars` | 2E+7S | 全体 7×7 | 1E |
| `Stardust` | 0E+XS | 随机敌人 5×X | 7/段 |
| `MeteorShower` | 0E+2S | 全体 14 伤+2 虚弱+2 易伤 | 21 伤 |
| `DyingStar` | 1E+3S，Ethereal | 全体 9 伤+临时 −9 力量 | 11 伤、−11 |
| `Radiate` | 0E | 全体 3×本回合正数获星量 | 4/段 |
| `BlackHole` | 1E 能力 | 每次你获星时、每张耗星牌完成最后结算后，全体 3 伤 | 4 伤 |
| `ChildOfTheStars` | 1E 能力 | 每耗 1S 得 2 格挡 | 3 格挡/S |
| `NeutronAegis` | 1E+5S 能力 | +8 Plating | +11 |
| `ParticleWall` | 0E+2S | 9 格挡 | 12 |
| `CloakOfStars` | 0E+1S | 7 格挡 | 10 |
| `Reflect` | 1E+3S | 15 格挡；反伤本回合实际格挡的攻击伤害 | 20 格挡 |

**力量 / 技能计数 / 生成与其他**

| 英文ID | 费用 | 效果 | 升级 |
|---|---|---|---|
| `CelestialMight` | 2E | 6×3 | 6×4 |
| `HeavenlyDrill` | XE | 8×X；X≥4 时次数 ×2 | 10/段 |
| `KinglyPunch` | 1E | 8 伤；每次抽到 +4 | 10 伤、每次 +6 |
| `KinglyKick` | 4E | 27 伤 | 35 |
| `Bombardment` | 3E，消耗 | 18 伤 | 24 |
| `CrushUnder` | 1E | 全体 8 伤+临时 −1 力量 | 9 伤、−2 |
| `Resonance` | 1E+2S | 自己 +1 力量、全体敌人 −1 | 自己 +2 |
| `Monologue` | 0E | 每打出一张牌后 +1 力量，回合结束扣回 | Retain |
| `MonarchsGaze` | 2E 能力 | 你的攻击造成伤害后，给目标 1 层临时力量下降 | 1E |
| `Terraforming` | 1E | +7 Vigor | +10 |
| `Patter` | 1E | 8 格挡+2 Vigor | 10 格挡、+3 |
| `Tyranny` | 1E 能力 | 抽牌 +1；每回合开始自选消耗 1 张手牌 | Innate |
| `LunarBlast` | 0E | 4×本回合已完成结算的技能数，不含自身 | 5/段 |
| `MakeItSo` | 0E | 6 伤；每第 3 张技能结算后回手 | 9 伤 |
| `Arsenal` | 1E 能力 | 每生成 1 张战斗牌 +1 力量 | Innate |
| `PillarOfCreation` | 1E 能力 | 每生成 1 张牌 +2 格挡 | +3 |
| `Supermassive` | 1E | 5+3×本场你的生成牌次数 | 系数 4 |
| `ManifestAuthority` | 1E | 7 格挡+1 张随机无色牌入手 | 8 格挡且生成牌已升级 |
| `Quasar` | 0E+2S | 从 3 张随机无色牌选 1 | 选项均升级 |
| `BundleOfJoy` | 1E，消耗 | 加 3 张不同无色牌 | 4 张 |
| `SpectrumShift` | 2E 能力 | 每回合抽牌前加 1 张无色牌入手 | 1E，数量仍为 1 |
| `Begone` | 1E | 把 1 张手牌变为 MinionStrike | token 为 9 伤版 |
| `Charge` | 1E | 把至多 2 张抽牌堆牌变为 MinionDiveBomb | token 为 13 伤版 |
| `Guards` | 2E，消耗 | 把任意数量手牌变为 MinionSacrifice | token 为 10 格挡版 |
| `IAmInvincible` | 1E | 10 格挡；回合末自动阶段若在抽牌堆顶则自动打出 | 13 格挡 |
| `VoidForm` | 3E，Ethereal | 打出后结束回合；之后每回合前 2 张牌能量/星费为 0 | 移除 Ethereal |
| `Royalties` | 1E 能力 | 战斗结束额外得 30 金币 | 40 金币 |

---

## 12. 不确定项与一代常见错误

1. **没有一代对应角色**。Regent 是二代新角色，不能把观者的姿态/神格、机器人的球、术士或一代任何力量翻倍机制套来；Stars 不是能量，Forge 也不是观者的“愤怒/平静”。
2. 不要把 `ManifestAuthority` 当成“Authority 层数”，也不要把 `TheStar` 奖励 Token 当成 Regent 的星数核心；`TheStar` 是 0E、消耗的 Token 牌，效果为下回合 +3E、抽 3（升级 +4E、抽 4），不在 91 张奖励池内。
3. `Radiate` 的“本回合获星”是否包含战斗开始前 DivineRight 的首次获星记录，源码时序需实机确认；保守按打出前本回合可见获星估算。
4. `BeatIntoShape` 的通常公式已核对为 `5/7 + 5/7×此前对同一目标的攻击命中数`；若发生伤害被完全防止、目标死亡或复制/自动出牌等边界情况，以实际预览为准。
5. `IAmInvincible` 的自动打出有“抽牌堆顶”限制，不是任意回合末自动触发；`SummonForth` 对消耗堆中剑的回收、某些变形/复制互动也建议实机复核。
6. 各中文社区可能把 Stars 译作“星光/星能”、Forge 译作“锻造/铸造”、SovereignBlade 译作“王者之剑/主权之刃”；匹配一律用 ID。
7. 敌人 HP/招式沿用同版本共享篇；Dread、Ascension、多人缩放与额外 Dominion 会改变难度，本文不把普通 HP 当作所有模式固定值。
