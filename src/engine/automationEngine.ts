import {
  AuditLogCategory,
  AuditLogEntry,
  AuthScopes,
  ConfigValidationResult,
  CycleOutcome,
  NoteFeedSample,
  PacePresetId,
  TideConfig,
} from './types';
import { DEMO_NOTES_FEED, PACE_PRESETS } from './presets';

export function validateTideConfig(config: TideConfig): ConfigValidationResult {
  const errors: Record<string, string> = {};

  if (!Number.isFinite(config.swipeDurationMs) || config.swipeDurationMs < 200 || config.swipeDurationMs > 1200) {
    errors.swipeDurationMs = '滑动耗时需在 200ms 至 1200ms 之间';
  }
  if (!Number.isFinite(config.minDwellSec) || config.minDwellSec < 2 || config.minDwellSec > 60) {
    errors.minDwellSec = '最短停留时间需在 2 至 60 秒之间';
  }
  if (!Number.isFinite(config.maxDwellSec) || config.maxDwellSec < 3 || config.maxDwellSec > 120) {
    errors.maxDwellSec = '最长停留时间需在 3 至 120 秒之间';
  }
  if (config.minDwellSec > config.maxDwellSec) {
    errors.dwellRange = '最短停留时间不能大于最长停留时间';
  }
  if (config.swipeIntervalMinSec > config.swipeIntervalMaxSec) {
    errors.swipeInterval = '最短滑动间隔不能大于最长滑动间隔';
  }
  if (config.dailyMaxHours !== 0 && (config.dailyMaxHours < 0.5 || config.dailyMaxHours > 24)) {
    errors.dailyMaxHours = '单日观看上限需设为 0（不限时长）或 0.5 至 24 小时之间';
  }
  if (config.dailyMaxSwipes !== 0 && (config.dailyMaxSwipes < 20 || config.dailyMaxSwipes > 5000)) {
    errors.dailyMaxSwipes = '单日滑动上限需设为 0（不限）或 20 至 5000 次之间';
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
  };
}

export function detectPacePreset(config: Pick<TideConfig, 'swipeDurationMs' | 'minDwellSec' | 'maxDwellSec'>): PacePresetId {
  const hit = PACE_PRESETS.find(
    (p) =>
      Math.abs(p.swipeDurationMs - config.swipeDurationMs) <= 15 &&
      p.minDwellSec === config.minDwellSec &&
      p.maxDwellSec === config.maxDwellSec
  );
  return hit ? hit.id : 'custom';
}

export function formatClockTimer(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
}

export function formatHoursMins(totalMin: number): { hours: number; mins: number; label: string } {
  const safe = Math.max(0, Math.round(totalMin));
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  return {
    hours,
    mins,
    label: hours > 0 ? `${hours}h${String(mins).padStart(2, '0')}m` : `${mins}m`,
  };
}

export function formatTimeStamp(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function computeQuotaStats(watchedMin: number, dailyMaxHours: number): {
  usedPercent: number;
  remainingMin: number;
  isUnlimited: boolean;
} {
  if (!Number.isFinite(dailyMaxHours) || dailyMaxHours <= 0) {
    return { usedPercent: 0, remainingMin: 0, isUnlimited: true };
  }
  const capMin = Math.max(1, dailyMaxHours * 60);
  const usedPercent = Math.min(100, Math.round((watchedMin / capMin) * 100));
  const remainingMin = Math.max(0, Math.round(capMin - watchedMin));
  return { usedPercent, remainingMin, isUnlimited: false };
}

export function simulateTideCycle(
  config: TideConfig,
  authScopes: AuthScopes,
  stepIndex: number,
  feed: NoteFeedSample[] = DEMO_NOTES_FEED,
  rng: () => number = Math.random
): CycleOutcome {
  const note = feed[stepIndex % feed.length];
  const activeKeywords = config.keywords.map((k) => k.word);
  const matchedKeyword =
    activeKeywords.find((w) => `${note.title} ${note.tags.join(' ')}`.includes(w)) ||
    activeKeywords[stepIndex % Math.max(1, activeKeywords.length)] ||
    config.niche;

  const jitter = config.humanBezierJitter ? 0.85 + rng() * 0.3 : 1;
  const swipeDurationMs = Math.min(1400, Math.max(180, Math.round(config.swipeDurationMs * jitter)));
  const swipeScreenFraction = Math.round((0.52 + rng() * 0.22) * 100) / 100;

  const skippedAsAd = Boolean(config.skipLiveAndAds && note.isAd);

  const safeMin = Math.min(config.minDwellSec, config.maxDwellSec);
  const safeMax = Math.max(config.minDwellSec, config.maxDwellSec);
  const plannedDwellSec = skippedAsAd
    ? 1.2
    : Math.round((safeMin + rng() * (safeMax - safeMin)) * 10) / 10;

  const imagePagesFlipped =
    note.type === 'image' && !skippedAsAd
      ? Math.max(
          1,
          Math.round(config.imageFlipMin + rng() * Math.max(0, config.imageFlipMax - config.imageFlipMin))
        )
      : 0;

  // Interactions only allowed when explicitly authorized!
  const allowInteract = authScopes.interact && !skippedAsAd;
  const didLike =
    allowInteract &&
    config.interactions.like.enabled &&
    rng() * 100 < config.interactions.like.probability;
  const didCollect =
    allowInteract &&
    config.interactions.collect.enabled &&
    rng() * 100 < config.interactions.collect.probability;

  return {
    note,
    matchedKeyword,
    swipeDurationMs,
    swipeScreenFraction,
    plannedDwellSec,
    imagePagesFlipped,
    didLike,
    didCollect,
    skippedAsAd,
  };
}

export function filterAuditLogs(
  logs: AuditLogEntry[],
  category: AuditLogCategory | 'all',
  searchQuery: string
): AuditLogEntry[] {
  const q = searchQuery.trim().toLowerCase();
  return logs.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    return `${entry.timestamp} ${entry.tag} ${entry.message}`.toLowerCase().includes(q);
  });
}

export function formatAuditLogsCsv(logs: AuditLogEntry[]): string {
  const header = '时间,标签,分类,详情';
  const rows = logs.map((l) =>
    [l.timestamp, l.tag, l.category, `"${l.message.replace(/"/g, '""')}"`].join(',')
  );
  return [header, ...rows].join('\n');
}

export function buildBezierPreviewPath(swipeDurationMs: number, jitter: boolean): string {
  const speedRatio = Math.min(1, Math.max(0, (1200 - swipeDurationMs) / 1000));
  const c1x = Math.round(40 + (1 - speedRatio) * 52);
  const c1y = jitter ? 54 : 58;
  const c2x = Math.round(138 - speedRatio * 48);
  const c2y = jitter ? 14 : 10;
  return `M 16 58 C ${c1x} ${c1y}, ${c2x} ${c2y}, 224 12`;
}

/**
 * Splits a user-entered string of one or multiple terms separated by
 * Chinese/English commas, enumeration commas (、), slashes (/／), semicolons, pipes, or newlines.
 * Preserves internal spaces inside multi-word terms like "AI 工具" and deduplicates.
 */
export function parseBatchTerms(raw: string, existing: string[] = []): string[] {
  const seen = new Set(existing.map((w) => w.trim()).filter(Boolean));
  const result: string[] = [];
  for (const part of raw.split(/[、,，;；/／|\r\n]+/)) {
    const cleaned = part.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    result.push(cleaned);
  }
  return result;
}

/**
 * Formats niche + subNiche concisely for badges/headers so bulk sub-directions never overflow.
 */
export function formatNicheDisplay(niche: string, subNiche: string): string {
  const main = niche.trim() || '未命名赛道';
  const subs = parseBatchTerms(subNiche);
  if (subs.length === 0) return main;
  if (subs.length === 1) return `${main} · ${subs[0]}`;
  return `${main} · ${subs[0]} 等 ${subs.length} 个细分`;
}

/**
 * Returns true if `words` is an untouched copy of a different built-in niche preset's defaultWords.
 * Prevents stale keywords from a previous preset (e.g. 美食's "一人食") from polluting a custom niche (e.g. 宠物).
 */
export function isStaleOtherPresetKeywords(
  words: string[],
  targetNicheId: string,
  builtInPresets: { id: string; defaultWords: string[] }[]
): boolean {
  if (words.length === 0) return false;
  return builtInPresets.some(
    (preset) =>
      preset.id !== targetNicheId &&
      preset.defaultWords.length === words.length &&
      preset.defaultWords.every((w, i) => w === words[i])
  );
}

