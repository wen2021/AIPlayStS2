import { Agent } from './agent.ts';
import { BridgeClient } from './bridge.ts';
import { loadConfig, maskKey } from './config.ts';
import { isPaused } from './control.ts';
import { buildMessages } from './context.ts';
import { readGoal } from './goal.ts';
import { LLM } from './llm.ts';
import { log, short } from './util.ts';

interface CliOptions {
  once: boolean;
  dryRun: boolean;
  ping: boolean;
  help: boolean;
  maxSteps: number | null;
}

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = { once: false, dryRun: false, ping: false, help: false, maxSteps: null };
  for (const arg of argv) {
    if (arg === '--once') options.once = true;
    else if (arg === '--dry-run' || arg === '--dry') options.dryRun = true;
    else if (arg === '--ping') options.ping = true;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg.startsWith('--max-steps=')) {
      const value = Number(arg.slice('--max-steps='.length));
      if (Number.isFinite(value) && value > 0) options.maxSteps = Math.floor(value);
    } else {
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
