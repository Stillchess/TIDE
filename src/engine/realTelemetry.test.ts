import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyTelemetry,
  getLast7DaysReport,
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
