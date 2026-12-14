import type { BridgeClient } from './bridge.ts';
import {
  buildMessages,
  eventTextKeys,
  isCardOption,
  pickCardId,
  pickRelicId,
  type ApiResult,
  type CardTextIndex,
  type EventTextIndex,
  type HistoryEntry,
  type LessonView,
  type PotionTextIndex,
  type PowerTextIndex,
} from './context.ts';
import { writeContext } from './contextlog.ts';
import { fallbackDecision, parseDecision, type Decision, type PlanStep } from './decision.ts';
import type { KnowledgeSettings } from './config.ts';
import { buildTags, readLessons, selectLessons } from './knowledge.ts';
import type { LLM } from './llm.ts';
import { reflectOnRun } from './reflect.ts';
import { RunLog, type EndReason, type RunResult } from './runlog.ts';
import type { ActionOutcome, CardTextInfo, ObserveOption, ObserveSnapshot, PilesPayload } from './types.ts';
import { clamp, log, short, sleep } from './util.ts';

interface AgentOptions {
  maxSteps: number;
  /** 允许 menu:abandon / quit:main_menu 这类会丢弃存档的动作。 */
  allowDestructive: boolean;
  /** 读取用户注入的全局提示词（每次决策现读，运行中修改立即生效）。 */
  goal?: () => string;
  /** 暂停标记：为 true 时停在主循环里等待，不再读状态/调模型（当前动作会先执行完）。 */
  paused?: () => boolean;
  /** 跨局知识演化配置（off / read / write / full）。 */
  knowledge: KnowledgeSettings;
}

/** 会丢弃/放弃当前存档的动作；默认不允许模型自行选择。 */
const DESTRUCTIVE_IDS = new Set(['menu:abandon', 'quit:main_menu']);

/** 单次卡牌文本请求最多带的 id 数（避免 URL 过长）。 */
const MAX_TEXT_IDS = 30;

/**
 * 主循环（与用户给定结构一致）：
 *
 *   start:
 *     if 状态读取成功 && 选择获取成功:
 *       做出选择 / 请求其他接口 → process(返回值)
 *     else:
 *       wait
 *     goto start;
 *
 * 战斗内采用"回合计划"：模型一次给出本回合出牌顺序，执行层逐步执行；
 * 牌没了/能量不够/目标死亡等偏差出现时丢弃剩余计划并重新问模型。
 */
export class Agent {
  private steps = 0;
  private running = true;
  private history: HistoryEntry[] = [];
  private lastCall: ApiResult | null = null;
  private consecutiveFailures = 0;

  /** 本局记忆：关键决定（选卡、购买、路线、休息等），跨屏保持一致。 */
  private memory: string[] = [];
  /** 卡牌模板缓存（按 id，id+ 为升级版）；实例数值每回合现查不缓存。 */
  private readonly textById = new Map<string, CardTextInfo>();
  /** 遗物文本缓存（id → 中文名 + 描述），避免每步重复请求。 */
  private readonly relicText = new Map<string, { title: string; description: string }>();
  /** 状态（buff）文本缓存：key = power id；描述是静态效果说明，层数单独渲染。 */
  private readonly powerText = new Map<string, { title: string; description: string }>();
  /** 药水文本缓存：key = 药水 id；描述可能含未解析的 {Var} 占位符。 */
  private readonly potionText = new Map<string, { title: string; description: string }>();
  /** 事件文本缓存：key = 完整 loc key；查不到也缓存空串，避免每步重查同一事件页。 */
  private readonly eventText = new Map<string, string>();
  private eventTextWarned = false;
  /** 本回合已因"还剩能量/手牌"重新问过一次模型的标记，防死循环。 */
  private reAskedTurn = -1;
  /** 本回合 play 失败次数：连续多张牌打不出，说明桥给的费用/可打出状态与游戏不符。 */
  private playFailuresThisTurn = 0;
  /** 当前计划；scope 由 planScope() 计算（战斗按回合，其他按幕+层），不一致即作废。 */
  private plan: { scope: string; steps: PlanStep[]; endturn: boolean; raw: string } | null = null;
  /** 同作用域内最近一次模型输出：计划被打断时把输出和剩余步骤放回上下文。 */
  private lastDecision: { scope: string; raw: string; remaining: PlanStep[] | null } | null = null;

  /** 同一动作连续成功次数（防原地打转）。 */
  private lastActKey = '';
  private sameActCount = 0;
  /** 本相位内已失败两次的动作：屏蔽，逼模型换动作。 */
  private blocked = new Set<string>();
  private failureCounts = new Map<string, number>();
  private blockedKey = '';
  /** 同一动作连续 applied_but_unverified 次数：这类"点了但状态没变"多为等队友/界面动画。 */
  private unverifiedCounts = new Map<string, number>();
  /** 静默期截止时间：期间只读状态、不调模型，避免重复输出。 */
  private silentUntil = 0;
  /** 长时间卡在同一等待相位时的计时（用于发现桥没识别当前界面）。 */
  private stuckKey = '';
  private stuckSince = 0;
  private lastStuckLogAt = 0;
  /** 连续读不到状态的次数（游戏退出时用来止损）。 */
  private observeFailures = 0;
  /** 战斗结束记录 HP 用。 */
  private lastCombatHp: number | null = null;
  /** 等待日志节流。 */
  private lastWaitReason = '';
  private lastWaitLogAt = 0;
  /** 抽牌堆前瞻：战斗中每次决策前按"战斗/回合/牌堆计数"刷新 draw 前 3 张，帮助模型规划出牌顺序。 */
  private drawPreview: string | null = null;
  private drawPreviewKey = '';
  /** 事件选择：序号用于回填结果，pending 队列在下一轮快照读到后补写 event_result。 */
  private eventChoiceSeq = 0;
  /** 最近一次成功动作的人话描述，用作进入选卡屏时的"触发来源"。 */
  private lastActionNote: string | null = null;
  /** 进入选卡屏时的触发来源快照；选牌过程中不随后续 card_select 动作改变。 */
  private selectionTrigger: string | null = null;
  private pendingEventResults: {
    index: number;
    hp: number | null;
    gold: number | null;
    deckSize: number;
    relics: number;
    potions: number;
  }[] = [];

  private readonly bridge: BridgeClient;
  private readonly llm: LLM;
  private readonly options: AgentOptions;
  /** 本局事实日志：off 模式下不启动，纯旁路，不影响决策。 */
  private readonly runlog: RunLog;
  private lastSnapshot: ObserveSnapshot | null = null;
  private lastRunSeed: string | null = null;
  private lastActIndex: number | null = null;
  private lastFloor: number | null = null;
  private lastWin: boolean | null = null;
  private endReason: EndReason = 'unknown';
  /** 本局终局已结算（防止在 game_over 屏每轮重复记录/复盘）。 */
  private gameOverRecorded = false;

  constructor(bridge: BridgeClient, llm: LLM, options: AgentOptions) {
    this.bridge = bridge;
    this.llm = llm;
    this.options = options;
    this.runlog = new RunLog(options.knowledge.dir, options.knowledge.keepRuns, options.knowledge.enabled);
  }

  get stepCount(): number {
    return this.steps;
  }

  stop(): void {
    this.running = false;
    this.endReason = 'stopped';
  }

  async run(): Promise<void> {
    let pauseLogged = false;
    while (this.running && this.steps < this.options.maxSteps) {
      if (this.options.paused?.()) {
        if (!pauseLogged) {
          log('已暂停：停在主循环等待继续（当前动作已执行完）');
          pauseLogged = true;
        }
        await sleep(500);
        continue;
      }
      if (pauseLogged) {
        log('已继续运行');
        pauseLogged = false;
      }
      await this.iteration();
    }

    // 循环退出统一收尾：覆盖局终、stop()、max_steps、读状态失败、卡相位五类退出。
    const result: RunResult = this.lastWin === true ? 'win' : this.lastWin === false ? 'lose' : 'abort';
    const reason: EndReason =
      this.endReason !== 'unknown'
        ? this.endReason
        : this.steps >= this.options.maxSteps
          ? 'max_steps'
          : 'stopped';
    await this.finalizeRun(result, reason, true);
  }

  private async iteration(): Promise<void> {
    // 静默期：点击已生效但界面没变化（等队友、动画、投票），此时再问模型只会重复输出。
    if (Date.now() < this.silentUntil) {
      await sleep(700);
      return;
    }
    let snapshot: ObserveSnapshot;
    try {
      snapshot = await this.bridge.observe();
    } catch (error) {
      await this.onObserveFailure(short((error as Error).message));
      return;
    }

    if (!snapshot.ok) {
      await this.onObserveFailure(short(snapshot.error ?? 'unknown'));
      return;
    }

    this.observeFailures = 0;
    this.lastSnapshot = snapshot;
    // 事实层：开新局 / 换幕 / 回主菜单（重启）都在这里判断并落盘。
    await this.trackRun(snapshot);
    // 事件选择的结果要用"选择之后"的快照算，这里补写上一轮的 event_result。
    this.flushEventResult(snapshot);
    // 选卡屏：进入时快照触发来源（事件/升级/删牌服务等），选牌过程中保持不变。
    const selecting = [...(snapshot.options ?? []), ...(snapshot.also ?? [])].some((o) =>
      o.id.startsWith('card_select:'),
    );
    if (selecting) {
      if (!this.selectionTrigger) {
        this.selectionTrigger = this.lastActionNote ?? '未知（可能是事件、遗物或卡牌效果触发）';
      }
    } else {
      this.selectionTrigger = null;
    }
    // 相位/回合变化时清空失败屏蔽：新回合里同一张牌是新的机会。
    const phaseKey = `${snapshot.phase}|${snapshot.combat?.turn ?? ''}|${snapshot.run?.actFloor ?? ''}`;
    if (phaseKey !== this.blockedKey) {
      this.blockedKey = phaseKey;
      this.blocked.clear();
      this.failureCounts.clear();
      this.unverifiedCounts.clear();
      this.silentUntil = 0;
      this.playFailuresThisTurn = 0;
      // "计划执行完但还有能量"的重问标记按回合生效；新战斗的回合号会从 1 重新开始，必须一起清掉。
      this.reAskedTurn = -1;
    }

    // interactive 是桥给出的唯一就绪判据：动画/敌回合/过渡都在这拦掉。
    if (snapshot.interactive !== true) {
      const waitMs = clamp(snapshot.retryAfterMs ?? 500, 100, 5000);
      const reason = snapshot.waitingReason ?? snapshot.phase;
      // 桥长时间停在"加载/未知"相位：多半是它没识别当前界面（角色选择屏等），不能无声干等。
      const stuckKey = `${snapshot.phase}|${reason}`;
      if (stuckKey !== this.stuckKey) {
        this.stuckKey = stuckKey;
        this.stuckSince = Date.now();
        this.lastStuckLogAt = 0;
      }
      const stuckMs = Date.now() - this.stuckSince;
      // 桥给了相位、却没有任何可执行项也没有 waitingReason：它没适配这个界面（如遗物触发的选牌），
      // 上层只会无声干等，必须按加载态同样止损。
      const emptyUnhandled =
        !snapshot.waitingReason &&
        (snapshot.options ?? []).length === 0 &&
        (snapshot.also ?? []).length === 0;
      if (/loading|unknown|^menu$/.test(String(reason)) || emptyUnhandled) {
        if (stuckMs > 60000 && Date.now() - this.lastStuckLogAt > 60000) {
          log(
            emptyUnhandled
              ? `已在 ${snapshot.phase} 停留 ${Math.round(stuckMs / 1000)}s：桥没返回任何可执行选项（可能未适配该界面），请检查桥`
              : `已卡在 ${stuckKey} ${Math.round(stuckMs / 1000)}s：GameBridge 可能没识别当前界面，请检查桥`,
          );
          this.lastStuckLogAt = Date.now();
        }
        if (stuckMs > (emptyUnhandled ? 180000 : 300000)) {
          log(`同一相位停留超过 ${emptyUnhandled ? 3 : 5} 分钟且无进展，停止运行（${stuckKey}）`);
          this.runlog.event({
            t: 'anomaly',
            text: `同一相位 ${stuckKey} 停留超过 ${emptyUnhandled ? 3 : 5} 分钟且无进展`,
            phase: snapshot.phase,
          });
          this.endReason = 'stuck';
          this.running = false;
          return;
        }
      }
      // 多人：自己已结束回合、队友还在出牌。这是正常等待，不能重复点结束回合。
      if (reason === 'waiting_other_players') {
        const now = Date.now();
        if (this.lastWaitReason !== reason || now - this.lastWaitLogAt > 5000) {
          const turn = snapshot.combat?.turn;
          log(`等待队友出牌${turn ? `（第 ${turn} 回合，自己已结束回合）` : '（自己已结束回合）'}`);
          this.lastWaitReason = reason;
          this.lastWaitLogAt = now;
        }
        await sleep(clamp(waitMs, 300, 1500));
        return;
      }
      // 本地角色已死：多人局转入观战，等队友打完或整局结束，期间不做任何操作。
      if (reason === 'player_dead') {
        const now = Date.now();
        if (this.lastWaitReason !== reason || now - this.lastWaitLogAt > 15000) {
          log('角色已死亡，观战中（等待队友结束或整局结束）');
          this.lastWaitReason = reason;
          this.lastWaitLogAt = now;
        }
        await sleep(clamp(waitMs, 1000, 3000));
        return;
      }
      // 同一原因每 3 秒最多打一行日志，避免过渡期刷屏。
      const now = Date.now();
      if (reason !== this.lastWaitReason || now - this.lastWaitLogAt > 3000) {
        log(`等待 ${waitMs}ms（${reason}）`);
        this.lastWaitReason = reason;
        this.lastWaitLogAt = now;
      }
      await sleep(waitMs);
      return;
    }

    this.trackCombatHp(snapshot);

    // 局终：先结算本局（记录 + 复盘），但不停止运行——继续让模型操作终局屏回菜单，可连打下一局。
    const endedNow = snapshot.end?.hasRunEnded === true || snapshot.phase === 'game_over';
    if (endedNow) {
      if (!this.gameOverRecorded) {
        this.gameOverRecorded = true;
        const win = typeof snapshot.end?.win === 'boolean' ? snapshot.end.win : null;
        log(`检测到局终（${win === null ? '胜负未知' : win ? '胜利' : '失败'}）→ 结算本局`);
        this.memory.push(`局终：${win === null ? '未知' : win ? '胜利' : '失败'}`);
        this.lastWin = win;
        this.endReason = 'game_over';
        this.runlog.event({
          t: 'run_end_detected',
          win,
          floor: snapshot.run?.actFloor ?? null,
        });
        await this.finalizeRun(win === true ? 'win' : win === false ? 'lose' : 'abort', 'game_over', true);
      }
    } else if (!this.runlog.started) {
      this.gameOverRecorded = false;
    }

    // 同回合已有多张牌打不出去：桥给的能量/费用/可打出状态与实际不符（见桥文档第 8 条），
    // 继续换牌试只会空转，直接结束回合收敛。
    if (
      snapshot.phase === 'combat' &&
      this.playFailuresThisTurn >= 3 &&
      this.isSelectable(snapshot, 'endturn') &&
      !this.blocked.has('endturn')
    ) {
      log(`本回合已有 ${this.playFailuresThisTurn} 张牌打出失败，费用/可打出状态可能不准，直接结束回合`);
      this.runlog.event({
        t: 'anomaly',
        text: `本回合已有 ${this.playFailuresThisTurn} 张牌打出失败，强制结束回合`,
        phase: snapshot.phase,
        floor: snapshot.run?.actFloor ?? null,
      });
      this.plan = null;
      await this.act('endturn', null, '多张牌打不出去，收敛结束回合', snapshot);
      return;
    }

    // 桥的 observe 不输出药水选项：战斗中把腰带药水合成到选项里，供模型选择与执行校验。
    snapshot = this.withPotionOptions(snapshot);

    const texts = await this.collectTexts(snapshot);
    const relics = await this.collectRelicTexts(snapshot);
    const powers = await this.collectPowerTexts(snapshot);
    const potions = await this.collectPotionTexts(snapshot);
    const eventTexts = await this.collectEventTexts(snapshot);

    const scope = this.planScope(snapshot);
    if (this.lastDecision && this.lastDecision.scope !== scope) this.lastDecision = null;
    if (this.plan && this.plan.scope !== scope) {
      log('界面/回合已变化，旧计划作废');
      this.plan = null;
    }

    // 1) 有生效中的计划：优先按计划执行（战斗与非战斗通用）。
    if (this.plan) {
      if (this.plan.steps.length > 0) {
        const step = this.plan.steps[0];
        const usable =
          this.isSelectable(snapshot, step.id) &&
          this.isValidTarget(snapshot, step.target) &&
          !this.blocked.has(step.id) &&
          (this.options.allowDestructive || !DESTRUCTIVE_IDS.has(step.id));
        if (usable) {
          this.steps += 1;
          const outcome = await this.act(step.id, step.target, '计划内', snapshot);
          if (outcome?.ok) this.plan.steps.shift();
          else this.interruptPlan();
          return;
        }

        log(`计划步骤 ${step.id} 与现状不符，丢弃剩余计划重新决策`);
        this.interruptPlan();
      } else if (this.plan.endturn && this.isSelectable(snapshot, 'endturn')) {
        // 战斗计划执行完但还有能量、手牌还能打：再问一次模型，而不是直接把回合扔掉。
        const turn = snapshot.combat?.turn ?? 0;
        const energy = snapshot.combat?.energy ?? 0;
        const hasPlay = (snapshot.options ?? []).some(
          (o: ObserveOption) => o.id.startsWith('play:') && o.enabled !== false,
        );
        if (energy > 0 && hasPlay && this.reAskedTurn !== turn) {
          this.reAskedTurn = turn;
          log(`计划已执行完，还剩 ${energy} 点能量且手牌可打，重新询问模型`);
          this.plan = null;
          return;
        }
        this.steps += 1;
        await this.act('endturn', null, '计划收尾', snapshot);
        this.plan = null;
        return;
      } else {
        this.plan = null;
      }
    }

    // 2) 没有计划：问模型。战斗内先做一次抽牌堆前瞻（战斗/回合/牌堆计数变化才刷新）。
    await this.refreshDrawPreview(snapshot);
    const lessons = this.collectLessons(snapshot, texts);
    const { decision, raw } = await this.decide(snapshot, texts, relics, powers, potions, eventTexts, lessons);
    this.steps += 1;
    this.runlog.event({
      t: 'decision',
      phase: snapshot.phase,
      floor: snapshot.run?.actFloor ?? null,
      turn: snapshot.combat?.turn ?? null,
      kind: decision.kind,
      detail: describeDecision(decision),
      hp: snapshot.player?.hp ?? null,
      block: snapshot.player?.block ?? null,
      energy: snapshot.combat?.energy ?? null,
      deckCount: snapshot.player?.deckCount ?? null,
    });

    if (decision.kind === 'plan') {
      const steps = this.validatePlanSteps(decision.plays, snapshot);
      if (steps.length === 0) {
        if (snapshot.phase === 'combat' && decision.endturn && this.isSelectable(snapshot, 'endturn')) {
          await this.act('endturn', null, decision.reason || '本回合不出牌', snapshot);
        } else {
          log('模型给出的计划没有可执行步骤');
          await sleep(400);
        }
        this.plan = null;
        return;
      }

      this.plan = {
        scope,
        steps: steps.slice(1),
        endturn: snapshot.phase === 'combat' ? decision.endturn : false,
        raw,
      };
      const outcome = await this.act(steps[0].id, steps[0].target, decision.reason, snapshot);
      if (!outcome?.ok) this.interruptPlan();
      return;
    }

    await this.execute(decision, snapshot);
  }

  /** 计划被打断：保留原始输出与剩余步骤，供同房间下一次决策参考。 */
  private interruptPlan(): void {
    if (!this.plan) return;
    this.lastDecision = { scope: this.plan.scope, raw: this.plan.raw, remaining: this.plan.steps };
    this.plan = null;
  }

  /**
   * 事实层：检测局边界（换局/换幕/回主菜单）并记录状态。
   * off 模式完全不写盘；纯旁路，不影响任何决策。
   */
  private async trackRun(snapshot: ObserveSnapshot): Promise<void> {
    if (this.options.knowledge.enabled === 'off') return;

    const seed = snapshot.run?.seed ?? null;
    const actIndex = typeof snapshot.run?.actIndex === 'number' ? snapshot.run.actIndex : null;
    const floor = typeof snapshot.run?.actFloor === 'number' ? snapshot.run.actFloor : null;
    const hasRun = seed !== null || floor !== null;

    if (this.runlog.started && !this.runlog.done) {
      const seedChanged = seed !== null && this.lastRunSeed !== null && seed !== this.lastRunSeed;
      const actBack = actIndex !== null && this.lastActIndex !== null && actIndex < this.lastActIndex;
      const floorBack = floor !== null && this.lastFloor !== null && floor < this.lastFloor;
      const backToMenu = snapshot.phase === 'menu';
      if (seedChanged || actBack || floorBack || backToMenu) {
        log('检测到对局边界变化，先结算上一局');
        await this.finalizeRun('abort', 'restarted', true);
        this.lastRunSeed = null;
        this.lastActIndex = null;
        this.lastFloor = null;
        if (snapshot.phase === 'menu') return;
      }
    }

    // game_over 屏仍带上一局的 seed/层数：等回到菜单或进入新局再开记录，避免给已结算的局重开一条。
    if (!this.runlog.started && hasRun && snapshot.phase !== 'game_over') this.startRun(snapshot);
    if (!this.runlog.started) return;

    if (actIndex !== null && actIndex !== this.lastActIndex) {
      this.runlog.event({ t: 'act_change', actIndex, floor });
    }
    if (floor !== null && floor !== this.lastFloor) {
      this.runlog.event({
        t: 'state',
        floor,
        actIndex,
        hp: snapshot.player?.hp ?? null,
        maxHp: snapshot.player?.maxHp ?? null,
        deck: snapshot.player?.deck ?? null,
        relics: (snapshot.player?.relics ?? []).map((r) => r.id),
        potions: (snapshot.player?.potions ?? []).map((p) => p.id),
      });
    }
    this.lastRunSeed = seed ?? this.lastRunSeed;
    this.lastActIndex = actIndex ?? this.lastActIndex;
    this.lastFloor = floor ?? this.lastFloor;
  }

  private startRun(snapshot: ObserveSnapshot): void {
    const floor = snapshot.run?.actFloor ?? 0;
    const partialStart = snapshot.phase !== 'menu' && floor > 1;
    const runId = this.runlog.start({
      character: snapshot.player?.character ?? null,
      seed: snapshot.run?.seed ?? null,
      netMode: snapshot.run?.netMode ?? null,
      partialStart,
    });
    this.lastRunSeed = snapshot.run?.seed ?? null;
    this.lastActIndex = typeof snapshot.run?.actIndex === 'number' ? snapshot.run.actIndex : null;
    this.lastFloor = typeof snapshot.run?.actFloor === 'number' ? snapshot.run.actFloor : null;
    // 新局开始：重置上一局的终局状态，保证本局结束时能再次结算。
    this.gameOverRecorded = false;
    this.lastWin = null;
    this.endReason = 'unknown';
    log(`本局记录开始：${runId}${partialStart ? '（局中启动）' : ''}`);
  }

  /** 结算本局：先落盘事实，再按 write/full 模式触发一次复盘（失败不影响退出）。 */
  private async finalizeRun(result: RunResult, reason: EndReason, reflect: boolean): Promise<void> {
    if (!this.runlog.started || this.runlog.done) return;
    const summary = this.runlog.finalize(result, reason, this.lastSnapshot ?? undefined);
    if (!summary) return;
    log(`本局记录完成：${summary.runId}（${result}/${reason}，到达第 ${summary.floorReached} 层）`);
    const mode = this.options.knowledge.enabled;
    if (reflect && (mode === 'write' || mode === 'full')) {
      await reflectOnRun(this.llm, summary, this.options.knowledge);
    }
  }

  /** 跨局经验：每轮现读，控制台批准后下一次决策即生效；off/write 不注入。 */
  private collectLessons(snapshot: ObserveSnapshot, texts: CardTextIndex): LessonView[] {
    const mode = this.options.knowledge.enabled;
    if (mode !== 'read' && mode !== 'full') return [];
    try {
      const all = readLessons(this.options.knowledge.dir);
      if (all.length === 0) return [];
      const picked = selectLessons(
        all,
        buildTags(snapshot, texts),
        {
          character: snapshot.player?.character ?? null,
          netMode: snapshot.run?.netMode ?? null,
          phase: snapshot.phase,
          act: (snapshot.run?.actIndex ?? 0) + 1,
        },
        this.options.knowledge,
      );
      if (picked.length === 0) return [];
      this.runlog.event({ t: 'injected', ids: picked.map((l) => l.id), phase: snapshot.phase });
      return picked.map((l) => ({
        kind: l.kind,
        phase: l.scope.phase,
        act: l.scope.act,
        claim: l.claim,
        detail: l.detail,
        evidence: l.evidence,
        confidence: l.confidence,
      }));
    } catch (error) {
      log(`读取跨局经验失败（忽略）：${short((error as Error).message)}`);
      return [];
    }
  }

  /**
   * 抽牌堆前瞻：战斗内按"战斗作用域 + 三堆计数"刷新，取抽牌堆前 3 张 id。
   * 只按回合缓存会在两种情况下给出过期顶牌：换战斗后回合号又从 1 开始；
   * 同一回合内打出抽牌/弃牌牌后牌堆已经变了。缓存 key 带上计数即可两者都覆盖。
   */
  private async refreshDrawPreview(snapshot: ObserveSnapshot): Promise<void> {
    if (snapshot.phase !== 'combat') {
      this.drawPreview = null;
      this.drawPreviewKey = '';
      return;
    }
    const key = drawPreviewCacheKey(snapshot);
    if (this.drawPreviewKey === key && this.drawPreview !== null) return;
    try {
      const piles = await this.bridge.piles();
      if (!piles.ok) {
        this.drawPreview = null;
        return;
      }
      const names = (piles.draw ?? []).slice(0, 3).map((c) => `${c.id}${c.upgraded ? '+' : ''}`);
      this.drawPreview = names.length > 0 ? names.join('、') : '（空）';
      this.drawPreviewKey = key;
    } catch {
      this.drawPreview = null;
    }
  }

  /** 读不到状态：节流重试；连续失败到阈值就停，避免游戏退出后无限空转。 */
  private async onObserveFailure(reason: string): Promise<void> {
    this.observeFailures += 1;
    if (this.observeFailures === 1 || this.observeFailures % 5 === 0) {
      log(`读取状态失败（连续 ${this.observeFailures} 次）：${reason}`);
    }
    if (this.observeFailures >= 20) {
      log('连续 20 次读不到游戏状态，停止运行（游戏可能已退出，请确认后重启）');
      this.runlog.event({ t: 'anomaly', text: `连续 20 次读不到游戏状态：${reason}` });
      this.endReason = 'observe_failed';
      this.running = false;
      return;
    }
    await sleep(this.observeFailures > 5 ? 3000 : 1500);
  }

  /** 让模型做一次决策（失败重试一次，再不行就等等）。 */
  private async decide(
    snapshot: ObserveSnapshot,
    texts: CardTextIndex,
    relics: Record<string, { title: string; description: string }>,
    powers: PowerTextIndex,
    potions: PotionTextIndex,
    eventTexts: EventTextIndex,
    lessons: LessonView[],
  ): Promise<{ decision: Decision; raw: string }> {
    const scope = this.planScope(snapshot);
    const previous =
      this.lastDecision &&
      this.lastDecision.scope === scope &&
      this.lastDecision.remaining &&
      this.lastDecision.remaining.length > 0
        ? { text: this.lastDecision.raw, remaining: this.lastDecision.remaining }
        : undefined;
    const messages = buildMessages(this.promptView(snapshot), {
      history: this.history,
      lastCall: this.lastCall,
      memory: this.memory,
      texts,
      relics,
      powers,
      potions,
      eventTexts,
      previous,
      lessons,
      drawPreview: this.drawPreview,
      selectionTrigger: this.selectionTrigger,
      blocked: [...this.blocked],
      plan: this.plan ? { steps: this.plan.steps, endturn: this.plan.endturn } : null,
      goal: this.options.goal?.(),
    });
    this.lastCall = null;
    writeContext(messages);

    let content = '';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        content = await this.llm.chat(messages, { json: true });
        break;
      } catch (error) {
        log(`模型调用失败（第 ${attempt} 次）：${short((error as Error).message)}`);
        if (attempt === 2) return { decision: { kind: 'wait', ms: 2000, reason: 'LLM 调用失败' }, raw: '' };
        await sleep(1500);
      }
    }

    log(`模型输出：${short(content, 260)}`);
    this.lastDecision = { scope, raw: content, remaining: null };

    let decision: Decision;
    try {
      decision = parseDecision(content);
    } catch (error) {
      log(`决策解析失败：${short((error as Error).message)}`);
      return { decision: fallbackDecision(snapshot, '模型输出无法解析', this.blocked), raw: content };
    }

    return { decision: this.validate(decision, snapshot), raw: content };
  }

  /** 给模型看的快照：把本轮已失败的动作摘掉，避免它反复点同一个坏选项。 */
  private promptView(snapshot: ObserveSnapshot): ObserveSnapshot {
    if (this.blocked.size === 0) return snapshot;
    return {
      ...snapshot,
      options: (snapshot.options ?? []).filter((o) => !this.blocked.has(o.id)),
      also: (snapshot.also ?? []).filter((o) => !this.blocked.has(o.id)),
    };
  }

  /** 校验模型给的 id / target 必须来自当前快照，防止幻觉和过期 id。 */
  private validate(decision: Decision, snapshot: ObserveSnapshot): Decision {
    if (decision.kind !== 'act') return decision;

    if (!this.isSelectable(snapshot, decision.id) || this.blocked.has(decision.id)) {
      // 选卡屏没有 skip：模型想放弃时改点取消，而不是退化成"随便选一张"。
      if (decision.id === 'card_select:skip' && this.isSelectable(snapshot, 'card_select:cancel')) {
        log('选卡屏没有 skip，改执行 card_select:cancel');
        return { kind: 'act', id: 'card_select:cancel', target: null, reason: decision.reason || '放弃本次选牌' };
      }
      log(`拒绝模型给出的未知/已失败 id：${decision.id}`);
      return fallbackDecision(snapshot, 'id 不在可选项里', this.blocked);
    }

    // 默认拦截会丢弃存档的动作，避免无人值守时误触。
    if (!this.options.allowDestructive && DESTRUCTIVE_IDS.has(decision.id)) {
      log(`默认禁止破坏性动作 ${decision.id}（需要时设 AGENT_ALLOW_DESTRUCTIVE=true）`);
      return fallbackDecision(snapshot, '破坏性动作被安全策略拦截', this.blocked);
    }

    if (!this.isValidTarget(snapshot, decision.target)) {
      log(`目标 id 无效，改为 null：${decision.target}`);
      return { ...decision, target: null };
    }

    return decision;
  }

  /**
   * 过滤计划里当前不可执行的步骤（保留顺序），并拦截破坏性动作。
   * 战斗计划最多保持原长度（出牌顺序），非战斗计划最多 6 步；非战斗允许任意可选项 id。
   */
  private validatePlanSteps(plays: PlanStep[], snapshot: ObserveSnapshot): PlanStep[] {
    const combat = snapshot.phase === 'combat';
    const selectable = [...(snapshot.options ?? []), ...(snapshot.also ?? [])].filter(
      (o) => o.enabled !== false && !this.blocked.has(o.id),
    );
    const used = new Set<string>();
    const valid: PlanStep[] = [];
    for (const step of plays) {
      if (!combat && valid.length >= 6) {
        log('非战斗计划超过 6 步，剩余步骤丢弃');
        break;
      }
      if (combat && !step.id.startsWith('play:') && !step.id.startsWith('potion:use:')) {
        log(`战斗计划里混入非出牌动作，丢弃：${step.id}`);
        continue;
      }
      if (!this.options.allowDestructive && DESTRUCTIVE_IDS.has(step.id)) {
        log(`计划里包含破坏性动作，丢弃：${step.id}`);
        continue;
      }
      if (!selectable.some((o) => o.id === step.id)) {
        log(`计划步骤不可用，丢弃：${step.id}`);
        continue;
      }

      let id = step.id;
      // 同一 id 只执行一次；战斗里模型常把同一张牌的 uid 写两次，用同名牌替换。
      if (used.has(id)) {
        const label = selectable.find((o) => o.id === id)?.label ?? '';
        const prefix = id.startsWith('play:') ? 'play:' : 'potion:use:';
        const replacement = combat
          ? selectable.find(
              (o) => o.label === label && !used.has(o.id) && o.id.startsWith(prefix) && o.enabled !== false,
            )
          : undefined;
        if (replacement) {
          log(`计划里重复出现 ${id}，替换为同名牌 ${replacement.id}`);
          id = replacement.id;
        } else {
          log(`计划里重复出现 ${id} 且无同名替换，丢弃该步`);
          continue;
        }
      }

      used.add(id);
      const target = this.isValidTarget(snapshot, step.target) ? step.target : null;
      valid.push({ id, target });
    }
    return valid;
  }

  private isSelectable(snapshot: ObserveSnapshot, id: string): boolean {
    return [...(snapshot.options ?? []), ...(snapshot.also ?? [])].some((o) => o.id === id && o.enabled !== false);
  }

  private isValidTarget(snapshot: ObserveSnapshot, target: string | null): boolean {
    if (!target) return true;
    return (snapshot.targets ?? []).some((t) => t.id === target);
  }

  /** 计划作用域：战斗按回合，其他按房间（幕+层）；无对局时按相位。 */
  private planScope(snapshot: ObserveSnapshot): string {
    if (snapshot.phase === 'combat') {
      return `combat|${snapshot.run?.actFloor ?? ''}|${snapshot.combat?.turn ?? ''}`;
    }
    const run = snapshot.run;
    if (run) return `room|${run.actIndex ?? ''}|${run.actFloor ?? ''}`;
    return `phase|${snapshot.phase}`;
  }

  /**
   * 把腰带药水合成可选项：桥的 observe 不输出 potion:*，只有 /api/act 支持。
   * 仅战斗中合成，避免非战斗误用；桥以后若自己输出，这里不会重复添加。
   */
  private withPotionOptions(snapshot: ObserveSnapshot): ObserveSnapshot {
    if (snapshot.phase !== 'combat') return snapshot;
    const potions = snapshot.player?.potions ?? [];
    if (potions.length === 0) return snapshot;
    const existing = new Set([...(snapshot.options ?? []), ...(snapshot.also ?? [])].map((o) => o.id));
    const extra: ObserveOption[] = [];
    for (const potion of potions) {
      const useId = `potion:use:${potion.slot}`;
      if (!existing.has(useId)) {
        existing.add(useId);
        extra.push({
          id: useId,
          kind: 'potion',
          label: potion.id,
          data: { slot: potion.slot, potion: potion.id },
        });
      }
      const discardId = `potion:discard:${potion.slot}`;
      if (!existing.has(discardId)) {
        existing.add(discardId);
        extra.push({
          id: discardId,
          kind: 'potion',
          label: `丢弃 ${potion.id}`,
          data: { slot: potion.slot, potion: potion.id },
        });
      }
    }
    if (extra.length === 0) return snapshot;
    return { ...snapshot, options: [...(snapshot.options ?? []), ...extra] };
  }

  /** 药水文本：腰带与选项里的药水 id → 中文名 + 静态说明（描述可能含未解析的 {Var}）。 */
  private async collectPotionTexts(snapshot: ObserveSnapshot): Promise<PotionTextIndex> {
    const ids = new Set<string>();
    for (const potion of snapshot.player?.potions ?? []) ids.add(potion.id);
    for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
      if (typeof option.data?.potion === 'string' && option.data.potion) ids.add(option.data.potion);
      // 商店货架上的药水：data.item + category=potion，同样要说明才能判断买不买。
      if (option.id.startsWith('shop:') && option.data?.category === 'potion' && typeof option.data?.item === 'string') {
        ids.add(option.data.item);
      }
    }

    const missing = [...ids].filter((id) => !this.potionText.has(id));
    for (let i = 0; i < missing.length; i += MAX_TEXT_IDS) {
      const batch = missing.slice(i, i + MAX_TEXT_IDS);
      try {
        const keys = batch.flatMap((id) => [`${id}.title`, `${id}.description`]);
        const response = await this.bridge.text(keys, 'potions');
        if (!response.ok) {
          log(`药水文本读取失败：${short(response.error ?? 'unknown')}`);
          continue;
        }
        const byKey = new Map((response.texts ?? []).map((t) => [t.key.toLowerCase(), t.text]));
        for (const id of batch) {
          this.potionText.set(id, {
            title: cleanText(byKey.get(`${id}.title`.toLowerCase()) ?? ''),
            description: cleanText(byKey.get(`${id}.description`.toLowerCase()) ?? ''),
          });
        }
      } catch (error) {
        log(`药水文本读取异常：${short((error as Error).message)}`);
      }
    }

    const out: PotionTextIndex = {};
    for (const id of ids) {
      const text = this.potionText.get(id);
      if (text) out[id] = text;
    }
    return out;
  }

  /**
   * 事件文本：observe 只给 loc key（BIG_FISH.pages.INITIAL.options.FISH），不查表模型看不懂代价与收益。
   * 走 /api/text?table=events；查不到也缓存空串，避免同一事件页每步重查。
   */
  private async collectEventTexts(snapshot: ObserveSnapshot): Promise<EventTextIndex> {
    if (snapshot.phase !== 'event_choice') return {};
    const keys = eventTextKeys(snapshot);
    if (keys.length === 0) return {};

    const missing = keys.filter((key) => !this.eventText.has(key));
    for (let i = 0; i < missing.length; i += MAX_TEXT_IDS) {
      const batch = missing.slice(i, i + MAX_TEXT_IDS);
      try {
        const response = await this.bridge.text(batch, 'events');
        if (!response.ok) {
          if (!this.eventTextWarned) {
            log(`事件文本读取失败（后续忽略）：${short(response.error ?? 'unknown')}`);
            this.eventTextWarned = true;
          }
          continue;
        }
        const byKey = new Map((response.texts ?? []).map((t) => [t.key.toLowerCase(), t.text]));
        for (const key of batch) {
          this.eventText.set(key, cleanText(byKey.get(key.toLowerCase()) ?? ''));
        }
      } catch (error) {
        if (!this.eventTextWarned) {
          log(`事件文本读取异常（后续忽略）：${short((error as Error).message)}`);
          this.eventTextWarned = true;
        }
      }
    }

    const out: EventTextIndex = {};
    for (const key of keys) {
      const text = this.eventText.get(key);
      if (text) out[key] = text;
    }
    return out;
  }

  /**
   * 桥的 potion:use 支持整数槽位与 enemy:<uid>。优先用 targets[].data.slot，
   * 槽位缺失时直接把 enemy:<uid> 交给桥解析；不要退成 null（桥会默认第一个存活敌人，等于静默改目标）。
   */
  private potionTarget(id: string, target: string | null, snapshot: ObserveSnapshot): string | null {
    if (!id.startsWith('potion:use:') || !target || !target.startsWith('enemy:')) return target;
    const resolved = potionBridgeTarget(target, snapshot);
    if (resolved === target) {
      log(`药水目标 ${target} 没有 data.slot，直接交给桥按 enemy:<uid> 解析`);
    }
    return resolved;
  }

  private async execute(decision: Decision, snapshot: ObserveSnapshot): Promise<void> {
    if (decision.kind === 'wait') {
      const waitMs = clamp(decision.ms, 100, 3000);
      log(`决策等待 ${waitMs}ms（${decision.reason}）`);
      await sleep(waitMs);
      return;
    }

    if (decision.kind === 'call') {
      log(`调用其他接口 ${decision.api}（${decision.reason}）`);
      try {
        const piles = await this.bridge.piles();
        if (!piles.ok) {
          log(`接口 ${decision.api} 失败：${short(piles.error ?? 'unknown')}`);
          this.history.push({ action: `call ${decision.api}`, result: `失败：${short(piles.error ?? '')}` });
          return;
        }
        const summary = renderPiles(piles);
        this.lastCall = { api: decision.api, summary };
        this.history.push({ action: `call ${decision.api}`, result: summarizePiles(piles) });
        log(`接口 ${decision.api}：${summarizePiles(piles)}`);
      } catch (error) {
        log(`接口 ${decision.api} 异常：${short((error as Error).message)}`);
        this.history.push({ action: `call ${decision.api}`, result: '异常' });
      }
      return;
    }

    if (decision.kind === 'plan') return; // 计划已在 iteration 里展开
    await this.act(decision.id, decision.target, decision.reason, snapshot);
  }

  /** 执行一次语义动作，并按 status 语义决定等待策略（不重试同一个 id）。 */
  private async act(
    id: string,
    target: string | null,
    reason: string,
    snapshot: ObserveSnapshot,
  ): Promise<ActionOutcome | null> {
    const key = `${id}|${target ?? ''}`;
    if (key === this.lastActKey) this.sameActCount += 1;
    else {
      this.lastActKey = key;
      this.sameActCount = 1;
    }
    if (this.sameActCount >= 3) {
      log(`同一动作已连续执行 ${this.sameActCount} 次（${id}），先等一会儿避免空转`);
      await sleep(600);
    }

    log(`执行 ${id}${target ? ` → ${target}` : ''}（${reason}）`);
    try {
      const outcome = await this.bridge.act(id, this.potionTarget(id, target, snapshot));
      const result = `${outcome.status}${outcome.reason ? `：${short(outcome.reason, 80)}` : ''}`;
      this.history.push({ action: `act ${id}${target ? ` → ${target}` : ''}`, result });
      if (this.history.length > 12) this.history = this.history.slice(-12);

      log(`结果 ${outcome.status}${outcome.reason ? `（${short(outcome.reason, 100)}）` : ''}`);
      this.runlog.event({
        t: 'action',
        id,
        target,
        status: outcome.status,
        reason: outcome.reason ?? null,
        phase: snapshot.phase,
        floor: snapshot.run?.actFloor ?? null,
      });

      if (outcome.ok) {
        this.consecutiveFailures = 0;
        this.failureCounts.delete(id);
        this.onApplied(id, snapshot);
        this.recordEventChoice(id, snapshot, outcome);
        // 结束回合后到敌人行动之间还有一小段"仍可交互"的窗口，再问模型只会重复点结束回合。
        this.suppressEndturnAfterApplied(id);
      } else {
        this.consecutiveFailures += 1;
        this.recordEventChoice(id, snapshot, outcome);
        // 同一动作失败两次就屏蔽到本回合/本屏结束：模型再想点也点不了，必须换一条路。
        if (outcome.status === 'failed') {
          if (id.startsWith('play:')) this.playFailuresThisTurn += 1;
          const count = (this.failureCounts.get(id) ?? 0) + 1;
          this.failureCounts.set(id, count);
          if (count >= 2) {
            this.blocked.add(id);
            log(`动作 ${id} 已失败 ${count} 次，本轮内屏蔽`);
            this.runlog.event({
              t: 'anomaly',
              text: `动作 ${id} 已失败 ${count} 次，本轮屏蔽`,
              phase: snapshot.phase,
              floor: snapshot.run?.actFloor ?? null,
              id,
            });
          }
        }
      }

      if (outcome.status === 'not_ready') {
        await sleep(clamp(outcome.retryAfterMs ?? 400, 100, 3000));
      } else if (outcome.status === 'applied_but_unverified') {
        // 点击已被游戏接受但界面没变化（等队友投票、动画、无效坐标）：
        // 同一动作第二次出现就静默一段，期间只读状态不调模型，避免模型反复输出同一条决策。
        const count = (this.unverifiedCounts.get(id) ?? 0) + 1;
        this.unverifiedCounts.set(id, count);
        if (count >= 2) {
          this.blocked.add(id);
          this.silentUntil = Date.now() + 8000;
          log(`动作 ${id} 连续 ${count} 次点击后状态未变化，静默 8s 再读（可能在等队友或界面未响应）`);
        }
        await sleep(300);
      }

      // 窗口切不到前台时，后面每次点击都会失败：先歇一下再重读。
      if (outcome.reason?.includes('切到前台')) {
        log('游戏窗口无法前台化，等待 2s 后重试');
        await sleep(2000);
      }

      if (this.consecutiveFailures >= 5) {
        log('连续 5 次动作未成功，暂停 3s 后重读状态');
        this.consecutiveFailures = 0;
        await sleep(3000);
      }

      return outcome;
    } catch (error) {
      log(`动作异常：${short((error as Error).message)}`);
      this.history.push({ action: `act ${id}`, result: '异常' });
      await sleep(800);
      return null;
    }
  }

  /** 结束回合成功后的抑制：本回合内屏蔽 endturn，并静默一小段，等敌人行动开始。 */
  private suppressEndturnAfterApplied(id: string): void {
    if (id !== 'endturn') return;
    this.blocked.add('endturn');
    this.silentUntil = Math.max(this.silentUntil, Date.now() + 1500);
  }

  /** 成功动作写入单局记忆（只记关键决定，不记每张牌）。 */
  private onApplied(id: string, snapshot: ObserveSnapshot): void {
    const option = [...(snapshot.options ?? []), ...(snapshot.also ?? [])].find((o) => o.id === id);
    const label = option?.label ?? '';
    const floor = snapshot.run?.actFloor;
    const prefix = typeof floor === 'number' ? `层${floor} ` : '';
    let note = '';

    if (id.startsWith('card:')) note = `选卡奖励：${label}`;
    else if (id.startsWith('card_select:') && /^\d+$/.test(id.slice('card_select:'.length))) {
      note = `选牌：${label}`;
    } else if (id.startsWith('shop:') && /^shop:\d+$/.test(id)) {
      const cost = option?.data?.cost;
      note = `购买：${label}${typeof cost === 'number' ? `（${cost}金）` : ''}`;
    } else if (id.startsWith('rest:')) note = `休息：${label}`;
    else if (id.startsWith('relic:')) note = `遗物：${label}`;
    else if (id.startsWith('treasure:relic:')) note = `宝箱遗物：${label}`;
    else if (id.startsWith('map:')) note = `路线：${id.slice('map:'.length)} ${option?.label ?? ''}`.trim();
    else if (id.startsWith('event:')) {
      const titleKey = typeof option?.data?.titleKey === 'string' ? option.data.titleKey.trim() : '';
      // 事件选项本身只有 loc key；如果本轮已查到本地化标题，就用可读标题做触发来源。
      const localized = titleKey ? (this.eventText.get(titleKey) ?? '') : '';
      note = `事件：${localized || titleKey || option?.data?.textKey || label}`;
    } else if (id.startsWith('potion:use:')) note = `使用药水：${label}`;

    // 战斗内打出卡牌也可能触发选卡屏（升级/变化/加入手牌），必须更新触发来源；
    // 但不写入本局关键决定记忆（避免每张牌都占一行）。
    if (id.startsWith('play:')) {
      this.lastActionNote = playTriggerNote(id, label);
    }

    if (note) {
      this.memory.push(prefix + note);
      // 选卡屏内部的选择不覆盖触发来源，连续选牌时仍能看到最初是什么效果触发的。
      if (!id.startsWith('card_select:')) this.lastActionNote = note;
      this.runlog.event({
        t: 'key_decision',
        floor: typeof floor === 'number' ? floor : null,
        kind: decisionKind(id),
        label: note,
        phase: snapshot.phase,
      });
    }
    if (this.memory.length > 40) this.memory = this.memory.slice(-40);
  }

  /** 记录事件房间的选项选择；结果在下一轮快照读到后由 flushEventResult 补写。 */
  private recordEventChoice(id: string, snapshot: ObserveSnapshot, outcome: ActionOutcome): void {
    if (!id.startsWith('event:')) return;
    const option = [...(snapshot.options ?? []), ...(snapshot.also ?? [])].find((o) => o.id === id);
    const raw = option?.data?.titleKey ?? option?.data?.textKey ?? option?.label ?? id;
    const index = this.eventChoiceSeq++;
    this.runlog.event({
      t: 'event_choice',
      index,
      floor: snapshot.run?.actFloor ?? null,
      optionId: id,
      option: String(raw),
      status: outcome.status,
      phase: snapshot.phase,
    });
    if (!outcome.ok) return;
    this.pendingEventResults.push({
      index,
      hp: snapshot.player?.hp ?? null,
      gold: snapshot.player?.gold ?? null,
      deckSize: snapshot.player?.deck?.length ?? 0,
      relics: snapshot.player?.relics?.length ?? 0,
      potions: snapshot.player?.potions?.length ?? 0,
    });
    // 队列只保留最近几条，防止一直没机会结算时无限增长。
    if (this.pendingEventResults.length > 6) this.pendingEventResults.shift();
  }

  /** 用"选择之后"的快照补写事件结果；每轮只结算一条，避免连续多屏时结果错配。 */
  private flushEventResult(snapshot: ObserveSnapshot): void {
    const pending = this.pendingEventResults.shift();
    if (!pending) return;
    const parts: string[] = [];
    const hp = snapshot.player?.hp;
    if (typeof hp === 'number' && pending.hp !== null && hp !== pending.hp) parts.push(`HP ${pending.hp}→${hp}`);
    const gold = snapshot.player?.gold;
    if (typeof gold === 'number' && pending.gold !== null && gold !== pending.gold) {
      parts.push(`金币 ${pending.gold}→${gold}`);
    }
    const deckSize = snapshot.player?.deck?.length ?? 0;
    if (deckSize !== pending.deckSize) parts.push(`牌组 ${pending.deckSize}→${deckSize}`);
    const relics = snapshot.player?.relics?.length ?? 0;
    if (relics !== pending.relics) parts.push(`遗物 ${pending.relics}→${relics}`);
    const potions = snapshot.player?.potions?.length ?? 0;
    if (potions !== pending.potions) parts.push(`药水 ${pending.potions}→${potions}`);
    const after = String(snapshot.phase ?? 'unknown');
    const result = parts.length > 0 ? `${parts.join('，')}，之后进入 ${after}` : `数值无变化，之后进入 ${after}`;
    this.runlog.event({ t: 'event_result', index: pending.index, result, phase: after });
  }

  /** 战斗结束时记录剩余 HP，供后续路线/休息决策参考。 */
  private trackCombatHp(snapshot: ObserveSnapshot): void {
    const step = stepCombatHp(this.lastCombatHp, snapshot);
    this.lastCombatHp = step.lastCombatHp;
    if (!step.ended) return;
    this.memory.push(`战斗结束：HP ${step.ended.before} → ${step.ended.after}`);
    this.runlog.event({
      t: 'combat_end',
      floor: snapshot.run?.actFloor ?? null,
      hpBefore: step.ended.before,
      hpAfter: step.ended.after,
    });
  }

  /** 遗物文本：只请求缓存里没有的 id；描述里的 {Var} 是桥没解析的数值。 */
  private async collectRelicTexts(
    snapshot: ObserveSnapshot,
  ): Promise<Record<string, { title: string; description: string }>> {
    const ids = new Set((snapshot.player?.relics ?? []).map((r) => r.id));
    // 遗物三选一/宝箱/奖励/事件给出的遗物也要文本：否则模型只看到 SOZU、ANCHOR 这类 id，无法判断取舍。
    for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
      const relicId = pickRelicId(option);
      if (relicId) ids.add(relicId);
    }
    const missing = [...ids].filter((id) => !this.relicText.has(id));
    if (missing.length > 0) {
      try {
        const keys = missing.flatMap((id) => [`${id}.title`, `${id}.description`]);
        const response = await this.bridge.text(keys, 'relics');
        if (response.ok && response.texts) {
          // loc key 是"ID 大写 + 后缀小写"的混合形态，按小写匹配，避免大小写差异导致查不到。
          const byKey = new Map(response.texts.map((t) => [t.key.toLowerCase(), t.text]));
          for (const id of missing) {
            this.relicText.set(id, {
              title: cleanText(byKey.get(`${id}.title`.toLowerCase()) ?? ''),
              description: cleanText(byKey.get(`${id}.description`.toLowerCase()) ?? ''),
            });
          }
        }
      } catch (error) {
        log(`遗物文本读取异常：${short((error as Error).message)}`);
      }
    }

    const out: Record<string, { title: string; description: string }> = {};
    for (const id of ids) {
      const text = this.relicText.get(id);
      if (text) out[id] = text;
    }
    return out;
  }

  /** 状态（buff）文本：玩家、队友与存活敌人的 powers 按 id 去重后取中文名 + 静态效果说明。 */
  private async collectPowerTexts(snapshot: ObserveSnapshot): Promise<PowerTextIndex> {
    const ids = new Set<string>();
    const add = (value: unknown): void => {
      if (typeof value !== 'string' || !value) return;
      ids.add(value);
    };

    for (const power of snapshot.combat?.powers ?? []) add(power.id);
    for (const ally of snapshot.allies ?? []) {
      for (const power of ally.powers ?? []) add(power.id);
    }
    for (const target of snapshot.targets ?? []) {
      const raw = target.data?.powers;
      if (!Array.isArray(raw)) continue;
      for (const power of raw as { id?: unknown }[]) add(power?.id);
    }

    // 描述是静态说明，与层数无关：按 id 缓存，查不到也记空（负缓存）避免每步重查。
    const missing = [...ids].filter((id) => !this.powerText.has(id));
    for (let i = 0; i < missing.length; i += MAX_TEXT_IDS) {
      const batch = missing.slice(i, i + MAX_TEXT_IDS);
      try {
        const keys = batch.flatMap((id) => [`${id}.title`, `${id}.description`]);
        const response = await this.bridge.text(keys, 'powers');
        if (!response.ok) {
          log(`状态文本读取失败：${short(response.error ?? 'unknown')}`);
          continue;
        }
        const byKey = new Map((response.texts ?? []).map((t) => [t.key.toLowerCase(), t.text]));
        for (const id of batch) {
          this.powerText.set(id, {
            title: cleanText(byKey.get(`${id}.title`.toLowerCase()) ?? ''),
            description: cleanText(byKey.get(`${id}.description`.toLowerCase()) ?? ''),
          });
        }
      } catch (error) {
        log(`状态文本读取异常：${short((error as Error).message)}`);
      }
    }

    const out: PowerTextIndex = {};
    for (const id of ids) {
      const text = this.powerText.get(id);
      if (text) out[id] = text;
    }
    return out;
  }

  /** 收集本步要展示的卡牌文本：战斗用 uid（实例当前值），其它屏用 id（模板）。 */
  private async collectTexts(snapshot: ObserveSnapshot): Promise<CardTextIndex> {
    const byUid: Record<string, CardTextInfo> = {};
    const byId: Record<string, CardTextInfo> = {};

    try {
      if (snapshot.phase === 'combat') {
        const uids = (snapshot.options ?? [])
          .filter((o: ObserveOption) => o.id.startsWith('play:'))
          .map((o: ObserveOption) => o.id.slice('play:'.length));
        await this.fetchUidTexts(uids, byUid);
      } else if (snapshot.phase === 'hand_select') {
        // 手牌选择模式：选项 data.uid 就是手牌实例，能拿到含加成的当前值。
        const uids = (snapshot.options ?? [])
          .filter((o: ObserveOption) => o.id.startsWith('select:') && typeof o.data?.uid === 'number')
          .map((o: ObserveOption) => String(o.data!.uid));
        await this.fetchUidTexts(uids, byUid);
      } else {
        // 卡牌奖励等屏的选项带实例 uid：优先拿含当前数值的完整文本，而不是模板里的 {Damage}。
        const uids = [...(snapshot.options ?? []), ...(snapshot.also ?? [])]
          .filter((o: ObserveOption) => {
            const uid = o.data?.uid;
            return typeof uid === 'number' && uid > 0;
          })
          .map((o: ObserveOption) => String(o.data?.uid));
        await this.fetchUidTexts(uids, byUid);
        await this.fillIdTexts(snapshot);
      }
    } catch (error) {
      log(`卡牌文本请求异常：${short((error as Error).message)}`);
    }

    for (const [key, value] of this.textById) byId[key] = value;
    return { byUid, byId };
  }

  /** 按实例地址批量取卡牌文本（当前生效值）。 */
  private async fetchUidTexts(uids: string[], byUid: Record<string, CardTextInfo>): Promise<void> {
    if (uids.length === 0) return;
    const response = await this.bridge.cardText({ uids });
    if (!response.ok) {
      log(`卡牌文本读取失败：${short(response.error ?? 'unknown')}`);
      return;
    }
    for (let i = 0; i < uids.length; i += 1) {
      const text = response.texts?.[i];
      if (text && text.found) byUid[uids[i]] = text;
    }
  }

  /** 非战斗屏：把选项里的卡牌 id 与牌组 id 拉成文本模板并缓存。 */
  private async fillIdTexts(snapshot: ObserveSnapshot): Promise<void> {
    const wanted = new Map<string, boolean>();
    const add = (id: string | null, upgraded: boolean): void => {
      if (!id) return;
      if (!wanted.has(id) || upgraded) wanted.set(id, upgraded);
    };

    for (const option of [...(snapshot.options ?? []), ...(snapshot.also ?? [])]) {
      // 药水选项不是卡牌：文本走 potions 表，不在这里查 cards。
      if (option.id.startsWith('potion:')) continue;
      // 批量/组队选项带 cards 列表（卡牌奖励、卡牌组选择、事件给牌）：先收下，再决定是否跳过。
      const cards = option.data?.cards;
      if (Array.isArray(cards)) {
        for (const card of cards) if (typeof card === 'string' && /^[A-Z][A-Z0-9_]*$/.test(card)) add(card, false);
      }
      // 遗物选项（relic:/treasure:relic:/奖励/事件）不是卡牌，查 cards 表只会白跑并把 id 当牌名。
      if (pickRelicId(option)) continue;
      // 只有卡牌类选项才查 cards 模板；rest:SMITH、event:PROCEED 这类大写 label 不是牌。
      if (!isCardOption(option)) continue;
      add(pickCardId(option), option.label?.endsWith('+') === true);
    }
    for (const card of snapshot.player?.deck ?? []) add(card.id, card.upgraded === true);

    const plain: string[] = [];
    const upgraded: string[] = [];
    for (const [id, up] of wanted) {
      const key = id + (up ? '+' : '');
      if (this.textById.has(key)) continue;
      (up ? upgraded : plain).push(id);
    }

    await this.fetchIdTexts(plain, false);
    await this.fetchIdTexts(upgraded, true);
  }

  private async fetchIdTexts(ids: string[], upgraded: boolean): Promise<void> {
    for (let i = 0; i < ids.length; i += MAX_TEXT_IDS) {
      const batch = ids.slice(i, i + MAX_TEXT_IDS);
      const response = await this.bridge.cardText({ ids: batch, upgraded });
      if (!response.ok) {
        log(`卡牌文本（id 模式）读取失败：${short(response.error ?? 'unknown')}`);
        return;
      }
      for (let j = 0; j < batch.length; j += 1) {
        const text = response.texts?.[j];
        if (text && text.found) this.textById.set(batch[j] + (upgraded ? '+' : ''), text);
      }
    }
  }
}

/** 去掉本地化文本里的 BBCode 标签与多余空白。 */
function cleanText(text: string): string {
  return text
    .replace(/\[\/?[a-zA-Z][^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function summarizePiles(piles: PilesPayload): string {
  return `抽${piles.draw?.length ?? 0} 弃${piles.discard?.length ?? 0} 消耗${piles.exhaust?.length ?? 0}`;
}

function renderPiles(piles: PilesPayload): string {
  const fmt = (cards: PilesPayload['draw']): string =>
    (cards ?? []).map((c) => `${c.id}${c.upgraded ? '+' : ''}`).join('、') || '空';
  return [
    `抽牌堆（第 1 项是下一张抽到的牌）: ${fmt(piles.draw)}`,
    `弃牌堆: ${fmt(piles.discard)}`,
    `消耗堆: ${fmt(piles.exhaust)}`,
  ].join('\n');
}

/** 决策压成一行，写入本局事件流（复盘输入）。 */
function describeDecision(decision: Decision): string {
  if (decision.kind === 'act') return `${decision.id}${decision.target ? ` → ${decision.target}` : ''}`;
  if (decision.kind === 'plan') {
    const plays = decision.plays.map((p) => `${p.id}${p.target ? ` → ${p.target}` : ''}`).join('，');
    return `${plays}${decision.endturn ? '，endturn' : ''}`;
  }
  if (decision.kind === 'call') return `call ${decision.api}`;
  return `wait ${decision.ms}`;
}

/** 关键决定的类别标签（与 onApplied 的 note 分类一致）。 */
function decisionKind(id: string): string {
  if (id.startsWith('card:')) return 'card_pick';
  if (id.startsWith('card_select:')) return 'card_select';
  if (id.startsWith('shop:')) return 'shop_buy';
  if (id.startsWith('rest:')) return 'rest';
  if (id.startsWith('relic:')) return 'relic_pick';
  if (id.startsWith('treasure:')) return 'treasure';
  if (id.startsWith('map:')) return 'route';
  if (id.startsWith('event:')) return 'event';
  if (id.startsWith('potion:')) return 'potion';
  return 'other';
}

/**
 * 抽牌堆前瞻缓存 key：战斗作用域（幕+层+回合）+ 三堆计数。
 * 换战斗后回合号会重新从 1 开始，只按 turn 会复用上一场战斗的顶牌；
 * 同回合内抽牌/弃牌后计数变化也必须刷新。
 */
export function drawPreviewCacheKey(snapshot: ObserveSnapshot): string {
  const piles = snapshot.combat?.piles ?? {};
  return [
    'combat',
    snapshot.run?.actIndex ?? '',
    snapshot.run?.actFloor ?? '',
    snapshot.combat?.turn ?? '',
    piles.draw ?? '',
    piles.discard ?? '',
    piles.exhaust ?? '',
  ].join('|');
}

/**
 * 战斗 HP 跟踪的纯状态转移：
 * 战斗中持续记录最新 HP；离开战斗时清空记录，只有 HP 真的变化才产出"战斗结束"事件。
 * 这样战斗后休息回血不会被误记成战斗中掉血/回血。
 */
export function stepCombatHp(
  lastCombatHp: number | null,
  snapshot: ObserveSnapshot,
): { lastCombatHp: number | null; ended: { before: number; after: number } | null } {
  const hp = snapshot.player?.hp;
  // hand_select 也带 combat 块，是战斗中的暂停屏；不能把它当成"战斗结束"。
  const inCombat = snapshot.phase === 'combat' || snapshot.combat != null;
  if (inCombat) {
    return { lastCombatHp: typeof hp === 'number' ? hp : lastCombatHp, ended: null };
  }
  if (lastCombatHp === null) return { lastCombatHp: null, ended: null };
  const after = typeof hp === 'number' ? hp : null;
  const ended = after !== null && after !== lastCombatHp ? { before: lastCombatHp, after } : null;
  return { lastCombatHp: null, ended };
}

/** 药水目标：有 data.slot 用槽位，没有就保留 enemy:<uid> 交给桥解析（null 会退成第一个存活敌人）。 */
export function potionBridgeTarget(target: string, snapshot: ObserveSnapshot): string {
  const slot = (snapshot.targets ?? []).find((t) => t.id === target)?.data?.slot;
  return typeof slot === 'number' ? String(slot) : target;
}

/** 出牌动作的人话描述，用作进入选卡屏时的触发来源。 */
export function playTriggerNote(id: string, label: string): string {
  return `打出：${label || id.slice('play:'.length)}`;
}
