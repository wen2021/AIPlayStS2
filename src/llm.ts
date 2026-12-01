import type { Config } from './config.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatOptions {
  /** 是否要求模型返回 JSON 对象（决策用 true，ping 用 false）。 */
  json?: boolean;
  maxTokens?: number;
}

/** DeepSeek Chat Completions 客户端（OpenAI 兼容协议）。 */
export class LLM {
  private readonly config: Config;

  constructor(config: Config) {
    this.config = config;
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    if (!this.config.apiKey) {
      throw new Error('缺少 DEEPSEEK_API_KEY：请在 .env 或环境变量里配置');
    }

    let maxTokens = options.maxTokens ?? this.config.maxTokens;
    // 思考型模型可能把全部额度用在 reasoning_content 上：content 为空且被截断时加倍重试一次。
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const result = await this.request(messages, options, maxTokens);
      if (result.content) return result.content;
      if (!result.truncated || attempt === 1) {
        throw new Error(
          `模型返回缺少 content（思考型模型可能把额度用在 reasoning_content 上，可调大 AGENT_MAX_TOKENS）: ${result.raw.slice(0, 200)}`,
        );
      }
      maxTokens = Math.min(maxTokens * 2, 8000);
    }
    throw new Error('模型调用失败');
  }

  private async request(
    messages: ChatMessage[],
    options: ChatOptions,
    maxTokens: number,
  ): Promise<{ content: string; truncated: boolean; raw: string }> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      temperature: this.config.temperature,
      max_tokens: maxTokens,
      stream: false,
    };
    if (options.json) body.response_format = { type: 'json_object' };
    // 思考型模型默认关闭思考：实测 25s → 1.6s；需要推理质量时设 AGENT_THINKING=enabled。
    if (this.config.thinking === 'disabled' || this.config.thinking === 'enabled') {
      body.thinking = { type: this.config.thinking };
    }

    const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`DeepSeek HTTP ${response.status}: ${text.slice(0, 300)}`);
    }

    const data = JSON.parse(text) as {
      choices?: { finish_reason?: string; message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content ?? '';
    return { content, truncated: data.choices?.[0]?.finish_reason === 'length', raw: text };
  }

  /** 连通性自检：只发一句话，验证 key / baseUrl / model 是否可用。 */
  async ping(): Promise<string> {
    return this.chat(
      [
        { role: 'system', content: '你是一个连通性测试助手，只回一句话。' },
        { role: 'user', content: '回复“pong”并带上你看到的模型名。' },
      ],
      { json: false, maxTokens: 300 },
    );
  }
}
