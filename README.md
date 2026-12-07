# AIPlayStS2

《杀戮尖塔 2》(Slay the Spire 2) 的自动对局 agent：通过本地 GameBridge 读取游戏状态，把语义化快照组装成提示词交给大模型（默认 DeepSeek），再把模型输出的 JSON 决策交给执行层落成点击与按键。

agent 看不到坐标，也不处理动画时序：读状态 → 决策 → 执行 → 等待，循环推进整局。

## 工作原理

```
GameBridge (127.0.0.1:5587)         本仓库
┌──────────────────────┐   observe  ┌──────────────────────────────┐
│  ClrMD 读取游戏内存   │ ─────────► │ context.ts 组装上下文         │
│  语义化选项 / 目标     │            │   ↓                          │
│  点击、滚动、按键      │ ◄───────── │ llm.ts 调用 DeepSeek          │
└──────────────────────┘    act     │   ↓                          │
                                    │ agent.ts 校验并逐步执行决策    │
                                    └──────────────────────────────┘
```

- **状态**：`/api/observe` 返回阶段、玩家、战斗、地图、选项、目标等语义字段。
- **决策**：模型只能从当前出现的选项 id 里选，输出 `act` / `plan` / `call` / `wait` 四类 JSON。
- **计划**：战斗内一次给出整回合出牌顺序；非战斗界面也可一次列出最多 6 步（领奖励、连买等）。某步失效即中断并重新询问。
- **执行**：失败的动作会按 id 屏蔽，避免反复重试同一个坏选项。

GameBridge 是独立项目（`wen2021/StS2GameBridge`），本仓库不修改它；桥侧缺失能力记录在桥仓库的 `docs/agent-fix-requests.md`。

## 前置条件

1. Windows 环境，游戏《杀戮尖塔 2》已启动。
2. 先启动 GameBridge（默认监听 `5587`）。
3. Node.js >= 23（直接运行 TypeScript，无需编译）。
4. 一个兼容 OpenAI 接口的模型服务与 API Key（默认 DeepSeek）。

## 快速开始

```powershell
# 1. 安装依赖（仅类型检查需要；运行本身只依赖 Node 内置能力）
npm install

# 2. 准备配置
Copy-Item .env.example .env
#    编辑 .env，至少填写 DEEPSEEK_API_KEY

# 3. 自检模型连通性
npm run ping

# 4. 直接跑一局（前台运行）
npm start
```

也可以先用控制台启动，方便看日志与随时暂停。

## 控制台

```powershell
npm run ui
# 打开 http://127.0.0.1:5590/
```

页面能力：

- 启动 / 暂停 / 继续 / 停止 agent（暂停在当前动作完成后生效）
- 实时日志；底部「本次思考」面板流式显示模型思考内容（不写入日志文件）
- 编辑全局提示词（`goal.md`），运行中保存会在下一次决策生效
- 一键载入角色攻略副本到全局提示词
- 「查看上下文」页可回看每次决策实际发送的完整上下文

端口可用 `UI_PORT` 修改。

## 常用命令

| 命令 | 说明 |
|---|---|
| `npm start` | 运行 agent，直到达到最大步数或按 Ctrl+C |
| `npm run ui` | 启动控制台（5590） |
| `npm run once` | 只做一次决策 |
| `npm run dry` | 只读一次状态，打印将要发送的提示词，不调用模型 |
| `npm run ping` | 自检模型 key / baseUrl / model |
| `npm run typecheck` | TypeScript 类型检查（`tsc --noEmit`） |

CLI 额外参数：`--max-steps=N`、`--once`、`--dry-run`、`--ping`、`--reflect <runId>`、`--knowledge-consolidate [角色]`、`--knowledge-stats`、`--help`。

> `--dry-run` 只包含基础状态与选项，不含卡牌/遗物/状态/药水的本地化文本（那些在真实决策前才按需拉取）。

## 环境变量

配置写在项目根目录 `.env`（已被 `.gitignore` 忽略），也可直接用进程环境变量。

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 空 | 模型密钥，必填（`--dry-run` 除外） |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | 模型服务地址，兼容 OpenAI 协议 |
| `DEEPSEEK_MODEL` | `deepseek-chat` | 模型名 |
| `GAMEBRIDGE_URL` | `http://127.0.0.1:5587` | GameBridge 地址 |
| `AGENT_TEMPERATURE` | `0.3` | 采样温度 |
| `AGENT_MAX_STEPS` | `500` | 最大决策步数（控制台启动时默认 400） |
| `AGENT_MAX_TOKENS` | `4000` | 单次决策最大输出 token（含思维链）；被截断时自动加倍重试一次 |
| `AGENT_THINKING` | `disabled` | 思考开关：`disabled` / `enabled` / `default`（不发送该参数） |
| `AGENT_REASONING_EFFORT` | 空 | 思考强度，如 `low` / `medium` / `high`；留空不发送 |
| `AGENT_ALLOW_DESTRUCTIVE` | `false` | 是否允许 `menu:abandon`、`quit:main_menu` 等丢弃存档的动作 |
| `AGENT_GUIDE_DIR` | 仓库内 `guides/` | 角色攻略模板目录 |
| `UI_PORT` | `5590` | 控制台端口 |

修改 `.env` 后需要重启 agent 进程才会生效（控制台里停止再启动即可）。

## 角色攻略

`guides/` 内置六个角色的攻略（铁甲战士、静默猎手、故障机器人、摄政、缚亡者、愚者），控制台「载入角色攻略副本」会把它写入 `goal.md` 作为全局提示词。

- 只读取模板，不修改 `guides/` 源文件。
- 全局提示词上限 40000 字，超出会被截断。
- 需要从其他目录读取模板时设置 `AGENT_GUIDE_DIR`。

`goal.md` 属于运行时用户数据，不纳入版本控制；首次使用可为空。

## 跨局知识演化

默认关闭（`AGENT_KNOWLEDGE=off`）。开启后 agent 每局结束时由模型复盘，把这局观察到的事实与教训沉淀成带证据的经验条目；下一局按当前局面选择性注入少量经验，并在后续对局中被确认、推翻、合并或淘汰。

四层结构：

| 层 | 说明 |
|---|---|
| 事实层 | 本局事件边发生边写入 `knowledge/events/<runId>.jsonl`，局末汇总到 `knowledge/runs/<runId>.json`，不调用模型 |
| 复盘层 | 局末或中止时调用一次模型，产出 ≤8 条经验，默认 `pending`，不参与注入 |
| 检索层 | 按角色、模式、阶段、标签打分，受 `TOP_N` 与字符预算限制；纯函数，决策路径零额外模型调用 |
| 治理层 | 人工批准/拒绝/编辑/删除，确认与推翻调整置信度，低置信自动归档，支持手动合并 |

模式：

- `off`：完全关闭，不写盘。
- `write`：只记录事实、局末复盘，不注入。
- `read`：只注入已有 active 经验，不复盘。
- `full`：注入 + 复盘。

常用命令：

```powershell
node src/index.ts --knowledge-stats              # 按角色与模式汇总胜率、平均层数
node src/index.ts --reflect <runId>              # 对指定对局重跑复盘（需要模型）
node src/index.ts --knowledge-consolidate IRONCLAD  # 手动合并某角色的经验（需要模型）
```

控制台「跨局经验 · 知识库」面板可以查看待批准条目并批准/拒绝/编辑/删除；批准后 agent 下一次决策即生效（每轮现读）。`knowledge/` 已被 `.gitignore` 忽略。

注入的经验只放在 user 段，段首明确"不是当前事实"；经验与当前快照、卡牌遗物描述冲突时以当前为准。agent 不会自动改写提示词、`guides/` 或 `goal.md`。

## 目录结构

```
src/
  index.ts      CLI 入口：参数解析、自检、启动循环
  agent.ts      主循环：读状态、组装上下文、决策、执行、计划与屏蔽
  context.ts    提示词组装（系统提示词 + 状态 / 选项 / 计划 / 历史）
  decision.ts   决策类型与模型输出解析
  llm.ts        OpenAI 兼容调用（流式、思考输出）
  bridge.ts     GameBridge HTTP 客户端
  types.ts      observe / act / text 等接口的最小契约
  server.ts     控制台服务（启动、暂停、日志、上下文、提示词、攻略）
  control.ts    跨进程暂停标记（logs/agent.pause）
  contextlog.ts 上下文落盘（logs/context.jsonl）
  goal.ts       全局提示词与攻略模板读取
  util.ts       日志与通用工具
public/
  index.html    控制台页面
  context.html  上下文回看页面
guides/         六个角色攻略模板
```

## 日志与排查

| 文件 | 内容 |
|---|---|
| `logs/ui-agent.log` | 控制台与 agent 的操作日志（控制台启动时追加） |
| `logs/context.jsonl` | 每次决策实际发送的完整上下文（控制台启动 agent 时清空） |
| `logs/agent.pause` | 暂停标记文件，由控制台写入 / 删除 |

常见情况：

- 持续报 `attach failed: game window/process not found`：GameBridge 未启动，或游戏在桥启动后才打开。桥只在启动时查找游戏窗口，需要重启桥。
- 某张牌连续 `failed`：桥侧费用 / 可打出状态可能不准，agent 会按 id 屏蔽并在多张牌失败后直接结束回合。
- 控制台显示「攻略列表读取失败」：控制台进程是旧代码，重启 `npm run ui` 并刷新页面。

## 已知限制

- 开发与验证环境为 Windows，未验证其他平台。
- 卡牌、遗物、药水、状态文本中的 `{Var}` 是桥未解析的数值占位符，不会自动代入。
- 攻略与全局提示词整段注入，长文本会显著增加每次决策的输入 token。
- GameBridge 的接口差异（手牌费用、可打出状态、药水目标槽位等）记录在桥仓库需求文档中，本仓库不绕过桥直接读游戏内存。
