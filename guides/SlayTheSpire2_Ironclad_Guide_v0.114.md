# 《杀戮尖塔2》铁甲战士（Ironclad）攻略 — 供 AI Agent 解析

## 0. 元信息与使用约定

| 项 | 内容 |
|---|---|
| 游戏版本 | **v0.114.0**（2026-11-25，抢先体验 public-beta 分支；本机安装版本 `release_info.json`） |
| 数据基准 | 本机 v0.114.0 反编译源码（`sts2.dll`）中的卡牌/遗物/状态/怪物类，数值以源码为准 |
| 交叉验证 | 官方补丁说明 + 社区 wiki；冲突处已在文中标注 |
| 角色 | Ironclad（铁甲战士），默认初始角色，无需解锁 |

**解析约定（agent 请严格遵守）**

1. **英文类名是唯一主键**。中文译名各站不统一（如 Offering = 祭品/献祭），本文给出常见译名，但匹配时一律用英文 ID。
2. 数值格式：`基础 → 升级后`。费用记为 `X` 表示 X 费。
3. 标记含义：
   - `[源码]` = 直接来自 v0.114.0 反编译源码，可信度最高；
   - `[社区]` = 仅社区来源，未在源码中逐项核对；
   - `[待实机确认]` = 存在冲突或源码未明确，agent 遇到时以牌面实际文本为准。
4. **禁止把一代（Slay the Spire 1）的卡牌/遗物/敌人套用到二代**。第 7 节列出了二代中**不存在**的一代内容。
5. 一切以对局中牌面/遗物/状态的**实际描述**为最高证据；本文件是决策先验，不是硬规则。

---

## 1. 角色基础数据 `[源码]`

| 项 | 数值 |
|---|---|
| 初始生命 | 80（当前角色中最高） |
| 初始金币 | 99 |
| 初始能量 | 3 / 回合 |
| 起始牌组 | StrikeIronclad ×5、DefendIronclad ×4、Bash ×1（共 10 张） |
| 起始遗物 | BurningBlood（燃烧之血）：战斗胜利后回复 6 生命 |
| 卡池规模 | 90 张（Basic 3 / Common 20 / Uncommon 38 / Rare 27 / Ancient 2） |
| 专属遗物 | 8 件（见 5.1） |

**起始牌要点**
- `Bash`（痛击/重击）：2 费，8 伤害 + 2 层易伤（升级 10 伤害 + 3 层易伤）。**前期最高升级优先级**。
- `StrikeIronclad`：1 费 6 伤害（升级 9）。除 PerfectedStrike / Hellraiser 体系外，应在商店优先删除。
- `DefendIronclad`：1 费 5 格挡（升级 8）。前中期保留 2–3 张，中后期被 ShrugItOff / TrueGrit / IronWave 替代。

---

## 2. 规则速查（与一代的差异 + 关键倍率）

### 2.1 伤害与状态倍率 `[源码]`

| 规则 | 数值 / 行为 |
|---|---|
| 力量（StrengthPower） | 每点力量使**每一次攻击命中** +1 伤害；**多段攻击每段都吃力量**（Whirlwind、TwinStrike、SwordBoomerang、Conflagration 等） |
| 易伤（Vulnerable） | 受到的攻击伤害 ×**1.5**（固定倍率，与层数无关；层数只是持续回合） |
| 虚弱（Weak） | 造成的攻击伤害 ×**0.75** |
| 易伤/虚弱递减时机 | 在**敌方回合结束时**递减 |
| 覆甲（Plating） | 自己回合结束时获得等同层数的格挡；玩家侧每回合开始 −1 层 |
| 灼烧（Burn） | **是状态牌不是状态**：不可打出，留在手牌中回合结束对自己造成 2 点伤害 |
| 力量可被敌人削减 | Mangle、LagavulinMatriarch 的 SOUL_SIPHON 会扣力量/敏捷 |

### 2.2 格挡 `[源码]`

- 格挡在**自己回合开始时清空**（玩家第 1 回合不清空），不是回合结束清空。
- 阻止清空的效果：`BarricadePower`（壁垒）、`BlockNextTurnPower`、遗物 SturdyClamp（保留上限 10）。
- 格挡是共享缓冲：多段攻击逐段消耗，剩余格挡继续抵挡后续命中。
- `BodySlam` 造成**等同当前格挡值**的伤害，且**不消耗**该格挡。

### 2.3 卡牌关键词 `[源码]`

| 关键词 | 含义 |
|---|---|
| Exhaust（消耗） | 打出后移出本场战斗，不回抽牌堆 |
| Ethereal（虚无） | 回合结束仍在手牌则被消耗 |
| Innate（固有） | 战斗开始时就在起手手牌 |
| Retain（保留） | 回合结束不弃置 |
| Unplayable | 不可打出 |
| **Sly**（二代新增） | 从手牌被弃掉时自动打出 |
| **Eternal**（二代新增） | 无法被移除 |

### 2.4 二代新增的「苦难」（Affliction，附在牌上的临时负面）`[源码]`

| 苦难 | 效果 | 来源 |
|---|---|---|
| Bound（魂缚） | 每回合只能打出 1 张被魂缚的牌 | Queen |
| Ringing（耳鸣） | 整回合只能打出 1 张牌 | CeremonialBeast |
| Hexed | 该牌获得虚无 | SpectralKnight |
| Tainted（污染） | 打出后获得 TaintedPower | InfestedPrism |

### 2.5 敌人意图类型 `[源码]`

`Attack / Buff / Debuff / DebuffStrong / Defend / Escape / Heal / Hidden / Summon / Sleep / Stun / StatusCard / CardDebuff / DeathBlow / Unknown`
（比一代新增 CardDebuff、DeathBlow、Sleep、Stun、Hidden。）

### 2.6 幕与模式 `[源码]`

| 幕 | 类名 | 房间数 | 备注 |
|---|---|---|---|
| 第一幕（默认） | Overgrowth | 15 | 3 个 Boss 池 |
| 第一幕（替代，需解锁） | Underdocks | 15 | 3 个 Boss 池，敌人完全不同 |
| 第二幕 | Hive | 14 | 3 个 Boss 池 |
| 第三幕 | Glory | 13 | 3 个 Boss 池 |

- 进阶（Ascension）关键节点：`ToughEnemies`、`DeadlyEnemies`、`DoubleBoss`（进阶 10 第三幕连打两个 Boss）。
- **Dread 模式**：每个 Boss 带 `DominionModel`，会修改整幕（例如 VantomDominion 给该幕所有敌人 SlipperyPower）。
- Boss 奖励改为**远古者（Ancient）祝福**，在**下一幕开始时**才选择；远古者卡（Break、Corruption）来自此处。

---

## 3. 核心流派与构筑思路

> 通用原则：铁甲战士没有副资源，胜负手是「**力量成长 / 格挡转伤 / 消耗压缩 / 自伤换能**」四条线。
> **不要混搭超过两条主线**；卡组控制在 20–28 张。

### 3.1 格挡转伤流（Block → Damage）— 稳健、容错最高

**核心引擎**：`Barricade`（格挡不清空）+ `BodySlam`（格挡转伤害）+ `Unmovable`（每回合首次获得的格挡翻倍）

| 定位 | 卡牌 | 说明 |
|---|---|---|
| 基石 | Barricade（3 费能力，升级 2 费） | 没有它，格挡流只能打「当回合爆发」，强度大幅下降 |
| 终结 | BodySlam（1 费，升级 0 费） | 主要输出；升级后 0 费是质变 |
| 放大 | Unmovable（2 费能力，升级 1 费） | 每回合**第一次**（按打出次数计）获得的格挡 ×2，配合高额单张格挡牌收益最大 |
| 爆发格挡 | Impervious（2 费 30 格挡，升级 40，消耗） | 单卡最高格挡；配合 Unmovable = 60/80 |
| 效率格挡 | ShrugItOff（1 费 8 格挡 + 抽 1，升级 11） | 循环核心，优先拿 2–3 张 |
| 被动格挡 | StoneArmor（1 费 +4 覆甲，升级 6）、CrimsonMantle（1 费，每回合自伤递增 + 7 格挡，升级 10） | 与 Barricade 复利叠加 |
| 转化输出 | Juggernaut（2 费能力，每次获得格挡对随机敌人 6 伤害，升级 8） | 群体战补充；目标随机，不可指定 |
| 消耗转格挡 | SecondWind（1 费，消耗手牌全部非攻击牌，每张 5 格挡，升级 7）、TrueGrit | 同时压缩牌组 |
| 减伤 | Colossus（1 费 4 格挡 + 来自易伤敌人的伤害 ×0.5，升级 7 格挡） | 打「给自己上易伤」的敌人时极强 |

**打法节奏**：前 2–3 回合只叠格挡不输出 → 引擎上线后用 BodySlam 一击清场。
**弱点**：Barricade 3 费且是稀有牌，可能拿不到；未拿到 BodySlam 前几乎无输出；多敌人战偏慢。

**关键取舍**：如果第 1–2 幕都没出现 Barricade，**不要硬走这条线**，改走 3.2 或 3.4。

### 3.2 力量成长流（Strength Scaling）— 最直观、上限高

| 定位 | 卡牌 | 说明 |
|---|---|---|
| 长期成长 | DemonForm（3 费能力，每回合开始 +3 力量，升级 4） | 单卡解决长战成长；第一幕 Boss 战尤其强 |
| 即时力量 | Inflame（1 费 +2 力量，升级 3） | 见就拿，1–2 张 |
| 战斗内力量 | SetupStrike（1 费 7 伤害 + 3 临时力量，升级 9/4）、FightMe（2 费 5×2 + 自身 3 力量 / 目标 +1 力量） | 前期过渡 |
| 成长加速 | Rupture（1 费能力，自己回合内每次受到未格挡伤害 +1 力量，升级 2） | 与自伤牌（3.4）天然联动 |
| 多段载体 | Whirlwind（X 费，全体 5×X，升级 8）、TwinStrike（1 费 5×2，升级 7×2）、SwordBoomerang（1 费 3×3 随机，升级 3×4）、Conflagration（1 费全体 2×4，升级 2×5） | 力量每段生效，多段牌收益成倍 |
| 易伤放大 | Bash、Tremble（1 费 3 易伤，消耗，升级 4）、Uppercut（2 费 13 伤害 + 1 虚弱 + 1 易伤）、MoltenFist（1 费 10 伤害，消耗；目标已有易伤则再施加等量易伤）、Cruelty（1 费能力，易伤倍率 +25%，升级 +50%）、Dominate（1 费，施加 1 易伤并获得等同目标易伤层数的力量，消耗） | 力量 × 易伤是主要乘区 |
| 抽牌/能量 | BattleTrance（0 费抽 3，升级 4；本回合不能再抽）、DrumOfBattle（1 费抽 2 + 2 能量，升级 3 能量）、Offering | 找到关键牌的引擎 |
| 自动出牌 | Hellraiser（2 费能力，升级 1 费：抽到带 Strike 标签的牌自动打出） | 与 Strike 系卡、SetupStrike、TwinStrike、PommelStrike 联动 |

**注意**：二代**没有** LimitBreak / HeavyBlade / SpotWeakness。力量流不能靠「翻倍」和「力量倍率单卡」，只能靠 DemonForm 的持续成长 + 多段牌 + 易伤乘区。

### 3.3 消耗引擎流（Exhaust Engine）— 上限最高、最吃操作

| 定位 | 卡牌 | 说明 |
|---|---|---|
| 引擎核心 | Corruption（3 费先古能力，升级 2 费：技能牌费用变 0，打出即消耗） | 来自远古者奖励，非普通掉落 |
| 抽牌引擎 | DarkEmbrace（2 费能力，升级 1 费：每消耗 1 张牌抽 1） | 与 Corruption 形成连锁 |
| 防御引擎 | FeelNoPain（1 费能力，每消耗 1 张牌 +3 格挡，升级 4） | 消耗即防御 |
| 主动触发 | BurningPact（1 费，选 1 张消耗，抽 2，升级 3）、TrueGrit（1 费 7 格挡 + 消耗 1，升级 9 格挡且改为自选）、Brand（0 费，失去 1 生命，消耗 1 张手牌，+1 力量，升级 +2）、Havoc（1 费，自动打出牌堆顶并消耗，升级 0 费）、SecondWind | 提供触发次数 |
| 爆发 | FiendFire（2 费，消耗全部手牌，每张 7 伤害，升级 10，自身消耗）、Stoke（1 费，消耗全部手牌，生成等量随机本角色牌入手，升级后生成的牌全部已升级） | 终结手段 |
| 消耗堆收益 | AshenStrike（1 费，6 + 3×消耗堆张数，升级每张 +4）、PactsEnd（0 费全体 18，升级 24；需消耗堆 ≥3 张）、HowlFromBeyond（3 费全体 18，升级 24；被消耗后会在回合结束自动打出） | 消耗越多越强 |
| 能量 | ForgottenRitual（1 费，本回合消耗过牌则 +3 能量，升级 4，自身消耗） | 爆发回合 |

**风险**：Corruption 会把关键技能牌也烧掉；Havoc / TrueGrit 未升级时随机消耗可能烧掉引擎零件。**agent 规则：打出 Corruption 前先确认手牌中没有仍需保留的技能牌。**

### 3.4 自伤 / 放血流（Self-damage）— 提速最快、考验血量管理

| 定位 | 卡牌 | 说明 |
|---|---|---|
| 换能 | Bloodletting（0 费，失去 3 生命，+2 能量，升级 +3 能量） | 能量引擎；配合 BattleTrance / DrumOfBattle 形成爆发回合 |
| 换能 + 抽牌 | Offering（0 费，失去 6 生命，+2 能量，抽 3，升级抽 5，消耗） | 最强单卡之一 |
| 力量转化 | Rupture（1 费能力，自己回合内每次未格挡伤害 +1 力量，升级 2） | 每次自伤都是成长 |
| AoE 转化 | Inferno（1 费能力，每回合开始自伤递增；自己回合内每次未格挡伤害对全体 6 伤害，升级 9） | 解决多敌人战 |
| 终结 | TearAsunder（2 费，5 伤害 ×（1 + 本场战斗自己受到的未格挡伤害次数），升级 7） | 战斗越长越强 |
| 稳定自伤源 | CrimsonMantle（每回合开始自伤 + 7 格挡）、BloodWall（2 费，失去 2 生命，16 格挡，升级 20）、Breakthrough（1 费，失去 1 生命，全体 9 伤害，升级 13）、Hemokinesis（1 费，失去 2 生命，15 伤害，升级 20） | 触发 Rupture / Inferno |
| 血量补偿 | Feed（1 费 10 伤害，击杀 +3 最大生命，升级 12/+4，消耗）、NotYet（2 费回复 10，升级 13，消耗）、BurningBlood | 抵消自伤成本 |

**血量纪律**：自伤**无视格挡**。HP 低于 40% 时禁止打 Bloodletting / Offering，除非本回合能结束战斗。

### 3.5 混合流派：易伤 / 力量双乘区（低投入高回报）

`Bash` + `Tremble` / `MoltenFist` / `Uppercut` + `Vicious`（1 费能力，每次施加易伤抽 1，升级 2）+ `Cruelty` + `Bully`（0 费，4 + 2×目标易伤层数）+ `Dismantle`（1 费，目标有易伤时 8×2，升级 10×2）。
适合作为**任何流派的通用副线**，因为易伤对所有攻击都生效。

---

## 4. 选牌优先级与选牌建议

### 4.1 通用优先级（无特定流派时）

| 层级 | 卡牌 | 理由 |
|---|---|---|
| 看到就拿 | Offering、Bloodletting、DrumOfBattle、ShrugItOff、PommelStrike | 抽牌/能量/格挡效率，任何流派都用得上（起始牌 Bash 不在此列，但它是最高升级优先级） |
| 高优先 | Inflame、DemonForm、BodySlam、Impervious、FeelNoPain、Vicious、Whirlwind、Uppercut | 明确的方向牌或高通用性 |
| 通常可拿 | TrueGrit、IronWave、Taunt、Thunderclap、BattleTrance、Stomp、Breakthrough、StoneArmor、Colossus、Rage、Juggling、Stampede、Aggression、Headbutt | 情境价值高，不亏卡位 |
| 视情况 | Barricade、Unmovable、Juggernaut、CrimsonMantle、DarkEmbrace、FiendFire、Stoke、Brand、SecondWind、Pyre、Cascade、PrimalForce、OneTwoPunch、Dominate、Mangle、TearAsunder、Thrash、Rampage、Unrelenting | 需要对应引擎已存在，否则是死牌 |
| 通常不拿 | Anger（污染牌组）、Cinder（2 费 18 且烧牌堆顶）、Havoc（未升级时随机性大）、MoltenFist / Tremble（消耗，重复易伤源不足时亏）、Bludgeon（3 费 32 效率低）、NotYet（治疗量低于预期） | 效率或稳定性差 |

### 4.2 选牌硬规则（agent 可直接执行）

1. **卡组 > 28 张时，非核心卡一律跳过**（奖励可跳过）。
2. **同一核心引擎牌最多 2 张**（DemonForm、Barricade、DarkEmbrace 各 ≤2；ShrugItOff ≤3；Inflame ≤2）。
3. **不要为了「强度」拿与当前引擎无关的稀有牌**——稀有牌只是稀有，不代表适配。
4. **有 2 张以上同功能牌时，优先升级而非再拿**。
5. **多人专属卡不要拿**（单人不可用，见 4.3）。
6. **删除优先级**：StrikeIronclad > DefendIronclad > Anger；**在商店删牌，优先于买边缘卡**。
7. **升级优先级**（默认）：`BodySlam`（0 费质变）> `Bash`（3 回合易伤）> `Barricade`（2 费）> `Unmovable`（1 费）> `DemonForm`（4 力量/回合）> `DarkEmbrace`（1 费）> `Impervious`（40 格挡）> `ShrugItOff`（11 格挡）> `Offering`（抽 5）> `Bloodletting`（3 能量）。
   - 若走力量流且无格挡压力，优先升级 `DemonForm` / `Inflame`。
   - 若走消耗流，优先升级 `Corruption`（2 费）与 `TrueGrit`（自选消耗，避免烧掉引擎）。

### 4.3 单人不可用的卡牌（MultiplayerOnly）`[源码]`

`Tank`、`Midnight`、`Outrage`、`Blaze`、`DemonicShield`。单人局不会出现/不可用，agent 不要围绕它们规划。

### 4.4 二代中**不存在**的一代卡牌（防止幻觉）`[源码]`

`LimitBreak`、`SpotWeakness`、`HeavyBlade`、`Reaper`、`Brutality`、`Flex`、`Inflame+` 之外的一代力量牌。
`Entrench`（固守）与 `Clash`（冲突）**存在于游戏中但属于事件卡池**（`CardRarity.Event`），不在铁甲战士奖励池中，不要按常规掉落规划。

---

## 5. 遗物搭配策略

### 5.1 铁甲战士专属遗物（8 件）`[源码]`

| 遗物 | 稀有度 | 效果 | 最适配流派 |
|---|---|---|---|
| BurningBlood（燃烧之血） | 起始 | 战斗胜利后回复 6 生命 | 全流派；决定你可以走激进路线 |
| RedSkull（红头骨） | 普通 | HP ≤ 50% 时 +3 力量，回到 50% 以上移除 | 力量流 / 自伤流 |
| PaperPhrog（纸蛙） | 罕见 | 你施加的易伤倍率 +0.25（1.5 → 1.75），仅对有力量的攻击生效 | 力量流、易伤副线 |
| SelfFormingClay（自塑黏土） | 罕见 | 每次受到未格挡伤害 → 下次格挡被清空时改为获得 3 格挡 | 格挡流、自伤流 |
| CharonsAshes（卡戎之灰） | 稀有 | 每消耗 1 张牌对全体造成 3 伤害（不吃力量） | 消耗流 |
| DemonTongue（恶魔之舌） | 稀有 | 自己回合内每回合首次受到未格挡伤害 → 回复等量生命 | 自伤流（Bloodletting / Offering 成本近乎归零） |
| RuinedHelmet（残破头盔） | 稀有 | 每场战斗**首次**获得的正向力量翻倍 | 力量流（配合 Inflame / DemonForm 首回合） |
| Brimstone（硫磺） | 商店 | 每回合开始：自己 +2 力量，所有敌人 +1 力量 | 力量流 / 消耗流（有格挡抵消副作用时） |

### 5.2 通用关键遗物（按功能）`[源码]`

| 功能 | 遗物 | 备注 |
|---|---|---|
| 力量 | Vajra（开战 +1 力量）、Girya（休息站举重，上限 3）、SlingOfCourage（精英房 +2 力量）、Akabeko（首回合 +8 Vigor）、Shuriken（本回合每 3 张攻击牌 +1 力量）、StrikeDummy（Strike 标签牌 +3 伤害） | 力量流首选 Vajra / RuinedHelmet / Shuriken |
| 攻击计数 | Nunchaku（每 10 张攻击牌 +1 能量）、PenNib（每第 10 张攻击牌伤害 ×2）、OrnamentalFan（每 3 张攻击牌 +4 格挡）、LetterOpener（每回合每 3 张技能牌全体 5 伤害） | 多段/多牌打法 |
| 格挡 | Anchor（开战 10 格挡）、Orichalcum（回合结束格挡为 0 则 +6）、HornCleat（第 2 回合 +14）、CaptainsWheel（第 3 回合 +18）、SturdyClamp（格挡不清空但保留上限 10）、TheAbacus（每次洗牌 +6）、Vambrace（每战第一张格挡牌格挡 ×2） | **格挡流核心：SturdyClamp（壁垒平替）+ Vambrace（配合 Unmovable 巨幅放大）** |
| 能量 | Lantern（首回合 +1）、HappyFlower（每 3 回合 +1）、IceCream（能量跨回合保留）、Pyre 卡、ChemicalX（X 费 +2，Whirlwind 核心） | 能量遗物对所有流派都是最高通用价值 |
| 消耗 | JossPaper（每消耗 5 张抽 1）、BurningSticks（首次消耗技能牌时把复制品加入手牌）、CharonsAshes | 消耗流 |
| 自伤 | TungstenRod（所有生命损失 −1，最低 0）、MeatOnTheBone（战斗结束 HP ≤50% 回复 12）、BloodVial（首回合回复 2） | 自伤流核心：TungstenRod |
| 其他 | MummifiedHand（打出能力牌后随机 1 张手牌本回合免费）、UnceasingTop（手牌打空抽 1）、GremlinHorn（敌人死亡 +1 能量 + 抽 1）、IntimidatingHelmet（打出 ≥2 费牌 +4 格挡）、MercuryHourglass（每回合开始全体 3 伤害）、BronzeScales（+3 荆棘） | — |

**二代中不存在的遗物**：`Calipers`（卡尺）、`DeadBranch`（枯枝）。部分攻略站仍列出，属错误信息；枯枝类「消耗生成随机牌」的效果由卡牌 `Stoke` 承担。

---

## 6. 阶段打法

### 6.1 第一幕（Overgrowth / Underdocks）

**目标**：建立「输出 + 格挡 + 抽牌」的最小闭环，HP 保持 60% 以上。

1. **第 1–3 场战斗**：拿 1 张高效攻击（PommelStrike / TwinStrike / IronWave / SetupStrike）+ 1 张高效格挡（ShrugItOff / TrueGrit / BloodWall）。不要拿纯能力牌。
2. **第 4–8 层**：确定流派方向（见 3.x），开始拿核心牌；HP 健康时**主动打精英**（铁甲战士 + 燃烧之血是最适合打精英的角色）。
3. **商店**：优先删 StrikeIronclad；有 75+ 金币时考虑能量遗物。
4. **Boss 前**：确保至少有 1 张群体伤害（Whirlwind / Thunderclap / Breakthrough / Stomp / Conflagration / HowlFromBeyond）。
5. **升级**：默认 Bash > 核心引擎牌。

### 6.2 第二幕（Hive）

**目标**：让引擎成型，开始压缩牌组。

1. 补齐抽牌（BattleTrance / PommelStrike / BurningPact / DrumOfBattle）。
2. 开始在商店**批量删基础牌**（Strike → Defend）。
3. 群体伤害必须到位（第二幕精英多为多目标）。
4. 关注「状态牌 / 苦难」抗性：需要消耗、弃牌或高效率出牌手段。
5. HP 低于 45% 时优先走休息点，不打精英。

### 6.3 第三幕（Glory）

**目标**：把引擎转成「每回合稳定终结」。

1. 卡组 20–25 张；删掉所有不进引擎的牌。
2. 至少 1 张**爆发牌**应对 Boss 的秒杀级招式（MechaKnight 重斩 35/40、Queen 处决、TestSubject 大力猛扑 45）。
3. 保留 1–2 张**应急格挡**（Impervious / BloodWall）与药水。
4. 进阶 10 会连打两个第三幕 Boss：**不要把药水全交在第一个 Boss**。

---

## 7. Boss 对策

> HP 格式：`基础 / 进阶(ToughEnemies·DeadlyEnemies)`。所有数值 `[源码]`。

### 7.1 第一幕 Boss — Overgrowth

| Boss | HP | 关键机制 | 铁甲战士对策 |
|---|---|---|---|
| **Vantom**（墨影幻灵） | 173 / 183 | 开局 `SlipperyPower` 8/9：每次受伤最多掉 1 HP，每次受未格挡伤害后层数 −1。循环：墨迹 7/8 → 墨水长枪 6/7×2 → **肢解 26/30 + 3 张 Wound 进弃牌堆** → 准备 +2 力量 | **必须速杀**。多段攻击（Whirlwind / TwinStrike / SwordBoomerang / Conflagration）剥 Slippery 最快；第 3 回合必须留满格挡；准备回合铺能力牌 |
| **CeremonialBeast**（仪式兽） | 252 / 262 | `PlowPower` 150/160：HP 降到 ≤ Plow 层数时移除全部力量并**眩晕 1 回合**进入二阶段。二阶段：`BEAST_CRY` 施加 `Ringing`（**本回合只能打出 1 张牌**）→ 踩踏 15/17 → 碾碎 17/19 + 3/4 力量 | 把爆发**精确留在触发眩晕的那一回合**；耳鸣回合只打 1 张最高价值的牌（优先 0 费/高费格挡）；二阶段前不要把力量全交掉 |
| **TheKin**（同族小队：KinPriest 190/199 + 2×KinFollower 58-59/62-63） | — | 神官循环：脆弱法球 8/9 + 1 虚弱 → 虚弱法球 8/9 + 1 易伤 → 光束 3×3 → 仪式 +2/3 力量。信徒带 `MinionPower`，**神官死亡则战斗结束** | **单体直杀神官**，不要摊伤害；信徒死亡不结束战斗，群体牌只用来清场 |

### 7.2 第一幕 Boss — Underdocks（解锁后）

| Boss | HP | 关键机制 | 对策 |
|---|---|---|---|
| **WaterfallGiant**（瀑布巨兽） | 240 / 250 | 每回合叠 `SteamEruptionPower`；**击杀不结束战斗**：HP 变 999999999、眩晕一回合，下回合 `EXPLODE` 造成等同蒸汽层数的伤害后自杀 | 速杀压低蒸汽层数；**击杀那一回合必须留格挡** |
| **SoulFysh**（灵魂异鱼） | 211 / 221 | 塞 `Beckon` 状态牌（1 费；留在手牌回合结束造成 **6 点不可格挡伤害**）；`FADE` 获无形 2 回合；`SCREAM` 13/15 + 3 易伤 | 打出/消耗/弃掉 Beckon；无形回合只铺能力牌和格挡；准备消耗手段 |
| **LagavulinMatriarch**（乐加维林族母） | 222 / 233 | 开局覆甲 12 + 沉睡 3 回合，**受到任何未格挡伤害立即惊醒并移除覆甲**；醒后：斩击 19/21 → 剖腹 9/10×2 → 斩击 12/14 + 格挡 → **灵魂汲取（你 −2 力量 −2 敏捷，自身 +2 力量）** | 3 回合全铺能力牌（DemonForm / Inflame / Rupture），**不要用 1 伤小攻击磨覆甲**；灵魂汲取后力量流要重新起步，注意留易伤 |

### 7.3 第二幕 Boss — Hive

| Boss | HP | 关键机制 | 对策 |
|---|---|---|---|
| **TheInsatiable**（无厌沙虫） | 321 / 341 | `SandpitPower` 4（Dread 3）**每敌方回合 −1，归零直接吃掉玩家（无视血量/格挡/药水）**；塞 6 张 `FranticEscape`（1 费：Sandpit +1，本场费用永久 +1） | **纯竞速**：个位数回合打完。力量 + 易伤爆发；`FranticEscape` 只在必须时打（会越来越贵）；格挡无意义 |
| **KnowledgeDemon**（知识恶魔） | 379 / 399 | 每 4 回合「知识的诅咒」强制二选一：崩解（回合末掉 6/7/8 血）/ 心智腐烂（少抽 1 牌）/ 怠惰（每回合限出 3 张）/ 虚耗（少 1 能量）；`PONDER` 11/13 + **回血 30** + 2/3 力量 | 优先选**抽牌惩罚**而非持续掉血；**速杀**（回血会拖死你）；怠惰惩罚下改打「少而重」的牌（BodySlam / Bludgeon / FiendFire） |
| **KaiserCrab**（帝皇蟹：Crusher 209/219 + Rocket 199/209） | — | 两只都带 `BackAttack`：**打「背后」那只伤害 ×1.5**；`CrabRagePower`：同伴死亡时 **+6 力量 + 99 格挡** | 尽量**同回合双杀**（Whirlwind / Conflagration / Stomp / HowlFromBeyond）；做不到则先杀 Rocket（激光 31/35）并接受另一只暴走 |

### 7.4 第三幕 Boss — Glory

| Boss | HP | 关键机制 | 对策 |
|---|---|---|---|
| **Queen**（女王 400/419 + TorchHeadAmalgam 199/211） | — | 首回合 `ChainsOfBinding` 3：抽到的牌被 `Bound`，**每回合只能打出 1 张 Bound 牌**；次回合施加虚弱/易伤/易伤各 **99 层**；聚合体存活时她只加格挡和力量；聚合体死后：斩首 3/4×5 → 处决 15/18 → 激怒 +2 力量 | **先杀聚合体**（它是 Minion，杀了战斗才进入输出阶段）；多抽牌或用 Hellraiser 自动出牌绕开 Bound；99 层易伤期间全力格挡 |
| **TestSubject**（实验体 #C14） | 100/111 → 200/212 → 300/313 | 自带 `EnragePower` 2/3：**每打出一张技能牌 +1 力量**；形态 2 获 `PainfulStabs`（每次未格挡伤害往你弃牌堆塞 Wound）；形态 3 获 `NemesisPower`（交替获得/失去无形）+ 大力猛扑 45 + 塞 Burn | **一阶段只用攻击牌 + 能力牌，绝不打技能牌**；留爆发给三阶段；无形回合只做格挡/铺能力；准备弃牌/消耗处理 Wound 与 Burn |
| **Aeonglass**（永世沙漏） | 512 / 535 | 开局给你 `WitheringPresence` 6（**每打出 6 张牌 → 手牌塞 1 张 Wither**）；自身 `Artifact` 3。循环：消退 22/26 + 33 格挡 → 眼部激光 11/12×2 → 加大力度（塞 Wither + 3/4 力量，并**升级所有已有 Wither**）。Wither：不可打出，回合结束在手牌造成 3 伤害（每次升级 +3） | 用便宜减益先破 Artifact；**用消耗/弃牌处理 Wither**（BurningPact / FiendFire / SecondWind / Brand）；少打低价值牌控制 Wither 生成 |

---

## 8. 精英对策

### 8.1 第一幕精英 — Overgrowth

| 精英 | HP | 机制 | 对策 |
|---|---|---|---|
| **BygoneEffigy**（旧日雕像） | 127 / 132 | `SlowPower`：每打 1 张牌，本回合所受攻击伤害 +10%；首回合沉睡，次回合 **+10 力量**，之后斩击 13/15 | **少而重的攻击**（Bash / Bludgeon / BodySlam），速杀；不要打多张低价值牌 |
| **Byrdonis**（多尼斯异鸟） | 81-84 / 90 | `TerritorialPower` 1：每回合结束 +1 力量；俯冲 17/19 ↔ 啄击 3×3 | **3–4 回合速杀**；虚弱（Uppercut / 敌人自带）收益极高 |
| **PhrogParasite**（异蛙寄生虫） | 61-64 / 66-68 | 自带 `InfestedPower` 4；随机：感染（3 张 Infection 进弃牌堆）/ 甩动 4/5×4；**死亡时召唤 4 只 Wriggler**（17-21 HP，出生眩晕一回合） | 留群体伤害给二阶段；用消耗牌清 Infection |

### 8.2 第一幕精英 — Underdocks

| 精英 | HP | 机制 | 对策 |
|---|---|---|---|
| **PhantasmalGardeners** ×4 | 各 26-31 / 27-32 | `SkittishPower` 6/7：每回合首次被攻击命中获等量格挡；循环 啃咬 5 / 甩动 7 / 乱舞 1×3 / 扩大 +2/3 力量 | 单体大伤害优先；先杀即将「扩大」的；群体牌注意格挡浪费 |
| **SkulkingColony**（鬼祟珊瑚群） | 75 / 80 | `HardenedShellPower` 20：**每方回合最多受 20 点未格挡伤害**；猛冲 14/16×2 → 惯性 9/11 + 2/4 力量 → 穿刺 7/8×2 | **爆发无用**，按 5–6 回合稳定输出 + 格挡规划；力量流在此收益低 |
| **TerrorEel**（骇鳗） | 140 / 150 | `ShriekPower` 70/75：HP ≤ 该值时受伤 → 眩晕 → 施加 **99 层易伤**；坠击 16/18 ↔ 撕扯 3/4×3 + 6 Vigor | 把爆发**精确留在眩晕回合**一波带走；否则 99 层易伤会直接致死 |

### 8.3 第二幕精英 — Hive

| 精英 | HP | 机制 | 对策 |
|---|---|---|---|
| **Decimillipede** ×3 | 各 40-46 / 46-52 | `ReattachPower` 25：死亡后若其他节段未全死，**下回合末回血 25 复活** | **群体伤害是陷阱**，单体逐个击杀；力量流优于多段 |
| **Entomancer**（蜂群术士） | 145 / 165 | `PersonalHivePower` 1：**每次被攻击牌命中 → 攻击者抽牌堆塞 1 张 Dazed**；蜂群 3×7/8 → 矛击 18/20 → 信息素（蜂巢 +1 且 +1 力量） | **少打攻击牌**，改打大单发（BodySlam / Bludgeon / FiendFire / Mangle）；速杀 |
| **InfestedPrism**（感染棱柱） | 161 / 171 | `VitalSparkPower` 2/3：给你**所有技能牌**施加 `Tainted`；刺击 15/17×2 → 旋风 5/6×3 → 脉动 8/10 + 1 易伤 + 重新获 VitalSpark | **少打技能牌**；格挡回合别浪费攻击；优先攻击牌 + 能力牌 |

### 8.4 第三幕精英 — Glory

| 精英 | HP | 机制 | 对策 |
|---|---|---|---|
| **KnightGang**（FlailKnight 101/108 + SpectralKnight 93/97 + MagiKnight 82/89） | — | SpectralKnight 存活时**你所有牌被 Hexed（获得虚无）**；MagiKnight 会**移除你所有牌的升级**（全死后恢复）；FlailKnight 叠 +3 力量 | **优先秒 SpectralKnight 与 MagiKnight**；连枷骑士的力量成长必须限制 |
| **MechaKnight**（机甲骑士） | 300 / 320 | `Artifact` 3；冲锋 25/30 → 喷火器 8/12 + **4 张 Burn 进手牌** → 蓄力（+15 格挡 +5 力量）→ 重斩 35/40 | **当 Boss 处理**，药水全交；Burn 会持续掉血，速杀或准备消耗/弃牌 |
| **SoulNexus**（灵魂枢纽） | 234 / 254 | 随机不重复：灵魂灼烧 29/31 / 大漩涡 6/7×4 / 汲取生命 18/19 + 2 易伤 + 2 虚弱 | 虚弱 + 格挡；无特殊惩罚，稳定打法即可 |

---

## 9. Agent 决策规则速查（可直接执行）

**战斗中**

1. 先算斩杀：牌面伤害合计能否穿过目标格挡并达到 HP（不要只看 HP）。
2. 不能斩杀则按 `Σ(存活敌人 intentTotal) − 当前格挡` 估算掉血，先补防御。
3. 依赖顺序：力量 → 攻击；格挡 → BodySlam；抽牌 → 用抽到的牌；减费 → 打高费牌。
4. `intents` 为 `debuff/buff/defend` 的回合不攻击，是抢输出/铺能力的窗口。
5. **自伤牌（Bloodletting / Offering / BloodWall / Brand / Breakthrough / Hemokinesis）无视格挡**，HP 低时禁止使用，除非本回合结束战斗。
6. `Corruption` 上线后，技能牌免费但会被消耗；不要把仍需要的技能牌打出去。
7. `BodySlam` 不消耗格挡；先叠格挡再打。
8. `Juggernaut` 的伤害目标随机，多敌人时不要假定能打到想杀的那个。
9. `Unmovable` 只放大**每回合第一次**获得的格挡，把最大单张格挡牌（Impervious / BloodWall）放在那一次。
10. `HardenedShellPower`（SkulkingColony）限制每回合 20 伤害：不要交爆发。
11. `SlipperyPower`（Vantom）限制每次 1 伤害：多段牌优于大单发。
12. `SandpitPower`（TheInsatiable）归零即死：格挡无意义，全力竞速。
13. `RingingPower`（CeremonialBeast）回合只能出 1 张牌：只打最高价值那张。
14. `EnragePower`（TestSubject）惩罚技能牌：改用攻击牌 + 能力牌。
15. `ChainsOfBindingPower`（Queen）每回合只能打 1 张 Bound 牌：多抽牌或靠自动出牌。

**非战斗中**

1. 选牌：先看是否补强当前流派核心（输出/防御/过牌/消耗联动）；卡组 > 28 张时跳过。
2. 商店：优先删 StrikeIronclad，其次关键遗物；钱不够就离开。
3. 休息：HP 低且下一场危险 → 回血；否则升级关键牌（不要用固定百分比硬判）。
4. 地图：HP 健康走精英拿遗物；HP 低走普通战斗/休息；Boss 前把 HP 拉满。
5. 事件：代价与收益一起算，尤其注意会扣 HP / 加诅咒 / 删遗物的选项。
6. 药水是应急资源：预计掉大血、需要斩杀或局面失控时才用；临近 Boss 保留应急能力。

---

## 10. 附录 A：铁甲战士完整卡池（90 张）`[源码]`

格式：`英文ID | 费用 | 类型 | 稀有度 | 目标 | 关键词`
类型 A=攻击 S=技能 P=能力；稀有度 Basic/Common/Uncommon/Rare/Ancient。

**Basic（3）**
```
StrikeIronclad | 1 | A | Basic | AnyEnemy |
DefendIronclad | 1 | S | Basic | Self |
Bash | 2 | A | Basic | AnyEnemy |
```

**Common（20）**
```
Anger | 0 | A | Common | AnyEnemy |
Armaments | 1 | S | Common | Self |
BloodWall | 2 | S | Common | Self |
BodySlam | 1 | A | Common | AnyEnemy |
Breakthrough | 1 | A | Common | AllEnemies |
Cinder | 2 | A | Common | AnyEnemy |
Havoc | 1 | S | Common | Self |
Headbutt | 1 | A | Common | AnyEnemy |
IronWave | 1 | A | Common | AnyEnemy |
MoltenFist | 1 | A | Common | AnyEnemy | Exhaust
PerfectedStrike | 2 | A | Common | AnyEnemy |
PommelStrike | 1 | A | Common | AnyEnemy |
SetupStrike | 1 | A | Common | AnyEnemy |
ShrugItOff | 1 | S | Common | Self |
SwordBoomerang | 1 | A | Common | RandomEnemy |
Taunt | 1 | S | Common | AnyEnemy |
Thunderclap | 1 | A | Common | AllEnemies |
Tremble | 1 | S | Common | AnyEnemy | Exhaust
TrueGrit | 1 | S | Common | Self |
TwinStrike | 1 | A | Common | AnyEnemy |
```

**Uncommon（38）**
```
AshenStrike | 1 | A | Uncommon | AnyEnemy |
BattleTrance | 0 | S | Uncommon | Self |
Blaze | 2 | S | Uncommon | AnyAlly |            (MultiplayerOnly)
Bloodletting | 0 | S | Uncommon | Self |
Bludgeon | 3 | A | Uncommon | AnyEnemy |
Bully | 0 | A | Uncommon | AnyEnemy |
BurningPact | 1 | S | Uncommon | Self |
Colossus | 1 | S | Uncommon | Self |
Cruelty | 1 | P | Uncommon | Self |
DemonicShield | 0 | S | Uncommon | AnyAlly | Exhaust   (MultiplayerOnly)
Dismantle | 1 | A | Uncommon | AnyEnemy |
DrumOfBattle | 1 | S | Uncommon | Self |
EvilEye | 1 | S | Uncommon | Self |
ExpectAFight | 3 | S | Uncommon | Self |
FeelNoPain | 1 | P | Uncommon | Self |
FightMe | 2 | A | Uncommon | AnyEnemy |
FlameBarrier | 2 | S | Uncommon | Self |
ForgottenRitual | 1 | S | Uncommon | Self | Exhaust
Hemokinesis | 1 | A | Uncommon | AnyEnemy |
HowlFromBeyond | 3 | A | Uncommon | AllEnemies |
InfernalBlade | 1 | S | Uncommon | Self | Exhaust
Inferno | 1 | P | Uncommon | Self |
Inflame | 1 | P | Uncommon | Self |
Juggling | 1 | P | Uncommon | Self |
Outrage | 0 | A | Uncommon | AnyEnemy |            (MultiplayerOnly)
Pillage | 1 | A | Uncommon | AnyEnemy |
Rage | 0 | S | Uncommon | Self |
Rampage | 1 | A | Uncommon | AnyEnemy |
Rupture | 1 | P | Uncommon | Self |
SecondWind | 1 | S | Uncommon | Self |
Spite | 0 | A | Uncommon | AnyEnemy |
Stampede | 2 | P | Uncommon | Self |
StoneArmor | 1 | P | Uncommon | Self |
Stomp | 3 | A | Uncommon | AllEnemies |
Unrelenting | 2 | A | Uncommon | AnyEnemy |
Uppercut | 2 | A | Uncommon | AnyEnemy |
Vicious | 1 | P | Uncommon | Self |
Whirlwind | 0(X) | A | Uncommon | AllEnemies |
```

**Rare（27）**
```
Aggression | 1 | P | Rare | Self |
Barricade | 3 | P | Rare | Self |
Brand | 0 | S | Rare | Self |
Cascade | X | S | Rare | Self |
Conflagration | 1 | A | Rare | AllEnemies |
CrimsonMantle | 1 | P | Rare | Self |
DarkEmbrace | 2 | P | Rare | Self |
DemonForm | 3 | P | Rare | Self |
Dominate | 1 | S | Rare | AnyEnemy | Exhaust
Feed | 1 | A | Rare | AnyEnemy | Exhaust
FiendFire | 2 | A | Rare | AnyEnemy | Exhaust
Hellraiser | 2 | P | Rare | Self |
Impervious | 2 | S | Rare | Self | Exhaust
Juggernaut | 2 | P | Rare | Self |
Mangle | 3 | A | Rare | AnyEnemy |
Midnight | 12 | A | Rare | AnyEnemy |              (MultiplayerOnly)
NotYet | 2 | S | Rare | Self | Exhaust
Offering | 0 | S | Rare | Self | Exhaust
OneTwoPunch | 1 | S | Rare | Self |
PactsEnd | 0 | A | Rare | AllEnemies |
PrimalForce | 0 | S | Rare | Self |
Pyre | 2 | P | Rare | Self |
Stoke | 1 | S | Rare | Self |
Tank | 1 | P | Rare | Self |                      (MultiplayerOnly)
TearAsunder | 2 | A | Rare | AnyEnemy |
Thrash | 1 | A | Rare | AnyEnemy |
Unmovable | 2 | P | Rare | Self |
```

**Ancient（2，来自远古者祝福）**
```
Break | 1 | A | Ancient | AnyEnemy |
Corruption | 3 | P | Ancient | Self |
```

---

## 11. 附录 B：关键卡牌数值表 `[源码]`

格式：`ID | 费用 | 效果 | 升级后`

**基础 / 通用**
- `StrikeIronclad` | 1 | 6 伤害（Strike 标签） | 9
- `DefendIronclad` | 1 | 5 格挡 | 8
- `Bash` | 2 | 8 伤害 + 2 易伤 | 10 伤害 + 3 易伤
- `PommelStrike` | 1 | 9 伤害 + 抽 1（Strike 标签） | 10 伤害 + 抽 2
- `TwinStrike` | 1 | 5×2（Strike 标签） | 7×2
- `SetupStrike` | 1 | 7 伤害 + 3 临时力量（Strike 标签） | 9 伤害 + 4 临时力量
- `ShrugItOff` | 1 | 8 格挡 + 抽 1 | 11 格挡
- `IronWave` | 1 | 5 格挡 + 5 伤害 | 7 / 7
- `TrueGrit` | 1 | 7 格挡 + 随机消耗 1 张手牌 | 9 格挡 + **自选**消耗
- `Taunt` | 1 | 6 格挡 + 1 易伤 | 7 格挡 + 2 易伤
- `Thunderclap` | 1 | 全体 4 伤害 + 全体 1 易伤 | 7 伤害
- `Headbutt` | 1 | 9 伤害 + 把弃牌堆 1 张牌放到抽牌堆顶 | 12 伤害
- `Armaments` | 1 | 5 格挡 + 升级 1 张手牌 | 5 格挡 + 升级**全部**可升级手牌
- `Anger` | 0 | 6 伤害，把自身复制加入弃牌堆 | 8
- `Cinder` | 2 | 18 伤害，消耗抽牌堆顶 1 张牌 | 24
- `Havoc` | 1 | 自动打出抽牌堆顶并消耗它 | 0 费
- `MoltenFist` | 1 | 10 伤害，消耗；目标已有易伤则再施加等量易伤 | 14
- `Tremble` | 1 | 3 易伤，消耗 | 4
- `PerfectedStrike` | 2 | 6 + 2×（牌组中带 Strike 标签的牌数） | 每张 +3
- `SwordBoomerang` | 1 | 随机敌人 3×3 | 3×4
- `BloodWall` | 2 | 失去 2 生命（无视格挡），16 格挡 | 20 格挡
- `Breakthrough` | 1 | 失去 1 生命，全体 9 伤害 | 13
- `BodySlam` | 1 | 伤害 = 当前格挡值（不消耗格挡） | **0 费**

**力量 / 易伤**
- `Inflame` | 1 | +2 力量 | +3
- `DemonForm` | 3 | 每回合开始 +3 力量 | +4
- `FightMe` | 2 | 5×2 伤害，自身 +3 力量，目标 +1 力量 | 6×2，自身 +4
- `Rupture` | 1 | 自己回合内每次未格挡伤害 +1 力量 | +2
- `Cruelty` | 1 | 易伤倍率 +25%（1.5 → 1.75） | +50%（→ 2.0）
- `Vicious` | 1 | 每次施加易伤抽 1 | 抽 2
- `Dominate` | 1 | 施加 1 易伤，获得等同目标易伤层数的力量，消耗 | 施加 2 易伤
- `Uppercut` | 2 | 13 伤害 + 1 虚弱 + 1 易伤 | 各 +1
- `Bully` | 0 | 4 + 2×（目标易伤层数） | 每层 +3
- `Dismantle` | 1 | 目标有易伤 8×2，否则 8 | 10×2
- `Mangle` | 3 | 20 伤害，目标 −10 力量 | 26 伤害，−15 力量
- `Whirlwind` | X | 全体 5×X | 8×X
- `Conflagration` | 1 | 全体 2×4 | 2×5
- `Rampage` | 1 | 10 伤害，每次打出本场战斗永久 +5 | 成长 +10
- `Bludgeon` | 3 | 32 伤害 | 42
- `Unrelenting` | 2 | 14 伤害，下一张从手牌打出的攻击牌免费 | 20
- `Thrash` | 1 | 4×2，随机消耗手牌 1 张攻击牌并永久获得其伤害 | 6×2
- `OneTwoPunch` | 1 | 下一张攻击牌打出两次 | 两张
- `Juggling` | 1 | 每回合第 3 张攻击牌打出后复制入手牌 | 固有
- `Stampede` | 2 | 回合结束自动打出 1 张手牌随机攻击牌 | 1 费
- `Aggression` | 1 | 每回合开始从弃牌堆取 1 张随机攻击牌入手并升级 | 固有
- `Hellraiser` | 2 | 抽到带 Strike 标签的牌自动打出 | 1 费
- `Pyre` | 2 | 每回合 +1 能量 | +2 能量
- `ExpectAFight` | 3 | 15 格挡；手牌所有非 X 费攻击牌本次费用 −1（直到打出） | 20 格挡

**格挡 / 防御**
- `Barricade` | 3 | 格挡不再于回合开始清空 | 2 费
- `Unmovable` | 2 | 每回合**第一次**获得的格挡翻倍 | 1 费
- `Impervious` | 2 | 30 格挡，消耗 | 40
- `FlameBarrier` | 2 | 12 格挡，本回合每次被攻击反弹 4 伤害 | 16 格挡 / 6 反弹
- `Juggernaut` | 2 | 每次获得格挡对随机敌人 6 伤害（不吃力量） | 8
- `StoneArmor` | 1 | +4 覆甲（每回合结束获得等量格挡，每回合 −1 层） | +6
- `CrimsonMantle` | 1 | 每回合开始先自伤（初始 1，每打出一次 +1）再获得 7 格挡 | 10 格挡
- `Colossus` | 1 | 4 格挡；来自**有易伤**敌人的攻击伤害 ×0.5 | 7 格挡
- `Rage` | 0 | 本回合每打出 1 张攻击牌 +3 格挡 | +5
- `EvilEye` | 1 | 8 格挡；本回合消耗过牌则获得两次（16） | 11（×2 = 22）
- `SecondWind` | 1 | 消耗手牌全部非攻击牌，每张 5 格挡 | 7

**消耗 / 抽牌 / 能量**
- `FeelNoPain` | 1 | 每消耗 1 张牌 +3 格挡 | +4
- `DarkEmbrace` | 2 | 每消耗 1 张牌抽 1（虚无消耗的牌在回合末补抽） | 1 费
- `Corruption` | 3 | 技能牌费用变 0，打出后进入消耗堆 | 2 费
- `BurningPact` | 1 | 自选消耗 1 张手牌，抽 2 | 抽 3
- `Brand` | 0 | 失去 1 生命，自选消耗 1 张手牌，+1 力量 | +2 力量
- `FiendFire` | 2 | 消耗全部手牌，每张 7 伤害，自身消耗 | 10
- `Stoke` | 1 | 消耗全部手牌，生成等量随机本角色牌入手 | 生成的牌全部已升级
- `AshenStrike` | 1 | 6 + 3×（消耗堆张数） | 每张 +4
- `PactsEnd` | 0 | 全体 18 伤害（需消耗堆 ≥3 张才可造成伤害） | 24
- `HowlFromBeyond` | 3 | 全体 18 伤害；被消耗后会在回合结束自动打出 | 24
- `ForgottenRitual` | 1 | 本回合消耗过牌才生效：+3 能量，自身消耗 | +4 能量
- `BattleTrance` | 0 | 抽 3，本回合不能再抽牌 | 抽 4
- `DrumOfBattle` | 1 | 抽 2 + 2 能量 | 3 能量
- `Offering` | 0 | 失去 6 生命，+2 能量，抽 3，消耗 | 抽 5
- `Bloodletting` | 0 | 失去 3 生命，+2 能量 | +3 能量
- `Pillage` | 1 | 6 伤害，持续抽牌直到抽到非攻击牌 | 9
- `Cascade` | X | 自动打出抽牌堆顶 X 张牌 | X+1
- `InfernalBlade` | 1 | 生成 1 张本角色随机攻击牌入手（本回合免费），消耗 | 0 费
- `PrimalForce` | 0 | 把手牌所有攻击牌转化为 GiantRock（1 费 20 伤害） | 转化为 GiantRock+（24）
- `NotYet` | 2 | 回复 10 生命，消耗 | 13
- `Feed` | 1 | 10 伤害，击杀 +3 最大生命，消耗 | 12 伤害 / +4
- `Midnight` | 12 | 60 伤害，每消耗 1 张牌费用 −1（MultiplayerOnly） | 72

**自伤 / 成长**
- `Inferno` | 1 | 每回合开始自伤（递增）；自己回合内每次未格挡伤害对全体 6 伤害 | 9
- `TearAsunder` | 2 | 5 伤害 ×（1 + 本场战斗自己受到的未格挡伤害次数） | 7
- `Hemokinesis` | 1 | 失去 2 生命，15 伤害 | 20
- `Spite` | 0 | 本回合失去过生命则 5×2，否则 5 | 5×3
- `Stomp` | 3 | 全体 12 伤害；本回合每打出 1 张攻击牌费用 −1 | 15
- `Break`（Ancient） | 1 | 20 伤害 + 5 易伤 | 30 伤害 + 7 易伤

---

## 12. 附录 C：版本与平衡改动（社区整理，`[社区]`）

- **v0.111.1**（2026-11-17，主分支合并 beta v0.108–v0.111）：
  - 恶魔形态 DemonForm 2(3) → **3(4)**（加强）
  - 跃跃欲试 ExpectAFight 重做（主分支为「3 费获得 15(16) 格挡，每点力量额外 5(8)」；**v0.114 源码为「3 费 15 格挡 + 手牌攻击牌费用 −1」，以源码为准**）
  - 削弱：巨像 Colossus 格挡 5(8) → 4(7)；绯红披风 CrimsonMantle 8(10) → 7(10)；挑衅 Taunt 7(8) → 6(7) 且罕见 → 普通
  - 加强：切割 Mangle 15(20) → 20(26)；契约终点 PactsEnd 17(23) → 18(24)；原始力量巨石 16(20) → 20(24)；猛冲 Rampage 基础 9 → 10；蓄力打击 SetupStrike 力量 2(3) → 3(4)
  - 稀有度调整：放血 Bloodletting 普通 → **罕见**；残酷 Cruelty 稀有 → 罕见；主宰 Dominate 罕见 → 稀有
- **v0.113.0 / v0.113.1 / v0.114.0**（public-beta）：v0.114.0 以新角色「愚者 The Fool」为主，**无铁甲战士数值改动**；唯一相关是修复「带 Adroit 附魔的格挡牌被 Unmovable 计为 2 次独立格挡获取」。
- 数据版本提醒：spirehandbook 停在 v0.107.1、sts2-wiki 停在抢先体验首发版，**均落后于 v0.114**；遇到数值冲突时以本文件（源码基准）为准。

---

## 13. 已知不确定项（agent 遇到时以牌面为准）

1. `PactsEnd` 的「消耗堆 ≥3」是伤害生效条件还是可打出条件，源码仅暴露 `CanDealDamage`，`[待实机确认]`。
2. `ExpectAFight` 在 v0.111.1 主分支与 v0.114 beta 的效果不同（本文件采用 v0.114 源码）。
3. `Spite`、`MoltenFist` 等牌的「条件触发」在牌面文本与源码描述之间可能存在措辞差异。
4. `Conflagration` 源码中仅有「全体 2×4」，部分社区站称其伤害随本回合已打出的攻击牌提升，**源码未体现，`[待实机确认]`**。
5. `Vulnerable` / `Weak` 的倍率与层数无关（源码中倍率固定 1.5 / 0.75），若实机牌面另有说明以牌面为准。
6. 各幕精英的**数量上限与权重**源码未明确。
7. 中文译名不统一，匹配一律用英文 ID。
