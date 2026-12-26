export interface RealScannedNote {
  id: string;
  title: string;
  type: 'video' | 'image';
  matchedKeyword: string | null;
  isAdOrLive: boolean;
  status: 'viewed' | 'detected' | 'skipped';
  skipReason?: string;
  dwellSec?: number;
  photosFlipped?: number;
  timestamp: string;
}

export interface RealDailyBucket {
  dateKey: string; // YYYY-MM-DD
  watchedSec: number;
  swipes: number;
  videosWatched: number;
  imageNotesRead: number;
  photosFlipped: number;
  recoveries: number;
  adsSkipped?: number;
  excludedSkipped?: number;
  driftRecoveries?: number;
  popupsClosed?: number;
  hourlySec: number[]; // length 24
}

export interface RealTelemetryState {
  days: Record<string, RealDailyBucket>;
  totalDwellSamples: number;
  totalDwellSumSec: number;
  recentNotes: RealScannedNote[];
}

export interface RealSevenDayPoint {
  dateKey: string;
  day: string;
  hours: number;
  isToday: boolean;
}

export interface RealSevenDaySummary {
  points: RealSevenDayPoint[];
  totalHours: number;
  totalSwipes: number;
  avgDwellSec: number;
  totalRecoveries: number;
  videosWatched: number;
  imageNotesRead: number;
  videoPct: number;
  imagePct: number;
}

export interface PrecisionSummary {
  viewedTotal: number;
  videosWatched: number;
  imageNotesRead: number;
  keywordHitCount: number;
  keywordHitRatePct: number;
  skippedTotal: number;
  adsSkipped: number;
  excludedSkipped: number;
  driftRecoveries: number;
  popupsClosed: number;
}

export interface KeywordHitStat {
  word: string;
  viewedCount: number;
  avgDwellSec: number;
  videoCount: number;
  imageCount: number;
}

export type RealTelemetryEvent = {
  kind:
    | 'video'
    | 'image_note'
    | 'swipe'
    | 'photo_flip'
    | 'recovery'
    | 'skipped_note'
    | 'drift_recovery'
    | 'popup_closed';
  dwellSec?: number;
  photosFlipped?: number;
  noteTitle?: string;
  noteType?: 'video' | 'image';
  matchedKeyword?: string | null;
  isAdOrLive?: boolean;
  skipReason?: string;
  timestamp?: string;
};

export function getTodayDateKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function createEmptyDailyBucket(dateKey: string): RealDailyBucket {
  return {
    dateKey,
    watchedSec: 0,
    swipes: 0,
    videosWatched: 0,
    imageNotesRead: 0,
    photosFlipped: 0,
    recoveries: 0,
    adsSkipped: 0,
    excludedSkipped: 0,
    driftRecoveries: 0,
    popupsClosed: 0,
    hourlySec: Array.from({ length: 24 }, () => 0),
  };
}

export function createEmptyTelemetry(): RealTelemetryState {
  return {
    days: {},
    totalDwellSamples: 0,
    totalDwellSumSec: 0,
    recentNotes: [],
  };
}

export function recordRealAction(
  state: RealTelemetryState,
  event: RealTelemetryEvent,
  now = new Date()
): RealTelemetryState {
  const dateKey = getTodayDateKey(now);
  const hour = now.getHours();
  const existing = state.days[dateKey] ?? createEmptyDailyBucket(dateKey);
  const nextHourly =
    existing.hourlySec.length === 24 ? [...existing.hourlySec] : Array.from({ length: 24 }, () => 0);

  const dwell = Math.max(0, Number(event.dwellSec || 0));
  if (dwell > 0) {
    nextHourly[hour] = Math.round((nextHourly[hour] + dwell) * 10) / 10;
  }

  const isRecoveryKind =
    event.kind === 'recovery' || event.kind === 'drift_recovery' || event.kind === 'popup_closed';
  const isSkippedAd = event.kind === 'skipped_note' && Boolean(event.isAdOrLive);
  const isSkippedExcluded =
    event.kind === 'skipped_note' &&
    !event.isAdOrLive &&
    Boolean(event.skipReason && event.skipReason.includes('排除词'));

  const nextBucket: RealDailyBucket = {
    ...existing,
    watchedSec: Math.round((existing.watchedSec + dwell) * 10) / 10,
    swipes: existing.swipes + (event.kind === 'swipe' ? 1 : 0),
    videosWatched: existing.videosWatched + (event.kind === 'video' ? 1 : 0),
    imageNotesRead: existing.imageNotesRead + (event.kind === 'image_note' ? 1 : 0),
    photosFlipped:
      existing.photosFlipped +
      (event.kind === 'photo_flip' ? 1 : Math.max(0, Math.round(event.photosFlipped || 0))),
    recoveries: existing.recoveries + (isRecoveryKind ? 1 : 0),
    adsSkipped: (existing.adsSkipped ?? 0) + (isSkippedAd ? 1 : 0),
    excludedSkipped: (existing.excludedSkipped ?? 0) + (isSkippedExcluded ? 1 : 0),
    driftRecoveries: (existing.driftRecoveries ?? 0) + (event.kind === 'drift_recovery' ? 1 : 0),
    popupsClosed: (existing.popupsClosed ?? 0) + (event.kind === 'popup_closed' ? 1 : 0),
    hourlySec: nextHourly,
  };

  let nextRecentNotes = state.recentNotes;
  if (event.noteTitle && (event.kind === 'video' || event.kind === 'image_note')) {
    const note: RealScannedNote = {
      id: `rn-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
      title: event.noteTitle,
      type: event.kind === 'video' ? 'video' : 'image',
      matchedKeyword: event.matchedKeyword ?? null,
      isAdOrLive: false,
      status: 'viewed',
      dwellSec: dwell || undefined,
      photosFlipped: event.photosFlipped,
      timestamp: event.timestamp || now.toTimeString().slice(0, 8),
    };
    nextRecentNotes = [note, ...state.recentNotes.filter((n) => n.title !== event.noteTitle)].slice(
      0,
      120
    );
  } else if (event.noteTitle && event.kind === 'skipped_note') {
    const alreadyRecorded = state.recentNotes.some(
      (n) => n.title === event.noteTitle && n.status === 'skipped'
    );
    if (!alreadyRecorded) {
      const note: RealScannedNote = {
        id: `rn-skip-${now.getTime()}-${Math.random().toString(36).slice(2, 5)}`,
        title: event.noteTitle,
        type: event.noteType ?? 'image',
        matchedKeyword: event.matchedKeyword ?? null,
        isAdOrLive: Boolean(event.isAdOrLive),
        status: 'skipped',
        skipReason: event.skipReason || (event.isAdOrLive ? '广告/直播过滤' : '策略跳过'),
        timestamp: event.timestamp || now.toTimeString().slice(0, 8),
      };
      nextRecentNotes = [note, ...state.recentNotes].slice(0, 120);
    }
  }

  const countsDwell =
    dwell > 0 && (event.kind === 'video' || event.kind === 'image_note' || event.kind === 'swipe');

  return {
    days: {
      ...state.days,
      [dateKey]: nextBucket,
    },
    totalDwellSamples: state.totalDwellSamples + (countsDwell ? 1 : 0),
    totalDwellSumSec: Math.round((state.totalDwellSumSec + (countsDwell ? dwell : 0)) * 10) / 10,
    recentNotes: nextRecentNotes,
  };
}

export function getTodaySummary(state: RealTelemetryState, now = new Date()) {
  const key = getTodayDateKey(now);
  const bucket = state.days[key] ?? createEmptyDailyBucket(key);
  const watchedMin = Math.floor(bucket.watchedSec / 60);
  const avgDwellSec =
    state.totalDwellSamples > 0
      ? Math.round((state.totalDwellSumSec / state.totalDwellSamples) * 10) / 10
      : 0;
  const hourlyMinutes = bucket.hourlySec.map((sec) => Math.round((sec / 60) * 10) / 10);

  return {
    watchedSec: bucket.watchedSec,
    watchedMin,
    swipesToday: bucket.swipes,
    videosWatched: bucket.videosWatched,
    imageNotesRead: bucket.imageNotesRead,
    photosFlipped: bucket.photosFlipped,
    recoveriesToday: bucket.recoveries,
    adsSkippedToday: bucket.adsSkipped ?? 0,
    excludedSkippedToday: bucket.excludedSkipped ?? 0,
    driftRecoveriesToday: bucket.driftRecoveries ?? 0,
    popupsClosedToday: bucket.popupsClosed ?? 0,
    avgDwellSec,
    hourlyMinutes,
  };
}

export function getPrecisionSummary(state: RealTelemetryState, now = new Date()): PrecisionSummary {
  const key = getTodayDateKey(now);
  const bucket = state.days[key] ?? createEmptyDailyBucket(key);
  const viewedNotes = state.recentNotes.filter((n) => n.status === 'viewed');
  const skippedNotes = state.recentNotes.filter((n) => n.status === 'skipped');
  const keywordHitCount = viewedNotes.filter((n) => Boolean(n.matchedKeyword)).length;
  const keywordHitRatePct =
    viewedNotes.length > 0 ? Math.round((keywordHitCount / viewedNotes.length) * 100) : 0;

  return {
    viewedTotal: viewedNotes.length,
    videosWatched: viewedNotes.filter((n) => n.type === 'video').length,
    imageNotesRead: viewedNotes.filter((n) => n.type === 'image').length,
    keywordHitCount,
    keywordHitRatePct,
    skippedTotal: skippedNotes.length,
    adsSkipped: Math.max(
      bucket.adsSkipped ?? 0,
      skippedNotes.filter((n) => n.isAdOrLive).length
    ),
    excludedSkipped: Math.max(
      bucket.excludedSkipped ?? 0,
      skippedNotes.filter((n) => !n.isAdOrLive && n.skipReason?.includes('排除词')).length
    ),
    driftRecoveries: bucket.driftRecoveries ?? 0,
    popupsClosed: bucket.popupsClosed ?? 0,
  };
}

export function getKeywordHitStats(
  state: RealTelemetryState,
  configuredWords: string[] = []
): KeywordHitStat[] {
  const map = new Map<
    string,
    { viewedCount: number; dwellSum: number; dwellSamples: number; videoCount: number; imageCount: number }
  >();

  for (const w of configuredWords) {
    const trimmed = w.trim();
    if (trimmed) {
      map.set(trimmed, { viewedCount: 0, dwellSum: 0, dwellSamples: 0, videoCount: 0, imageCount: 0 });
    }
  }

  for (const note of state.recentNotes) {
    if (note.status !== 'viewed' || !note.matchedKeyword) continue;
    const kw = note.matchedKeyword;
    const cur = map.get(kw) ?? {
      viewedCount: 0,
      dwellSum: 0,
      dwellSamples: 0,
      videoCount: 0,
      imageCount: 0,
    };
    cur.viewedCount += 1;
    if (note.dwellSec && note.dwellSec > 0) {
      cur.dwellSum += note.dwellSec;
      cur.dwellSamples += 1;
    }
    if (note.type === 'video') cur.videoCount += 1;
    else cur.imageCount += 1;
    map.set(kw, cur);
  }

  return Array.from(map.entries())
    .map(([word, stat]) => ({
      word,
      viewedCount: stat.viewedCount,
      avgDwellSec:
        stat.dwellSamples > 0 ? Math.round((stat.dwellSum / stat.dwellSamples) * 10) / 10 : 0,
      videoCount: stat.videoCount,
      imageCount: stat.imageCount,
    }))
    .sort((a, b) => b.viewedCount - a.viewedCount || b.avgDwellSec - a.avgDwellSec);
}

export function formatWatchedNotesCsv(notes: RealScannedNote[]): string {
  const header = '时间,状态,类型,标题,命中关键词,停留秒数,翻图页数,跳过原因';
  const rows = notes.map((n) => {
    const safeTitle = `"${n.title.replace(/"/g, '""')}"`;
    const safeReason = `"${(n.skipReason ?? '').replace(/"/g, '""')}"`;
    const safeKw = `"${(n.matchedKeyword ?? '').replace(/"/g, '""')}"`;
    const statusLabel = n.status === 'viewed' ? '已观看' : n.status === 'skipped' ? '已跳过' : '已识别';
    const typeLabel = n.type === 'video' ? '视频' : '图文';
    return `${n.timestamp},${statusLabel},${typeLabel},${safeTitle},${safeKw},${n.dwellSec ?? ''},${n.photosFlipped ?? ''},${safeReason}`;
  });
  return [header, ...rows].join('\n');
}

export function getLast7DaysReport(
  state: RealTelemetryState,
  now = new Date()
): RealSevenDaySummary {
  const points: RealSevenDayPoint[] = [];
  let totalSec = 0;
  let totalSwipes = 0;
  let totalRecoveries = 0;
  let videosWatched = 0;
  let imageNotesRead = 0;

  for (let offset = 6; offset >= 0; offset--) {
    const dt = new Date(now);
    dt.setDate(now.getDate() - offset);
    const key = getTodayDateKey(dt);
    const bucket = state.days[key];
    const sec = bucket?.watchedSec ?? 0;
    const hours = Math.round((sec / 3600) * 100) / 100;
    totalSec += sec;
    totalSwipes += bucket?.swipes ?? 0;
    totalRecoveries += bucket?.recoveries ?? 0;
    videosWatched += bucket?.videosWatched ?? 0;
    imageNotesRead += bucket?.imageNotesRead ?? 0;

    points.push({
      dateKey: key,
      day: String(dt.getDate()),
      hours,
      isToday: offset === 0,
    });
  }

  const totalNotes = videosWatched + imageNotesRead;
  const videoPct = totalNotes > 0 ? Math.round((videosWatched / totalNotes) * 100) : 0;
  const imagePct = totalNotes > 0 ? 100 - videoPct : 0;
  const avgDwellSec =
    state.totalDwellSamples > 0
      ? Math.round((state.totalDwellSumSec / state.totalDwellSamples) * 10) / 10
      : 0;

  return {
    points,
    totalHours: Math.round((totalSec / 3600) * 10) / 10,
    totalSwipes,
    avgDwellSec,
    totalRecoveries,
    videosWatched,
    imageNotesRead,
    videoPct,
    imagePct,
  };
}
