import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** 本局结局：win / lose / abort（中途重启、主动停止、读状态失败等）。 */
export type RunResult = 'win' | 'lose' | 'abort';

export type EndReason =
  | 'game_over'
  | 'stopped'
  | 'max_steps'
  | 'observe_failed'
  | 'stuck'
  | 'restarted'
  | 'unknown';

export interface KeyDecision {
  floor: number | null;
  kind: string;
  label: string;
  reason?: string;
}

export interface FailureRecord {
  floor: number | null;
  id: string;
  status: string;
  reason?: string;
}

/** 事件房间的一次选择及其结果（结果在下一轮快照读到后补齐）。 */
export interface EventChoiceRecord {
  floor: number | null;
  option: string;
  result?: string;
}

export interface RunSummary {
  runId: string;
  startedAt: string;
  endedAt: string | null;
  partialStart: boolean;
  character: string | null;
  seed: string | null;
  netMode: string | null;
  result: RunResult;
  endReason: EndReason;
  actReached: number;
  floorReached: number;
  finalHp: number | null;
  maxHp: number | null;
  deck: { id: string; upgraded?: boolean }[];
  relics: string[];
  potions: string[];
  hpTimeline: { floor: number | null; hp: number; act?: number }[];
  keyDecisions: KeyDecision[];
  failures: FailureRecord[];
  eventChoices: EventChoiceRecord[];
  anomalies: string[];
  knowledgeMode: string;
  injectedLessonIds: string[];
}

export interface RunEvent {
  t: string;
  at: string;
  [key: string]: unknown;
}

/** 单个事件文件上限；超出后只保留后半，避免长局无限增长。 */
const MAX_EVENT_BYTES = 5 * 1024 * 1024;

function stamp(date = new Date()): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-` +
    `${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`
  );
}

/**
 * 本局事实日志（P0）：边发生边 append，进程被 kill 也不会丢已有事件。
 * 汇总（facts/finalize）由已落盘事件重建，不依赖进程内存。
 */
export class RunLog {
  private readonly dir: string;
  private readonly keepRuns: number;
  private readonly knowledgeMode: string;
  private current: { runId: string; startedAt: string; partialStart: boolean } | null = null;
  private finalized = false;

  constructor(dir: string, keepRuns: number, knowledgeMode: string) {
    this.dir = dir;
    this.keepRuns = keepRuns;
    this.knowledgeMode = knowledgeMode;
  }

  get started(): boolean {
    return this.current !== null;
  }

  get runId(): string | null {
    return this.current?.runId ?? null;
  }

  get done(): boolean {
    return this.finalized;
  }

  /** 开新局：runId = 启动时间 + seed（拿不到时用 noseed）。 */
  start(meta: { character?: string | null; seed?: string | null; netMode?: string | null; partialStart: boolean }): string {
    const now = new Date();
    const runId = `${stamp(now)}-${meta.seed || 'noseed'}`;
    this.current = { runId, startedAt: now.toISOString(), partialStart: meta.partialStart };
    this.finalized = false;
    this.ensureDirs();
    this.event({
      t: 'run_start',
      character: meta.character ?? null,
      seed: meta.seed ?? null,
      netMode: meta.netMode ?? null,
      partialStart: meta.partialStart,
    });
    return runId;
  }

  /** 追加一条事件；写盘失败只忽略，绝不影响主循环。 */
  event(e: Omit<RunEvent, 'at'> & { at?: string }): void {
    if (!this.current) return;
    try {
      this.ensureDirs();
      const file = this.eventFile(this.current.runId);
      if (existsSync(file) && statSync(file).size > MAX_EVENT_BYTES) this.trimEventFile(file);
      appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...e })}\n`, 'utf8');
    } catch {
      /* fail-open */
    }
  }

  note(kind: string, payload: Record<string, unknown> = {}): void {
    this.event({ t: 'note', kind, ...payload });
  }

  /** 由已落盘事件汇总本局事实；文件缺失时返回空骨架。 */
  facts(): RunSummary | null {
    if (!this.current) return null;
    const { runId, startedAt, partialStart } = this.current;
    const summary: RunSummary = {
      runId,
      startedAt,
      endedAt: null,
      partialStart,
      character: null,
      seed: null,
      netMode: null,
      result: 'abort',
      endReason: 'unknown',
      actReached: 0,
      floorReached: 0,
      finalHp: null,
      maxHp: null,
      deck: [],
      relics: [],
      potions: [],
      hpTimeline: [],
      keyDecisions: [],
      failures: [],
      eventChoices: [],
      anomalies: [],
      knowledgeMode: this.knowledgeMode,
      injectedLessonIds: [],
    };

    let events: RunEvent[] = [];
    try {
      const file = this.eventFile(runId);
      if (existsSync(file)) {
        events = readFileSync(file, 'utf8')
          .split('\n')
          .filter((line) => line.trim())
          .map((line) => {
            try {
              return JSON.parse(line) as RunEvent;
            } catch {
              return null;
            }
          })
          .filter((e): e is RunEvent => e !== null);
      }
    } catch {
      /* 读不到就返回已累积的空骨架 */
    }

    let lastFloor: number | null = null;
    for (const e of events) {
      switch (e.t) {
        case 'run_start': {
          summary.character = (e.character as string | null) ?? null;
          summary.seed = (e.seed as string | null) ?? null;
          summary.netMode = (e.netMode as string | null) ?? null;
          break;
        }
        case 'act_change': {
          if (typeof e.actIndex === 'number') summary.actReached = Math.max(summary.actReached, e.actIndex + 1);
          break;
        }
        case 'state': {
          if (typeof e.floor === 'number') {
            summary.floorReached = Math.max(summary.floorReached, e.floor);
            if (e.floor !== lastFloor && typeof e.hp === 'number') {
              lastFloor = e.floor;
              summary.hpTimeline.push({
                floor: e.floor,
                hp: e.hp,
                act: typeof e.actIndex === 'number' ? e.actIndex : undefined,
              });
            }
          }
          if (typeof e.hp === 'number') summary.finalHp = e.hp;
          if (typeof e.maxHp === 'number') summary.maxHp = e.maxHp;
          if (typeof e.actIndex === 'number') summary.actReached = Math.max(summary.actReached, e.actIndex + 1);
          if (Array.isArray(e.deck)) summary.deck = e.deck as RunSummary['deck'];
          if (Array.isArray(e.relics)) summary.relics = e.relics as string[];
          if (Array.isArray(e.potions)) summary.potions = e.potions as string[];
          break;
        }
        case 'key_decision': {
          summary.keyDecisions.push({
            floor: typeof e.floor === 'number' ? e.floor : null,
            kind: String(e.kind ?? ''),
            label: String(e.label ?? ''),
            reason: typeof e.reason === 'string' ? e.reason : undefined,
          });
          break;
        }
        case 'action': {
          if (e.status !== 'applied' && e.status !== 'applied_but_unverified') {
            summary.failures.push({
              floor: typeof e.floor === 'number' ? e.floor : null,
              id: String(e.id ?? ''),
              status: String(e.status ?? ''),
              reason: typeof e.reason === 'string' ? e.reason : undefined,
            });
          }
          break;
        }
        case 'event_choice': {
          summary.eventChoices.push({
            floor: typeof e.floor === 'number' ? e.floor : null,
            option: String(e.option ?? ''),
          });
          break;
        }
        case 'event_result': {
          // index 与 event_choice 的写入顺序一致：同一次解析里依次 push，可直接下标回填。
          const index = typeof e.index === 'number' ? e.index : -1;
          const record = index >= 0 ? summary.eventChoices[index] : undefined;
          if (record && typeof e.result === 'string') record.result = e.result;
          break;
        }
        case 'anomaly': {
          summary.anomalies.push(String(e.text ?? ''));
          break;
        }
        case 'injected': {
          if (Array.isArray(e.ids)) {
            for (const id of e.ids as string[]) {
              if (!summary.injectedLessonIds.includes(id)) summary.injectedLessonIds.push(id);
            }
          }
          break;
        }
        default:
          break;
      }
    }

    // 事件里没带牌组/遗物/药水时，用 finalize 传入的最后快照补齐。
    return summary;
  }

  /**
   * 收尾：写 runs/<runId>.json，并按保留局数清理旧的 runs/events。
   * lastSnapshot 用于补齐牌组/遗物/药水/最终 HP（事件流里不必每步都写）。
   */
  finalize(
    result: RunResult,
    endReason: EndReason,
    lastSnapshot?: { player?: ObserveSnapshotPlayer | null; run?: { actIndex?: number; actFloor?: number } | null },
  ): RunSummary | null {
    if (!this.current || this.finalized) return null;
    const summary = this.facts();
    if (!summary) return null;

    summary.result = result;
    summary.endReason = endReason;
    summary.endedAt = new Date().toISOString();
    const player = lastSnapshot?.player;
    if (player) {
      if (typeof player.hp === 'number') summary.finalHp = player.hp;
      if (typeof player.maxHp === 'number') summary.maxHp = player.maxHp;
      if (Array.isArray(player.deck) && player.deck.length > 0) summary.deck = player.deck;
      if (Array.isArray(player.relics) && player.relics.length > 0) {
        summary.relics = player.relics.map((r) => r.id);
      }
      if (Array.isArray(player.potions)) summary.potions = player.potions.map((p) => p.id);
    }
    if (typeof lastSnapshot?.run?.actIndex === 'number') {
      summary.actReached = Math.max(summary.actReached, lastSnapshot.run.actIndex + 1);
    }
    if (typeof lastSnapshot?.run?.actFloor === 'number') {
      summary.floorReached = Math.max(summary.floorReached, lastSnapshot.run.actFloor);
    }

    try {
      this.ensureDirs();
      writeFileSync(this.runFile(summary.runId), `${JSON.stringify(summary, null, 2)}\n`, 'utf8');
      this.event({ t: 'run_end', result, endReason });
    } catch {
      /* fail-open */
    }
    this.finalized = true;
    // 清空当前局：同一进程继续打下一局时才能重新 start，否则后续对局永远不会被记录/复盘。
    this.current = null;
    this.prune();
    return summary;
  }

  /** 保留最近 keepRuns 局；archive 之外的旧文件直接删除。 */
  private prune(): void {
    const keep = Math.max(1, this.keepRuns);
    for (const sub of ['runs', 'events']) {
      const dir = join(this.dir, sub);
      try {
        const files = readdirSync(dir)
          .filter((name) => name.endsWith('.json') || name.endsWith('.jsonl'))
          .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
          .sort((a, b) => b.mtime - a.mtime);
        for (const file of files.slice(keep)) unlinkSync(join(dir, file.name));
      } catch {
        /* 目录不存在或删不掉都忽略 */
      }
    }
  }

  private trimEventFile(file: string): void {
    try {
      const lines = readFileSync(file, 'utf8').split('\n');
      const tail = lines.slice(-2000).join('\n');
      writeFileSync(file, tail, 'utf8');
    } catch {
      /* 忽略 */
    }
  }

  private ensureDirs(): void {
    mkdirSync(join(this.dir, 'runs'), { recursive: true });
    mkdirSync(join(this.dir, 'events'), { recursive: true });
  }

  private eventFile(runId: string): string {
    return join(this.dir, 'events', `${runId}.jsonl`);
  }

  private runFile(runId: string): string {
    return join(this.dir, 'runs', `${runId}.json`);
  }
}

/** 只依赖快照里用到的玩家字段，避免 runlog 反向依赖 agent。 */
interface ObserveSnapshotPlayer {
  hp?: number;
  maxHp?: number;
  deck?: { id: string; upgraded?: boolean }[];
  relics?: { id: string }[];
  potions?: { id: string }[];
}
