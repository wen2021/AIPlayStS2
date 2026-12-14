# GameBridge 侧问题留存（本轮不绕过、不改桥）

本轮只改 AIPlayStS2。以下问题出在 `StS2GameBridge` 的 observe 契约，AI 侧无法在不改桥的前提下正确判断"这个选项现在到底能不能点"，因此只记录证据与影响，不在 agent 里猜 UI。

## 1. 独立遗物三选一：选项与 skip 都没有按坐标可用性 fail-closed

- 证据：`StS2GameBridge/src/Actions/ObserveView.cs` `BuildRelicSelect`（约 L719-L755）
  - `RelicChoiceInfo.Screen` 存在（`src/Contracts/ScreenPayloads.cs` 约 L173-L179），但输出 `relic:<i>` 时固定 `Enabled = true`，没有检查 `r.Screen is null`。
  - `also` 里无条件加入 `relic:skip`，没有检查 `RelicSelectPayload.SkipScreen is null`。
- 影响：屏幕/坐标读取失败时，observe 仍给出可执行选项；agent 选中后会得到 `failed / no clickable coordinate`，随后只能靠失败计数把该 id 拉黑，既浪费决策也污染本回合的可选集合。`relic:skip` 在部分三选一里是重要的"不拿"操作，误报可用会诱导模型做不存在的动作。
- 建议桥侧修法：`r.Screen is null` 时输出 `Enabled = false`；`SkipScreen is null` 时不输出 `relic:skip`（或 `Enabled = false`）。

## 2. 卡牌奖励项没有按 `RunCardInfo.Screen` fail-closed

- 证据：`BuildCardReward`（约 L1040-L1061）遍历 `payload.Options` 时直接输出 `card:<i>`，未检查 `card.Screen is null`；`RunCardInfo.Screen` 是 nullable（`src/Contracts/RunSnapshot.cs` 约 L135-L143）。
- 影响：读不到卡牌锚点时仍会给出 `card:<i>`，agent 选择后点击失败。卡牌奖励是高频决策，失败计数还会连带让 agent 误以为是费用/可打出状态问题。
- 建议桥侧修法：`card.Screen is null` 时 `Enabled = false`，或干脆不输出该候选。

## 3. 宝箱遗物选项没有按 `TreasureRelicInfo.Screen` fail-closed

- 证据：`BuildTreasure`（约 L1291-L1303）输出 `treasure:relic:<i>` 时未检查 `r.Screen is null`；`TreasureRelicInfo.Screen` 是 nullable（`src/Contracts/ScreenPayloads.cs` 约 L117-L122）。
- 影响：同 1/2，宝箱开启后若锚点读取失败，agent 仍会尝试点击并失败。
- 建议桥侧修法：`r.Screen is null` 时 `Enabled = false` 或不输出。

## 4. card_select / hand_select 缺少部分结构化字段

- card_select 缺选择约束：`CardSelectPayload` 已有 `MinSelect / MaxSelect / SelectedCount / PrefsRead / ConfirmEnabled`（`src/Contracts/ScreenPayloads.cs` 约 L129-L160），但 `BuildCardSelect`（约 L786-L899）只输出候选、confirm/cancel/preview 选项，没有把这些约束放进 snapshot。影响：模型看不到"要选几张/已选几张/还能不能确认"，只能从 `card_select:confirm` 是否出现、每张牌 `selected` 反推；多选/升级/变化类效果里容易少选或多选。
- card_select 候选缺实例 uid：`CardSelectCardInfo` 有 `Uid`（`src/Contracts/ScreenPayloads.cs` 约 L226-L240），但 `BuildCardSelect` 的 `data` 只放 `index/id/upgraded/selected`（约 L840-L846）。影响：agent 只能用卡牌模板文本，升级/变化/附魔类候选看到的是 `{Damage}` 这类占位符，无法比较当前数值。
- 普通商店卡牌缺实例 uid：`ShopEntryInfo.Uid` 存在（`src/Contracts/ScreenPayloads.cs` 约 L59-L75），但 `BuildShop` 的普通货架 `data` 没放 `uid`（`src/Actions/ObserveView.cs` 约 L1152-L1168）；只有 Blitz 商店放了（约 L1221-L1230）。影响：普通商店买卡只能用模板文本，看不到升级/当前数值。
- hand_select 缺已选数量：`HandSelectPayload` 有 `SelectedCount`（`src/Contracts/ScreenPayloads.cs` 约 L252-L272），但 `BuildHandSelect`（约 L655-L717）没有输出。影响：当前提示词要求模型"看 selectedCount 确认"（`src/context.ts` 手牌选择模式一节），但快照里没有该字段，模型只能数 `data.selected` 或候选剩余数量。
- 建议桥侧修法：在对应 observe 顶层或选项 `data` 里补 `minSelect/maxSelect/selectedCount/prefsRead`，card_select 候选补 `uid`。

## 5. 事件选项只给 loc key（agent 已用 `/api/text?table=events` 自行补齐，未改桥）

- 证据：`BuildEvent`（约 L1113-L1134）把 `TextKey/TitleKey` 原样放进 `data`，`label` 也是 loc key；observe 不返回本地化的事件标题/正文。
- 处理：桥的 `/api/text?table=events` 已支持按 key 查文本，因此这不算桥缺陷，本轮在 agent 侧补齐（`collectEventTexts` + 事件正文/选项文案渲染）。
- 仍存的桥侧限制：observe 没有直接给事件 `modelId`，agent 只能从 `TitleKey` 的 `.pages.<PAGE>.options.<OPT>` 结构反推事件标题与正文 key；如果未来出现不符合该命名结构的事件，反推会失败，需要桥补结构化字段。
