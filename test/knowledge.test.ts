import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  buildTags,
  clampNewConfidence,
  recomputeConfidence,
  readLessons,
  renderLessons,
  rewriteLessons,
  sanitizeTags,
  selectLessons,
  shouldArchive,
  type KnowledgeConfig,
  type Lesson,
} from '../src/knowledge.ts';
import { clusterFailures, reflectOnRun, renderFacts, validateReflect } from '../src/reflect.ts';
import { RunLog } from '../src/runlog.ts';
import type { CardTextIndex } from '../src/context.ts';
import type { RunSummary } from '../src/runlog.ts';
import type { ObserveSnapshot } from '../src/types.ts';

const cfg: KnowledgeConfig = {
  enabled: 'full',
  dir: 'knowledge',
  maxChars: 1200,
  topN: 8,
  minConfidence: 0.6,
  autoApprove: false,
  maxActive: 40,
  keepRuns: 20,
  reflectMaxTokens: 2000,
};

function lesson(over: Partial<Lesson> = {}): Lesson {
  return {
    id: 'L-20260101-001',
    createdAt: new Date().toISOString(),
    runId: 'run',
    character: 'IRONCLAD',
    netMode: 'single',
    gameVersion: 'unknown',
    kind: 'strategy',
    scope: { phase: 'combat', act: 1, tags: ['enemy:JAW_WORM'] },
    claim: '测试结论',
    detail: '',
    evidence: '第1幕第3层观察',
    confidence: 0.7,
    confirm: 0,
    contradict: 0,
    status: 'active',
    mergedInto: null,
    lastUsedAt: null,
    ...over,
  };
}

test('sanitizeTags 只保留白名单前缀并去重', () => {
  assert.deepEqual(sanitizeTags(['card:BASH', 'bogus:X', 'card:BASH', 'power:STRENGTH', 'enemy:JAW_WORM']), [
    'card:BASH',
    'power:STRENGTH',
    'enemy:JAW_WORM',
  ]);
  assert.deepEqual(sanitizeTags('not-array'), []);
});

test('sanitizeTags 拒绝冒号后为空或只有空白的标签', () => {
  assert.deepEqual(sanitizeTags(['enemy:', 'card:  ', 'relic:', 'enemy:JAW_WORM']), ['enemy:JAW_WORM']);
  assert.deepEqual(sanitizeTags(['enemy:.', 'potion:']), []);
});

test('置信度：新条目裁到 [0.2,0.9]，既有条目按确认/推翻重算', () => {
  assert.equal(clampNewConfidence(0.99), 0.9);
  assert.equal(clampNewConfidence(0.05), 0.2);
  assert.equal(recomputeConfidence(0, 0), 0.5);
  assert.equal(recomputeConfidence(2, 0), 0.8);
  assert.equal(recomputeConfidence(0, 2), 0.05, '下限 0.05');
  assert.equal(recomputeConfidence(10, 0), 0.95);
});

test('selectLessons 过滤 pending / 角色 / 模式 / 低置信', () => {
  const all = [
    lesson({ id: 'L-1' }),
    lesson({ id: 'L-2', status: 'pending' }),
    lesson({ id: 'L-3', character: 'SILENT' }),
    lesson({ id: 'L-4', netMode: 'coop' }),
    lesson({ id: 'L-5', confidence: 0.4 }),
    lesson({ id: 'L-6', character: '*' }),
  ];
  const picked = selectLessons(all, new Set(['enemy:JAW_WORM']), {
    character: 'IRONCLAD',
    netMode: 'single',
    phase: 'combat',
    act: 1,
  }, cfg);
  const ids = picked.map((l) => l.id);
  assert.ok(ids.includes('L-1'));
  assert.ok(ids.includes('L-6'), '通配角色应命中');
  assert.ok(!ids.includes('L-2'));
  assert.ok(!ids.includes('L-3'));
  assert.ok(!ids.includes('L-4'), 'coop 经验不进单人局');
  assert.ok(!ids.includes('L-5'));
});

test('selectLessons 受 topN 与字符预算限制', () => {
  const many = Array.from({ length: 12 }, (_, i) =>
    lesson({ id: `L-${String(i).padStart(2, '0')}`, claim: '很长的结论'.repeat(10) }),
  );
  const top = selectLessons(many, new Set(), {
    character: 'IRONCLAD',
    netMode: 'single',
    phase: 'combat',
    act: 1,
  }, { ...cfg, topN: 3, maxChars: 100000 });
  assert.equal(top.length, 3);

  const budget = selectLessons(many, new Set(), {
    character: 'IRONCLAD',
    netMode: 'single',
    phase: 'combat',
    act: 1,
  }, { ...cfg, topN: 12, maxChars: 200 });
  assert.ok(budget.length < 12, '字符预算应截断');
});

test('selectLessons 同分按 id 稳定排序', () => {
  const all = [lesson({ id: 'L-B' }), lesson({ id: 'L-A' })];
  const ctx = { character: 'IRONCLAD', netMode: 'single', phase: 'combat', act: 1 };
  const first = selectLessons(all, new Set(), ctx, cfg).map((l) => l.id);
  const second = selectLessons([...all].reverse(), new Set(), ctx, cfg).map((l) => l.id);
  assert.deepEqual(first, second);
});

test('buildTags 从快照提取卡牌/遗物/药水/状态/意图/事件', () => {
  const snapshot: ObserveSnapshot = {
    ok: true,
    phase: 'combat',
    options: [{ id: 'play:11' }, { id: 'event:0', data: { titleKey: 'EVENT_X' } }],
    player: {
      character: 'IRONCLAD',
      deck: [{ id: 'BASH' }],
      relics: [{ id: 'BURNING_BLOOD' }],
      potions: [{ slot: 0, id: 'FIRE_POTION' }],
    },
    combat: { powers: [{ id: 'STRENGTH', amount: 2 }] },
    targets: [{ id: 'enemy:1', data: { intent: 'attack', powers: [{ id: 'VULNERABLE', amount: 1 }] } }],
  };
  const texts: CardTextIndex = {
    byUid: { '11': { id: 'STRIKE_IRONCLAD', found: true } },
    byId: {},
  };
  const tags = buildTags(snapshot, texts);
  for (const tag of ['card:STRIKE_IRONCLAD', 'card:BASH', 'relic:BURNING_BLOOD', 'potion:FIRE_POTION', 'power:STRENGTH', 'power:VULNERABLE', 'intent:attack', 'event:EVENT_X']) {
    assert.ok(tags.has(tag), `缺少标签 ${tag}`);
  }
  assert.ok(![...tags].some((t) => t.startsWith('enemy:')), '敌人身份未确认前不应生成 enemy 标签');
});

test('renderLessons 输出带依据与置信度的一行', () => {
  const text = renderLessons([lesson({ claim: '结论A', evidence: '证据B', confidence: 0.7 })]);
  assert.match(text, /结论A/);
  assert.match(text, /依据：证据B/);
  assert.match(text, /置信 0\.7/);
});

test('validateReflect 丢弃非法 JSON，非法条目单独过滤', () => {
  assert.equal(validateReflect('not json'), null);
  assert.equal(validateReflect('{}'), null);

  const ok = validateReflect(
    JSON.stringify({
      lessons: [
        {
          character: 'IRONCLAD',
          kind: 'strategy',
          scope: { phase: 'combat', act: 1, tags: ['card:BASH', 'bad:X'] },
          claim: 'x'.repeat(80),
          detail: 'y'.repeat(300),
          evidence: '第1幕观察',
          confidence: 2,
        },
        { kind: 'bogus', claim: '被丢弃', evidence: '证据' },
        { kind: 'mechanic', claim: '无证据' },
      ],
      verdicts: [{ id: 'L-1', verdict: 'confirm', note: 'ok' }, { id: 'L-2', verdict: 'bad' }],
    }),
  );
  assert.ok(ok);
  assert.equal(ok.lessons.length, 1);
  assert.equal(ok.lessons[0].claim.length, 60);
  assert.equal(ok.lessons[0].detail.length, 200);
  assert.equal(ok.lessons[0].confidence, 0.9);
  assert.deepEqual(ok.lessons[0].scope.tags, ['card:BASH']);
  assert.equal(ok.verdicts.length, 1);
});

test('shouldArchive：推翻两次或置信过低才归档', () => {
  assert.equal(shouldArchive(lesson({ contradict: 2 })), true);
  assert.equal(shouldArchive(lesson({ confidence: 0.2 })), true);
  assert.equal(shouldArchive(lesson({ contradict: 1, confidence: 0.6 })), false);
});

test('复盘落盘不丢新条目：append 后 verdict 重写必须含 created', async () => {
  const dir = join(tmpdir(), 'kb-append-rewrite-test-' + Date.now());
  mkdirSync(dir, { recursive: true });
  // 既有 1 条 active 经验。
  rewriteLessons(dir, [lesson({ id: 'L-OLD-001' })]);

  const summary: RunSummary = {
    runId: 'run-x',
    startedAt: new Date().toISOString(),
    endedAt: null,
    partialStart: false,
    character: 'IRONCLAD',
    seed: 'S',
    netMode: 'singleplayer',
    result: 'lose',
    endReason: 'game_over',
    actReached: 1,
    floorReached: 5,
    finalHp: 0,
    maxHp: 80,
    deck: [],
    relics: [],
    potions: [],
    hpTimeline: [],
    keyDecisions: [],
    failures: [
      { floor: 1, id: 'play:1', status: 'failed' },
      { floor: 1, id: 'play:1', status: 'failed' },
      { floor: 2, id: 'play:2', status: 'failed' },
    ],
    eventChoices: [],
    anomalies: [],
    knowledgeMode: 'full',
    injectedLessonIds: [],
  };

  // 模型：新增 1 条 + 确认既有 1 条。
  const fakeLlm = {
    async chat(): Promise<string> {
      return JSON.stringify({
        lessons: [
          {
            character: 'IRONCLAD',
            kind: 'strategy',
            scope: { phase: 'combat', tags: ['card:BASH'] },
            claim: '新经验',
            detail: '',
            evidence: '第1层观察',
            confidence: 0.6,
          },
        ],
        verdicts: [{ id: 'L-OLD-001', verdict: 'confirm', note: 'ok' }],
      });
    },
  };

  await reflectOnRun(fakeLlm as never, summary, { ...cfg, dir, autoApprove: false });

  const after = readLessons(dir);
  const ids = after.map((l) => l.id);
  assert.ok(ids.includes('L-OLD-001'), '既有经验仍在');
  assert.ok(after.length >= 2, `新经验必须保留，实际条目：${ids.join(',')}`);
  assert.equal(after.find((l) => l.claim === '新经验')?.confirm, 0, '新条目未参与 verdict');
  assert.equal(after.find((l) => l.id === 'L-OLD-001')?.confirm, 1, 'verdict 已生效');
  rmSync(dir, { recursive: true, force: true });
});

test('renderFacts 输出事件选择及其结果', () => {
  const summary: RunSummary = {
    runId: 'run-ev',
    startedAt: new Date().toISOString(),
    endedAt: null,
    partialStart: false,
    character: 'IRONCLAD',
    seed: 'S',
    netMode: 'singleplayer',
    result: 'abort',
    endReason: 'stopped',
    actReached: 1,
    floorReached: 9,
    finalHp: 50,
    maxHp: 80,
    deck: [],
    relics: [],
    potions: [],
    hpTimeline: [],
    keyDecisions: [],
    failures: [],
    eventChoices: [
      { floor: 3, option: '接受诅咒', result: '金币 0→100，之后进入 map' },
      { floor: 5, option: '离开' },
    ],
    anomalies: [],
    knowledgeMode: 'full',
    injectedLessonIds: [],
  };
  const text = renderFacts(summary);
  assert.match(text, /事件选择/);
  assert.match(text, /层3 选择「接受诅咒」 → 金币 0→100，之后进入 map/);
  assert.match(text, /层5 选择「离开」 → 结果未读到/);
});

test('RunLog 从事件重建事件选择并回填结果', () => {
  const dir = join(tmpdir(), 'runlog-event-test-' + Date.now());
  const runlog = new RunLog(dir, 3, 'full');
  runlog.start({ character: 'IRONCLAD', seed: 'SEED', netMode: 'singleplayer', partialStart: false });
  runlog.event({ t: 'event_choice', index: 0, floor: 4, optionId: 'event:0', option: '接受诅咒', status: 'applied', phase: 'event_choice' });
  runlog.event({ t: 'event_choice', index: 1, floor: 6, optionId: 'event:1', option: '离开', status: 'applied', phase: 'event_choice' });
  runlog.event({ t: 'event_result', index: 0, result: '金币 0→100，之后进入 map', phase: 'map' });
  const facts = runlog.facts();
  assert.equal(facts?.eventChoices.length, 2);
  assert.equal(facts?.eventChoices[0].option, '接受诅咒');
  assert.equal(facts?.eventChoices[0].result, '金币 0→100，之后进入 map');
  assert.equal(facts?.eventChoices[1].result, undefined);
  rmSync(dir, { recursive: true, force: true });
});

test('RunLog 结算后可重新开新局（否则同进程后续对局永远不记录）', () => {
  const dir = join(tmpdir(), 'runlog-restart-test-' + Date.now());
  const runlog = new RunLog(dir, 3, 'full');
  runlog.start({ character: 'IRONCLAD', seed: 'S1', netMode: 'singleplayer', partialStart: false });
  runlog.event({ t: 'state', floor: 3, hp: 50 });
  const first = runlog.finalize('lose', 'game_over');
  assert.ok(first);
  assert.equal(runlog.started, false, '结算后应允许开始新局');

  const secondId = runlog.start({ character: 'IRONCLAD', seed: 'S2', netMode: 'singleplayer', partialStart: false });
  assert.notEqual(secondId, first?.runId);
  runlog.event({ t: 'state', floor: 2, hp: 60 });
  const second = runlog.finalize('win', 'game_over');
  assert.equal(second?.result, 'win');
  assert.equal(second?.floorReached, 2);
  rmSync(dir, { recursive: true, force: true });
});

test('clusterFailures 同 id 只留最后一次', () => {  const clustered = clusterFailures([
    { floor: 1, id: 'play:1', status: 'failed', reason: 'a' },
    { floor: 1, id: 'play:1', status: 'failed', reason: 'b' },
    { floor: 2, id: 'play:2', status: 'failed' },
  ]);
  assert.equal(clustered.length, 2);
  assert.equal(clustered[0].reason, 'b');
});
