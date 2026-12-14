/** GameBridge HTTP 客户端：只使用 /api/observe、/api/act 等语义接口。 */

export class BridgeError extends Error {
  /**
   * @param {string} message
   * @param {string | null} [code]
   */
  constructor(message, code = null) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

export class GameBridge {
  /**
   * @param {{ baseUrl?: string, timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
   */
  constructor(options = {}) {
    this.baseUrl = (options.baseUrl || 'http://127.0.0.1:5587').replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
  }

  status() {
    return this.request('/api/status');
  }

  observe() {
    return this.request('/api/observe');
  }

  piles() {
    return this.request('/api/piles');
  }

  map() {
    return this.request('/api/map');
  }

  /**
   * @param {{ id: string, target?: string | null, version?: string | null }} input
   */
  act({ id, target, version }) {
    /** @type {Record<string, unknown>} */
    const body = { id };
    if (target) body.target = target;
    if (version) body.version = version;
    return this.request('/api/act', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  /**
   * @param {{
   *   ids?: string[],
   *   uids?: string[],
   *   lang?: string,
   *   upgraded?: boolean,
   *   raw?: boolean,
   * }} params
   */
  cardText({ ids = [], uids = [], lang = 'zhs', upgraded = false, raw = false } = {}) {
    const query = new URLSearchParams();
    if (ids.length > 0) query.set('ids', ids.join(','));
    for (const uid of uids) query.append('uid', uid);
    if (lang) query.set('lang', lang);
    if (upgraded) query.set('upgraded', 'true');
    if (raw) query.set('raw', 'true');
    const suffix = query.size > 0 ? `?${query}` : '';
    return this.request(`/api/card-text${suffix}`);
  }

  /**
   * @param {string} table
   * @param {string[]} keys
   * @param {string} [lang]
   */
  text(table, keys, lang = 'zhs') {
    const query = new URLSearchParams({ table, keys: keys.join(',') });
    if (lang) query.set('lang', lang);
    return this.request(`/api/text?${query}`);
  }

  /**
   * @param {string} path
   * @param {{ method?: string, body?: string }} [init]
   * @returns {Promise<any>}
   */
  async request(path, init = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: init.method ?? 'GET',
        headers: init.body ? { 'content-type': 'application/json' } : undefined,
        body: init.body,
        signal: controller.signal,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new BridgeError(`无法连接 GameBridge（${this.baseUrl}${path}）：${reason}`);
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    /** @type {any} */
    let payload;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new BridgeError(
        `GameBridge ${path} 返回非 JSON（HTTP ${response.status}）：${text.slice(0, 200)}`,
      );
    }
    if (!response.ok) {
      throw new BridgeError(
        `GameBridge ${path} 返回 HTTP ${response.status}：${String(payload.error ?? text).slice(0, 300)}`,
        typeof payload.code === 'string' ? payload.code : null,
      );
    }
    return payload;
  }
}
