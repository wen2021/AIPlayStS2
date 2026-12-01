# GameBridge：把整款游戏收敛成「统一状态 + 统一选择」的设计评审

> 这份文档是给一个没有任何上下文的外部 AI 看的。目标不是让你读代码，而是让你判断**接口与分层设计**是否站得住，并给出改进建议。

---

## 1. 项目是什么

一个**外挂式（非侵入）游戏桥**：让 AI/脚本能以「读状态 → 选一个动作」的循环驱动《Slay the Spire 2》（下文 StS2）走完整局游戏。

- 游戏：StS2 v0.114.0，Godot 4 + .NET 10，单机、单人 run。
- 桥：独立的 C# 进程（.NET 10），HTTP 服务（`HttpListener`），位于同机。
- **不能改游戏、不能注入 DLL、不能 hook、不能暂停进程**（会打断动画/网络/存档），只能做两件事：
  1. **只读**进程内存：ClrMD（Microsoft.Diagnostics.Runtime 3.x）读托管堆字段链 + 直接 `ReadProcessMemory` 读 Godot 原生节点布局；
  2. **模拟输入**：Win32 `SendInput`（`SetForegroundWindow` → 鼠标移动 → 按下/抬起 / 键盘）。
- 因为只有"读内存 + 发鼠标键盘"，**所有 UI 交互最终都要落到坐标点击**，但设计目标是让调用方**永远看不到坐标**。

### 代码位置与规模

- 仓库：`D:\makemod\sthes2\tools\GameBridge`（C#，约 40 个源文件）
- 游戏反编译源码：`D:\makemod\sthes2\docs\full-decomp`（可查任意字段/方法，是"事实来源"）
- 现有设计文档：`docs/p0-screen-machine.md`（屏幕判别树）、`docs/p0-room-graphs.md`（字段路径）、`docs/state-map.md`、`docs/bridge-state-api.md`（对外 API）
- 测试：`SeqTest`（仓库外，链接源码编译，148 条用例，覆盖动作序列与超时/失败路径）

---

## 2. 目前已经"实测确认"的事实（可直接依赖）

| 项 | 事实 |
|---|---|
| 屏幕判别 | 可用纯托管字段链复现游戏自己的 `ActiveScreenContext.GetCurrentScreen()` 决策树，`screen` ∈ `combat/combat_post/rewards/card_reward/card_select/relic_select/map/event/event_combat/shop/rest/treasure/game_over/pause/modal/menu*/teardown/logo/boot` |
| 战斗回合 | `PlayerCombatState._phase`：0=None 1=Start 2=AutoPrePlay **3=Play（唯一可手动出牌）** 4=AutoPostPlay 5=End；`phase==3` 是权威可操作判据，"手牌非空"不是 |
| 一次 endturn | 实测 5561ms（含敌人回合约 4.8s），返回时 `turn+1 && phase==3` |
| 按钮启用态 | Godot 按钮脚本基类 `NClickableControl._isEnabled` 是**托管字段，可读** |
| 按钮可见性 | Godot `Control.Visible` 是**原生属性，托管侧没有任何字段**（已 dump 过 `Godot.Control` 的字段：只有 `NativePtr`/`_disposed`/`_memoryOwn`）→ **目前读不到** |
| 动画/过渡进度 | 读不到。只能通过"位置是否还在变"间接推断 |
| 主菜单层 | `NMainMenu.<SubmenuStack>` → `NSubmenuStack._submenus`（`Stack<NSubmenu>`，栈顶 = `_array[_size-1]`）；`_readRunSaveResult != null ⇔ HasRunSave`（决定 continue/abandon 与 singleplayer 互斥可见） |
| 角色选择屏 | 按钮是运行时 Instantiate 的，托管侧无列表可达 → 只能整堆枚举 `NCharacterSelectButton` 再按 NativePtr 与原生子节点对齐；一次堆枚举约 **326ms**，已按屏实例缓存 |
| 坐标 | 原生 `Control` 的 `position/size/scale` 沿父链累加得到 global 矩形，再按 虚拟1920×1080 → 客户区 比例换算；点击用客户区坐标 |

---

## 3. 现有对外接口（要评价的对象）

```
GET  /api/run       整屏快照：screen 判别 + run 元信息 + 各屏负载（含坐标）
GET  /api/observe   决策视图：phase + options[] + also[] + targets[] + 各屏数值（无坐标）
POST /api/act       {"id":"play:<uid>" | "card:2" | "enemy:1" | "endturn" | "menu:standard" ...}
GET  /api/state     战斗快照（早期接口，现等同于 /api/run 的 combat 负载）
另有若干 legacy 接口：/api/action/play、/api/input/click、/api/capture …
```

内部结构（自下而上）：

| 层 | 文件 | 职责 |
|---|---|---|
| 读 | `ClrmdStateReader*.cs`（按屏拆 8 个 partial 文件） | 只读字段链 → `RunSnapshot` |
| 读 | `NativeUi` / `NativePositions` | 原生节点矩形 → 客户区坐标 |
| 契约 | `RunSnapshot.cs`（单个 600+ 行文件） | 所有屏的 payload record |
| 决策 | `ObserveView.cs` | `RunSnapshot` → `ObserveSnapshot`（phase + options） |
| 动作 | `DecisionActions.cs`（id 路由）+ `ScreenActions.cs`（每屏具体实现，700+ 行） | 点坐标 → 轮询验证 |
| 输入 | `InputSender.cs` | SendInput 封装 |

---

## 4. 用户要的目标形态（硬要求，不能妥协）

调用方只要一个循环，**任何地方都同构**——战斗、地图、主菜单、奖励页没有区别：

```
start:
    if 获得状态成功 && 获得选择成功:
        做出选择或请求其他接口
        process(其他接口的返回值)
    else:
        wait
    goto start;
```

换成三条约束：

1. **所有屏都转化为"状态"**，走同一个状态接口，不存在"这个屏不支持"。
2. **所有可点击项都是"选择"**，走同一个选择接口；不允许某个能力靠另外的专用接口才能用。
3. 循环里只有两个原语：`读` 和 `选`。失败只有一种语义：`wait`（不是"这个屏做不到"）。

---

## 5. 我提议的契约（希望被挑毛病）

```jsonc
// GET /api/state —— 一次原子读：状态 + 选择
{
  "ok": true,
  "ready": true,                 // 游戏自己说现在能不能出手
  "waitingReason": null,
  "retryAfterMs": null,
  "state": {
    "screen": "combat",
    "layer": null,               // 需要子状态时用（如 menu 的 main/singleplayer/character_select）
    "data": { }                  // 该屏数值：hp/energy/hand/map graph/rewards…
  },
  "choices": [
    { "id": "card:3",  "kind": "play_card", "label": "Strike",   "enabled": true, "data": { "cost": 1 } },
    { "id": "enemy:0", "kind": "target",    "label": "Jaw Worm", "enabled": true },
    { "id": "endturn", "kind": "end_turn",  "label": "End Turn", "enabled": true }
  ]
}

// POST /api/act {"id":"enemy:0"} → 返回执行后的新状态（循环不用再读一次）
{ "ok": true, "applied": true, "state": { } }
```

分层设想：

```
L0 读数    native rect / visible / enabled / 位置是否稳定   ← 一次性读准，全屏受益
L1 视图    屏 = { screen, layer, data, choices[] }          ← 战斗/奖励/暂停/菜单/局终 同一种
L2 决策    choices 只从"可点件"派生；ready 单一判据
L3 动作    act(id) = 重读 → 查件 → 校验 enabled/visible/稳定 → 点 → 等"声明的转换"
L4 验证    动作自带 expected transition；失败分 not_ready / stale / failed
```

---

## 6. 已知缺陷（我修不好的部分，请重点看）

### 6.1 `visible` 读不到
Godot `Control.Visible` 在原生侧（`CanvasItem` 的 visible 标志位），托管侧无字段。当前只能：
- 用游戏自己的判据反推（如主菜单按钮可见性 = `HasRunSave`）；
- 或用 `_isEnabled` 代替（如 Dread 按钮"启用即可见"）。

这两条都是**针对单屏的特例**，不是通用解。真正要做的是一次性标定原生 `CanvasItem.visible` 位（拿"已知可见"和"已知隐藏"两个同类节点做内存 diff），之后所有屏统一。

### 6.2 就绪判定靠 sleep（最严重的坏味道）
点击后 `Sleep(250~1200ms)` 再读，或用"点完看屏幕变没变，没变就重试"。己经造成过真实误操作：

- **案例 A**：读子菜单栈时把 `_size`/`_array` 读在 `NSubmenuStack` 上（实际在它的 `_submenus` 那个 `Stack<T>` 上）→ layer 恒为 `main` → 校验判定"没反应" → 后续点击按主菜单坐标打进了已展开的子菜单，**点到了"每日挑战"而不是"单人模式"**。
- **案例 B**：`NGameOverScreen._mainMenuButton` 在 `_Ready` 里先 `Disable()`，等统计动画播完才 `Visible=true; Enable()`。我读到 `screen=game_over` 就点（还加了 1.2s sleep，不够），点击被禁用态吞掉，需要人工重试才成功。

共同点：**用"屏出现"当"可操作"，用"点一下看反应"当"能不能点"**。

### 6.3 一致性 / 撕裂
一次快照要读几十个字段，可能在敌人回合中途读到"半新半旧"。现有做法是对关键字段二次读校验；没有统一版本号机制。

### 6.4 多步交互
"打出需要指定目标的牌" = 先点牌、再点敌人；"使用药水"、"地图节点→确认"同理。目前用"动作内部连续点两次"实现。这既是 loop 需要知道的过程（调用方看不到中间态），也是复合动作的来源之一。

### 6.5 每个屏一套手写代码
新增一个屏 = 新增一段 payload + 一段 `switch` 分支 + 一段动作实现 + 一段等待条件。扩屏成本高，且容易各写各的（正是案例 A/B 的土壤）。

### 6.6 未验证的读取会"看起来正常"
读失败时我倾向于退化成默认值（如 layer 默认 `main`），导致后续行为错而不是报错。应该统一为 `unknown` → `ready=false`。

---

## 7. 想请你回答的问题

1. **接口粒度**：`GET /api/state` 返回 `state+choices` 原子快照，还是 `state` 与 `choices` 分开两个接口？用户循环写的是"状态成功 && 选择成功"，两者是"两个独立成功条件"还是可以合并成一个 `ready`？分开会不会引入两次读之间漂移？
2. **choice id 的稳定性**：应该用「每次重读重新编号的 index」还是「稳定 id」（卡牌 uid / 敌人 uid / 语义名）？如果选择在两次读之间失效（手牌重排、奖励被领走），接口应该怎么表达"你手里这个 id 过期了"，才能让 loop 无歧义地"重读"而不是"重试同一 id"？
3. **就绪判定**：在拿不到 `visible`、拿不到动画进度、不允许 sleep 的前提下，`ready` 怎么定义才既准确又不引入延迟？候选：`_isEnabled` + 位置两次采样一致 + 游戏自身状态机（如 `phase==3`）。有没有更硬的判据？"位置稳定"要怎么采样才不会拖慢一次读？
4. **多步交互怎么建模**：先选牌再选目标、药水使用、地图节点确认——是让 `choice` 支持"带参数的选择"（一次调用完成两步），还是拆成两个 `choice`（`select_card` → `select_target`）让 loop 多走一圈？哪种更不容易变成"复合动作补丁"？
5. **act 的返回语义**：需要区分 `not_ready`（等一会儿重读）/ `stale_choice`（选择已失效）/ `applied`（成功，含新状态）/ `failed`（真错误）/ `applied_but_unverified` 吗？loop 只有 `wait` 与 `重来` 两个出口，这个分类是否多余或不足？
6. **"点击被吞"的处理**：没有回执的前提下，如何区分"点空了（坐标/命中问题）"、"游戏在过渡（点了没用）"、"点了但游戏选择忽略（禁用态/不需要）"？除了"再读状态对比"，还有别的可靠信号吗（例如读取动画节点、Modal 栈、输入焦点）？
7. **一致性**：值得引入"快照版本号 + 读到不一致就整体重读"吗？还是关键字段双读校验就够了？ClrMD 读托管堆与 `ReadProcessMemory` 读原生布局混合，怎么保证跨域一致？
8. **未知字段的退化策略**：读不到 → `ready=false` 且 choices 为空，还是保留 state 但把不可判定的 choice 从数组里删掉？哪种对 loop 更安全？
9. **分层评价**：我设想的是 `L0 可点件 → L1 同构视图 → L2 决策 → L3 动作 → L4 验证`。这个划分合理吗？有没有更成熟的范式可以直接套（状态机 / MDP / 能力表 / 声明式 UI 树 diff）？
10. **测试策略**：这种"读内存 + 点坐标"的桥，除了 mock reader + 真实快照 golden，还有什么手段能做回归（尤其是"点击不生效"这类时序问题）？

如果你的结论是"这套东西根本不该这么做"，也请直说，并给出你认为正确的做法。
