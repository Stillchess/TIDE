export interface RealScannedNote {
  id: string;
  title: string;
  type: 'video' | 'image';
  matchedKeyword: string | null;
  isAdOrLive: boolean;
  status: 'viewed' | 'detected' | 'skipped';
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
  event: {
    kind: 'video' | 'image_note' | 'swipe' | 'photo_flip' | 'recovery';
    dwellSec?: number;
    photosFlipped?: number;
    noteTitle?: string;
    matchedKeyword?: string | null;
    timestamp?: string;
  },
  now = new Date()
): RealTelemetryState {
  const dateKey = getTodayDateKey(now);
  const hour = now.getHours();
  const existing = state.days[dateKey] ?? createEmptyDailyBucket(dateKey);
  const nextHourly = existing.hourlySec.length === 24 ? [...existing.hourlySec] : Array.from({ length: 24 }, () => 0);

  const dwell = Math.max(0, Number(event.dwellSec || 0));
  if (dwell > 0) {
    nextHourly[hour] = Math.round((nextHourly[hour] + dwell) * 10) / 10;
  }

  const nextBucket: RealDailyBucket = {
    ...existing,
    watchedSec: Math.round((existing.watchedSec + dwell) * 10) / 10,
    swipes: existing.swipes + (event.kind === 'swipe' ? 1 : 0),
    videosWatched: existing.videosWatched + (event.kind === 'video' ? 1 : 0),
    imageNotesRead: existing.imageNotesRead + (event.kind === 'image_note' ? 1 : 0),
    photosFlipped:
      existing.photosFlipped +
      (event.kind === 'photo_flip' ? 1 : Math.max(0, Math.round(event.photosFlipped || 0))),
    recoveries: existing.recoveries + (event.kind === 'recovery' ? 1 : 0),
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
    nextRecentNotes = [note, ...state.recentNotes.filter((n) => n.title !== event.noteTitle)].slice(0, 40);
  }

  const countsDwell = dwell > 0 && (event.kind === 'video' || event.kind === 'image_note' || event.kind === 'swipe');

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
    avgDwellSec,
    hourlyMinutes,
  };
}

export function getLast7DaysReport(state: RealTelemetryState, now = new Date()): RealSevenDaySummary {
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
