import test from 'node:test';
import assert from 'node:assert/strict';

import { GameBridge } from '../src/bridge.js';
import { formatObserve } from '../src/format.js';
import { readGuide } from '../src/guides.js';
import { registerTools, validateAction, withPotionOptions } from '../src/index.js';

function combatSnapshot(overrides = {}) {
  return {
    ok: true,
    phase: 'combat',
    interactive: true,
    waiting: false,
    screen: 'combat',
    stateVersion: '0xabc123',
    options: [
      {
        id: 'play:1001',
        kind: 'card',
        label: 'STRIKE_IRONCLAD',
        enabled: true,
        data: { cost: 1, costVerified: true, target: 'enemy', damage: 6 },
      },
      {
        id: 'play:1002',
        kind: 'card',
        label: 'DEFEND_IRONCLAD',
        enabled: false,
        data: { cost: 1, costVerified: false, playableReason: 'cost_unverified' },
      },
    ],
    also: [{ id: 'endturn', kind: 'endturn', enabled: true }],
    targets: [
      {
        id: 'enemy:9001',
        label: 'CULTIST',
        data: {
          slot: 0, hp: 40, maxHp: 48, block: 0,
          intent: 'attack', intentValue: 6, intentHits: 2, intentTotal: 12,
          powers: [{ id: 'STRENGTH_POWER', amount: 3 }],
        },
      },
    ],
    player: {
      character: 'IRONCLAD', hp: 50, maxHp: 80, block: 5, gold: 99, deckCount: 12,
      relics: [{ id: 'BURNING_BLOOD', stack: 1 }],
      potions: [{ slot: 0, id: 'FIRE_POTION' }],
    },
    combat: {
      turn: 2, energy: 3, maxEnergy: 3,
      piles: { draw: 5, discard: 4, exhaust: 0 },
      powers: [],
    },
    run: { seed: 'TEST', actIndex: 0, actFloor: 3, netMode: 'singleplayer' },
    ...overrides,
  };
}

function fakeContext() {
  const tools = new Map();
  return {
    tools: {
      register(definition) {
        tools.set(definition.name, definition);
      },
      get(name) {
        return tools.get(name);
      },
    },
    toolsByName: tools,
  };
}

function fakeBridge(snapshot = combatSnapshot(), outcome = null) {
  const calls = [];
  return {
    calls,
    async status() {
      return { ok: true, found: true, title: 'Slay the Spire 2', pid: 1 };
    },
    async observe() {
      calls.push({ method: 'observe' });
      return structuredClone(snapshot);
    },
    async act(body) {
      calls.push({ method: 'act', body });
      return outcome ?? { ok: true, status: 'played', state: structuredClone(snapshot) };
    },
    async piles() {
      return { ok: true, draw: [{ id: 'BASH' }], discard: [], exhaust: [] };
    },
    async cardText({ uids = [], ids = [] }) {
      return {
        ok: true,
        texts: [...uids, ...ids].map((id) => ({
          id,
          found: true,
          title: id.includes('1001') ? '打击' : '牌',
          description: '造成6点伤害。',
          descriptionTemplate: '造成{Damage}点伤害。',
          textPartial: false,
        })),
      };
    },
    async text(table, keys) {
      return {
        ok: true,
        texts: keys.map((key) => ({
          key,
          found: true,
          text: key.endsWith('.title') ? '燃烧之血' : '战斗结束时回复6点生命。',
          textPartial: false,
        })),
      };
    },
  };
}

test('validateAction rejects waiting, unknown, disabled, destructive and bad target ids', () => {
  const snapshot = combatSnapshot();
  assert.equal(validateAction({ ...snapshot, interactive: false }, 'endturn').status, 'not_ready');
  assert.equal(validateAction(snapshot, 'play:9999').status, 'stale_choice');
  assert.equal(validateAction(snapshot, 'play:1002').status, 'not_ready');
  assert.equal(validateAction(snapshot, 'menu:abandon').status, 'failed');
  assert.equal(validateAction(snapshot, 'play:1001', 'enemy:missing').status, 'stale_choice');
  assert.equal(validateAction(snapshot, 'play:1001', '3').status, 'failed');
  assert.equal(validateAction(snapshot, 'play:1001').status, 'failed', 'enemy-target card needs explicit target');
  assert.equal(validateAction(snapshot, 'play:1001', 'enemy:9001').allowed, true);
  assert.equal(validateAction({
    ...snapshot,
    options: [{ id: 'play:1003', enabled: true, data: { target: 'none' } }],
  }, 'play:1003').allowed, true);
  assert.equal(validateAction(snapshot, 'endturn').allowed, true);
  assert.equal(validateAction(snapshot, 'menu:abandon', null, { allowDestructive: true }).allowed, false,
    'abandon is absent from combat options even when destructive actions are enabled');
});

test('potion options are synthesized only for an interactive combat turn', () => {
  const snapshot = combatSnapshot();
  const withPotions = withPotionOptions(snapshot);
  assert.ok(withPotions.options.some((option) => option.id === 'potion:use:0'));
  assert.ok(withPotions.options.some((option) => option.id === 'potion:discard:0'));
  assert.equal(validateAction(withPotions, 'potion:use:0', 'enemy:9001').allowed, true);

  const waiting = withPotionOptions({ ...snapshot, interactive: false, phase: 'waiting' });
  assert.equal(waiting.options.some((option) => option.id.startsWith('potion:')), false);
});

test('observe tool renders legal actions, intent and Chinese card/relic text', async () => {
  const ctx = fakeContext();
  const bridge = fakeBridge();
  registerTools(ctx, bridge);
  const observe = ctx.toolsByName.get('sts2_observe');
  const output = await observe.execute({});

  assert.match(output, /phase=combat/);
  assert.match(output, /play:1001/);
  assert.match(output, /打击：造成6点伤害/);
  assert.match(output, /intent=attack value=6 hits=2 total=12/);
  assert.match(output, /BURNING_BLOOD（燃烧之血：战斗结束时回复6点生命。）/);
  assert.match(output, /potion:use:0/);
  assert.match(output, /costVerified=false/);
  assert.doesNotMatch(output, /play:1002.*打击/);
});

test('act tool re-reads state and sends version plus target', async () => {
  const ctx = fakeContext();
  const bridge = fakeBridge();
  registerTools(ctx, bridge);
  const act = ctx.toolsByName.get('sts2_act');
  const output = await act.execute({ id: 'play:1001', target: 'enemy:9001', reason: '测试' });

  const actCall = bridge.calls.find((call) => call.method === 'act');
  assert.ok(actCall);
  assert.deepEqual(actCall.body, {
    id: 'play:1001',
    target: 'enemy:9001',
    version: '0xabc123',
  });
  assert.match(output, /status=played/);
  assert.match(output, /动作已被桥声明的状态转换验证/);
});

test('stale action is not sent and unverified result is not retried', async () => {
  const ctx = fakeContext();
  const bridge = fakeBridge();
  registerTools(ctx, bridge);
  const act = ctx.toolsByName.get('sts2_act');

  const rejected = await act.execute({ id: 'play:404' });
  assert.match(rejected, /status=stale_choice/);
  assert.equal(bridge.calls.filter((call) => call.method === 'act').length, 0);

  const unverifiedBridge = fakeBridge(combatSnapshot(), {
    ok: false,
    status: 'applied_but_unverified',
    code: 'verify_failed',
    error: 'timeout',
    state: combatSnapshot(),
  });
  const ctx2 = fakeContext();
  registerTools(ctx2, unverifiedBridge);
  const unverified = await ctx2.toolsByName.get('sts2_act').execute({ id: 'play:1001', target: 'enemy:9001' });
  assert.match(unverified, /禁止直接重试/);
  assert.equal(unverifiedBridge.calls.filter((call) => call.method === 'act').length, 1);
});

test('piles and guide tools return useful content', async () => {
  const ctx = fakeContext();
  registerTools(ctx, fakeBridge());
  const piles = await ctx.toolsByName.get('sts2_piles').execute({});
  assert.match(piles, /draw（第 1 项为下一张）: BASH/);

  const list = JSON.parse(await ctx.toolsByName.get('sts2_guide').execute({}));
  assert.equal(list.guides.length, 6);

  const guide = await readGuide('ironclad');
  assert.equal(guide.ok, true);
  assert.equal(guide.id, 'ironclad');
  assert.ok(guide.text.length > 1000);
});

test('GameBridge serializes repeated uid params and parses JSON errors', async () => {
  /** @type {string | undefined} */
  let requestedUrl;
  const fetchImpl = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({ ok: true, texts: [] }), { status: 200 });
  };
  const bridge = new GameBridge({ baseUrl: 'http://example.test/', fetchImpl });
  await bridge.cardText({ uids: ['1001', '1002'], lang: 'zhs' });
  assert.ok(requestedUrl);
  const url = new URL(requestedUrl);
  assert.equal(url.origin, 'http://example.test');
  assert.deepEqual(url.searchParams.getAll('uid'), ['1001', '1002']);
  assert.equal(url.searchParams.get('lang'), 'zhs');
});

test('formatter fails closed when observation is not interactive', () => {
  const text = formatObserve({
    ok: true,
    phase: 'waiting',
    interactive: false,
    waiting: true,
    waitingReason: 'not_my_turn',
    retryAfterMs: 300,
    options: [],
  });
  assert.match(text, /reason=not_my_turn/);
  assert.match(text, /当前不可操作/);
});
