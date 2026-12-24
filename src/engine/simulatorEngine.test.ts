import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSwipeGestureTrace,
  computeSimulatorStepPlan,
  filterXhsNotes,
  resolveCaptchaDragProgress,
} from './simulatorEngine';
import { DEFAULT_AUTH_SCOPES, DEFAULT_TIDE_CONFIG, DEMO_NOTES_FEED } from './presets';

test('buildSwipeGestureTrace clamps duration and adds curve when humanBezierJitter is enabled', () => {
  const straight = buildSwipeGestureTrace(480, false, 1);
  assert.equal(straight.startX, 50);
  assert.equal(straight.ctrlX, 50);
  assert.equal(straight.endX, 50);
  assert.equal(straight.durationMs, 480);
  assert.ok(straight.svgPath.startsWith('M 50 '));

  const curved = buildSwipeGestureTrace(1800, true, 5);
  assert.ok(curved.durationMs <= 1200 && curved.durationMs >= 200);
  assert.ok(curved.screenFraction > 0.3 && curved.screenFraction < 0.9);
  assert.ok(curved.pixelSummary.includes('→'));
});

test('filterXhsNotes filters by query and category accurately', () => {
  const all = filterXhsNotes(DEMO_NOTES_FEED, '', '推荐');
  assert.equal(all.length, DEMO_NOTES_FEED.length);

  const wardrobe = filterXhsNotes(DEMO_NOTES_FEED, '衣柜', '推荐');
  assert.equal(wardrobe.length, 1);
  assert.ok(wardrobe[0].title.includes('衣柜'));

  const byTag = filterXhsNotes(DEMO_NOTES_FEED, '', '早C晚A');
  assert.equal(byTag.length, 1);
  assert.equal(byTag[0].author, '成分党苏苏');
});

test('computeSimulatorStepPlan enforces interaction lock and ad skip policy', () => {
  const adNote = DEMO_NOTES_FEED.find((n) => n.isAd)!;
  const adPlan = computeSimulatorStepPlan(adNote, DEFAULT_TIDE_CONFIG, DEFAULT_AUTH_SCOPES, 3);
  assert.equal(adPlan.skippedAsAd, true);
  assert.equal(adPlan.plannedDwellSec, 1.5);
  assert.equal(adPlan.willLike, false);

  const normalNote = DEMO_NOTES_FEED[0];
  const unlockedAuth = { ...DEFAULT_AUTH_SCOPES, interact: true };
  const activeInteractConfig = {
    ...DEFAULT_TIDE_CONFIG,
    interactions: {
      ...DEFAULT_TIDE_CONFIG.interactions,
      like: { ...DEFAULT_TIDE_CONFIG.interactions.like, enabled: true, probability: 100 },
      collect: { ...DEFAULT_TIDE_CONFIG.interactions.collect, enabled: true, probability: 100 },
    },
  };

  // Locked auth must block interactions even when probability is 100%
  const lockedPlan = computeSimulatorStepPlan(normalNote, activeInteractConfig, DEFAULT_AUTH_SCOPES, 7);
  assert.equal(lockedPlan.willLike, false);
  assert.equal(lockedPlan.willCollect, false);

  // Unlocked auth allows interactions
  const unlockedPlan = computeSimulatorStepPlan(normalNote, activeInteractConfig, unlockedAuth, 7);
  assert.equal(unlockedPlan.willLike, true);
  assert.equal(unlockedPlan.willCollect, true);
  assert.ok(unlockedPlan.traceLines.length >= 3);
});

test('resolveCaptchaDragProgress verifies slider completion threshold', () => {
  assert.equal(resolveCaptchaDragProgress(60), false);
  assert.equal(resolveCaptchaDragProgress(84), false);
  assert.equal(resolveCaptchaDragProgress(85), true);
  assert.equal(resolveCaptchaDragProgress(100), true);
});
