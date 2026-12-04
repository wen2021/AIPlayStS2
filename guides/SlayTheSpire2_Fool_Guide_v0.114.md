# 《杀戮尖塔2》愚者（Fool）攻略 — 供 AI Agent 解析

## 0. 元信息与使用约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**（2026-11-25 public-beta；Fool 在 v0.113.0 加入；v0.114.0 对 52 张 Fool 卡进行重做/加强/削弱并新增 `Optimism`，是其专属平衡版本） |
| 数据基准 | 本机 v0.114.0 反编译源码 `D:\makemod\sthes2\docs\full-decomp`；卡牌构造函数、`CanonicalVars`、`OnPlay`、能力 Hook、遗物与 `FoolCardPool` |
| 交叉验证 | 官方 v0.114.0 补丁说明（sts2.gg 转录）；旧攻略与源码冲突时一律以本文件源码数值为准 |
| 角色 | Fool（愚者）；源码 `StartingHp=77`、`BaseArrowSlotCount=1`；解锁条件为完成 Defect 解锁流程（`UnlocksAfterRunAs=Defect`） |
| 卡池 | **91 张**：Basic 3 / Common 20 / Uncommon 38 / Rare 28 / Ancient 2；其中 6 张为 `MultiplayerOnly` |
| 专属遗物 | 8 件（含起始 SongBow）；专属能力围绕箭矢、Aim、Stretch、Wah/Cho/Ki 旋律、Sadness/Joy |

**解析约定**

1. **英文类名/ID 是主键**；中文译名仅为辅助，匹配时用 `FoolishShot`、`TwinShot` 等 ID。
2. 数值统一写为 `基础 → 升级后`；`0(X)` 表示 X 费；A=攻击、S=技能、P=能力。
3. `[源码]`=直接来自 v0.114.0 源码；`[补丁]`=官方补丁说明；`[待确认]`=源码行为与常见文案可能存在差异，需实机复核。
4. 禁止把一代角色、卡牌、遗物机制直接套用到 Fool；本角色没有一代对应角色。
5. 所有判断先看实战牌面与敌人意图；本文是决策先验，不是不可覆盖的硬规则。

---

## 1. 角色基础与起始组件 `[源码]`

| 项 | 数值 |
|---|---|
| 初始生命 / 金币 / 能量 | 77 / 99 / 3 每回合 |
| 起始牌组 | `StrikeFool`×5、`DefendFool`×4、`FoolishShot`×1，共 10 张 |
| 初始遗物 | `SongBow` |
| 初始箭矢槽 | 1；战斗开始时由 `PlayerCombatState` 创建，**不是每回合自动补满** |
| 普通攻击 / 技能 | `StrikeFool`：1 费 6→9 伤害；`DefendFool`：1 费 5→8 格挡 |

### 1.1 FoolishShot（愚者射击）

- **1 费，攻击，Basic，AnyEnemy，Shoot 标签**；基础 **15** 伤害，升级 **20**。
- 伤害属性含 `FromArrow`；必须消耗 1 支可用箭矢才执行攻击。无箭时牌仍可打出，但不会完成射击伤害。
- 它不是“每回合免费 15 伤”，也不生成箭；前期唯一箭射出后，经常变成手牌中的灰色低效攻击。
- 升级仅 +5 伤害。**不是优先升级点**；初期更应优先升级能产生 Aim、防御或抽牌的牌。

### 1.2 SongBow（歌弓）

- 起始遗物；每次进入战斗房间时施加 **6 层 Aim（瞄准）**，战外不触发。
- Aim 会加到下一次 `FromArrow` 攻击上并在攻击后消耗；因此 SongBow 让第一支箭显著增伤，但**不补充箭矢**。
- 第一回合可先打 `Nock` / `ArrowStab` / `ChoReady` 等叠加 Aim，再射箭；若当回合没有射箭牌，Aim 会保留到后续射箭，不会在回合结束自动消失。

---

## 2. 专属机制：源码层面的真实规则

### 2.1 箭矢、穿插（Impaled）与回收 `[源码]`

| 概念 | 实际规则 |
|---|---|
| 箭矢槽 | `ArrowStatus.Retrieved`=可用，`Away`=已射出。初始 1 槽；`Quiver` 可增加槽位。箭不会在回合开始自动返回 |
| 射箭牌 | 带 `Shoot` 标签且伤害含 `FromArrow`。没有可用箭时，`ShootArrowAtTarget` 返回 false，攻击与多数命中后效果不发生 |
| 中箭 | 箭命中后目标获得按玩家区分的 `ImpaledPower`，同一目标可插多支箭；`ImpaledPower` 不可简单理解为易伤 |
| 命中计数 | 每个 `ImpaledPower` 的 `HitCounter` 初始为 **3**；中箭之后，你的任意一次有强度的攻击伤害命中该目标后 −1，归零后重置为 3，并拔出该实例的第一支箭 |
| 手动拔箭 | `Recall`、`Wrest`、`Uproot` 可拔下目标身上属于你的全部箭；这些卡通常要求目标已中箭才生效 |
| 死亡回收 | 中箭目标死亡时，其身上属于你的箭全部拔出并回到可用状态；箭在命中前目标已死亡也会直接回收 |
| 回收收益 | `Twine` 拔箭给 4 格挡；`Yah` 每回合首次拔箭得 1(2) 能量；`EpicRetrieval` 若自身这一击触发拔箭得 3(4) 能量 |

**射箭牌的获取**：箭不是卡牌，`Nock`、`ArrowStab` 只产生 Aim，**不生成箭，也不生成 Shoot 牌**。`LockedIn` 1(0) 费可从抽牌堆选 1 张 Shoot 牌入手；`BlotOutTheSky` 1(0) 费、Exhaust，随机生成 1 张本回合免费的 Shoot 牌；`WhistlingArrows` 0 费获得 3(4) 格挡，在弃牌堆中时每当你射出一箭便回到手牌；`Florescence` 可把任意手牌转成 `TheShot`。

**关键推论**：箭既是“射击次数资源”，也是“挂在敌人身上的计数器”。射出后并非永久失去，但需要攻击 3 次、手动拔箭或击杀目标才能回收。多段攻击的每一段是否分别计数，应按每次伤害命中判定；agent 估算时不要把“3 次攻击”误写成“3 张攻击牌”。

### 2.2 Aim（瞄准）与 HeavyShot `[源码]`

- Aim 是类似 Vigor 的**一次性弓箭加值**：仅对 `FromArrow` 且有强度的攻击生效；攻击指令结束后扣除本次开始时的全部 Aim。
- `HeavyShot` 将本次 Aim 的加值乘以 **3**，升级为 **4**；但源码扣除的仍是原 Aim 层数，不是倍增后的数值。
- 主要来源：`SongBow` 开战 6；`Nock` 5(7)；`ArrowStab` 6(8)；`ChoReady` 3(4)；`Brace` X 次每次 8(11)；`Archery` 每回合开始 6(8)；`WhittlingKnife` 每次洗牌 5；`ShowOff` 初始 5 且可永久成长。

### 2.3 Stretch（伸展） `[源码]`

- 下次获得格挡时，若该牌能产生格挡，则额外获得等同 Stretch 层数的格挡，随后消耗全部层数；可理解为“一次性格挡版 Aim”。
- 来源：`DeepStretch` 7(10)+抽1；`Bounce` 8(11)；`BlossomShot` 按本次对目标造成的总伤害/超杀获得等量 Stretch；`HiddenRoots` 每回合开始 3(4)；`ChoKi` 8(11) 格挡，并在消耗后按出手前层数重新施加同等 Stretch。
- `Growth`、`Florescence` 名称虽像植物系列，**没有独立 Growth/Flower 资源**；前者只是格挡+复制 Sadness，后者只是把一张手牌变成 `TheShot`。

### 2.4 Wah / Cho / Ki 旋律（Melody） `[源码]`

- 三类标签：**Wah**（攻）、**Cho**（守）、**Ki**（技/运转）。含多个标签的牌同时计入多类。
- `MelodiesThisTurn` 只统计本回合**已经打出过哪些不同类别**，取值 0–3；重复打同一类不会增加。
- “首次获得某旋律”由本回合该标签的第一次出牌判定；`Motif`、`LostLute`、`Tune`、`SongPath`、`ViolentChord` 等只在首次触发。
- 旋律本身不是持久资源，回合结束清空；但 `Coda`、`HarmonicShield`、`MelodicShot`、`RhythmStrike`、`SteadyCadence` 都按本回合已点亮的类别数计算。

### 2.5 Sadness / Joy（悲伤/快乐） `[源码]`

| 状态牌 | 数值与行为 |
|---|---|
| `Sadness` | Status，不可打出、Retain、不可升级；**没有自带掉血或减益效果**，只是阻塞手牌并作为构筑素材 |
| `Joy` | Token 技能，0 费，Exhaust：得 **1 能量、抽 1**；升级后得 **2 能量、抽 1** |
| 生成方式 | `Jest`、`Rummage`、`SorrowfulStrike`、`Vitriol`、`MourningBlow`、`Ennui`、`BrightenUp` 等 |
| 转化/消耗 | `PunchOfJoy`、`Ecstasy` 把 Sadness 变 Joy；`Optimism` 消耗全部手牌 Sadness 并等量抽牌；`Growth` 可把 1 张 Sadness 变成自己的复制 |
| 收益 | `AllIsWell` 每生成 Sadness 给 4(6) 格挡；`Fertilizer` 每生成 Sadness 给 1 力量；`Anguish` 按本局累计生成 Sadness 数加伤 |

### 2.6 其他关键词与多人限制

- Exhaust=消耗；Ethereal=回合末仍在手牌则消耗；Innate=固有；Retain=保留；X 费按当前能量。
- **单人不可用**：`Compost`、`CoveringFire`、`Enrapture`、`Ensemble`、`SelfDeprecate`、`Yoga` 均有 `MultiplayerOnly`，不要在单人规划中拿取。
- `Encore` 不是复制/重播：0 费得 1 能量、抽 2(3)，并施加 1 层 `EncorePower`；其 `ShouldPlay` 只允许之后再打 **1 张牌**，回合结束移除。它是“补牌后收尾”的牌，不是连续运转引擎。

---

## 3. 核心流派与构筑

> Fool 的构筑不是单靠“箭越多越好”。优先在 **射箭回收 / Aim 爆发 / 三旋律运转 / Sadness 转化 / Stretch 防御** 中选 1 主 1 辅；卡组控制在 20–28 张。

### 3.1 箭矢 Aim 爆发流 — 最贴合角色的默认主线

| 定位 | 代表卡与数值 |
|---|---|
| 初始输出 | `FoolishShot` 15(20)；`QuickShot` 0 费 10(13)；`TwinShot` 7(10)×2 |
| Aim 积累 | `Nock` 0 费 5(7)；`ArrowStab` 2 费 13(15)+6(8) Aim；`ChoReady` 7(9) 格挡+3(4) Aim；`Archery` 每回合 6(8) Aim |
| 爆发终结 | `HeavyShot` 16(17)，Aim 加值×3(4)；`RepeatShot` X 费 13(16)/段；`MelodicShot` 12(14)，段数=1+已点亮旋律数；`Quietus` 下一张箭伤×2 |
| 增伤 | `Honing` 箭伤×2（3 费，升级 2 费）；`SerratedArrows` 对中箭目标 +50%(75%) 伤害；`DislikeYou` 8(9) 伤并令目标本次回合内受箭伤 +50%(75%) |
| 回收/运转 | `Recall` 0 费 Retain，拔箭，升级去 Exhaust；`Wrest` 0 费拔箭抽 2(3)；`Uproot` 0 费拔箭+3(4) 易伤；`EpicRetrieval` 15(20)，若触发拔箭得 3(4) 能量 |
| 箭槽 | `Quiver` 1 费能力：+1 箭槽，升级获得 Innate；多张可叠加槽位 |
| 群体 | `ExplosiveArrows` 每次箭插入时对所有敌人 8(11) 伤害；`RainShot` 12(15) 并把本次总伤害+超杀扩散给其他敌人 |

**节奏**：前期把箭射向高血核心目标，随后用非射箭攻击累计 Impaled 的 3 次命中；需要立即重新射箭时用 `Wrest`/`Uproot`/`Recall` 主动回收。Aim 很高时再用 `HeavyShot` 或 `Quietus`，不要把 Aim 浪费在 `QuickShot` 上。
**强势期**：拿到 Nock/ArrowStab + 任一回收后开始成型；Honing/SerratedArrows 到位后进入爆发期。
**弱点**：无箭时射箭牌全变死牌；多敌人时箭插错目标会拖慢回收；Honing 3 费且稀有。
**过渡**：`StrikeFool`、`BowSmack`、`WahTouch`、`SorrowfulStrike` 可在前期补非射箭伤害。

### 3.2 Wah/Cho/Ki 三旋律连段流 — 上限最高的运转体系

| 定位 | 代表卡 |
|---|---|
| 点亮 Wah | `WahTouch` 6(8)+1(2) 易伤；`WahHammer` 9(11)，对中箭目标伤害×2；`WahSweep` 全体 8(11)；`WahBlast` 全体 14(18)，本回合先有 Cho 或 Ki 则打 2 次 |
| 点亮 Cho | `ChoFirm` 5(7) 格挡，有箭时格挡两次；`ChoReady` 7(9)+3(4) Aim；`ChoBarbs` 8(10) 格挡+2(3) 临时荆棘；`ChoLimbs` 5(7) 格挡×2，先有 Wah/Ki 时费用 −2 |
| 点亮 Ki | `KiChant` 看抽牌堆顶 3(4) 张，选 1 入手并弃掉其余；`KiHop` 7(8)，目标已中箭则抽 2(3)；`KiWhip` 5(6)+下回合 2(3) 能量；`KiRest` 2 费，下回合 4(5) 能量，先有 Wah/Cho 时保留全部手牌 |
| 多标签 | `WahCho` 3(5) 伤+3(5) 格挡；`WahKi` 3(4)×2，从弃牌堆选 1 张放到抽牌堆顶；`ChoKi` 8(11) 格挡并保留 Stretch；`WahChoKi` 8(10) 伤+8(10) 格挡+抽 1(2) |
| 核心能力 | `Motif` 2(1) 费：首次点亮每类旋律抽 1；`LostLute` 3(2) 费 Ancient：首次点亮每类旋律自动从抽牌堆顶打出 1；`Lullaby` 1 费：集齐三类后获得 12(16) 格挡，每回合 1 次 |
| 终结 | `Coda` 6 费 40(55)，每类已点亮旋律费用 −2；`WahSymphony` 全体 6+4×牌组中 Cho/Ki 标签牌数，升级每张 +6；`MelodicShot`、`RhythmStrike`、`HarmonicShield`、`SteadyCadence` 按类别数成长 |

**出牌顺序**：先打低费 Wah/Cho/Ki 点亮类别 → 再打按类别数计算的牌；`WahBlast` 必须先有 Cho/Ki 才双重全体伤害，`ChoLimbs`/`KiRest` 也要先有另一类才减费/保留。
**弱点**：起手类别不齐时终结牌笨重；Motif/LostLute 未成型前抽牌与能量不足；多段攻击牌怕敌人的限次/高格挡机制。

### 3.3 Sadness/Joy 情绪转化流 — 过牌与力量成长

- **引擎**：`Rummage` 1 费抽 3(4)+1 Sadness；`Optimism` 1 费消耗全部手牌 Sadness 并等量抽牌，升级失去自身 Exhaust；`PunchOfJoy` 14(16) 伤并把 1(2) 张 Sadness 变 Joy；`Ecstasy` 2(1) 费能力，每回合开始把 1 张 Sadness 变 Joy。
- **防御**：`AllIsWell` 1 费能力，每生成 1 张 Sadness 得 4(6) 格挡；`Jest` 2 费 15(19) 格挡+1 Sadness；`Growth` 8(11) 格挡并把 1 张 Sadness 复制成自身。
- **输出**：`Anguish` 1 费，造成 `6+6N`，升级 `7+7N`，N=本局你生成过的 Sadness 数量；`Fertilizer` 每生成 Sadness +1 力量，可放大所有多段攻击。
- **高风险成长**：`Ennui` 1 费能力，每回合多抽 2(3)，但每次打出会使每回合额外生成的 Sadness +1；不是纯正面抽牌引擎。
- **优点**：Joy 同时提供能量与抽牌，续战强；Sadness 数量可转化为格挡和 Anguish 伤害。
- **弱点**：Optimism/PunchOfJoy/Ecstasy 缺一时手牌会被 Sadness 塞满；Anguish 需要长期积累，短战不如直接射箭。

### 3.4 Stretch 格挡反击流 — 稳健但输出偏慢

- 核心是 `HiddenRoots` 每回合 3(4) Stretch + `DeepStretch`/`Bounce`/`ChoKi` 的一次性大额格挡；`BlossomShot` 把射箭伤害转成下一张格挡牌的 Stretch。
- `ChoBarbs` 提供 2(3) 临时荆棘，适合对抗多段攻击；`Enrapture`、`Yoga` 仅多人可用。
- 该线更适合作为箭矢或旋律体系的**防御副线**，单走缺少稳定终结；后期用 `Timber`、`Coda`、`HeavyShot` 补输出。

### 3.5 娱乐/大后期橙卡与特殊组件

- `MythicForm` 3 费能力：每回合开始把 1 张随机 Tarot 卡加入手牌；基础 Ethereal，升级移除 Ethereal。不是直接升级 Tarot。
- `Simpleton` 2 费能力：回合结束自动打出手牌中费用最低的 1(2) 张非 Unplayable 牌；可能自动打出高费 X 牌或关键技能，需预先排序/清空不想自动打的牌。
- `Florescence` 1 费：选 1 张手牌变成 `TheShot`；`TheShot` 为 0 费、Exhaust、射箭 20(25)。
- `ShowOff` 0 费 Exhaust：获得当前 Aim（初始 5），本回合若击杀敌人则永久增加此牌 2(3) Aim；适合收割小怪成长。
- `DivineShot`（Ancient）0 费 Retain，40(50) 箭伤；`LostLute`（Ancient）见旋律体系。

---

## 4. 选牌、删牌与升级优先级

### 4.1 通用选牌分层

| 层级 | 卡牌 |
|---|---|
| 看到就拿 | `Nock`、`QuickShot`、`TrickShot`、`KiChant`、`DeepStretch`、`ChoReady`、`WahTouch`、`Optimism`（有 Sadness 体系时） |
| 高优先 | `TwinShot`、`BowSmack`、`HobblingShot`、`Uproot`、`Wrest`、`ChoFirm`、`KiHop`、`Motif`、`SongPath`、`ExplosiveArrows`、`SerratedArrows` |
| 按体系拿 | `HeavyShot`、`Archery`、`Honing`、`Quiver`、`Quietus`、`MelodicShot`、`Coda`、`WahSymphony`、`ChoChorus`、`Lullaby`、`PunchOfJoy`、`AllIsWell`、`Ecstasy`、`Ennui` |
| 情境牌 | `RainShot`（多敌人）、`Timber`（能击杀触发）、`Nail`（已中箭）、`EpicRetrieval`（能准确拔箭）、`Recall`（需要回收）、`Growth`、`Rummage`、`Vitriol`、`Jest` |
| 通常少拿 | 无回收手段时的多张高费射箭；`Encore`（抽牌后只能再打 1 张）；`MythicForm`（未升级有 Ethereal）；过多生成 Sadness 却没有转化；`Coda` 前期无旋律；3 费 `Honing` 当回合无法射出 |

### 4.2 硬规则

1. 卡组 >28 张时，不拿不能补强输出、防御、抽牌或回收的牌；奖励可跳过。
2. **射箭牌与回收牌配套**：每加入 2 张以上射箭牌，至少保证 1 种可靠回收/拔箭或击杀手段；反之只有回收没有射箭也不拿。
3. 同体系核心能力牌一般 ≤2：`Archery`、`Honing`、`Motif`、`HiddenRoots`、`AllIsWell`；`Quiver` 可按需要增加槽位，但不要为凑槽位牺牲卡组密度。
4. 不要同时硬凑箭、三旋律、Sadness 三条线；最多“一主一辅”。
5. 单人局看到 6 张 MultiplayerOnly 牌直接跳过。
6. 删牌顺序：`StrikeFool` → `DefendFool`（保留 2–3 张）→ 其他低效攻击/多余 Sadness 生成牌。初始 `FoolishShot` 可在箭体系成型后删除，但不要在没有替代输出时过早删除。
7. 升级顺序（默认）：`Nock`（7 Aim）> `TrickShot`（抽3）> `Uproot`（4 易伤）> `HeavyShot`（Aim×4）> `Honing`（2 费）> `Archery`（8 Aim）> `Motif`（1 费）> `Optimism`（去 Exhaust）> `Quiver`（Innate）> 主力射箭/格挡。
8. 旋律流优先把 `Motif`、`Coda`、`WahSymphony`、`MelodicShot` 升到关键阈值；Sadness 流优先 `Optimism` 与 `PunchOfJoy`。

---

## 5. 遗物

### 5.1 专属遗物（8 件） `[源码]`

| 遗物 | 稀有度 | 效果 | Fool 用法 |
|---|---|---|---|
| `SongBow` | Starter | 每场战斗开始 6 Aim | 第一箭爆发；不补箭 |
| `ExerciseMat` | Common | 第一回合开始获得 6 Stretch | 第一张格挡牌 +6；可与 DeepStretch 叠加 |
| `Ocarina` | Uncommon | 第一回合开始把 1 张随机 Wah/Cho/Ki 牌加入手牌 | 帮助起手点亮第一类旋律 |
| `WhittlingKnife` | Uncommon | 每次你洗牌时获得 5 Aim | 薄卡组反复洗牌可累积；不是每回合 |
| `Twine` | Rare | 每次你的箭被拔出/回收时获得 4 格挡 | Recall/Wrest/Uproot/击杀回收均触发，拔多支可多次 |
| `Fertilizer` | Rare | 每当你生成 `Sadness`，获得 1 力量 | 情绪流核心；生成多张可连续成长 |
| `ConductorsBaton` | Rare | 每回合首次集齐三类旋律后，在完成判定的那张牌结算后立即获得减伤：本回合受到攻击伤害 ×0.75，直到下个自己的回合；每回合限 1 次 | 集齐 Wah/Cho/Ki 的那回合即可获得，无需再额外出牌触发 |
| `BizarreLamp` | Shop | 第一回合开始向手牌加入 `Joy` 与 `Sadness` 各 1 | Joy 可立即转 1 能量+抽1；Sadness 可喂 AllIsWell/Fertilizer/Anguish |

### 5.2 通用关键遗物

| 功能 | 优先遗物 | 说明 |
|---|---|---|
| 能量/起手 | `Lantern`、`HappyFlower`、`IceCream`、`BagOfPreparation` | 三旋律与 X 费牌都需要能量；能量遗物优先级最高 |
| 攻击/多段 | `Vajra`、`Akabeko`、`Shuriken`、`PenNib`、`Nunchaku`、`OrnamentalFan` | TwinShot/RepeatShot/MelodicShot 多段命中；Shuriken 与多攻击牌配合好 |
| 易伤/增伤 | `PaperPhrog` | 易伤倍率 1.5→1.75；WahTouch/HobblingShot/Uproot 可稳定挂易伤 |
| 抽牌/洗牌 | `TheAbacus`、`UnceasingTop`、`MummifiedHand` | TheAbacus 还能配合 WhittlingKnife 的洗牌 Aim |
| 防御 | `Anchor`、`Orichalcum`、`HornCleat`、`CaptainsWheel`、`Vambrace` | Fool 前期格挡偏依赖 Cho/Stretch；Vambrace 放大首张格挡牌 |
| 回复/续航 | `MeatOnTheBone`、`BloodVial` | Fool 初始仅 77 HP，没有 BurningBlood，战后回复要谨慎规划 |

---

## 6. 三幕阶段、商店与地图

### 6.1 第一幕：先解决“箭射完后做什么”

1. 前 1–3 场优先拿 `QuickShot`、`BowSmack`、`WahTouch`、`ChoReady`、`DeepStretch` 等不依赖完整体系的牌。
2. 第一张 `Nock`/`ArrowStab` 或 `KiChant`/`TrickShot` 能显著改善流畅度；不要先拿多张高费终结。
3. 精英可打，但 Fool 没有 Ironclad 的战后 6 回血；HP <60% 且没有格挡/药水时优先休息或普通战。
4. 商店先删 Strike，再考虑关键能量遗物；不要为买一张不兼容的稀有牌放弃删牌。
5. Boss 前至少准备：1 个可靠防御手段、1 个非箭输出点、1 张群体伤害（WahSweep/WahBlast/RainShot/Timber 二阶段）。

### 6.2 第二幕：确定主体系并压缩牌组

- 箭流补齐回收与 Aim；旋律流补齐 Motif/抽牌与三类标签；情绪流补齐 Optimism/PunchOfJoy 之一。
- 开始批量删 Strike、多余 Defend 和卡手的低收益射箭牌；保持每回合能办事。
- 第二幕多群体战，`WahSweep`、`WahBlast`、`ExplosiveArrows`、`RainShot`、`Timber` 的价值上升。
- 面对塞状态/苦难的敌人，保留 `Optimism`、消耗/转化手段与手牌数量；不要把 Sadness 当作无代价白板。

### 6.3 第三幕：引擎成型与爆发阈值

- 卡组宜 20–26 张；明确每回合的“启动牌—增伤—终结”顺序。
- 至少保留 1 个大额格挡（ChoChorus/Jest/HiddenRoots+Stretch/Lullaby）与 1 个爆发终结（HeavyShot、Coda、RepeatShot、WahSymphony、Anguish）。
- 进阶 10 连续 Boss 时不要在第一个 Boss 交掉全部药水；`Recall`/`Wrest` 留作第二 Boss 的资源回收。

---

## 7. Boss 的 Fool 向对策

> HP 格式为 `基础 / ToughEnemies·DeadlyEnemies`，沿用本目录同版本 Ironclad 指南已整理的 v0.114 源码数值；重点是每条的 Fool 动作。

### 7.1 第一幕 Boss

| Boss | HP | 关键机制 | Fool 对策 |
|---|---|---|---|
| **Vantom** | 173 / 183 | Slippery 8/9：每次受伤最多掉 1 HP；肢解 26/30+Wound | 用 TwinShot/RepeatShot/MelodicShot/WahBlast 多段剥层；Aim 对每段收益需按实际结算，别把大单发全交在 Slippery 上；肢解回合预留 ChoFirm/ChoBarbs |
| **CeremonialBeast** | 252 / 262 | Plow 150/160，血量降至阈值后眩晕并进入二阶段；Ringing 回合只能打 1 张牌 | 眩晕前攒 Aim、Quiver 与 Coda/HeavyShot；Ringing 回合只打最高价值的一张，优先 0 费 Recall/Nock/QuickShot 或大额防御 |
| **TheKin** | 神官 190/199 + 信徒约 58–63 | 神官死亡结束战斗；信徒干扰 | 箭与 Coda/Timber 全部直杀神官；WahSweep 只用于清理信徒，不要把爆发摊给 Minion |
| **WaterfallGiant** | 240 / 250 | 蒸汽层数；击杀后眩晕并准备等同层数的爆炸 | 压蒸汽、速杀；“击杀”后下一回合仍需满格挡，留 ChoChorus/Jest，不要把箭全部用于收割后无法防御 |
| **SoulFysh** | 211 / 221 | 塞 Beckon，留手回合末 6 点不可格挡伤害；FADE 获无形 | Beckon 必须打出/处理；FADE 回合铺 Archery/Motif/HiddenRoots 等能力并保留箭，无形结束后再交 Aim 爆发 |
| **LagavulinMatriarch** | 222 / 233 | 覆甲 12+沉睡 3 回合；未格挡伤害惊醒并移除覆甲；灵魂汲取扣力量/敏捷 | 沉睡回合铺能力/攒 Aim，不要用 QuickShot 小伤提前惊醒；惊醒后用 HobblingShot/WahTouch 挂虚弱易伤，防御其高伤斩击 |

### 7.2 第二幕 Boss

| Boss | HP | 关键机制 | Fool 对策 |
|---|---|---|---|
| **TheInsatiable** | 321 / 341 | Sandpit 4 每敌方回合 −1，归零即死；FranticEscape 增加 Sandpit 与费用 | 纯竞速；Nock/Archery/HeavyShot、Coda、WahSymphony 全交，格挡无意义；FranticEscape 非必要不打，避免费用永久增长 |
| **KnowledgeDemon** | 379 / 399 | 每 4 回合诅咒三选一/多选；PONDER 回血 30+力量 | 优先选少抽牌/低出牌数惩罚中可接受的一项；用 Coda/HeavyShot 少而重爆发，避免被回血拖长；怠惰时不要依赖 KiChant 多段连打 |
| **KaiserCrab** | 209/219 + 199/209 | BackAttack 对背后目标 ×1.5；同伴死亡 +6 力量+99 格挡 | 尽量同回合双杀：WahBlast/WahSymphony/ExplosiveArrows/RainShot；若不能，先处理高伤 Rocket，并保留拔箭回收避免箭卡在死亡目标上 |

### 7.3 第三幕 Boss

| Boss | HP | 关键机制 | Fool 对策 |
|---|---|---|---|
| **Queen** | 400/419 + 聚合体 199/211 | Bound 限制每回合 Bound 牌出牌数；随后 99 层虚弱/易伤；聚合体存活时女王防御 | 先杀聚合体；用 Motif/KiChant 找关键牌，Bound 不影响普通牌；99 易伤是你打她的窗口，但自身虚弱时箭伤降低，优先靠格挡与能力过渡 |
| **TestSubject** | 100/111→200/212→300/313 | 每打 1 张技能牌 +1 力量；二阶段塞 Wound；三阶段无形+45 重扑 | 一阶段少打 Cho/Ki 技能，改用攻击与能力；把 Coda/HeavyShot 留给三阶段；Wound 会妨碍抽牌，用 Optimism 以外的消耗/弃牌手段处理（Wound 不是 Sadness，不要误判） |
| **Aeonglass** | 512 / 535 | 每打 6 张牌塞 1 张 Wither；Artifact 3；会升级 Wither | 用低费 WahTouch/多段牌破 Artifact，但控制总出牌数；Motif 抽牌会加速 Wither 生成，爆发回合再用；Wither 不可打出，不能靠 Optimism（只吃 Sadness）处理 |

---

## 8. 精英对策

| 精英 | HP | 机制要点 | Fool 动作 |
|---|---|---|---|
| **BygoneEffigy** | 127 / 132 | 每打 1 张牌，本回合所受攻击伤害 +10%；次回合 +10 力量 | 少打低价值连段，用 HeavyShot/Coda/Timber 大单发；不要为凑三旋律无脑打 5–6 张牌 |
| **Byrdonis** | 81–90 | 每回合结束 +1 力量；俯冲/啄击循环 | 3–4 回合内速杀；HobblingShot、Vitriol、WahTouch 的虚弱/易伤价值高 |
| **PhrogParasite** | 61–68 | 感染牌；死亡召唤 4 只 Wriggler | 留 WahSweep/WahBlast/RainShot/ExplosiveArrows 处理幼虫；Sadness 不是 Infection，别混用转化牌 |
| **PhantasmalGardeners×4** | 各 26–32 | 每回合首次受击获格挡；会 +力量 | 用大伤害而非多段剥首击格挡；逐个点杀，Timber 击杀后的全体 30(35) 很强 |
| **SkulkingColony** | 75 / 80 | 每方回合最多受 20 未格挡伤害 | 不要交 RepeatShot/Coda 全部爆发；按回合稳定输出，Aim 与力量成长更有价值 |
| **TerrorEel** | 140 / 150 | HP ≤70/75 时受伤眩晕并施加 99 易伤 | 把 HeavyShot/Quietus/Coda 留在眩晕回合一波带走；此前保留箭矢与回收 |
| **Decimillipede×3** | 各 40–52 | 死亡后可复活，其他节段存活时 | 不打均匀群体伤害，逐个击杀；WahHammer 对中箭目标翻倍、Nail 等单体牌优先 |
| **Entomancer** | 145 / 165 | 每被攻击牌命中塞 Dazed；蜂群多段攻击 | 减少攻击牌次数，优先 Coda/Timber/HeavyShot 大单；用 ChoBarbs/格挡应对蜂群 |
| **InfestedPrism** | 161 / 171 | 给所有技能牌 Tainted；多段攻击 | 少打 Cho/Ki 技能，改用射箭攻击与能力；VitalSpark 会重复施加，别指望一次清除 |
| **KnightGang** | 101/108、93/97、82/89 | SpectralKnight 使牌 Hexed；MagiKnight 移除升级 | 先秒 SpectralKnight 与 MagiKnight；被降级后优先靠基础机制，不要依赖已升级的 Optimism/Recall |
| **MechaKnight** | 300 / 320 | Artifact 3；塞 Burn；蓄力后 35/40 重斩 | 当 Boss 打；先用低费减益破 Artifact，Burn 与 Sadness 不同，Optimism 不能消耗；留大额格挡和药水 |
| **SoulNexus** | 234 / 254 | 29/31、6/7×4、18/19+减益循环 | 虚弱收益高；多段漩涡前用 ChoBarbs/格挡，单体大招前保留 Recalled 箭用于下一轮反打 |

---

## 9. Agent 决策规则（if-then）

### 战斗中

1. **先算斩杀**：若所有可用攻击的预期总伤害（含易伤、Aim、Honing、SerratedArrows）能穿过格挡击杀目标，则优先斩杀；击杀会回收该目标身上的箭。
2. **无可用箭**：不要把 `FoolishShot`、`QuickShot`、`TwinShot`、`HeavyShot` 等当作有效伤害；先打非射箭牌、回收箭或结束出牌。
3. **箭在目标身上且需要再次射击**：若 `ImpaledPower.HitCounter==1`，先用任意攻击触发拔箭；若需要立即回收且目标不会死，用 `Wrest`/`Uproot`/`Recall`。
4. **多敌人**：箭优先插高血核心目标，避免分散到将要死亡的小怪；`ExplosiveArrows` 适合多敌人，`RainShot` 适合主目标高伤害时溅射。
5. **Aim 使用**：若下一张箭是 HeavyShot，先叠 Aim 再打；若只有 QuickShot，且即将死亡/需要回收，可直接用掉，不要为等待 HeavyShot 空过致命回合。
6. **Stretch 使用**：先确认下一张牌确实获得格挡；不要先打非格挡攻击把 Stretch 留到之后，除非本回合不再需要防御。ChoKi 会在结算后保留 Stretch。
7. **旋律顺序**：若计划打 WahBlast/ChoLimbs/KiRest，先打 Cho/Ki 或 Wah/Ki 前置；若计划打 Coda/HarmonicShield/MelodicShot，尽量先点亮三类再打。
8. **Motif/LostLute**：多标签牌可一次点亮多个类别，优先用它们触发抽牌/自动打出；但不要为触发 Motif 打出无用牌。
9. **KiChant**：置顶 3(4) 张中选 1，其余被弃；先确认弃牌堆没有需要 WahKi 回收的关键牌，或先使用 WahKi。
10. **KiRest**：需要下回合能量且本回合已点亮 Wah/Cho 时再打，可同时保留整手牌；不要在手牌已空时高估保留效果。
11. **Sadness 管理**：手牌 Sadness 多且有 Optimism 时，先打 Optimism 再打会继续生成 Sadness 的牌；若 Optimism 未升级且本轮只需一次抽牌，注意它会自消耗。
12. **Joy**：通常优先打，因为 0 费得能量+抽牌；但注意它是 Exhaust，且抽牌可能触发 Aeonglass 的 Wither 计数。
13. **Ennui**：牌组没有 Sadness 转化/消耗且手牌已满时，不要为多抽 2 张而拿；每回合额外 Sadness 会迅速阻塞。
14. **Encore**：需要补牌且还剩最后一张高价值牌时使用；其结算后本回合只能再打 1 张，不要在还想连续出 Cho/Ki 或多段攻击前打出。
15. **Simpleton**：打出前检查手牌，避免自动打出高费 Coda、X 费 Brace/RepeatShot 或会生成大量 Sadness 的牌；它在回合结束阶段结算。
16. **特殊 Boss**：Vantom 用多段；SkulkingColony 不交爆发；TheInsatiable 竞速；CeremonialBeast/Ringing 只打一张；TestSubject 一阶段少技能；Aeonglass 控制出牌数；Queen 先杀聚合体。

### 非战斗中

1. 选牌先补当前体系缺口：输出、防御、抽牌、箭回收，四者至少有一项明显提升才拿。
2. 金币优先删关键 Strike/Defend；若卡组已薄，再买能量遗物与核心稀有牌。
3. 休息点：HP 低于下一场预计爆发伤害时优先回复；否则升级 Nock/TrickShot/Uproot/体系核心。
4. 地图：HP 健康且药水充足才主动精英；Fool 无战后回血，不要连续无休息打多个精英。
5. 药水留给斩杀、大额防御或 Boss 二/三阶段；箭相关药水与能量药水可在爆发回合前使用。
6. 事件中扣除最大生命、加入诅咒/Sadness 类副作用时，要按“是否进一步阻塞牌组”估值，不只看 immediate 收益。

---

## 10. 附录 A：91 张完整卡池 `[源码/_meta/Fool.txt]`

格式：`ID | 费用 | 类型 | 稀有度 | 目标 | 关键词/限制`。以下与 `FoolCardPool` 一致。

**Basic（3）**
```text
DefendFool | 1 | S | Basic | Self |
FoolishShot | 1 | A | Basic | AnyEnemy | Shoot/FromArrow
StrikeFool | 1 | A | Basic | AnyEnemy | Strike
```

**Common（20）**
```text
ArrowStab | 2 | A | Common | AnyEnemy |
BowSmack | 1 | A | Common | AnyEnemy |
ChoBarbs | 1 | S | Common | Self | Cho
ChoFirm | 1 | S | Common | Self | Cho
ChoReady | 1 | S | Common | Self | Cho
DeepStretch | 1 | S | Common | Self |
Jest | 2 | S | Common | Self |
KiChant | 1 | S | Common | Self | Ki
KiHop | 1 | A | Common | AnyEnemy | Ki
KiWhip | 1 | A | Common | AnyEnemy | Ki
MourningBlow | 0 | A | Common | AnyEnemy |
Nock | 0 | S | Common | Self |
QuickShot | 0 | A | Common | AnyEnemy | Shoot
RainShot | 1 | A | Common | AnyEnemy | Shoot
TwinShot | 1 | A | Common | AnyEnemy | Shoot
Recall | 0 | S | Common | AnyEnemy | Exhaust+Retain
SorrowfulStrike | 1 | A | Common | AnyEnemy | Strike
WahHammer | 1 | A | Common | AnyEnemy | Wah
WahSweep | 1 | A | Common | AllEnemies | Wah
WahTouch | 1 | A | Common | AnyEnemy | Wah
```

**Uncommon（38）**
```text
AllIsWell | 1 | P | Uncommon | Self |
Anguish | 1 | A | Uncommon | AnyEnemy |
BlossomShot | 2 | A | Uncommon | AnyEnemy | Shoot
BlotOutTheSky | 1 | S | Uncommon | Self | Exhaust
Brace | 0(X) | S | Uncommon | Self |
ChoKi | 1 | S | Uncommon | Self | Cho+Ki
ChoLimbs | 2 | S | Uncommon | Self | Cho
Compost | 0 | P | Uncommon | Self | MultiplayerOnly
DislikeYou | 1 | A | Uncommon | AnyEnemy |
Enrapture | 1 | S | Uncommon | AnyAlly | MultiplayerOnly
EpicRetrieval | 2 | A | Uncommon | AnyEnemy |
ExplosiveArrows | 1 | P | Uncommon | Self |
Growth | 1 | S | Uncommon | Self |
HarmonicShield | 1 | S | Uncommon | Self |
HeavyShot | 2 | A | Uncommon | AnyEnemy | Shoot
HiddenRoots | 1 | P | Uncommon | Self |
HobblingShot | 1 | A | Uncommon | AnyEnemy | Shoot
KiRest | 2 | S | Uncommon | Self | Ki
LockedIn | 1 | S | Uncommon | Self |
PunchOfJoy | 2 | A | Uncommon | AnyEnemy |
Quiver | 1 | P | Uncommon | Self |
RhythmStrike | 0 | A | Uncommon | AnyEnemy | Strike
Rummage | 1 | S | Uncommon | Self |
SerratedArrows | 1 | P | Uncommon | Self |
SongPath | 1 | P | Uncommon | Self |
SteadyCadence | 1 | A | Uncommon | AnyEnemy |
Timber | 3 | A | Uncommon | AnyEnemy |
TrickShot | 1 | A | Uncommon | AnyEnemy | Shoot
Tune | 1 | P | Uncommon | Self | Ki相关
Uproot | 0 | S | Uncommon | AnyEnemy |
ViolentChord | 1 | P | Uncommon | Self | Wah相关
Vitriol | 0 | S | Uncommon | AnyEnemy |
WahBlast | 2 | A | Uncommon | AllEnemies | Wah
WahCho | 0 | A | Uncommon | AnyEnemy | Wah+Cho
WahKi | 1 | A | Uncommon | AnyEnemy | Wah+Ki
WhistlingArrows | 0 | S | Uncommon | Self |
Wrest | 0 | S | Uncommon | AnyEnemy |
Yoga | 1 | S | Uncommon | AllAllies | MultiplayerOnly
```

**Rare（28）**
```text
Archery | 1 | P | Rare | Self |
Bounce | 1 | S | Rare | Self |
BrightenUp | 1 | S | Rare | Self | Exhaust
ChoChorus | 3 | S | Rare | Self | Cho
Coda | 6 | A | Rare | AnyEnemy |
CoveringFire | 1 | P | Rare | Self | MultiplayerOnly
Ecstasy | 2 | P | Rare | Self |
Encore | 0 | S | Rare | Self | 之后限打1张
Ennui | 1 | P | Rare | Self |
Ensemble | 3 | S | Rare | Self | Exhaust+MultiplayerOnly
Florescence | 1 | S | Rare | Self |
Honing | 3 | P | Rare | Self |
KiVerse | 1 | S | Rare | Self | Ki
Lullaby | 1 | P | Rare | Self |
MelodicShot | 1 | A | Rare | AnyEnemy | Shoot
Motif | 2 | P | Rare | Self |
MythicForm | 3 | P | Rare | Self | Ethereal
Nail | 2 | A | Rare | AnyEnemy |
Optimism | 1 | S | Rare | Self | Exhaust
Quietus | 1 | S | Rare | Self | Exhaust
RepeatShot | 0(X) | A | Rare | AnyEnemy | Shoot
SelfDeprecate | 1 | S | Rare | AllAllies | MultiplayerOnly
ShowOff | 0 | S | Rare | Self | Exhaust
Simpleton | 2 | P | Rare | Self |
SkyShot | 1 | A | Rare | AnyEnemy | Exhaust+Innate
WahChoKi | 2 | A | Rare | AnyEnemy | Wah+Cho+Ki
WahSymphony | 2 | A | Rare | AllEnemies | Wah
Yah | 1 | P | Rare | Self |
```

**Ancient（2，来自远古者奖励）**
```text
DivineShot | 0 | A | Ancient | AnyEnemy | Retain+Shoot
LostLute | 3 | P | Ancient | Self |
```

---

## 11. 附录 B：关键卡数值表（60+ 张） `[源码]`

格式：`ID | 费用 | 基础效果 | 升级变化`。

**箭矢 / Aim / 回收**

| ID | 费用 | 基础效果 | 升级后 |
|---|---:|---|---|
| FoolishShot | 1 | 15 箭伤 | 20 |
| QuickShot | 0 | 10 箭伤 | 13 |
| TwinShot | 1 | 7 箭伤×2 | 10/段 |
| RainShot | 1 | 12 箭伤；将总伤害+超杀扩散给其他敌人，并移除 Aim/Quietus | 15 |
| ArrowStab | 2 | 13 伤害+6 Aim | 15+8 Aim |
| Nock | 0 | 5 Aim | 7 |
| Brace | X | 每次能量支付给 8 Aim，共 X 次 | 每次 11 |
| ChoReady | 1 | 7 格挡+3 Aim | 9 格挡+4 Aim |
| Archery | 1 | 每回合开始 6 Aim | 8 |
| HeavyShot | 2 | 16 箭伤；Aim 加值×3 | 17 伤、×4 |
| HobblingShot | 1 | 13 箭伤+1 虚弱+1 易伤 | 14 伤、各 2 层 |
| TrickShot | 1 | 12 箭伤，命中后抽 2 | 14 伤、抽 3 |
| BlossomShot | 2 | 11 箭伤；按总伤害+超杀获得 Stretch | 14 |
| EpicRetrieval | 2 | 15 伤；若此牌拔箭得 3 能量 | 20 伤、4 能量 |
| Recall | 0 | Retain；拔目标全部箭；Exhaust | 失去 Exhaust |
| Wrest | 0 | 拔全部箭后抽 2 | 抽 3 |
| Uproot | 0 | 拔全部箭后给 3 易伤 | 4 易伤 |
| Quiver | 1 | +1 箭槽 | Innate |
| Honing | 3 | 箭伤×2 | 2 费 |
| Quietus | 1 | 下一张箭伤×2，回合末移除；Exhaust | 3 倍（Amount 2→3） |
| SerratedArrows | 1 | 对中箭目标伤害 +50% | +75% |
| ExplosiveArrows | 1 | 每次箭插入对全体 8 伤 | 11 |
| MelodicShot | 1 | 12 箭伤；段数=1+已点亮旋律类数 | 14/段 |
| RepeatShot | X | 13 箭伤×X | 16/段 |
| SkyShot | 1 | 30 箭伤；Innate、Exhaust | 40 |
| DivineShot | 0 | 40 箭伤；Retain | 50 |
| TheShot（token） | 0 | 20 箭伤；Exhaust | 25 |

**旋律 / 攻击 / 能力**

| ID | 费用 | 基础效果 | 升级后 |
|---|---:|---|---|
| WahTouch | 1 | 6 伤+1 易伤 | 8 伤+2 易伤 |
| WahHammer | 1 | 9 伤；目标中箭则×2 | 11 |
| WahSweep | 1 | 全体 8 伤 | 11 |
| WahBlast | 2 | 全体 14；先有 Cho/Ki 则打 2 次 | 18/段 |
| WahCho | 0 | 3 伤+3 格挡 | 5/5 |
| WahKi | 1 | 3 伤×2；弃牌堆 1 张放抽牌堆顶 | 4/段 |
| WahChoKi | 2 | 8 伤+8 格挡+抽1 | 10/10+抽2 |
| WahSymphony | 2 | 全体 `6+4N`；N=牌组中 Cho/Ki 标签数 | 每 N 改为 +6 |
| Coda | 6 | 40 伤；每类旋律费用−2 | 55 |
| ChoFirm | 1 | 5 格挡；有可用箭时获得两次 | 7/次 |
| ChoBarbs | 1 | 8 格挡+2 临时荆棘 | 10+3 |
| ChoLimbs | 2 | 5 格挡×2；本回合先有 Wah/Ki 则费用−2 | 7/次 |
| ChoChorus | 3 | 14 格挡；自动打出手中所有 Wah/Ki 牌 | 18 |
| ChoKi | 1 | 8 格挡；结算后按原层数保留 Stretch | 11 |
| KiChant | 1 | 看抽牌堆顶 3 张，选 1 入手，其余弃置 | 4 张 |
| KiHop | 1 | 7 伤；目标已中箭则抽2 | 8 伤、抽3 |
| KiWhip | 1 | 5 伤；下回合+2 能量 | 6 伤、+3 |
| KiRest | 2 | 下回合+4 能量；先有 Wah/Cho 则保留手牌 | +5 能量 |
| KiVerse | 1 | 本回合下一张 Wah/Cho 牌额外打出 1 次 | 接下来 2 次 |
| Motif | 2 | 首次点亮每类旋律抽1 | 1 费 |
| LostLute | 3 | 首次点亮每类旋律，从抽牌堆顶自动打出1 | 2 费 |
| SongPath | 1 | 首次 Cho 旋律给 4 格挡 | 6 |
| ViolentChord | 1 | 首次 Wah 旋律对全体 7 伤 | 9 |
| Tune | 1 | 首次 Ki 旋律随机升级手牌 1 张 | 2 张 |
| Lullaby | 1 | 集齐三类旋律后给 12 格挡，每回合1次 | 16 |
| HarmonicShield | 1 | 4 格挡；每类已点亮旋律再+4 | 6 与 +6/类 |
| RhythmStrike | 0 | 4 伤；段数=1+旋律类数 | 5/段 |
| SteadyCadence | 1 | 10 伤；抽牌数=已点亮旋律类数 | 13 |

**Sadness / Joy / Stretch / 其他**

| ID | 费用 | 基础效果 | 升级后 |
|---|---:|---|---|
| Optimism | 1 | 消耗全部手牌 Sadness，每张抽1；自身 Exhaust | 失去 Exhaust |
| Rummage | 1 | 抽3，生成1 Sadness | 抽4 |
| Jest | 2 | 15 格挡+1 Sadness | 19 |
| SorrowfulStrike | 1 | 13 伤+1 Sadness | 17 |
| MourningBlow | 0 | 10 伤；打出后变为 Sadness | 15 |
| Vitriol | 0 | 2 虚弱+生成2 Sadness | 3 虚弱 |
| PunchOfJoy | 2 | 14 伤；把1张 Sadness 变 Joy | 16 伤、变2张 |
| BrightenUp | 1 | 生成2 Sadness+2 Joy；Exhaust | 3 Joy |
| AllIsWell | 1 | 每生成1 Sadness 给4格挡 | 6 |
| Anguish | 1 | `6+6N`，N=本局生成 Sadness 数 | `7+7N` |
| Ennui | 1 | 每回合多抽2；每次打出使每回合 Sadness 生成数+1 | 多抽3 |
| Ecstasy | 2 | 每回合开始把1 Sadness 变 Joy | 1 费 |
| Growth | 1 | 8 格挡；把手中1 Sadness 变成本牌复制 | 11 |
| DeepStretch | 1 | 7 Stretch+抽1 | 10 |
| Bounce | 1 | 8 Stretch；上回合打出过则回合开始回到手牌 | 11 |
| HiddenRoots | 1 | 每回合开始3 Stretch | 4 |
| ShowOff | 0 | 得5 Aim；本回合击杀使此牌永久 Aim+2；Exhaust | 成长+3 |
| Simpleton | 2 | 回合结束自动打最低费1张 | 2张 |
| MythicForm | 3 | 每回合加1张随机 Tarot；Ethereal | 移除 Ethereal |
| Timber | 3 | 20 伤；若击杀，对全体造成30 | 25/35 |
| Nail | 2 | 仅对已中箭目标造成20伤并给2虚弱+2易伤 | 25、各3 |
| DislikeYou | 1 | 8 伤；目标本玩家回合内受箭伤+50% | 9 伤、+75% |
| Yah | 1 | 每回合首次拔箭得1能量 | 2 |
| Encore | 0 | 得1能量、抽2；之后本回合只能再打1张牌 | 抽3 |
| LockedIn | 1 | 从抽牌堆选1张 Shoot 牌入手 | 0 费 |
| BlotOutTheSky | 1 | 随机生成1张本回合免费 Shoot 牌；Exhaust | 0 费 |
| WhistlingArrows | 0 | 3 格挡；在弃牌堆中时射箭后回到手牌 | 4 格挡 |
| Joy（token） | 0 | 得1能量、抽1；Exhaust | 得2能量 |

---

## 12. 版本改动、常见错误与不确定项

### 12.1 v0.114.0 必须覆盖的重做 `[补丁+源码]`

- 新增 `Optimism`；`RapidShot` 重做并改名为 `TwinShot`（Common，7(10)×2）。
- `ArrowStab` 从“回收 Shoot 牌”改为 **2 费 13(15)+6(8) Aim**；旧攻略若仍写 1 费 9/12 并从弃牌堆取射箭牌，直接判错。
- `Growth` 从“消耗 Sadness 换 Stretch”改为 **8(11) 格挡+把 1 张 Sadness 复制成本牌**。
- `Florescence` 改为 1 费选 1 张手牌变 `TheShot`；`TheShot` 改为 0 费 20(25)、Exhaust。
- `Recall` 改为 0 费 Retain、拔箭、Exhaust，升级失去 Exhaust；`TrickShot` 改为射箭+抽 2(3)，不再返回手牌。
- `Tune` 改为首次 Ki 旋律随机升级手牌 1(2) 张；`HarmonicShield` 改为 4(6) 基础格挡+每类旋律 4(6)。
- `WahKi` 改为 3(4)×2 并把弃牌堆牌放抽牌堆顶；`Honing` 从 +50% 改为箭伤×2；`Quiver` 升级改为 Innate；`Simpleton` 升级改为自动打 1(2) 张。
- 其他削弱/加强包括 ChoReady、KiRest、Lullaby、ViolentChord、SongPath、Bounce、RepeatShot、WahSymphony（不再统计 Wah）、SerratedArrows、ExplosiveArrows、ChoChorus、Quietus、ShowOff、AllIsWell 等；旧攻略的数值表不可直接引用。

### 12.2 常见错误

1. **“每回合自动补 1 支箭”**：错误。初始只有 1 槽，靠击杀、拔箭和 Quiver 回收/扩槽。
2. **“Aim 加所有攻击”**：错误。只加 `FromArrow` 攻击；Stretch 只加下一张格挡牌。
3. **“Cho/Ki/Wah 是三种可储存能量”**：不准确。它们是本回合首次出牌判定的旋律标签，不是常驻资源。
4. **“Growth/Flower 是植物成长体系”**：错误。没有独立植物资源；实际是 Sadness 复制与手牌转化。
5. **“Sadness 会像 Burn 一样掉血”**：错误。Sadness 是不可打出的 Retain 状态牌，本身无伤害。
6. **“Optimism 能消耗 Wound/Wither/Burn”**：错误。只选择 `Sadness`。
7. **“WahSymphony 统计所有旋律牌”**：v0.114 只统计 Cho/Ki 标签，不再统计 Wah。
8. **“KiVerse 能复制 Ki 牌”**：错误。只增强 Wah/Cho；旧版本描述易误导。
9. **“Nail 无条件 20 伤”**：错误。目标必须已经中箭；Wrest/Uproot 也要求目标中箭。
10. **把 MultiplayerOnly 牌纳入单人计划**：Compost、CoveringFire、Enrapture、Ensemble、SelfDeprecate、Yoga 均不可用于单人构筑。
11. **把 Encore 当重播/连击复制**：错误。它只提供能量、抽牌和“之后只能再打 1 张”的限制。

### 12.3 待实机确认 / 风险项

- `ImpaledPower` 的多段攻击计数、Aim 对多段射箭的每段加成，应以战斗伤害预览和实际日志为准；本文不把未实测的每段细节写成绝对规则。
- 各 Boss/精英 HP 与行动循环来自同版本整理表；进阶/难度、多人缩放、Dread Dominion 可能改变数值。
- 卡牌解锁受 Epoch 限制（`Fool2Epoch`/`Fool5Epoch`/`Fool7Epoch` 等）；未解锁时不会出现在奖励池。若局内未见某张卡，先检查解锁状态，不要误判为版本删除。
