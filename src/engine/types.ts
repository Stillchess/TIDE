export type TideNavTab =
  | 'overview'
  | 'simulator'
  | 'strategy'
  | 'niche'
  | 'pace'
  | 'interact'
  | 'live'
  | 'logs'
  | 'alerts'
  | 'devices';

export type TaskStatus = 'idle' | 'running' | 'paused';

export type PacePresetId = 'gentle' | 'standard' | 'active' | 'custom';

export type AuditLogCategory = 'action' | 'exception' | 'recovery' | 'interact' | 'system';

export type AuditTagType = '滑动' | '图文' | '恢复' | '异常' | '互动' | '启动' | '任务' | '停留';

export interface AuthScopes {
  watch: boolean;
  search: boolean;
  interact: boolean;
  authCode: string;
  organization: string;
  validRange: string;
  remainingDays: number;
}

export interface KeywordItem {
  id: string;
  word: string;
  status: 'active' | 'queued' | 'low';
  avgDwellSec: number;
  viewedCount: number;
  videoRatio: number; // 0-100
}

export interface EntryWeights {
  search: number;
  topic: number;
  peer: number;
  feed: number;
}

export interface InteractionRule {
  enabled: boolean;
  probability: number;
  dailyCap: number;
  meta: string;
}

export interface InteractionConfig {
  like: InteractionRule;
  collect: InteractionRule;
  comment: InteractionRule;
  follow: InteractionRule;
  watchFiveSecFirst: boolean;
  verifyNicheFirst: boolean;
  writeAuditLog: boolean;
}

export interface ExceptionPolicy {
  id: string;
  title: string;
  detail: string;
  badge: string;
  mode: 'auto' | 'wait';
  icon: string;
  enabled: boolean;
}

export type VideoWatchPolicy = 'range' | 'full' | 'percent';
export type ImageReadPolicy = 'partial' | 'full' | 'percent';
export type UserTakeoverMode = 'pause_until_resume' | 'auto_resume';

export interface TideConfig {
  niche: string;
  subNiche: string;
  accountHandle: string;
  appVersion: string;
  keywords: KeywordItem[];
  excludeWords: string[];
  entryWeights: EntryWeights;
  videoRatio: number; // 0-100; imageRatio = 100 - videoRatio
  skipLiveAndAds: boolean;
  deduplicateNotes: boolean;
  strictKeywordMatch?: boolean;

  // Pace & Caps (S4)
  swipeDurationMs: number; // 200-1200ms
  humanBezierJitter: boolean;
  minDwellSec: number; // 2-60
  maxDwellSec: number; // 3-120
  minWatchSec: number;
  videoWatchPolicy: VideoWatchPolicy;
  videoWatchPercent: number; // 20-100
  videoFullWatchMaxSec: number; // 30-600 safety cap for full/percent watch
  swipeIntervalMinSec: number;
  swipeIntervalMaxSec: number;
  imageFlipMin: number;
  imageFlipMax: number;
  imageReadPolicy: ImageReadPolicy;
  imageReadPercent: number; // 25-100
  commentReadEnabled: boolean;
  commentScrollCount: number; // 1-8 multi-segment comment scrolls
  commentScrollDwellSec: number; // 2-10s dwell per comment scroll
  pauseOnAutoPlay: boolean;
  dailyMaxHours: number; // 1-8
  hourlyMaxMinutes: number;
  dailyMaxSwipes: number;
  restEveryMinutes: number;
  restDurationMinutes: number;
  nightQuietEnabled: boolean;
  nightQuietWindow: string;

  // Safety & Exception extras
  stopOnCapReached: boolean;
  remoteCircuitBreaker: boolean;
  undoMisclick: boolean;
  userTakeoverMode: UserTakeoverMode;
  userTakeoverAutoResumeSec: number; // 10-120s idle wait before auto-resume when auto_resume enabled
  screenshotEvidence: boolean;
  localOnlyStorage: boolean;

  // High-risk Interactions (S5)
  interactions: InteractionConfig;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  tag: AuditTagType;
  category: AuditLogCategory;
  message: string;
}

export interface AlertItem {
  id: string;
  severity: 'high' | 'medium' | 'resolved';
  title: string;
  description: string;
  primaryAction?: string;
  secondaryAction?: string;
  dismissed?: boolean;
  handledNote?: string;
}

export interface PermissionItem {
  id: string;
  step: number;
  title: string;
  description: string;
  granted: boolean;
}

export interface DeviceUnit {
  id: string;
  name: string;
  slot: string;
  status: 'running' | 'idle' | 'offline';
  account: string;
  nicheLabel: string;
  activity: string;
  watchedMin: number;
  dailyCapMin: number;
  swipes: number;
  avgDwellSec: number;
  osInfo: string;
}

export interface NoteCommentItem {
  id: string;
  user: string;
  text: string;
  time: string;
  likes: number;
  location: string;
}

export interface NoteFeedSample {
  id: string;
  title: string;
  author: string;
  likesLabel: string;
  type: 'video' | 'image';
  durationLabel: string; // e.g. '00:38' or '6 张'
  tags: string[];
  isAd?: boolean;
  status?: 'watched' | 'current' | 'queued' | 'skipped';
  coverImage?: string;
  galleryImages?: string[];
  category?: string;
  likesCount?: number;
  collectsCount?: number;
  commentsCount?: number;
  videoLengthSec?: number;
  description?: string;
  location?: string;
  comments?: NoteCommentItem[];
}

export interface DailyTrendPoint {
  day: string;
  hours: number;
  isToday?: boolean;
}

export interface CycleOutcome {
  note: NoteFeedSample;
  matchedKeyword: string;
  swipeDurationMs: number;
  swipeScreenFraction: number;
  plannedDwellSec: number;
  imagePagesFlipped: number;
  didLike: boolean;
  didCollect: boolean;
  skippedAsAd: boolean;
}

export interface ConfigValidationResult {
  valid: boolean;
  errors: Record<string, string>;
}
