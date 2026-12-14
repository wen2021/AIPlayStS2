/** 按需查询并缓存卡牌、遗物、药水、状态文本。查询失败不影响基础状态读取。 */

const MAX_BATCH = 30;

/** @param {string} text */
export function cleanText(text) {
  return String(text ?? '')
    .replace(/\[\/?[a-zA-Z][^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** @param {any} option */
export function cardIdFromOption(option) {
  const data = option?.data ?? {};
  const raw = [data.id, data.item, data.card].find(
    (value) => typeof value === 'string' && /^[A-Z][A-Z0-9_]*$/.test(value),
  );
  if (raw) return raw;
  if (typeof option?.label === 'string') {
    const match = option.label.match(/^([A-Z][A-Z0-9_]*)\+?$/);
    if (match) return match[1];
  }
  return null;
}

export class TextCatalog {
  /**
   * @param {import('./bridge.js').GameBridge} bridge
   * @param {{ language?: string }} [options]
   */
  constructor(bridge, options = {}) {
    this.bridge = bridge;
    this.language = options.language || 'zhs';
    /** @type {Map<string, any>} */
    this.cardsById = new Map();
    /** @type {Map<string, any>} */
    this.relics = new Map();
    /** @type {Map<string, any>} */
    this.powers = new Map();
    /** @type {Map<string, any>} */
    this.potions = new Map();
    /** @type {Map<string, string>} */
    this.events = new Map();
    this.textDisabledUntil = 0;
  }

  /**
   * @param {any} snapshot
   */
  async enrich(snapshot) {
    const warnings = [];
    const wanted = this.collect(snapshot);
    if (Date.now() < this.textDisabledUntil) {
      return this.materialize(wanted, {}, warnings);
    }

    /** @type {Record<string, any>} */
    const uidCards = {};
    try {
      await Promise.all([
        this.fetchUidCards(wanted.uids, uidCards),
        this.fetchIdCards(wanted.plainIds, false),
        this.fetchIdCards(wanted.upgradedIds, true),
        this.fetchTable('relics', wanted.relicIds, this.relics),
        this.fetchTable('powers', wanted.powerIds, this.powers),
        this.fetchTable('potions', wanted.potionIds, this.potions),
        this.fetchEventTexts(wanted.eventKeys),
      ]);
    } catch (error) {
      // 各 fetch 内部已经把单次失败转成 warning；这里只兜底，不让文本服务拖垮 observe。
      warnings.push(`文本补充未完成：${error instanceof Error ? error.message : String(error)}`);
      this.textDisabledUntil = Date.now() + 60_000;
    }
    return this.materialize(wanted, uidCards, warnings);
  }

  /** @param {any} snapshot */
  collect(snapshot) {
    /** @type {Set<string>} */ const uids = new Set();
    /** @type {Map<string, boolean>} */ const cardIds = new Map();
    /** @type {Set<string>} */ const relicIds = new Set();
    /** @type {Set<string>} */ const powerIds = new Set();
    /** @type {Set<string>} */ const potionIds = new Set();
    /** @type {Set<string>} */ const eventKeys = new Set();

    const addCard = (id, upgraded = false) => {
      if (!id) return;
      if (!cardIds.has(id) || upgraded) cardIds.set(id, upgraded);
    };
    const addPowers = (powers) => {
      if (!Array.isArray(powers)) return;
      for (const power of powers) {
        if (power && typeof power.id === 'string' && power.id) powerIds.add(power.id);
      }
    };

    for (const option of [...(snapshot?.options ?? []), ...(snapshot?.also ?? [])]) {
      if (option?.id?.startsWith('play:')) uids.add(option.id.slice(5));
      if (option?.id?.startsWith('select:') && option.data?.uid !== undefined) {
        uids.add(String(option.data.uid));
      }

      const isInstanceCard = option.id?.startsWith('play:')
        || (option.id?.startsWith('select:') && option.data?.uid !== undefined);
      const category = typeof option.data?.category === 'string' ? option.data.category : '';
      const potionId = typeof option.data?.potion === 'string' ? option.data.potion : '';
      const isRelicOption = category === 'relic'
        || option.kind === 'relic_choice'
        || option.id?.startsWith('relic:')
        || option.id?.startsWith('treasure:relic:');
      const relicId = typeof option.data?.relic === 'string'
        ? option.data.relic
        : isRelicOption && typeof option.data?.id === 'string'
          ? option.data.id
          : category === 'relic' && typeof option.data?.item === 'string'
            ? option.data.item
            : '';
      if (potionId) potionIds.add(potionId);
      if (relicId) relicIds.add(relicId);
      if (option.data?.titleKey) {
        const titleKey = option.data.titleKey;
        eventKeys.add(titleKey);
        const page = String(titleKey).split('.options.')[0];
        if (page !== titleKey) {
          eventKeys.add(`${page}.description`);
          const eventId = page.split('.pages.')[0];
          if (eventId) eventKeys.add(`${eventId}.title`);
        }
      }
      if (option.data?.textKey) eventKeys.add(`${option.data.textKey}.description`);
      if (isRelicOption) continue;

      if (category && category !== 'card' && category !== 'colorless') continue;
      if (option.id?.startsWith('potion:')) continue;

      // 手牌/手牌选择使用 UID 实例文本；同一回合不再重复查静态模板。
      if (!isInstanceCard) {
        addCard(cardIdFromOption(option), option.data?.upgraded === true || option.label?.endsWith('+'));
      }
      if (Array.isArray(option.data?.cards)) {
        for (const id of option.data.cards) {
          if (typeof id === 'string' && /^[A-Z][A-Z0-9_]*$/.test(id)) addCard(id, false);
        }
      }
    }

    if (snapshot?.phase !== 'combat') {
      for (const card of snapshot?.player?.deck ?? []) addCard(card.id, card.upgraded === true);
    }
    for (const relic of snapshot?.player?.relics ?? []) {
      if (typeof relic.id === 'string') relicIds.add(relic.id);
    }
    for (const potion of snapshot?.player?.potions ?? []) {
      if (typeof potion.id === 'string') potionIds.add(potion.id);
    }
    addPowers(snapshot?.combat?.powers);
    addPowers(snapshot?.player?.powers);
    for (const ally of snapshot?.allies ?? []) addPowers(ally?.powers);
    for (const target of snapshot?.targets ?? []) addPowers(target?.data?.powers);

    const plainIds = [];
    const upgradedIds = [];
    for (const [id, upgraded] of cardIds) {
      if (upgraded) upgradedIds.push(id);
      else plainIds.push(id);
    }
    return {
      uids: [...uids],
      cardIds,
      plainIds,
      upgradedIds,
      relicIds: [...relicIds],
      powerIds: [...powerIds],
      potionIds: [...potionIds],
      eventKeys: [...eventKeys],
    };
  }

  /**
   * @param {ReturnType<TextCatalog['collect']>} wanted
   * @param {Record<string, any>} extra
   * @param {string[]} warnings
   */
  materialize(wanted, extra, warnings) {
    /** @type {Record<string, any>} */ const byUid = {};
    for (const uid of wanted.uids) {
      if (extra[uid]) byUid[uid] = extra[uid];
    }
    /** @type {Record<string, any>} */ const byId = {};
    for (const [id, upgraded] of wanted.cardIds) {
      const value = this.cardsById.get(`${id}${upgraded ? '+' : ''}`);
      if (value) byId[`${id}${upgraded ? '+' : ''}`] = value;
      const plain = this.cardsById.get(id);
      if (plain) byId[id] = plain;
    }
    /** @type {Record<string, any>} */ const relics = {};
    for (const id of wanted.relicIds) if (this.relics.has(id)) relics[id] = this.relics.get(id);
    /** @type {Record<string, any>} */ const powers = {};
    for (const id of wanted.powerIds) if (this.powers.has(id)) powers[id] = this.powers.get(id);
    /** @type {Record<string, any>} */ const potions = {};
    for (const id of wanted.potionIds) if (this.potions.has(id)) potions[id] = this.potions.get(id);
    const events = {};
    for (const key of wanted.eventKeys) if (this.events.has(key)) events[key] = this.events.get(key);
    return { byUid, byId, relics, powers, potions, events, warnings };
  }

  /**
   * UID 文本包含实例当前数值，不能跨回合缓存。
   * @param {string[]} uids
   * @param {Record<string, any>} out
   */
  async fetchUidCards(uids, out) {
    for (let i = 0; i < uids.length; i += MAX_BATCH) {
      const batch = uids.slice(i, i + MAX_BATCH);
      try {
        const response = await this.bridge.cardText({ uids: batch, lang: this.language });
        if (!response.ok) continue;
        for (let j = 0; j < batch.length; j += 1) {
          const text = response.texts?.[j];
          if (text?.found) out[batch[j]] = text;
        }
      } catch {
        this.textDisabledUntil = Date.now() + 30_000;
        return;
      }
    }
  }

  /**
   * @param {string[]} ids
   * @param {boolean} upgraded
   */
  async fetchIdCards(ids, upgraded) {
    const missing = ids.filter((id) => !this.cardsById.has(`${id}${upgraded ? '+' : ''}`));
    for (let i = 0; i < missing.length; i += MAX_BATCH) {
      const batch = missing.slice(i, i + MAX_BATCH);
      try {
        const response = await this.bridge.cardText({ ids: batch, upgraded, lang: this.language });
        if (!response.ok) continue;
        for (let j = 0; j < batch.length; j += 1) {
          const text = response.texts?.find?.((item) => item.id === batch[j]) ?? response.texts?.[j];
          if (text?.found) this.cardsById.set(`${batch[j]}${upgraded ? '+' : ''}`, text);
        }
      } catch {
        this.textDisabledUntil = Date.now() + 30_000;
        return;
      }
    }
  }

  /** @param {string[]} keys 事件 titleKey 与 textKey.description 的完整 loc key。 */
  async fetchEventTexts(keys) {
    const missing = keys.filter((key) => !this.events.has(key));
    for (let i = 0; i < missing.length; i += MAX_BATCH) {
      const batch = missing.slice(i, i + MAX_BATCH);
      try {
        const response = await this.bridge.text('events', batch, this.language);
        if (!response.ok) continue;
        for (const item of response.texts ?? []) {
          if (item.found) this.events.set(item.key, cleanText(item.text));
        }
        // 查不到也缓存空串，避免每个状态轮询都重复请求同一事件页。
        for (const key of batch) {
          if (!this.events.has(key)) this.events.set(key, '');
        }
      } catch {
        this.textDisabledUntil = Date.now() + 30_000;
        return;
      }
    }
  }

  /**
   * @param {'relics' | 'powers' | 'potions'} table
   * @param {string[]} ids
   * @param {Map<string, any>} cache
   */
  async fetchTable(table, ids, cache) {
    const missing = ids.filter((id) => !cache.has(id));
    for (let i = 0; i < missing.length; i += MAX_BATCH) {
      const batch = missing.slice(i, i + MAX_BATCH);
      try {
        const keys = batch.flatMap((id) => [`${id}.title`, `${id}.description`]);
        const response = await this.bridge.text(table, keys, this.language);
        if (!response.ok) continue;
        const byKey = new Map(
          (response.texts ?? []).map((item) => [String(item.key).toLowerCase(), item.text]),
        );
        for (const id of batch) {
          cache.set(id, {
            title: cleanText(byKey.get(`${id}.title`.toLowerCase()) ?? ''),
            description: cleanText(byKey.get(`${id}.description`.toLowerCase()) ?? ''),
          });
        }
      } catch {
        this.textDisabledUntil = Date.now() + 30_000;
        return;
      }
    }
  }
}
