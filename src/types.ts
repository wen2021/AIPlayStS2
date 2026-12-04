/** GameBridge /api/observe、/api/act、/api/piles 的最小契约（其余字段原样透传）。 */

export interface ObserveOption {
  id: string;
  kind?: string;
  label?: string;
  enabled?: boolean;
  data?: Record<string, unknown> | null;
}

export interface ObservePlayer {
  character?: string;
  hp?: number;
  maxHp?: number;
  block?: number;
  gold?: number;
  maxPotionSlots?: number;
  relics?: { id: string; stack?: number; status?: number }[];
  potions?: { slot: number; id: string; queued?: boolean }[];
  deckCount?: number;
  deck?: { id: string; upgraded?: boolean }[];
}

/** 多人局队友（observe 顶层 allies，单人/非战斗为空数组）。 */
export interface ObserveAlly {
  /** 网络 ID：桥按 ulong 输出，可能超出 JS 安全整数，只作展示，不要用于身份判断。 */
  netId?: number;
  /** 战斗内 Creature id；observe 的 targets 目前只有敌人，不要拿它拼目标 id。 */
  combatId?: number | null;
  character?: string;
  hp?: number;
  maxHp?: number;
  block?: number;
  /** false = 已死亡（桥仍保留该项）。 */
  alive?: boolean;
  powers?: { id: string; amount: number }[];
}

export interface ObserveCombat {
  turn?: number;
  phase?: number;
  energy?: number;
  maxEnergy?: number;
  piles?: { draw?: number; discard?: number; exhaust?: number };
  powers?: { id: string; amount: number }[];
}

export interface MapGraphNode {
  id: string;
  col: number;
  row: number;
  type: string;
  reachable?: boolean;
  visited?: boolean;
  children?: string[];
}

export interface ObserveMenu {
  layer?: string;
  hasSavedRun?: boolean;
  selectedCharacter?: string | null;
  canConfirm?: boolean;
  ascension?: number;
}

export interface ObserveSnapshot {
  ok: boolean;
  error?: string | null;
  phase: string;
  interactive?: boolean;
  waiting?: boolean;
  waitingReason?: string | null;
  retryAfterMs?: number | null;
  supported?: boolean;
  note?: string | null;
  options?: ObserveOption[];
  also?: ObserveOption[];
  targets?: ObserveOption[];
  player?: ObservePlayer | null;
  /** 队友（不含自己与宠物）；老版本桥没有该字段，按 undefined 处理。 */
  allies?: ObserveAlly[];
  combat?: ObserveCombat | null;
  run?: {
    seed?: string;
    actIndex?: number;
    actFloor?: number;
    totalFloor?: number;
    actId?: string;
    netMode?: string;
  } | null;
  graph?: { current?: string | null; start?: string | null; boss?: string | null; visited?: string[]; nodes?: MapGraphNode[] } | null;
  menu?: ObserveMenu | null;
  end?: { hasRunEnded?: boolean; win?: boolean | null } | null;
  screen?: string | null;
  /** 桥给的 staleness token，十六进制字符串（如 "0x1a2b…"）。不单调，只做相等比较。 */
  stateVersion?: string | null;
  /** 过渡期冗余的数值形式（53 位，超出 JS 安全整数时不可靠，别用它）。 */
  stateVersionNumber?: number | null;
}

export interface CardRef {
  id: string;
  upgraded?: boolean;
  cost?: number;
  type?: string;
}

export interface PilesPayload {
  ok: boolean;
  error?: string | null;
  draw?: CardRef[];
  discard?: CardRef[];
  exhaust?: CardRef[];
}

/** GET /api/card-text 的单项结果（title/description 已按当前语言与变量渲染）。 */
export interface CardTextInfo {
  id: string;
  found: boolean;
  title?: string;
  description?: string;
  descriptionTemplate?: string;
  variables?: Record<string, string>;
  missing?: string[];
  textPartial?: boolean;
}

export interface CardTextResponse {
  ok: boolean;
  error?: string | null;
  lang?: string;
  langSource?: string;
  upgraded?: boolean;
  source?: string;
  texts?: CardTextInfo[];
}

export interface ActionOutcome {
  ok: boolean;
  error?: string | null;
  status: string;
  reason?: string | null;
  screenBefore?: string | null;
  screenAfter?: string | null;
  retryAfterMs?: number | null;
  state?: ObserveSnapshot | null;
}
