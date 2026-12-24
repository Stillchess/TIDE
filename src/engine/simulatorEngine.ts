import { AuthScopes, NoteFeedSample, TideConfig } from './types';

export interface SwipeGestureTrace {
  id: string;
  startX: number; // 0-100 (% of phone screen width)
  startY: number; // 0-100 (% of phone screen height)
  ctrlX: number;
  ctrlY: number;
  endX: number;
  endY: number;
  durationMs: number;
  screenFraction: number;
  svgPath: string;
  pixelSummary: string;
}

export interface SimulatorStepPlan {
  note: NoteFeedSample;
  plannedDwellSec: number;
  skippedAsAd: boolean;
  imageSlideCount: number;
  willLike: boolean;
  willCollect: boolean;
  gesture: SwipeGestureTrace;
  traceLines: { selector: string; detail: string }[];
}

function seededFloat(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Generates a realistic thumb-swipe quadratic Bezier trajectory across a 1080x2400 Android screen.
 */
export function buildSwipeGestureTrace(
  durationMs: number,
  humanBezierJitter: boolean,
  seed: number
): SwipeGestureTrace {
  const r1 = seededFloat(seed + 1);
  const r2 = seededFloat(seed + 2);
  const r3 = seededFloat(seed + 3);
  const r4 = seededFloat(seed + 4);

  const clampedDuration = Math.max(200, Math.min(1200, Math.round(durationMs)));
  const durationJitter = humanBezierJitter ? Math.round((r1 - 0.5) * 90) : 0;
  const effectiveDuration = Math.max(200, Math.min(1200, clampedDuration + durationJitter));

  const startX = humanBezierJitter ? Math.round(48 + r2 * 14) : 50; // right-thumb bias 48-62%
  const startY = humanBezierJitter ? Math.round(74 + r3 * 8) : 78;
  const endX = humanBezierJitter ? Math.round(startX - 8 + r4 * 12) : 50;
  const endY = humanBezierJitter ? Math.round(18 + r1 * 10) : 22;

  const midX = (startX + endX) / 2;
  const midY = (startY + endY) / 2;
  const curveOffset = humanBezierJitter ? Math.round((r3 - 0.5) * 18) : 0;
  const ctrlX = Math.max(12, Math.min(88, Math.round(midX + curveOffset)));
  const ctrlY = Math.round(midY);

  const screenFraction = Math.round(((startY - endY) / 100) * 100) / 100;

  const pxStartX = Math.round((startX / 100) * 1080);
  const pxStartY = Math.round((startY / 100) * 2400);
  const pxEndX = Math.round((endX / 100) * 1080);
  const pxEndY = Math.round((endY / 100) * 2400);

  return {
    id: `gesture-${seed}-${effectiveDuration}`,
    startX,
    startY,
    ctrlX,
    ctrlY,
    endX,
    endY,
    durationMs: effectiveDuration,
    screenFraction,
    svgPath: `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`,
    pixelSummary: `(${pxStartX},${pxStartY})→(${pxEndX},${pxEndY}) · ${effectiveDuration}ms`,
  };
}

/**
 * Filters built-in Xiaohongshu feed notes by search query and category tab.
 */
export function filterXhsNotes(
  notes: NoteFeedSample[],
  query: string,
  category: string
): NoteFeedSample[] {
  const trimmed = query.trim().toLowerCase();
  return notes.filter((note) => {
    const matchesCategory =
      !category ||
      category === '推荐' ||
      note.category === category ||
      note.tags.some((t) => t.includes(category));
    if (!matchesCategory) return false;
    if (!trimmed) return true;
    const haystack = `${note.title} ${note.author} ${note.tags.join(' ')} ${note.description ?? ''}`.toLowerCase();
    return haystack.includes(trimmed);
  });
}

/**
 * Computes the complete automation step plan for a note inside the real-device simulator.
 */
export function computeSimulatorStepPlan(
  note: NoteFeedSample,
  config: TideConfig,
  authScopes: AuthScopes,
  seed: number
): SimulatorStepPlan {
  const rDwell = seededFloat(seed + 11);
  const rFlip = seededFloat(seed + 17);
  const rLike = seededFloat(seed + 23);
  const rCollect = seededFloat(seed + 29);

  const skippedAsAd = Boolean(note.isAd && config.skipLiveAndAds);
  const dwellSpan = Math.max(1, config.maxDwellSec - config.minDwellSec);
  const plannedDwellSec = skippedAsAd
    ? 1.5
    : Math.round((config.minDwellSec + rDwell * dwellSpan) * 10) / 10;

  const maxGallery = note.galleryImages?.length ?? 4;
  const imageSlideCount =
    note.type === 'image' && !skippedAsAd
      ? Math.min(
          maxGallery,
          Math.max(
            config.imageFlipMin,
            Math.round(
              config.imageFlipMin +
                rFlip * Math.max(0, config.imageFlipMax - config.imageFlipMin)
            )
          )
        )
      : 1;

  const allowInteract = authScopes.interact && !skippedAsAd;
  const willLike =
    allowInteract &&
    config.interactions.like.enabled &&
    rLike * 100 < config.interactions.like.probability;
  const willCollect =
    allowInteract &&
    config.interactions.collect.enabled &&
    rCollect * 100 < config.interactions.collect.probability;

  const gesture = buildSwipeGestureTrace(
    skippedAsAd ? Math.min(300, config.swipeDurationMs) : config.swipeDurationMs,
    config.humanBezierJitter,
    seed
  );

  const traceLines: { selector: string; detail: string }[] = [
    {
      selector: '#xhs_feed_container',
      detail: `识别笔记「${note.title.slice(0, 14)}…」(${note.type === 'video' ? '视频' : '图文'})`,
    },
  ];

  if (skippedAsAd) {
    traceLines.push({
      selector: '[text="赞助/广告"]',
      detail: `命中广告过滤规则 · 快速上滑跳过 ${gesture.pixelSummary}`,
    });
  } else {
    traceLines.push({
      selector: note.type === 'video' ? '#video_player_surface' : '#note_image_pager',
      detail:
        note.type === 'image'
          ? `预计翻阅 ${imageSlideCount} 张图片 · 停留 ${plannedDwellSec}s`
          : `拟人观看视频 · 停留 ${plannedDwellSec}s`,
    });
    if (willLike || willCollect) {
      traceLines.push({
        selector: willLike ? '#btn_like_heart' : '#btn_collect_star',
        detail: `已授权互动：${[willLike ? '点赞' : null, willCollect ? '收藏' : null].filter(Boolean).join(' + ')}`,
      });
    }
    traceLines.push({
      selector: 'AccessibilityGesture',
      detail: `拟人上滑 ${gesture.screenFraction} 屏 · ${gesture.pixelSummary}`,
    });
  }

  return {
    note,
    plannedDwellSec,
    skippedAsAd,
    imageSlideCount,
    willLike,
    willCollect,
    gesture,
    traceLines,
  };
}

/**
 * Returns true when the user drags the simulated security captcha slider to the unlock zone.
 */
export function resolveCaptchaDragProgress(progressPercent: number): boolean {
  return progressPercent >= 85;
}
