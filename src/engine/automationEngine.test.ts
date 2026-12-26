import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuotaStats,
  detectPacePreset,
  filterAuditLogs,
  formatAuditLogsCsv,
  formatClockTimer,
  formatHoursMins,
  simulateTideCycle,
  validateTideConfig,
} from './automationEngine';
import {
  DEFAULT_AUTH_SCOPES,
  DEFAULT_TIDE_CONFIG,
  DEMO_NOTES_FEED,
  INITIAL_AUDIT_LOGS,
} from './presets';
import { generateAutoXScript, generatePythonScript } from './scriptGenerator';

test('validateTideConfig accepts defaults and rejects inverted dwell range', () => {
  assert.equal(validateTideConfig(DEFAULT_TIDE_CONFIG).valid, true);
  const bad = validateTideConfig({ ...DEFAULT_TIDE_CONFIG, minDwellSec: 20, maxDwellSec: 8 });
  assert.equal(bad.valid, false);
  assert.ok(bad.errors.dwellRange);
});

test('detectPacePreset identifies standard, gentle, active, and custom configs', () => {
  assert.equal(detectPacePreset(DEFAULT_TIDE_CONFIG), 'standard');
  assert.equal(
    detectPacePreset({ swipeDurationMs: 740, minDwellSec: 6, maxDwellSec: 22 }),
    'gentle'
  );
  assert.equal(
    detectPacePreset({ swipeDurationMs: 610, minDwellSec: 5, maxDwellSec: 12 }),
    'custom'
  );
});

test('computeQuotaStats and time formatters return accurate tabular readouts including unlimited mode', () => {
  const quota = computeQuotaStats(134, 4); // 2h14m of 4h (240m)
  assert.equal(quota.usedPercent, 56);
  assert.equal(quota.remainingMin, 106);
  assert.equal(quota.isUnlimited, false);

  const unlimited = computeQuotaStats(134, 0);
  assert.equal(unlimited.isUnlimited, true);
  assert.equal(unlimited.usedPercent, 0);

  assert.equal(formatHoursMins(134).label, '2h14m');
  assert.equal(formatHoursMins(106).label, '1h46m');
  assert.equal(formatClockTimer(6138), '01:42:18');
});

test('simulateTideCycle strictly locks interactions when authScopes.interact is false', () => {
  const cfgWithLike = {
    ...DEFAULT_TIDE_CONFIG,
    interactions: {
      ...DEFAULT_TIDE_CONFIG.interactions,
      like: { enabled: true, probability: 100, dailyCap: 30, meta: '' },
    },
  };

  const lockedOutcome = simulateTideCycle(cfgWithLike, DEFAULT_AUTH_SCOPES, 0, DEMO_NOTES_FEED, () => 0.1);
  assert.equal(lockedOutcome.didLike, false);

  const unlockedOutcome = simulateTideCycle(
    cfgWithLike,
    { ...DEFAULT_AUTH_SCOPES, interact: true },
    0,
    DEMO_NOTES_FEED,
    () => 0.1
  );
  assert.equal(unlockedOutcome.didLike, true);
});

test('simulateTideCycle skips ad notes when skipLiveAndAds is enabled', () => {
  const adIndex = DEMO_NOTES_FEED.findIndex((n) => n.isAd);
  assert.ok(adIndex >= 0);

  const skipped = simulateTideCycle(DEFAULT_TIDE_CONFIG, DEFAULT_AUTH_SCOPES, adIndex, DEMO_NOTES_FEED, () => 0.5);
  assert.equal(skipped.skippedAsAd, true);
  assert.equal(skipped.plannedDwellSec, 1.2);
});

test('filterAuditLogs and formatAuditLogsCsv work cleanly', () => {
  const recoveries = filterAuditLogs(INITIAL_AUDIT_LOGS, 'recovery', '');
  assert.equal(recoveries.length, 1);
  assert.equal(recoveries[0].tag, '恢复');

  const searchHit = filterAuditLogs(INITIAL_AUDIT_LOGS, 'all', 'ADB');
  assert.equal(searchHit.length, 1);

  const csv = formatAuditLogsCsv(recoveries);
  assert.ok(csv.startsWith('时间,标签,分类,详情'));
  assert.ok(csv.includes('青少年模式提示'));
});

test('script generators embed Tide config and self-use lock state', () => {
  const js = generateAutoXScript(DEFAULT_TIDE_CONFIG, DEFAULT_AUTH_SCOPES);
  assert.ok(js.includes('个人自用'));
  assert.ok(!js.includes('AUTH-2026-1201'));
  assert.ok(js.includes('dailyMaxHours: 0'));
  assert.ok(js.includes('interactionsAuthorized: false'));
  assert.ok(js.includes('swipeDurationMs: 480'));

  const py = generatePythonScript(DEFAULT_TIDE_CONFIG, { ...DEFAULT_AUTH_SCOPES, interact: true });
  assert.ok(py.includes('"interactions_authorized": True'));
  assert.ok(py.includes('"daily_max_swipes": 400'));
});

test('parseBatchTerms splits Chinese/English delimiters, deduplicates, and preserves internal spaces', async () => {
  const { parseBatchTerms, formatNicheDisplay } = await import('./automationEngine');
  const added = parseBatchTerms(
    '小户型玄关、收纳盒, AI 效率工具，收纳盒/宠物驱虫\n通勤穿搭；家居收纳',
    ['家居收纳']
  );
  assert.deepEqual(added, ['小户型玄关', '收纳盒', 'AI 效率工具', '宠物驱虫', '通勤穿搭']);

  assert.equal(formatNicheDisplay('宠物', ''), '宠物');
  assert.equal(formatNicheDisplay('宠物', '新手养猫'), '宠物 · 新手养猫');
  assert.equal(
    formatNicheDisplay('宠物', '新手养猫,新手养狗,猫咪用品,猫粮推荐'),
    '宠物 · 新手养猫 等 4 个细分'
  );

  const { isStaleOtherPresetKeywords } = await import('./automationEngine');
  const { NICHE_OPTIONS } = await import('./presets');
  const foodWords = NICHE_OPTIONS.find((n) => n.id === '美食')!.defaultWords;
  assert.equal(isStaleOtherPresetKeywords(foodWords, '宠物', NICHE_OPTIONS), true);
  assert.equal(isStaleOtherPresetKeywords(foodWords, '美食', NICHE_OPTIONS), false);
  assert.equal(isStaleOtherPresetKeywords(['新手养猫', '猫粮推荐'], '宠物', NICHE_OPTIONS), false);
});

