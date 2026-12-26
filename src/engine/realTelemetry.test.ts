import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyTelemetry,
  formatWatchedNotesCsv,
  getKeywordHitStats,
  getLast7DaysReport,
  getPrecisionSummary,
  getTodaySummary,
  recordRealAction,
} from './realTelemetry.ts';

test('createEmptyTelemetry starts strictly at zero with no fake demo data', () => {
  const empty = createEmptyTelemetry();
  const today = getTodaySummary(empty, new Date('2026-12-23T14:30:00'));
  assert.equal(today.watchedMin, 0);
  assert.equal(today.swipesToday, 0);
  assert.equal(today.videosWatched, 0);
  assert.equal(today.imageNotesRead, 0);
  assert.equal(today.avgDwellSec, 0);
  assert.equal(today.recoveriesToday, 0);
  assert.equal(today.hourlyMinutes.length, 24);
  assert.equal(today.hourlyMinutes.every((m) => m === 0), true);

  const report = getLast7DaysReport(empty, new Date('2026-12-23T14:30:00'));
  assert.equal(report.totalHours, 0);
  assert.equal(report.totalSwipes, 0);
  assert.equal(report.avgDwellSec, 0);
  assert.equal(report.videoPct, 0);
  assert.equal(report.imagePct, 0);
  assert.equal(report.points.length, 7);
});

test('recordRealAction accurately aggregates video, image_note, swipe, photo_flip, and recovery', () => {
  const now = new Date('2026-12-23T15:10:00');
  let state = createEmptyTelemetry();

  state = recordRealAction(
    state,
    {
      kind: 'video',
      dwellSec: 75,
      noteTitle: '小户型玄关收纳实测',
      matchedKeyword: '小户型收纳',
      timestamp: '15:10:00',
    },
    now
  );
  state = recordRealAction(
    state,
    {
      kind: 'image_note',
      dwellSec: 45,
      photosFlipped: 3,
      noteTitle: '客厅杂物太多怎么收纳',
      matchedKeyword: '家居收纳',
      timestamp: '15:12:00',
    },
    now
  );
  state = recordRealAction(state, { kind: 'swipe' }, now);
  state = recordRealAction(state, { kind: 'photo_flip' }, now);
  state = recordRealAction(state, { kind: 'recovery' }, now);

  const today = getTodaySummary(state, now);
  assert.equal(today.watchedSec, 120);
  assert.equal(today.watchedMin, 2);
  assert.equal(today.swipesToday, 1);
  assert.equal(today.videosWatched, 1);
  assert.equal(today.imageNotesRead, 1);
  assert.equal(today.photosFlipped, 4);
  assert.equal(today.recoveriesToday, 1);
  assert.equal(today.avgDwellSec, 60);
  assert.equal(today.hourlyMinutes[15], 2);
  assert.equal(state.recentNotes.length, 2);
  assert.equal(state.recentNotes[0].title, '客厅杂物太多怎么收纳');

  const report = getLast7DaysReport(state, now);
  assert.equal(report.totalSwipes, 1);
  assert.equal(report.totalRecoveries, 1);
  assert.equal(report.videoPct, 50);
  assert.equal(report.imagePct, 50);
  assert.equal(report.points[6].isToday, true);
  assert.ok(report.points[6].hours > 0);
});

test('precision telemetry tracks skipped ads, excluded notes, drift recoveries, keyword stats, and CSV export', () => {
  const now = new Date('2026-12-24T16:00:00');
  let state = createEmptyTelemetry();

  state = recordRealAction(
    state,
    {
      kind: 'video',
      dwellSec: 20,
      noteTitle: '家居收纳神仙好物分享',
      matchedKeyword: '家居收纳',
      timestamp: '16:00:10',
    },
    now
  );
  state = recordRealAction(
    state,
    {
      kind: 'image_note',
      dwellSec: 12,
      photosFlipped: 4,
      noteTitle: '周末随手拍日常记录',
      matchedKeyword: null,
      timestamp: '16:01:05',
    },
    now
  );
  state = recordRealAction(
    state,
    {
      kind: 'skipped_note',
      noteTitle: '旗舰店限时特价大促',
      noteType: 'image',
      isAdOrLive: true,
      skipReason: '广告/推广/带货卡',
      timestamp: '16:01:20',
    },
    now
  );
  state = recordRealAction(
    state,
    {
      kind: 'skipped_note',
      noteTitle: '某品牌收纳盒避雷分享',
      noteType: 'image',
      isAdOrLive: false,
      skipReason: '命中排除词「避雷」',
      timestamp: '16:01:25',
    },
    now
  );
  state = recordRealAction(state, { kind: 'drift_recovery' }, now);
  state = recordRealAction(state, { kind: 'popup_closed' }, now);

  const precision = getPrecisionSummary(state, now);
  assert.equal(precision.viewedTotal, 2);
  assert.equal(precision.keywordHitCount, 1);
  assert.equal(precision.keywordHitRatePct, 50);
  assert.equal(precision.skippedTotal, 2);
  assert.equal(precision.adsSkipped, 1);
  assert.equal(precision.excludedSkipped, 1);
  assert.equal(precision.driftRecoveries, 1);
  assert.equal(precision.popupsClosed, 1);

  const kwStats = getKeywordHitStats(state, ['家居收纳', '衣柜整理']);
  assert.equal(kwStats[0].word, '家居收纳');
  assert.equal(kwStats[0].viewedCount, 1);
  assert.equal(kwStats[0].avgDwellSec, 20);
  assert.equal(kwStats[1].word, '衣柜整理');
  assert.equal(kwStats[1].viewedCount, 0);

  const csv = formatWatchedNotesCsv(state.recentNotes);
  assert.ok(csv.includes('时间,状态,类型,标题,命中关键词,停留秒数,翻图页数,跳过原因'));
  assert.ok(csv.includes('广告/推广/带货卡'));
  assert.ok(csv.includes('家居收纳神仙好物分享'));
});

