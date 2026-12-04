import type { ActionOutcome, CardTextResponse, ObserveSnapshot, PilesPayload } from './types.ts';

export class BridgeError extends Error {}

/** /api/text 响应：按 loc key 查任意表（遗物/药水/能力/事件）的文本。 */
export interface TextLookupResponse {
  ok: boolean;
  error?: string | null;
  texts?: { key: string; found: boolean; text: string; textPartial?: boolean }[];
}

/**
 * GameBridge HTTP 客户端。
 * 只调用读接口与 /api/act，不修改桥本身。
 */
export class BridgeClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  observe(): Promise<ObserveSnapshot> {
    return this.get<ObserveSnapshot>('/api/observe');
  }

  /** 其他接口：牌堆逐张内容（仅战斗中可用）。 */
  piles(): Promise<PilesPayload> {
    return this.get<PilesPayload>('/api/piles');
  }

  /**
   * 卡牌文本（标题 + 已代入变量的描述）。
   * uid 模式能拿到实例当前生效值（含力量等修正）；id 模式只有模板，数值占位符可能保留。
   */
  cardText(params: {
    ids?: string[];
    uids?: string[];
    lang?: string;
    upgraded?: boolean;
    raw?: boolean;
    vars?: Record<string, string>;
  }): Promise<CardTextResponse> {
    const query = new URLSearchParams();
    if (params.ids?.length) query.set('ids', params.ids.join(','));
    for (const uid of params.uids ?? []) query.append('uid', uid);
    if (params.lang) query.set('lang', params.lang);
    if (params.upgraded) query.set('upgraded', 'true');
    if (params.raw) query.set('raw', 'true');
    if (params.vars) {
      const spec = Object.entries(params.vars)
        .map(([k, v]) => `${k}:${v}`)
        .join(',');
      if (spec) query.set('vars', spec);
    }
    return this.get<CardTextResponse>(`/api/card-text?${query.toString()}`);
  }

  /** 任意表的 loc key 文本（遗物/药水/能力等）；缺失变量的描述会保留 {Var} 占位符。 */
  text(keys: string[], table: string): Promise<TextLookupResponse> {
    const query = new URLSearchParams();
    query.set('keys', keys.join(','));
    query.set('table', table);
    query.set('lang', 'zhs');
    return this.get<TextLookupResponse>(`/api/text?${query.toString()}`);
  }

  /**
   * 语义动作。
   *
   * 桥现在把 stateVersion 输出成十六进制字符串（不再丢精度），需要时可直接回传：
   * `{"id":..., "version":"0x…"}`，桥发现世界变了会直接回 stale_choice。
   * 当前调用方不传，桥内部仍会重读校验，所以不影响正确性。
   */
  act(id: string, target?: string | null): Promise<ActionOutcome> {
    const body: Record<string, unknown> = { id };
    if (target) body.target = target;
    return this.request<ActionOutcome>('/api/act', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  private get<T>(path: string): Promise<T> {
    return this.request<T>(path, { method: 'GET' });
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let response: Response;
    try {
      response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
    } catch (error) {
      throw new BridgeError(`无法连接 GameBridge（${url}）：${(error as Error).message}`);
    }

    const text = await response.text();
    if (!response.ok) {
      throw new BridgeError(`GameBridge ${path} 返回 HTTP ${response.status}: ${text.slice(0, 200)}`);
    }
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new BridgeError(`GameBridge ${path} 返回的不是 JSON: ${text.slice(0, 200)}`);
    }
  }
}
