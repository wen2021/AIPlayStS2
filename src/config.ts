import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** 项目根目录：知识库相对路径以它为基准，不受启动时 cwd 影响。 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 跨局知识演化配置（默认 off；read 只注入，write 只复盘，full 两者都开）。 */
export interface KnowledgeSettings {
  enabled: string;
  dir: string;
  maxChars: number;
  topN: number;
  minConfidence: number;
  autoApprove: boolean;
  maxActive: number;
  keepRuns: number;
  reflectMaxTokens: number;
}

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
  knowledge: KnowledgeSettings;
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
    knowledge: {
      enabled: (readEnv('AGENT_KNOWLEDGE') ?? 'off').toLowerCase(),
      dir: (() => {
        const value = readEnv('AGENT_KNOWLEDGE_DIR') ?? 'knowledge';
        return isAbsolute(value) ? value : join(ROOT, value);
      })(),
      maxChars: readNumber('AGENT_KNOWLEDGE_MAX_CHARS', 1200),
      topN: readNumber('AGENT_KNOWLEDGE_TOP_N', 8),
      minConfidence: readNumber('AGENT_KNOWLEDGE_MIN_CONFIDENCE', 0.6),
      autoApprove: (readEnv('AGENT_KNOWLEDGE_AUTO_APPROVE') ?? 'false').toLowerCase() === 'true',
      maxActive: readNumber('AGENT_KNOWLEDGE_MAX_ACTIVE', 40),
      keepRuns: readNumber('AGENT_KNOWLEDGE_KEEP_RUNS', 20),
      reflectMaxTokens: readNumber('AGENT_KNOWLEDGE_REFLECT_MAX_TOKENS', 2000),
    },
  };
}

/** 日志里只显示密钥尾部，避免泄漏。 */
export function maskKey(key: string): string {
  if (!key) return '(未配置)';
  if (key.length <= 8) return '****';
  return `${key.slice(0, 3)}****${key.slice(-4)}`;
}
