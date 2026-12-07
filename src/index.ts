import { Agent } from './agent.ts';
import { BridgeClient } from './bridge.ts';
import { loadConfig, maskKey } from './config.ts';
import { isPaused } from './control.ts';
import { buildMessages } from './context.ts';
import { readGoal } from './goal.ts';
import { LLM } from './llm.ts';
import { computeStats, consolidateLessons, reflectOnRun } from './reflect.ts';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { RunSummary } from './runlog.ts';
import { log, short } from './util.ts';

interface CliOptions {
  once: boolean;
  dryRun: boolean;
  ping: boolean;
  help: boolean;
  maxSteps: number | null;
  /** --reflect <runId>：对指定对局重跑复盘。 */
  reflectRun: string | null;
  /** --knowledge-consolidate [character]：手动合并经验。 */
  consolidate: string | null;
  consolidateSet: boolean;
  /** --knowledge-stats：按角色与模式汇总胜率。 */
  stats: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    once: false,
    dryRun: false,
    ping: false,
    help: false,
    maxSteps: null,
    reflectRun: null,
    consolidate: null,
    consolidateSet: false,
    stats: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--once') options.once = true;
    else if (arg === '--dry-run' || arg === '--dry') options.dryRun = true;
    else if (arg === '--ping') options.ping = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--max-steps=')) {
      const value = Number(arg.slice('--max-steps='.length));
      if (Number.isFinite(value) && value > 0) options.maxSteps = Math.floor(value);
    } else if (arg === '--reflect' || arg.startsWith('--reflect=')) {
      options.reflectRun = arg.includes('=') ? arg.slice('--reflect='.length) : (argv[++i] ?? '');
    } else if (arg === '--knowledge-consolidate' || arg.startsWith('--knowledge-consolidate=')) {
      options.consolidateSet = true;
      if (arg.includes('=')) options.consolidate = arg.slice('--knowledge-consolidate='.length);
      else if (argv[i + 1] && !argv[i + 1].startsWith('--')) options.consolidate = argv[++i];
    } else if (arg === '--knowledge-stats') options.stats = true;
    else {
      console.warn(`忽略未知参数: ${arg}`);
    }
  }
  return options;
}

function printHelp(): void {
  console.log(`用法: node src/index.ts [选项]

选项:
  --once              只做一次决策后退出
  --dry-run, --dry    只读一次状态并打印将发给模型的完整上下文（不调用模型）
  --ping              自检 DeepSeek 连通性（验证 key / baseUrl / model）
  --max-steps=N       最多做 N 次决策后退出（默认读 AGENT_MAX_STEPS，500）
  --help, -h          显示本帮助

环境变量（可写在同目录 .env）:
  DEEPSEEK_API_KEY    DeepSeek 密钥（必填，--dry-run 除外）
  DEEPSEEK_BASE_URL   默认 https://api.deepseek.com
  DEEPSEEK_MODEL      默认 deepseek-chat
  GAMEBRIDGE_URL      默认 http://127.0.0.1:5587
  AGENT_TEMPERATURE   默认 0.3
  AGENT_MAX_STEPS     默认 500
  AGENT_MAX_TOKENS    单次决策最大输出 token（默认 4000，含思维链；被截断时自动加倍重试一次）
  AGENT_THINKING      思考开关 disabled（默认，快）/ enabled / default（不发送参数）
  AGENT_REASONING_EFFORT  思考强度（如 low/medium/high；留空不发送，按网关支持填）
  AGENT_ALLOW_DESTRUCTIVE  默认 false；为 true 时允许 menu:abandon / quit:main_menu
  AGENT_KNOWLEDGE     跨局知识演化 off（默认）/ read（只注入）/ write（只复盘）/ full
  AGENT_KNOWLEDGE_DIR 知识库目录，默认仓库内 knowledge/
  AGENT_KNOWLEDGE_MAX_CHARS / TOP_N / MIN_CONFIDENCE / AUTO_APPROVE / MAX_ACTIVE / KEEP_RUNS
  AGENT_KNOWLEDGE_REFLECT_MAX_TOKENS  复盘调用输出上限，默认 2000

知识相关命令:
  --reflect <runId>              对指定对局重跑复盘（需要模型 key）
  --knowledge-consolidate [角色] 手动合并经验（需要模型 key）
  --knowledge-stats              按角色与模式汇总胜率、平均层数

前置条件:
  1. 游戏《杀戮尖塔 2》已在前台运行
  2. 另开一个终端启动桥: GameBridge serve（默认监听 5587）
  3. 本机 Node.js >= 23（直接运行 TypeScript，无需编译）
  4. 可选: 在 goal.md 写全局提示词控制主目标（控制台也可编辑，运行中修改立即生效）`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const config = loadConfig();

  if (args.stats) {
    const rows = computeStats(config.knowledge.dir);
    if (rows.length === 0) {
      console.log('还没有对局记录（knowledge/runs 为空）');
      return;
    }
    for (const row of rows) {
      const modes = Object.entries(row.byMode)
        .map(([mode, v]) => `${mode}:${v.win}/${v.total}`)
        .join(' ');
      console.log(
        `${row.character}: ${row.total} 局 ${row.win} 胜 / ${row.lose} 负 / ${row.abort} 中止，` +
          `平均第 ${row.avgFloor} 层 | 模式胜率 ${modes || '无'}`,
      );
    }
    return;
  }

  log(`GameBridge: ${config.bridgeUrl}`);
  log(`DeepSeek: ${config.baseUrl} | 模型 ${config.model} | 密钥 ${maskKey(config.apiKey)}`);

  const llm = new LLM(config, args.ping ? undefined : {
    reset: () => process.stdout.write('@@T_RESET@@\n'),
    chunk: (text) => process.stdout.write(`@@T@@${JSON.stringify(text)}\n`),
    end: () => process.stdout.write('@@T_END@@\n'),
  });

  if (args.ping) {
    const reply = await llm.ping();
    log(`连通性正常：${reply.replace(/\s+/g, ' ').slice(0, 120)}`);
    return;
  }

  if (args.reflectRun) {
    if (!config.apiKey) {
      console.error('缺少 DEEPSEEK_API_KEY：复盘需要模型。');
      process.exitCode = 2;
      return;
    }
    const file = join(config.knowledge.dir, 'runs', `${args.reflectRun}.json`);
    if (!existsSync(file)) {
      console.error(`找不到对局记录：${file}`);
      process.exitCode = 2;
      return;
    }
    const summary = JSON.parse(readFileSync(file, 'utf8')) as RunSummary;
    await reflectOnRun(llm, summary, config.knowledge);
    return;
  }

  if (args.consolidateSet) {
    if (!config.apiKey) {
      console.error('缺少 DEEPSEEK_API_KEY：合并经验需要模型。');
      process.exitCode = 2;
      return;
    }
    const result = await consolidateLessons(llm, config.knowledge, args.consolidate ?? undefined);
    console.log(`合并完成：新增 ${result.created} 条，归档 ${result.archived} 条`);
    return;
  }

  const bridge = new BridgeClient(config.bridgeUrl);

  if (args.dryRun) {
    const snapshot = await bridge.observe();
    if (!snapshot.ok) {
      log(`状态不可用：${snapshot.error ?? 'unknown'}`);
      return;
    }
    const messages = buildMessages(snapshot, { history: [], lastCall: null, goal: readGoal() });
    console.log('\n===== system =====');
    console.log(messages[0].content);
    console.log('\n===== user =====');
    console.log(messages[1].content);
    return;
  }

  if (!config.apiKey) {
    console.error('缺少 DEEPSEEK_API_KEY：请复制 .env.example 为 .env 并填写密钥。');
    process.exitCode = 2;
    return;
  }

  const maxSteps = args.once ? 1 : (args.maxSteps ?? config.maxSteps);
  const goal = readGoal();
  if (goal) log(`已加载用户目标（${goal.length} 字）：${short(goal, 100)}`);
  const agent = new Agent(bridge, llm, {
    maxSteps,
    allowDestructive: config.allowDestructive,
    goal: readGoal,
    paused: isPaused,
    knowledge: config.knowledge,
  });

  process.on('SIGINT', () => {
    log('收到 Ctrl+C，正在收尾（当前动作执行完后退出）');
    agent.stop();
  });

  log(`开始运行：最多 ${maxSteps} 步，Ctrl+C 退出`);
  await agent.run();
  log(`结束：共做出 ${agent.stepCount} 次决策`);
}

main().catch((error) => {
  console.error('启动失败:', (error as Error).message);
  process.exitCode = 1;
});
