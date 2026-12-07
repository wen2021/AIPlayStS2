import type { Config } from './config.ts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** 思考内容的输出端：控制台底部的「本次思考」面板按流式更新。 */
export interface ThinkingSink {
  reset(): void;
  chunk(text: string): void;
  end(): void;
}

interface ChatOptions {
  /** 是否要求模型返回 JSON 对象（决策用 true，ping 用 false）。 */
  json?: boolean;
  maxTokens?: number;
  /** 截断后逐级加倍的硬上限，默认 8000；复盘等长思考任务可放宽。 */
  maxTokenCap?: number;
}

interface ChatResult {
  content: string;
  reasoning: string;
  truncated: boolean;
  /** 失败信息用：流式下没有完整原文，只留摘要。 */
  raw: string;
}

/** DeepSeek Chat Completions 客户端（OpenAI 兼容协议，流式读取）。 */
export class LLM {
  private readonly config: Config;
  private readonly sink?: ThinkingSink;

  constructor(config: Config, sink?: ThinkingSink) {
    this.config = config;
    this.sink = sink;
  }

  async chat(messages: ChatMessage[], options: ChatOptions = {}): Promise<string> {
    if (!this.config.apiKey) {
      throw new Error('缺少 DEEPSEEK_API_KEY：请在 .env 或环境变量里配置');
    }

    let maxTokens = options.maxTokens ?? this.config.maxTokens;
    const cap = options.maxTokenCap ?? 8000;
    // 思考型模型可能把全部额度用在 reasoning_content 上：content 为空且被截断时逐级加倍重试。
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const result = await this.request(messages, options, maxTokens);
      if (result.content) return result.content;
      const next = Math.min(maxTokens * 2, cap);
      if (!result.truncated || next === maxTokens || attempt === 2) {
        throw new Error(
          `模型返回缺少 content（思考型模型可能把额度用在 reasoning_content 上，可调大 AGENT_MAX_TOKENS）: ${result.raw.slice(0, 200)}`,
        );
      }
      maxTokens = next;
    }
    throw new Error('模型调用失败');
  }

  private async request(
    messages: ChatMessage[],
    options: ChatOptions,
    maxTokens: number,
  ): Promise<ChatResult> {
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages,
      temperature: this.config.temperature,
      max_tokens: maxTokens,
      stream: true,
    };
    if (options.json) body.response_format = { type: 'json_object' };
    // 思考型模型默认关闭思考：实测 25s → 1.6s；需要推理质量时设 AGENT_THINKING=enabled。
    if (this.config.thinking === 'disabled' || this.config.thinking === 'enabled') {
      body.thinking = { type: this.config.thinking };
    }
    // 思考强度：.env 显式设置且思考未关闭时发送（各网关取值不同，不做白名单校验）。
    if (this.config.reasoningEffort && this.config.thinking !== 'disabled') {
      body.reasoning_effort = this.config.reasoningEffort;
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

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`DeepSeek HTTP ${response.status}: ${text.slice(0, 300)}`);
    }

    // 个别网关忽略 stream=true 直接回整段 JSON，这里兼容两种响应。
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      return this.parseWhole(await response.json());
    }
    if (!response.body) throw new Error('网关没有返回响应体');
    return this.readStream(response.body);
  }

  /** 非流式回退：整段 JSON 一次解析。 */
  private parseWhole(data: unknown): ChatResult {
    const choice = (data as { choices?: { finish_reason?: string; message?: Record<string, string> }[] })
      .choices?.[0];
    const message = choice?.message ?? {};
    const reasoning = message.reasoning_content ?? message.reasoning ?? '';
    const content = message.content ?? '';
    this.sink?.reset();
    if (reasoning) this.sink?.chunk(reasoning);
    this.sink?.end();
    return {
      content,
      reasoning,
      truncated: choice?.finish_reason === 'length',
      raw: JSON.stringify(data).slice(0, 200),
    };
  }

  /** SSE 流式解析：边收边把 reasoning_content 推给 sink，content 攒完再返回。 */
  private async readStream(body: ReadableStream<Uint8Array>): Promise<ChatResult> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let reasoning = '';
    let finish = '';
    this.sink?.reset();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let at = buffer.indexOf('\n');
        while (at >= 0) {
          const line = buffer.slice(0, at).trim();
          buffer = buffer.slice(at + 1);
          at = buffer.indexOf('\n');
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const chunk = JSON.parse(payload) as {
              choices?: {
                delta?: { content?: string; reasoning_content?: string; reasoning?: string };
                finish_reason?: string;
              }[];
            };
            const choice = chunk.choices?.[0];
            const delta = choice?.delta;
            const piece = delta?.reasoning_content ?? delta?.reasoning;
            if (piece) {
              reasoning += piece;
              this.sink?.chunk(piece);
            }
            if (delta?.content) content += delta.content;
            if (choice?.finish_reason) finish = choice.finish_reason;
          } catch {
            /* 忽略非 JSON 心跳行 */
          }
        }
      }
    } finally {
      this.sink?.end();
      reader.releaseLock();
    }
    return {
      content,
      reasoning,
      truncated: finish === 'length',
      raw: `finish=${finish || 'unknown'} reasoning=${reasoning.length}字`,
    };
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
