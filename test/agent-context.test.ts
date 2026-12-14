import assert from 'node:assert/strict';
import test from 'node:test';
import { drawPreviewCacheKey, playTriggerNote, potionBridgeTarget, stepCombatHp } from '../src/agent.ts';
import { eventTextKeys, isCardOption, pickRelicId, renderState, type EventTextIndex } from '../src/context.ts';
import { buildTags } from '../src/knowledge.ts';
import type { CardTextInfo, ObserveSnapshot } from '../src/types.ts';

function snapshot(over: Partial<ObserveSnapshot> = {}): ObserveSnapshot {
  return {
    ok: true,
    phase: 'map_choice',
    run: { seed: 'S', actIndex: 0, actFloor: 3, netMode: 'singleplayer' },
    player: { character: 'IRONCLAD', hp: 50, maxHp: 80, block: 0, gold: 0 },
    ...over,
  };
}

function card(id: string, description: string): CardTextInfo {
  return { id, found: true, title: id, description };
}

test('遗物三选一 / 宝箱 / 奖励遗物都渲染遗物说明，而不是只给 id', () => {
  const relics = {
    SOZU: { title: '添水', description: '获得 1 点能量，但无法再获得药水。' },
    ANCHOR: { title: '锚', description: '战斗开始时获得 10 点格挡。' },
  };
  const state = renderState(
    snapshot({
      phase: 'relic_choice',
      options: [{ id: 'relic:0', kind: 'relic_choice', label: 'SOZU', data: { index: 0, id: 'SOZU' } }],
      also: [{ id: 'relic:skip', kind: 'skip', label: 'skipRelic' }],
    }),
    undefined,
    relics,
  );
  assert.match(state, /SOZU/);
  assert.match(state, /添水/);
  assert.match(state, /无法再获得药水/);

  const treasure = renderState(
    snapshot({
      phase: 'treasure',
      options: [{ id: 'treasure:relic:0', kind: 'relic', label: 'ANCHOR', data: { index: 0, relic: 'ANCHOR' } }],
    }),
    undefined,
    relics,
  );
  assert.match(treasure, /战斗开始时获得 10 点格挡/);
});

test('卡牌奖励优先使用 data.uid 的实例文本（含当前数值），不再显示 {Damage} 模板', () => {
  const state = renderState(
    snapshot({
      phase: 'card_choice',
      options: [{ id: 'card:0', kind: 'card', label: 'BASH', data: { id: 'BASH', upgraded: false, uid: 123 } }],
    }),
    {
      byUid: { '123': card('BASH', '造成 12 点伤害。') },
      byId: { BASH: card('BASH', '造成 {Damage} 点伤害。') },
    },
  );
  assert.match(state, /造成 12 点伤害/);
  assert.doesNotMatch(state, /\{Damage\}/);
});

test('Blitz 商店卡牌带 uid 时也优先实例文本', () => {
  const state = renderState(
    snapshot({
      phase: 'shop',
      options: [
        {
          id: 'shop:2',
          kind: 'card',
          label: 'BASH',
          data: { category: 'card', item: 'BASH', uid: 55, cost: 1, enoughGold: true },
        },
      ],
    }),
    {
      byUid: { '55': card('BASH', '造成 12 点伤害。') },
      byId: { BASH: card('BASH', '造成 {Damage} 点伤害。') },
    },
  );
  assert.match(state, /造成 12 点伤害/);
  assert.doesNotMatch(state, /\{Damage\}/);
});

test('事件屏渲染事件标题/正文与选项文案', () => {
  const options = [
    {
      id: 'event:0',
      kind: 'event_option',
      label: 'BIG_FISH.pages.INITIAL.options.FISH',
      data: {
        index: 0,
        textKey: 'BIG_FISH.pages.INITIAL.options.FISH',
        titleKey: 'BIG_FISH.pages.INITIAL.options.FISH.title',
      },
    },
  ];
  const eventTexts: EventTextIndex = {
    'BIG_FISH.title': '大鱼',
    'BIG_FISH.pages.INITIAL.description': '你遇到了一条大鱼。',
    'BIG_FISH.pages.INITIAL.options.FISH.title': '吃鱼',
    'BIG_FISH.pages.INITIAL.options.FISH.description': '回复 5 点生命。',
  };
  const state = renderState(
    snapshot({ phase: 'event_choice', options }),
    undefined,
    undefined,
    undefined,
    undefined,
    eventTexts,
  );
  assert.match(state, /事件标题：大鱼/);
  assert.match(state, /事件正文：你遇到了一条大鱼/);
  assert.match(state, /吃鱼/);
  assert.match(state, /回复 5 点生命/);
});

test('eventTextKeys 同时取选项标题、选项正文与事件标题/正文', () => {
  const keys = eventTextKeys(
    snapshot({
      phase: 'event_choice',
      options: [
        {
          id: 'event:0',
          data: {
            textKey: 'BIG_FISH.pages.INITIAL.options.FISH',
            titleKey: 'BIG_FISH.pages.INITIAL.options.FISH.title',
          },
        },
      ],
    }),
  );
  assert.ok(keys.includes('BIG_FISH.pages.INITIAL.options.FISH.title'));
  assert.ok(keys.includes('BIG_FISH.pages.INITIAL.options.FISH.description'));
  assert.ok(keys.includes('BIG_FISH.pages.INITIAL.description'));
  assert.ok(keys.includes('BIG_FISH.title'));
});

test('pickRelicId 识别遗物屏、宝箱、奖励、事件与商店遗物，且不把卡牌当遗物', () => {
  assert.equal(pickRelicId({ id: 'relic:0', kind: 'relic_choice', data: { id: 'SOZU' } }), 'SOZU');
  assert.equal(pickRelicId({ id: 'treasure:relic:0', data: { relic: 'ANCHOR' } }), 'ANCHOR');
  assert.equal(pickRelicId({ id: 'reward:relic:0', data: { relic: 'LANTERN' } }), 'LANTERN');
  assert.equal(pickRelicId({ id: 'event:1', data: { relic: 'BLOOD_VIAL' } }), 'BLOOD_VIAL');
  assert.equal(pickRelicId({ id: 'shop:3', data: { category: 'relic', item: 'Vajra' } }), 'Vajra');
  assert.equal(pickRelicId({ id: 'card:0', data: { id: 'BASH' } }), null);
});

test('非卡牌选项（rest:SMITH 等大写 label）不会被当成卡牌查/渲染', () => {
  assert.equal(isCardOption({ id: 'rest:SMITH', kind: 'option', label: 'SMITH' }), false);
  assert.equal(isCardOption({ id: 'event:1', label: 'PROCEED' }), false);
  assert.equal(isCardOption({ id: 'card:0', data: { id: 'BASH' } }), true);
  assert.equal(isCardOption({ id: 'card_select:2', data: { id: 'ANGER' } }), true);
  assert.equal(isCardOption({ id: 'shop:1', data: { category: 'card', item: 'BASH' } }), true);

  const state = renderState(
    snapshot({ phase: 'rest', options: [{ id: 'rest:SMITH', kind: 'option', label: 'SMITH' }] }),
    { byUid: {}, byId: { SMITH: card('SMITH', '这不是一张牌') } },
  );
  assert.doesNotMatch(state, /这不是一张牌/);
});

test('buildTags 不把 rest:SMITH / event:PROCEED 变成卡牌标签', () => {
  const tags = buildTags(
    snapshot({
      phase: 'rest',
      options: [
        { id: 'rest:SMITH', kind: 'option', label: 'SMITH' },
        { id: 'event:1', kind: 'proceed', label: 'PROCEED' },
        { id: 'card:0', kind: 'card', label: 'BASH', data: { id: 'BASH' } },
      ],
    }),
    { byUid: {}, byId: {} },
  );
  assert.equal(tags.has('card:SMITH'), false);
  assert.equal(tags.has('card:PROCEED'), false);
  assert.equal(tags.has('card:BASH'), true);
});

test('抽牌堆前瞻缓存 key 覆盖换战斗与同回合牌堆变化', () => {
  const base = snapshot({
    phase: 'combat',
    combat: { turn: 1, piles: { draw: 5, discard: 0, exhaust: 0 } },
  });
  const same = snapshot({
    phase: 'combat',
    combat: { turn: 1, piles: { draw: 5, discard: 0, exhaust: 0 } },
  });
  assert.equal(drawPreviewCacheKey(base), drawPreviewCacheKey(same));

  const nextTurn = snapshot({ phase: 'combat', combat: { turn: 2, piles: { draw: 5, discard: 0, exhaust: 0 } } });
  const nextFloor = snapshot({ phase: 'combat', run: { actIndex: 0, actFloor: 4 }, combat: { turn: 1, piles: { draw: 5, discard: 0, exhaust: 0 } } });
  const drew = snapshot({ phase: 'combat', combat: { turn: 1, piles: { draw: 3, discard: 2, exhaust: 0 } } });
  assert.notEqual(drawPreviewCacheKey(base), drawPreviewCacheKey(nextTurn));
  assert.notEqual(drawPreviewCacheKey(base), drawPreviewCacheKey(nextFloor));
  assert.notEqual(drawPreviewCacheKey(base), drawPreviewCacheKey(drew));
});

test('战斗结束 HP 只在真正变化时记录，离开战斗后立即清空，不把休息回血算进战斗', () => {
  const inCombat = snapshot({ phase: 'combat', player: { hp: 50 } });
  let step = stepCombatHp(null, inCombat);
  assert.equal(step.lastCombatHp, 50);
  assert.equal(step.ended, null);

  // 战斗结束但 HP 没变：清空记录，不产生战斗结束事件。
  step = stepCombatHp(step.lastCombatHp, snapshot({ phase: 'map_choice', player: { hp: 50 } }));
  assert.equal(step.lastCombatHp, null);
  assert.equal(step.ended, null);

  // 之后休息回血不能被当成"战斗结束"。
  step = stepCombatHp(step.lastCombatHp, snapshot({ phase: 'rest', player: { hp: 70 } }));
  assert.equal(step.ended, null);

  // 真掉血才记录。
  const damaged = stepCombatHp(50, snapshot({ phase: 'map_choice', player: { hp: 40 } }));
  assert.deepEqual(damaged.ended, { before: 50, after: 40 });
  assert.equal(damaged.lastCombatHp, null);
});

test('战斗中的 hand_select 暂停屏不会被当成战斗结束', () => {
  const step = stepCombatHp(50, snapshot({ phase: 'hand_select', combat: { turn: 2 }, player: { hp: 47 } }));
  assert.equal(step.ended, null);
  assert.equal(step.lastCombatHp, 47);
});

test('药水目标缺 data.slot 时保留 enemy:<uid>，不静默退成第一个敌人', () => {
  const withSlot = snapshot({ targets: [{ id: 'enemy:9', data: { slot: 2 } }] });
  assert.equal(potionBridgeTarget('enemy:9', withSlot), '2');
  assert.equal(potionBridgeTarget('enemy:9', snapshot()), 'enemy:9');
  assert.equal(potionBridgeTarget('enemy:404', withSlot), 'enemy:404');
});

test('出牌触发源使用卡牌 id，供选卡屏显示真正触发来源', () => {
  assert.equal(playTriggerNote('play:123', 'BASH'), '打出：BASH');
  assert.equal(playTriggerNote('play:123', ''), '打出：123');
});
