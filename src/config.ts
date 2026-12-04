/** 运行配置（全部来自环境变量或 .env，不硬编码密钥）。 */
export interface Config {
  apiKey: string;
  baseUrl: string;
  model: string;
  bridgeUrl: string;
  temperature: number;
  maxSteps: number;
  /** 单次决策允许的最大输出 token（含 reasoning 模型的思维链）。 */
  maxTokens: number;
  /** 思考开关：disabled / enabled / default（default 不发送该参数）。 */
  thinking: string;
  /** 思考强度（reasoning_effort）：如 low / medium / high；空 = 不发送，按网关默认。 */
  reasoningEffort: string;
  /** 是否允许会丢弃当前存档的破坏性动作（默认禁止）。 */
  allowDestructive: boolean;
}

function readEnv(name: string): string | undefined {
  const value = process.env[name];
  return value && value.trim() ? value.trim() : undefined;
}

function readNumber(name: string, fallback: number): number {
  const raw = readEnv(name);
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export function loadConfig(): Config {
  // .env 可选：不存在时直接使用进程环境变量（不覆盖已有变量）
  try {
    process.loadEnvFile('.env');
  } catch {
    // 没有 .env 属于正常情况
  }

  return {
    apiKey: readEnv('DEEPSEEK_API_KEY') ?? '',
    baseUrl: (readEnv('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com').replace(/\/+$/, ''),
    model: readEnv('DEEPSEEK_MODEL') ?? 'deepseek-chat',
    bridgeUrl: (readEnv('GAMEBRIDGE_URL') ?? 'http://127.0.0.1:5587').replace(/\/+$/, ''),
    temperature: readNumber('AGENT_TEMPERATURE', 0.3),
    maxSteps: readNumber('AGENT_MAX_STEPS', 500),
    maxTokens: readNumber('AGENT_MAX_TOKENS', 4000),
    thinking: (readEnv('AGENT_THINKING') ?? 'disabled').toLowerCase(),
    reasoningEffort: (readEnv('AGENT_REASONING_EFFORT') ?? '').toLowerCase(),
    allowDestructive: (readEnv('AGENT_ALLOW_DESTRUCTIVE') ?? 'false').toLowerCase() === 'true',
  };
}

/** 日志里只显示密钥尾部，避免泄漏。 */
export function maskKey(key: string): string {
  if (!key) return '(未配置)';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}
