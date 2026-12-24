import { AdbSwipeCommand } from './realDeviceBridge';
import { TideConfig } from './types';

export type RealDeviceWorkflowMode = 'smart_mixed' | 'video_stream' | 'image_notes';

export type RealPageType =
  | 'feed'
  | 'video_detail'
  | 'image_note'
  | 'author_profile'
  | 'search_wrong_tab'
  | 'ai_answer'
  | 'popup'
  | 'ad_or_live'
  | 'captcha'
  | 'other_app'
  | 'unknown';

export interface ScreenNodeInfo {
  text: string;
  contentDesc: string;
  resourceId: string;
  className: string;
  packageName: string;
  clickable: boolean;
  bounds: [number, number, number, number];
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export interface DetectedNoteCard {
  title: string;
  type: 'video' | 'image';
  isAdOrLive: boolean;
  matchedKeyword: string | null;
  excludedReason: string | null;
  durationSec?: number;
  durationLabel?: string;
  totalPages?: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

export interface VideoDurationInfo {
  currentSec?: number;
  totalSec: number;
  label: string;
}

export type NoteScrollZone = 'carousel' | 'body_text' | 'comments';

export interface ScreenInspectionResult {
  pageType: RealPageType;
  summary: string;
  foregroundPackage: string;
  popupDismissTarget?: { label: string; x: number; y: number };
  isMisclickSheet?: boolean;
  hasAiSummaryCard?: boolean;
  wrongSearchTabName?: string;
  hasReachedCommentsEnd?: boolean;
  noteScrollZone?: NoteScrollZone;
  commentTotalCount?: number;
  commentHeaderY?: number;
  hasLongBodyText?: boolean;
  viewportFingerprint?: string;
  imageProgress?: { current: number; total: number };
  videoDuration?: VideoDurationInfo;
  cards: DetectedNoteCard[];
  likeTarget?: { x: number; y: number };
  collectTarget?: { x: number; y: number };
  commentTarget?: { x: number; y: number };
  searchInputTarget?: { x: number; y: number };
  allTabTarget?: { x: number; y: number };
  imageTabTarget?: { x: number; y: number };
  videoTabTarget?: { x: number; y: number };
  nodeCount: number;
}

const XHS_PACKAGE = 'com.xingin.xhs';

const AI_SUMMARY_TEXT_RE =
  /ai\s*参考|参考\s*\d+\s*篇笔记生成|参考小红书与全网|由\s*ai\s*生成|以上内容由\s*ai|ai\s*生成|ai\s*总结|ai\s*回答|ai\s*整理|问点点|点点\s*ai|向点点提问|继续追问|智能总结|ai\s*助手/i;

const AI_SUMMARY_RES_RE =
  /ai_summary|ai_answer|ai_card|ai_search|diandian|ask_ai|llm_answer|aigc/i;

const NAV_STOP_WORDS = new Set([
  '首页',
  '市集',
  '购物',
  '消息',
  '我',
  '发现',
  '关注',
  '附近',
  '同城',
  '全部',
  '图文',
  '图片',
  '视频',
  '用户',
  '商品',
  '问点点',
  '综合',
  '最新',
  '最热',
  '筛选',
  '搜索',
  '大家都在搜',
  '猜你想搜',
  '历史记录',
  '返回',
  '取消',
  '直播',
]);

function seededFloat(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#10;/g, ' ')
    .replace(/&amp;/g, '&')
    .trim();
}

function parseBounds(raw: string): [number, number, number, number] | null {
  const m = raw.match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

function extractAttr(tag: string, name: string): string {
  const re = new RegExp(`${name}="([^"]*)"`, 'i');
  const m = tag.match(re);
  return m ? decodeXmlEntities(m[1]) : '';
}

/**
 * Parses common video duration strings (e.g. "3:23", "00:42", "1:05:10", "2分15秒", "45秒") into seconds.
 */
export function parseDurationToSeconds(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;

  const hms = s.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (hms) {
    const hours = Number(hms[1]);
    const mins = Number(hms[2]);
    const secs = Number(hms[3]);
    if (mins < 60 && secs < 60) {
      const total = hours * 3600 + mins * 60 + secs;
      return total > 0 ? total : null;
    }
  }

  const ms = s.match(/^(\d{1,2}):(\d{2})$/);
  if (ms) {
    const mins = Number(ms[1]);
    const secs = Number(ms[2]);
    if (secs < 60) {
      const total = mins * 60 + secs;
      return total > 0 ? total : null;
    }
  }

  const cnMinSec = s.match(/(\d{1,2})\s*分\s*(\d{1,2})\s*秒/);
  if (cnMinSec) {
    const total = Number(cnMinSec[1]) * 60 + Number(cnMinSec[2]);
    return total > 0 ? total : null;
  }

  const cnMinOnly = s.match(/(\d{1,2})\s*分钟/);
  if (cnMinOnly) {
    const total = Number(cnMinOnly[1]) * 60;
    return total > 0 ? total : null;
  }

  const cnSec = s.match(/(\d{1,3})\s*秒/);
  if (cnSec) {
    const total = Number(cnSec[1]);
    return total > 0 ? total : null;
  }

  return null;
}

/**
 * Formats seconds into compact clock notation (e.g. 42 -> "00:42", 203 -> "03:23", 3665 -> "1:01:05").
 */
export function formatSecondsToClock(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

function extractImageProgressFromNodes(
  nodes: ScreenNodeInfo[]
): { current: number; total: number } | undefined {
  for (const n of nodes) {
    for (const raw of [n.text, n.contentDesc]) {
      const s = raw.trim();
      if (!s) continue;

      const slash = s.match(/^(\d{1,2})\s*\/\s*(\d{1,2})$/);
      if (slash) {
        const current = Number(slash[1]);
        const total = Number(slash[2]);
        if (current >= 1 && total >= 2 && total <= 30 && current <= total) {
          return { current, total };
        }
      }

      const cnBoth = s.match(/第\s*(\d{1,2})\s*[张页图].{0,4}共\s*(\d{1,2})\s*[张页图]/);
      if (cnBoth) {
        const current = Number(cnBoth[1]);
        const total = Number(cnBoth[2]);
        if (current >= 1 && total >= 1 && total <= 30 && current <= total) {
          return { current, total };
        }
      }

      const cnTotal = s.match(/共\s*(\d{1,2})\s*[张页图]/);
      if (cnTotal) {
        const total = Number(cnTotal[1]);
        if (total >= 1 && total <= 30) {
          return { current: 1, total };
        }
      }
    }
  }
  return undefined;
}

function extractVideoDurationFromNodes(
  nodes: ScreenNodeInfo[],
  screenHeight: number
): VideoDurationInfo | undefined {
  // 1. Combined "00:12 / 03:23" or "0:12/3:23" pattern in text or contentDesc
  for (const n of nodes) {
    for (const raw of [n.text, n.contentDesc]) {
      const m = raw.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*\/\s*(\d{1,2}:\d{2}(?::\d{2})?)/);
      if (m) {
        const cur = parseDurationToSeconds(m[1]) ?? 0;
        const tot = parseDurationToSeconds(m[2]);
        if (tot && tot >= 2 && tot <= 7200) {
          return {
            currentSec: cur,
            totalSec: tot,
            label: formatSecondsToClock(tot),
          };
        }
      }
    }
  }

  // 2. Explicit Chinese duration label like "总时长 1分45秒" or "视频时长 03:23"
  for (const n of nodes) {
    for (const raw of [n.text, n.contentDesc]) {
      if (/(?:总时长|视频时长|时长)/.test(raw)) {
        const clock = raw.match(/\d{1,2}:\d{2}(?::\d{2})?/);
        const parsed = parseDurationToSeconds(clock ? clock[0] : raw);
        if (parsed && parsed >= 2 && parsed <= 7200) {
          return {
            totalSec: parsed,
            label: formatSecondsToClock(parsed),
          };
        }
      }
    }
  }

  // 3. Separate clock timestamps near SeekBar or tagged with duration/time resourceIds
  const seekBar = nodes.find((n) => /SeekBar/i.test(n.className));
  const clockNodes = nodes
    .map((n) => {
      const t = n.text.trim();
      const desc = n.contentDesc.trim();
      const candidate = /^\d{1,2}:\d{2}(:\d{2})?$/.test(t)
        ? t
        : /^\d{1,2}:\d{2}(:\d{2})?$/.test(desc)
          ? desc
          : '';
      if (!candidate) return null;
      const sec = parseDurationToSeconds(candidate);
      if (!sec || sec < 1 || sec > 7200) return null;
      const nearSeekBar = seekBar ? Math.abs(n.cy - seekBar.cy) < screenHeight * 0.14 : false;
      const hasTimeRes = /duration|total_time|time_total|video_time|tv_time|progress_time/i.test(
        n.resourceId
      );
      if (!nearSeekBar && !hasTimeRes && n.cy < screenHeight * 0.55) return null;
      // Ignore Android top status bar time
      if (n.cy < screenHeight * 0.08) return null;
      return { node: n, sec, hasTimeRes, nearSeekBar };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  if (clockNodes.length > 0) {
    // Prefer explicit total/duration resource-id
    const explicitTotal = clockNodes.find((c) =>
      /total|duration|max/i.test(c.node.resourceId)
    );
    if (explicitTotal) {
      const other = clockNodes.find((c) => c !== explicitTotal && c.sec <= explicitTotal.sec);
      return {
        currentSec: other?.sec,
        totalSec: explicitTotal.sec,
        label: formatSecondsToClock(explicitTotal.sec),
      };
    }

    // Pair of timestamps on the same horizontal row (left = current, right = total)
    if (clockNodes.length >= 2) {
      const sortedByX = [...clockNodes].sort((a, b) => a.node.cx - b.node.cx);
      const rightMost = sortedByX[sortedByX.length - 1];
      const leftMost = sortedByX[0];
      if (
        Math.abs(rightMost.node.cy - leftMost.node.cy) < screenHeight * 0.08 &&
        rightMost.sec >= leftMost.sec
      ) {
        return {
          currentSec: leftMost.sec,
          totalSec: rightMost.sec,
          label: formatSecondsToClock(rightMost.sec),
        };
      }
      const maxItem = [...clockNodes].sort((a, b) => b.sec - a.sec)[0];
      return {
        totalSec: maxItem.sec,
        label: formatSecondsToClock(maxItem.sec),
      };
    }

    // Single timestamp near SeekBar or with explicit time resourceId
    const single = clockNodes[0];
    if (single.nearSeekBar || single.hasTimeRes) {
      return {
        totalSec: single.sec,
        label: formatSecondsToClock(single.sec),
      };
    }
  }

  return undefined;
}

/**
 * Parses Android uiautomator XML nodes into structured geometry & text objects.
 */
export function parseXmlNodes(xml: string): ScreenNodeInfo[] {
  const nodes: ScreenNodeInfo[] = [];
  const nodeRe = /<node\b[^>]*>/g;
  let match: RegExpExecArray | null;
  while ((match = nodeRe.exec(xml)) !== null) {
    const tag = match[0];
    const bounds = parseBounds(extractAttr(tag, 'bounds'));
    if (!bounds) continue;
    const [x1, y1, x2, y2] = bounds;
    const width = Math.max(0, x2 - x1);
    const height = Math.max(0, y2 - y1);
    if (width === 0 || height === 0) continue;

    nodes.push({
      text: extractAttr(tag, 'text'),
      contentDesc: extractAttr(tag, 'content-desc'),
      resourceId: extractAttr(tag, 'resource-id'),
      className: extractAttr(tag, 'class'),
      packageName: extractAttr(tag, 'package'),
      clickable: extractAttr(tag, 'clickable') === 'true',
      bounds,
      cx: Math.round((x1 + x2) / 2),
      cy: Math.round((y1 + y2) / 2),
      width,
      height,
    });
  }
  return nodes;
}

/**
 * Classifies a real Xiaohongshu Android screen dump (from `uiautomator dump`)
 * and extracts actionable targets (popups, video vs image detail, clickable waterfall cards).
 */
export function parseAndroidUiXml(
  xml: string,
  screenWidth: number,
  screenHeight: number,
  config: TideConfig,
  foregroundPackageHint = '',
  activityName = '',
  idleBlocked = false,
  expectedDetailType?: 'video' | 'image'
): ScreenInspectionResult {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  const nodes = parseXmlNodes(xml);

  const actPkg = activityName.includes('/') ? activityName.split('/')[0] : '';
  const xhsNodesCount = nodes.filter((n) => n.packageName === XHS_PACKAGE).length;
  const detectedPkg =
    xhsNodesCount > 0
      ? XHS_PACKAGE
      : actPkg || foregroundPackageHint || nodes.find((n) => n.packageName)?.packageName || '';

  const classifyByActivity = (nodeCount: number): ScreenInspectionResult | null => {
    const actLower = activityName.toLowerCase();
    if (!actLower) return null;

    if (
      /profile|userhome|otheruser|user_profile|author_home|personalhome/.test(actLower)
    ) {
      return {
        pageType: 'author_profile',
        summary: '检测到作者/UP主主页（Activity 识别）· 将立即按返回键重定向回笔记流',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount,
      };
    }
    if (actLower.includes('index') || actLower.includes('search') || actLower.includes('home')) {
      return {
        pageType: 'feed',
        summary: '小红书发现/搜索流（画面动画中）· 将自动上滑或识别下方笔记',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount,
      };
    }
    if (
      (actLower.includes('note') && !actLower.includes('video')) ||
      (expectedDetailType === 'image' && !actLower.includes('video'))
    ) {
      return {
        pageType: 'image_note',
        summary: '小红书图文笔记页（画面渲染中）· 将按设定策略安全翻页并看评论',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount,
      };
    }
    if (actLower.includes('video') || actLower.includes('detailfeed') || idleBlocked) {
      return {
        pageType: 'video_detail',
        summary: '正在播放真实视频（画面持续渲染中）· 将按模式策略处理',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount,
      };
    }
    return null;
  };

  if (nodes.length === 0) {
    if (actPkg && actPkg !== XHS_PACKAGE) {
      return {
        pageType: 'other_app',
        summary: `当前前台并非小红书（${actPkg}），可自动重新拉起小红书`,
        foregroundPackage: actPkg,
        cards: [],
        nodeCount: 0,
      };
    }

    if (idleBlocked || activityName) {
      const byAct = classifyByActivity(0);
      if (byAct) return byAct;
      return {
        pageType: 'video_detail',
        summary: '正在播放真实视频（画面持续渲染中）· 将按模式策略处理',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount: 0,
      };
    }

    return {
      pageType: 'unknown',
      summary: '未获取到页面控件，将自动尝试安全返回定位',
      foregroundPackage: detectedPkg,
      cards: [],
      nodeCount: 0,
    };
  }

  if (detectedPkg && detectedPkg !== XHS_PACKAGE && xhsNodesCount === 0) {
    return {
      pageType: 'other_app',
      summary: `当前前台并非小红书（${detectedPkg}），可自动重新拉起小红书`,
      foregroundPackage: detectedPkg,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  const labelOf = (n: ScreenNodeInfo) => `${n.text} ${n.contentDesc}`.trim();
  const allLabels = nodes.map(labelOf).filter(Boolean);
  const actLower = activityName.toLowerCase();

  // 1. Captcha / Security Verification / Login wall -> pause safely
  const captchaHit = allLabels.find((l) =>
    /安全验证|滑动验证|向右滑动|拼图验证|请完成验证|手机号登录|一键登录|登录解锁/.test(l)
  );
  if (captchaHit) {
    return {
      pageType: 'captcha',
      summary: `检测到安全校验或登录页（「${captchaHit.slice(0, 14)}」），已触发保护暂停`,
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 2. Popups (Teen mode / Version update / Splash ad skip / Misclick feedback sheet)
  if (config.undoMisclick) {
    const misclickSheet = allLabels.some((l) =>
      /减少此类推荐|举报该笔记|屏蔽作者|内容引起不适/.test(l)
    );
    if (misclickSheet) {
      return {
        pageType: 'popup',
        isMisclickSheet: true,
        summary: '检测到误触「不感兴趣/举报」菜单，将立即按返回键撤销',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount: nodes.length,
      };
    }
  }

  const hasPopupContext = allLabels.some((l) =>
    /青少年模式|发现新版本|版本更新|升级到最新版|开启通知|隐私政策/.test(l)
  );
  const dismissNode = nodes.find((n) => {
    const l = labelOf(n);
    if (/^跳过(\s*\d+s?)?$/.test(l) || /^跳过广告$/.test(l)) return true;
    if (hasPopupContext && /^(我知道了|暂不更新|以后再说|下次再说|暂不开启|关闭|取消)$/.test(l)) {
      return true;
    }
    return false;
  });
  if (dismissNode) {
    const label = labelOf(dismissNode) || '关闭';
    return {
      pageType: 'popup',
      summary: `检测到弹窗/开屏提示，可自动点击「${label}」关闭`,
      foregroundPackage: XHS_PACKAGE,
      popupDismissTarget: { label, x: dismissNode.cx, y: dismissNode.cy },
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 3. Full-screen Live / Sponsored Ad check
  const isFullLive =
    allLabels.some((l) => /点击进入直播间|送礼物|连麦|正在直播/.test(l)) &&
    !allLabels.some((l) => l === '首页' || l === '发现');
  if (isFullLive) {
    return {
      pageType: 'ad_or_live',
      summary: '当前处于直播间或广告推广页，将按策略自动跳过',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // Search bar target if present
  const searchNode = nodes.find(
    (n) =>
      n.cy < h * 0.16 &&
      (/搜索/.test(labelOf(n)) || /search/i.test(n.resourceId))
  );
  const searchInputTarget = searchNode ? { x: searchNode.cx, y: searchNode.cy } : undefined;

  // Like / Collect / Comment targets if on detail page
  const likeNode = nodes.find((n) => /点赞|赞\s*\d|喜欢/.test(labelOf(n)) && n.cy > h * 0.45);
  const collectNode = nodes.find((n) => /收藏/.test(labelOf(n)) && n.cy > h * 0.45);
  const commentNode = nodes.find(
    (n) =>
      n.cy > h * 0.5 &&
      (/评论/.test(labelOf(n)) || /comment_icon|comment_btn|tv_comment/i.test(n.resourceId)) &&
      !/说点什么|善语结善缘|爱评论的人/.test(labelOf(n))
  );
  const hasReachedCommentsEnd = allLabels.some((l) =>
    /到底了|已经到底|没有更多评论|没有更多了|暂无评论|暂时还没有评论|还没有评论|抢首评|快来抢沙发|快来发表你的评论|THE END/i.test(
      l
    )
  );
  const commentTotalCount = parseCommentTotalCount(allLabels);
  const viewportFingerprint = computeViewportFingerprint(nodes, h);

  // Locate Xiaohongshu comment section anchor ("共 X 条评论" or inline comment box "留下你的想法吧 / 让大家听到你的声音")
  const commentHeaderNode = nodes.find((n) => {
    const l = labelOf(n);
    return (
      n.cy > h * 0.08 &&
      n.cy < h * 0.94 &&
      (/共\s*\d+(?:\.\d+)?\s*(?:万|w|k|千)?\s*条?评论/i.test(l) ||
        /^(暂无评论|还没有评论|暂时还没有评论)$/.test(l))
    );
  });
  const inlineCommentInputNode = nodes.find((n) => {
    const l = labelOf(n);
    return (
      n.cy > h * 0.12 &&
      n.cy < h * 0.90 &&
      /留下你的想法吧|让大家听到你的声音|爱评论的人运气都不差|善语结善缘/.test(l)
    );
  });
  const commentAnchorNode = commentHeaderNode || inlineCommentInputNode;
  const commentHeaderY = commentAnchorNode ? commentAnchorNode.cy : undefined;

  // Detect visible actual comment rows (reply buttons, "首评", IP timestamps like "10-31 北京 回复")
  const commentItemSignals = nodes.filter((n) => {
    const l = labelOf(n);
    if (n.cy <= h * 0.14 || n.cy >= h * 0.92) return false;
    return (
      /\d{1,2}-\d{1,2}\s+[^\s]{2,6}\s+回复/.test(l) ||
      /^(回复|首评|作者赞过|展开\s*\d+\s*条回复|展开更多回复)$/.test(l) ||
      /展开\s*\d+\s*条回复/.test(l)
    );
  }).length;

  // Detect long post body copy (numbered paragraphs, hashtags, publish metadata, or >= 80 chars of body text)
  const bodyCandidateNodes = nodes.filter((n) => {
    const t = n.text.trim();
    if (!t || n.cy <= h * 0.12 || n.cy >= h * 0.88) return false;
    if (commentHeaderY !== undefined && n.cy >= commentHeaderY - 10) return false;
    if (/^(说点什么|留下你的想法|让大家听到|关注|立即关注|不喜欢|赞|收藏|评论|分享)$/.test(t)) {
      return false;
    }
    return t.length >= 16;
  });
  const bodyCharsVisible = bodyCandidateNodes.reduce((sum, n) => sum + n.text.trim().length, 0);
  const hasBodyMetaSignals = nodes.some((n) => {
    const l = labelOf(n);
    if (n.cy <= h * 0.12 || n.cy >= h * 0.88) return false;
    if (commentHeaderY !== undefined && n.cy >= commentHeaderY) return false;
    return (
      /大家都在发|编辑于|\d{1,2}月\d{1,2}日\s+[\u4e00-\u9fa5]{2,5}|#[\u4e00-\u9fa5A-Za-z0-9]{2,}/.test(
        l
      ) || /^不喜欢$/.test(l)
    );
  });
  const hasLongBodyText = bodyCharsVisible >= 65 || (bodyCharsVisible >= 30 && hasBodyMetaSignals);

  // Classify which vertical section of an image note is currently dominating the viewport:
  // - 'comments': comment header is in upper/mid screen (<= 66% height), OR actual comment replies / end-of-comments are visible
  // - 'body_text': post body text dominates the screen (including when "共 X 条评论" barely peeks at bottom > 66%)
  // - 'carousel': still at top of note viewing image gallery
  let noteScrollZone: NoteScrollZone = 'carousel';
  if (
    hasReachedCommentsEnd ||
    commentItemSignals >= 1 ||
    (commentHeaderY !== undefined && commentHeaderY <= h * 0.66)
  ) {
    noteScrollZone = 'comments';
  } else if (
    hasLongBodyText ||
    hasBodyMetaSignals ||
    (commentHeaderY !== undefined && commentHeaderY > h * 0.66)
  ) {
    noteScrollZone = 'body_text';
  }

  // 4. Image Note Detail vs Video Detail vs Author Profile detection
  const imageProgress = extractImageProgressFromNodes(nodes);
  const videoDuration = extractVideoDurationFromNodes(nodes, h);

  const hasBottomNav =
    allLabels.some((l) => l === '首页') &&
    allLabels.some((l) => l === '我' || l === '消息');
  const hasFeedTopTabs =
    allLabels.some((l) => l === '发现') &&
    allLabels.some((l) => l === '关注' || l === '附近' || l === '同城');
  const hasSearchResultTabs =
    allLabels.some((l) => l === '全部' || l === '综合') &&
    allLabels.some(
      (l) => l === '图文' || l === '图片' || l === '视频' || l === '用户' || l === '商品' || l === '问点点'
    );

  // Locate Xiaohongshu search-result tabs ("全部" / "图文" or "图片" / "视频") in top 28% of screen
  const allTabNode = hasSearchResultTabs
    ? nodes.find((n) => n.text.trim() === '全部' && n.cy < h * 0.28)
    : undefined;
  const imageTabNode = hasSearchResultTabs
    ? nodes.find((n) => (n.text.trim() === '图文' || n.text.trim() === '图片') && n.cy < h * 0.28)
    : undefined;
  const videoTabNode = hasSearchResultTabs
    ? nodes.find((n) => n.text.trim() === '视频' && n.cy < h * 0.28)
    : undefined;

  // 4a. Search Wrong Tab detection (e.g. drifted onto "用户" or "商品" tab in search results!)
  if (hasSearchResultTabs && !hasBottomNav) {
    const bodyNodes = nodes.filter((n) => n.cy > h * 0.22);
    const bodyLabels = bodyNodes.map(labelOf).filter(Boolean);
    const userFollowBtnCount = bodyNodes.filter(
      (n) => n.text.trim() === '关注' && n.cx > w * 0.68
    ).length;
    const isUsersTab =
      bodyLabels.some((l) => /小红书号\s*[:：]/.test(l)) ||
      (bodyLabels.some((l) => /^粉丝\s*\d/.test(l)) && userFollowBtnCount >= 2) ||
      userFollowBtnCount >= 3;
    const isGoodsTab =
      !isUsersTab &&
      bodyLabels.filter((l) => /¥\s*\d|已售\s*\d|领券|店铺/.test(l)).length >= 3;

    if (isUsersTab || isGoodsTab) {
      const tabName = isUsersTab ? '用户' : '商品';
      return {
        pageType: 'search_wrong_tab',
        wrongSearchTabName: tabName,
        summary: `检测到搜索页偏移到「${tabName}」栏（非笔记流）· 将自动切回笔记列表`,
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        searchInputTarget,
        allTabTarget: allTabNode ? { x: allTabNode.cx, y: allTabNode.cy } : undefined,
        imageTabTarget: imageTabNode ? { x: imageTabNode.cx, y: imageTabNode.cy } : undefined,
        videoTabTarget: videoTabNode ? { x: videoTabNode.cx, y: videoTabNode.cy } : undefined,
        nodeCount: nodes.length,
      };
    }
  }

  // 4b. Author / UP Profile Page detection (prevents swiping left past the last photo into UP主主页 & continuing to swipe!)
  const hasDetailCommentBar = nodes.some(
    (n) =>
      n.cy > h * 0.84 &&
      (/说点什么|评论|善语结善缘|爱评论的人/.test(labelOf(n)) || /comment/i.test(n.resourceId))
  );

  const isAuthorProfileByActivity =
    /profile|userhome|otheruser|user_profile|author_home|personalhome/.test(actLower);
  const hasSendDmBtn = allLabels.some((l) => /^(发私信|私信)$/.test(l));
  const hasProfileEmptyOrTabs =
    allLabels.some((l) => /TA还没有|获赞与收藏|TA的笔记|专辑\s*\d/.test(l)) ||
    (allLabels.some((l) => l === '笔记' || /^笔记\s*\d+$/.test(l)) &&
      allLabels.some((l) => l === '收藏' || /^收藏\s*\d+$/.test(l)));
  const hasFollowBtnUpper = nodes.some(
    (n) => n.text.trim() === '关注' && n.cy > h * 0.12 && n.cy < h * 0.55
  );

  if (
    !hasBottomNav &&
    !hasFeedTopTabs &&
    !hasSearchResultTabs &&
    !hasDetailCommentBar &&
    (isAuthorProfileByActivity ||
      hasSendDmBtn ||
      (hasProfileEmptyOrTabs && (hasFollowBtnUpper || allLabels.some((l) => /小红书号/.test(l)))))
  ) {
    return {
      pageType: 'author_profile',
      summary: '检测到已滑入作者/UP主个人主页 · 非笔记内容，将立即按返回键重定向回笔记流',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  const hasVideoPlayerSignals = nodes.some(
    (n) =>
      /SeekBar/i.test(n.className) ||
      /倍速|清屏|全屏观看|弹幕|视频播放/.test(labelOf(n)) ||
      (/video_player|ijk_video|play_pause/i.test(n.resourceId) && n.height > h * 0.45)
  );
  const hasRightActionRail =
    likeNode !== undefined &&
    collectNode !== undefined &&
    likeNode.cx > w * 0.8 &&
    collectNode.cx > w * 0.8 &&
    Math.abs(likeNode.cx - collectNode.cx) < w * 0.1;

  if (!hasBottomNav && !hasFeedTopTabs && !hasSearchResultTabs) {
    // Detect full-screen Xiaohongshu AI Answer / "问点点" detail screen so we exit immediately
    const isAiAnswerDetail =
      !imageProgress &&
      !hasVideoPlayerSignals &&
      nodes.some(
        (n) =>
          AI_SUMMARY_TEXT_RE.test(labelOf(n)) || AI_SUMMARY_RES_RE.test(n.resourceId)
      );
    if (isAiAnswerDetail) {
      return {
        pageType: 'ai_answer',
        hasAiSummaryCard: true,
        summary: '检测到小红书 AI 回答（问点点）详情页 · 非真实笔记，将立即返回跳过',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount: nodes.length,
      };
    }

    if (imageProgress) {
      return {
        pageType: 'image_note',
        summary: `图文笔记详情页（当前第 ${imageProgress.current}/${imageProgress.total} 页，共 ${imageProgress.total} 页）· 将按设定翻完策略浏览`,
        foregroundPackage: XHS_PACKAGE,
        imageProgress,
        hasReachedCommentsEnd,
        noteScrollZone,
        commentTotalCount,
        commentHeaderY,
        hasLongBodyText,
        viewportFingerprint,
        cards: [],
        likeTarget: likeNode ? { x: likeNode.cx, y: likeNode.cy } : undefined,
        collectTarget: collectNode ? { x: collectNode.cx, y: collectNode.cy } : undefined,
        commentTarget: commentNode ? { x: commentNode.cx, y: commentNode.cy } : undefined,
        nodeCount: nodes.length,
      };
    }

    if (hasVideoPlayerSignals || (hasDetailCommentBar && hasRightActionRail)) {
      return {
        pageType: 'video_detail',
        summary: videoDuration
          ? `视频笔记播放页（总长 ${videoDuration.label}）· 将按设定完播策略观看`
          : '视频笔记全屏播放页 · 将按设定完播策略观看并切换下一条',
        foregroundPackage: XHS_PACKAGE,
        videoDuration,
        hasReachedCommentsEnd,
        noteScrollZone,
        commentTotalCount,
        commentHeaderY,
        viewportFingerprint,
        cards: [],
        likeTarget: likeNode ? { x: likeNode.cx, y: likeNode.cy } : undefined,
        collectTarget: collectNode ? { x: collectNode.cx, y: collectNode.cy } : undefined,
        commentTarget: commentNode ? { x: commentNode.cx, y: commentNode.cy } : undefined,
        nodeCount: nodes.length,
      };
    }

    if (hasDetailCommentBar) {
      return {
        pageType: 'image_note',
        summary:
          noteScrollZone === 'comments'
            ? `图文评论区${commentTotalCount !== undefined ? `（共 ${commentTotalCount} 条评论）` : ''}${hasReachedCommentsEnd ? ' · 已到底部' : ''}`
            : noteScrollZone === 'body_text'
              ? '图文笔记长文案正文区 · 先阅读正文再智能进入评论区'
              : '图文笔记详情页 · 将尝试安全翻图并智能阅读正文与评论',
        foregroundPackage: XHS_PACKAGE,
        hasReachedCommentsEnd,
        noteScrollZone,
        commentTotalCount,
        commentHeaderY,
        hasLongBodyText,
        viewportFingerprint,
        cards: [],
        likeTarget: likeNode ? { x: likeNode.cx, y: likeNode.cy } : undefined,
        collectTarget: collectNode ? { x: collectNode.cx, y: collectNode.cy } : undefined,
        commentTarget: commentNode ? { x: commentNode.cx, y: commentNode.cy } : undefined,
        nodeCount: nodes.length,
      };
    }
  }

  // 5. Feed / Search Waterfall: detect & exclude top AI Summary Card ("问点点 / ai参考XX篇笔记生成")
  //    plus any secondary filter bar ("综合 / 最新") sitting between the AI card and real notes.
  const aiSummaryNodes = nodes.filter(
    (n) =>
      n.cy > h * 0.17 &&
      n.cy < h * 0.80 &&
      (AI_SUMMARY_TEXT_RE.test(labelOf(n)) || AI_SUMMARY_RES_RE.test(n.resourceId))
  );
  const hasAiSummaryCard = aiSummaryNodes.length > 0;
  const aiSummaryBottomY = hasAiSummaryCard
    ? Math.max(...aiSummaryNodes.map((n) => n.bounds[3])) + Math.round(h * 0.03)
    : 0;

  // On search results, a filter chip bar ("综合" + "最新"/"最热"/"筛选") separates the top AI card from the 2-column notes below
  const searchFilterChipNodes = hasSearchResultTabs
    ? nodes.filter(
        (n) =>
          n.cy > h * 0.22 &&
          n.cy < h * 0.75 &&
          /^(综合|最新|最热|筛选)$/.test(n.text.trim())
      )
    : [];
  const filterBarBottomY =
    searchFilterChipNodes.length >= 2
      ? Math.max(...searchFilterChipNodes.map((n) => n.bounds[3])) + Math.round(h * 0.015)
      : 0;

  // Everything at or above minNoteY belongs to the search header, AI answer card, or filter chips — NEVER a real note
  const minNoteY = Math.max(Math.round(h * 0.14), aiSummaryBottomY, filterBarBottomY);
  // On search pages (no bottom tab bar), real notes pushed down by the AI card often have titles at y = 88%–96%
  const maxTitleY = hasBottomNav ? Math.round(h * 0.87) : Math.round(h * 0.96);

  const keywords = config.keywords.map((k) => k.word.trim()).filter(Boolean);
  const excludeWords = config.excludeWords.map((ew) => ew.trim()).filter(Boolean);

  const candidateTitleNodes = nodes.filter((n) => {
    const t = n.text.trim();
    if (t.length < 4 || t.length > 90) return false;
    if (NAV_STOP_WORDS.has(t)) return false;
    // Hard-exclude any AI-generated disclaimer, summary bullet, or Ask-AI node
    if (AI_SUMMARY_TEXT_RE.test(t) || AI_SUMMARY_TEXT_RE.test(n.contentDesc)) return false;
    if (AI_SUMMARY_RES_RE.test(n.resourceId)) return false;
    if (/^[•·▪◦●]\s*/.test(t)) return false;
    if (/^\d+(\.\d+)?[万千wWkK+]?$/.test(t)) return false;
    if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) return false;
    if (/^\d{2}-\d{2}$/.test(t)) return false; // Date labels like "08-05", "11-19"
    if (n.cy <= minNoteY || n.cy > maxTitleY) return false;
    if (n.width < w * 0.16 || n.width > w * 0.56) return false;
    return true;
  });

  const cards: DetectedNoteCard[] = [];
  for (const titleNode of candidateTitleNodes) {
    const isLeftCol = titleNode.cx < w * 0.5;
    // Deduplicate cards in the same visual spot
    if (cards.some((c) => Math.abs(c.cx - titleNode.cx) < w * 0.2 && Math.abs(c.cy - titleNode.cy) < h * 0.1)) {
      continue;
    }

    // Look at nearby nodes in the same waterfall column (card cover + badges sit above/around title)
    const nearby = nodes.filter((other) => {
      if (other.cy <= minNoteY) return false;
      const sameCol = isLeftCol ? other.cx < w * 0.52 : other.cx >= w * 0.48;
      if (!sameCol) return false;
      const dy = titleNode.cy - other.cy; // positive if other is above title
      return dy >= -h * 0.06 && dy <= h * 0.34;
    });

    // Extract video duration badge from card cover (e.g. "3:23", "00:42", "时长 1分20秒")
    let durationSec: number | undefined;
    let durationLabel: string | undefined;
    for (const other of nearby) {
      const t = other.text.trim();
      const desc = other.contentDesc.trim();
      if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(t)) {
        const parsed = parseDurationToSeconds(t);
        if (parsed && parsed <= 7200) {
          durationSec = parsed;
          durationLabel = formatSecondsToClock(parsed);
          break;
        }
      }
      if (/时长/.test(desc) || /时长/.test(t)) {
        const clockMatch = `${t} ${desc}`.match(/\d{1,2}:\d{2}(?::\d{2})?/);
        const parsed = parseDurationToSeconds(clockMatch ? clockMatch[0] : `${t} ${desc}`);
        if (parsed && parsed <= 7200) {
          durationSec = parsed;
          durationLabel = formatSecondsToClock(parsed);
          break;
        }
      }
    }

    // Extract optional image page count badge from card cover/desc (e.g. "共6张", "9图", "6页")
    let totalPages: number | undefined;
    if (durationSec === undefined) {
      for (const other of nearby) {
        const lbl = labelOf(other);
        const pm = lbl.match(/共\s*(\d{1,2})\s*[张页图]|^(\d{1,2})\s*[张页图]$/);
        if (pm) {
          const count = Number(pm[1] || pm[2]);
          if (count >= 1 && count <= 30) {
            totalPages = count;
            break;
          }
        }
      }
    }

    const isVideo =
      durationSec !== undefined ||
      nearby.some((other) => {
        const lbl = labelOf(other);
        return (
          /视频|播放|时长/.test(lbl) ||
          /^\d{1,2}:\d{2}(:\d{2})?$/.test(other.text) ||
          /video|play_icon|iv_play|play_btn/i.test(other.resourceId)
        );
      });

    const isAdOrLive = nearby.some((other) =>
      /广告|赞助|推广|直播中|直播|商品卡|立即购买/.test(labelOf(other))
    );

    const matchedKeyword = keywords.find((kw) => titleNode.text.includes(kw)) ?? null;
    const excludedReason = excludeWords.find((ew) => titleNode.text.includes(ew)) ?? null;

    // Tap slightly above the title (onto the card cover), clamped strictly BELOW any top AI summary card!
    const tapY = Math.max(
      minNoteY + 24,
      Math.round(titleNode.cy - Math.min(110, h * 0.05))
    );

    cards.push({
      title: titleNode.text.trim(),
      type: isVideo ? 'video' : 'image',
      isAdOrLive,
      matchedKeyword,
      excludedReason,
      durationSec,
      durationLabel,
      totalPages,
      cx: titleNode.cx,
      cy: tapY,
      width: titleNode.width,
      height: titleNode.height,
    });
  }

  if (hasBottomNav || hasFeedTopTabs || hasSearchResultTabs || cards.length >= 2) {
    const videoCount = cards.filter((c) => c.type === 'video').length;
    const imageCount = cards.length - videoCount;
    const aiTag = hasAiSummaryCard ? '（已自动排除顶部 AI 回答）' : '';
    return {
      pageType: 'feed',
      hasAiSummaryCard,
      summary:
        cards.length > 0
          ? `发现/搜索瀑布流${aiTag} · 识别到 ${cards.length} 篇真实笔记（${videoCount} 视频 / ${imageCount} 图文）`
          : hasAiSummaryCard
            ? '检测到搜索顶部 AI 回答卡片 · 已自动忽略，将上滑浏览下方真实笔记'
            : '发现/搜索瀑布流 · 准备上滑加载下一屏笔记',
      foregroundPackage: XHS_PACKAGE,
      cards,
      searchInputTarget,
      allTabTarget: allTabNode ? { x: allTabNode.cx, y: allTabNode.cy } : undefined,
      imageTabTarget: imageTabNode ? { x: imageTabNode.cx, y: imageTabNode.cy } : undefined,
      videoTabTarget: videoTabNode ? { x: videoTabNode.cx, y: videoTabNode.cy } : undefined,
      nodeCount: nodes.length,
    };
  }

  // Sparse XML dump fallback (e.g. Xiaomi HyperOS compressed dump returning only 5–12 container nodes):
  // Classify by foreground Activity name so we catch author_profile / feed / detail accurately!
  if (nodes.length <= 15 && activityName) {
    const byAct = classifyByActivity(nodes.length);
    if (byAct) return byAct;
  }

  return {
    pageType: 'unknown',
    hasAiSummaryCard,
    summary: `小红书页面（${nodes.length} 个控件）· 页面结构未识别，将执行安全返回重定向`,
    foregroundPackage: XHS_PACKAGE,
    cards,
    searchInputTarget,
    allTabTarget: allTabNode ? { x: allTabNode.cx, y: allTabNode.cy } : undefined,
    imageTabTarget: imageTabNode ? { x: imageTabNode.cx, y: imageTabNode.cy } : undefined,
    videoTabTarget: videoTabNode ? { x: videoTabNode.cx, y: videoTabNode.cy } : undefined,
    nodeCount: nodes.length,
  };
}

/**
 * Picks the best real note card on the current waterfall screen according to
 * workflow mode, video/image ratio, vertical-niche keywords, exclude words, and ad filter.
 */
export function chooseNextFeedCard(
  cards: DetectedNoteCard[],
  config: TideConfig,
  mode: RealDeviceWorkflowMode,
  visitedTitles: string[],
  seed: number
): DetectedNoteCard | null {
  const visitedSet = new Set(visitedTitles);
  const eligible = cards.filter((c) => {
    if (config.skipLiveAndAds && c.isAdOrLive) return false;
    if (c.excludedReason) return false;
    if (config.deduplicateNotes && visitedSet.has(c.title)) return false;
    return true;
  });

  if (eligible.length === 0) return null;

  // STRICT MODE ENFORCEMENT:
  // - image_notes: NEVER pick a detected video card (return null so runner swipes feed to find real image notes)
  // - video_stream: NEVER pick a detected image card (return null so runner swipes feed to find real videos)
  let pool = eligible;
  let desiredType: 'video' | 'image';
  if (mode === 'video_stream') {
    desiredType = 'video';
    pool = eligible.filter((c) => c.type === 'video');
  } else if (mode === 'image_notes') {
    desiredType = 'image';
    pool = eligible.filter((c) => c.type === 'image');
  } else {
    desiredType = seededFloat(seed + 17) * 100 < config.videoRatio ? 'video' : 'image';
  }

  if (pool.length === 0) return null;

  // Score cards: keyword match > desired media type > top-to-bottom natural reading order
  const scored = pool.map((card, idx) => {
    let score = 0;
    if (card.matchedKeyword) score += 30;
    if (card.type === desiredType) score += 20;
    // Slight preference for cards in upper/mid viewport
    score += Math.max(0, 10 - idx * 2);
    return { card, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.card ?? null;
}

/**
 * Checks whether the current local time falls inside configured quiet hours (supports overnight wrap e.g. 23:00-07:00).
 */
export function isWithinQuietHours(
  quietStart: string,
  quietEnd: string,
  now = new Date()
): boolean {
  const parseMin = (hhmm: string): number | null => {
    const m = hhmm.match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  };
  const s = parseMin(quietStart);
  const e = parseMin(quietEnd);
  if (s === null || e === null || s === e) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  if (s < e) {
    return cur >= s && cur < e;
  }
  return cur >= s || cur < e;
}

/**
 * Generates a realistic horizontal left-swipe command to flip to the next image inside a Xiaohongshu image note.
 * Keeps start/end safely inset from screen edges to reduce accidental edge/profile gestures.
 */
export function buildHorizontalFlipCommand(
  screenWidth: number,
  screenHeight: number,
  jitter: boolean,
  seed: number
): AdbSwipeCommand {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  const r1 = seededFloat(seed + 5);
  const r2 = seededFloat(seed + 11);

  const x1 = Math.round(w * (jitter ? 0.76 + r1 * 0.06 : 0.78));
  const x2 = Math.round(w * (jitter ? 0.18 + r2 * 0.06 : 0.2));
  const y1 = Math.round(h * (jitter ? 0.34 + r1 * 0.08 : 0.38));
  const y2 = Math.round(h * (jitter ? 0.34 + r2 * 0.06 : 0.38));
  const durationMs = jitter ? Math.round(260 + r1 * 110) : 300;

  return {
    x1,
    y1,
    x2,
    y2,
    durationMs,
    screenFraction: Math.round(((x1 - x2) / w) * 100) / 100,
  };
}

/**
 * Generates a gentle vertical scroll command for reading note text and comments inside a detail page.
 */
export function buildCommentScrollCommand(
  screenWidth: number,
  screenHeight: number,
  jitter: boolean,
  seed: number
): AdbSwipeCommand {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  const r1 = seededFloat(seed + 23);
  const r2 = seededFloat(seed + 29);

  const x1 = Math.round(w * (jitter ? 0.46 + r1 * 0.1 : 0.5));
  const x2 = Math.round(w * (jitter ? 0.45 + r2 * 0.1 : 0.5));
  const y1 = Math.round(h * (jitter ? 0.74 + r1 * 0.04 : 0.76));
  const y2 = Math.round(h * (jitter ? 0.34 + r2 * 0.06 : 0.36));
  const durationMs = jitter ? Math.round(420 + r1 * 140) : 480;

  return {
    x1,
    y1,
    x2,
    y2,
    durationMs,
    screenFraction: Math.round(((y1 - y2) / h) * 100) / 100,
  };
}

/**
 * Computes multi-segment comment section reading plan (scroll count & dwell time per scroll).
 */
export function computeCommentScrollPlan(
  config: TideConfig,
  seed: number
): { enabled: boolean; scrolls: number; perScrollDwellSec: number } {
  if (config.commentReadEnabled === false) {
    return { enabled: false, scrolls: 0, perScrollDwellSec: 0 };
  }
  const scrolls = Math.max(1, Math.min(8, Math.round(config.commentScrollCount ?? 3)));
  const baseDwell = Math.max(2, Math.min(10, Number(config.commentScrollDwellSec ?? 3.5)));
  const jitterFactor = config.humanBezierJitter ? 0.85 + seededFloat(seed + 53) * 0.3 : 1;
  const perScrollDwellSec = Math.max(1.8, Math.round(baseDwell * jitterFactor * 10) / 10);
  return { enabled: true, scrolls, perScrollDwellSec };
}

/**
 * Computes how many image pages to flip inside a real Xiaohongshu image note.
 * Honors `config.imageReadPolicy`:
 *  - 'full': flips all remaining pages to the very last page
 *  - 'percent': flips until reaching `imageReadPercent`% of total pages
 *  - 'partial': flips a random count within `imageFlipMin`–`imageFlipMax`
 */
export function computePlannedImageFlips(
  config: TideConfig,
  totalPhotosDetected: number | undefined,
  seed: number,
  currentPhotoIndex = 1
): number {
  const policy = config.imageReadPolicy ?? 'partial';
  const curIdx = Math.max(1, Math.round(currentPhotoIndex || 1));

  if (totalPhotosDetected !== undefined && totalPhotosDetected <= 1) {
    return 0;
  }

  if (totalPhotosDetected && totalPhotosDetected >= 2) {
    const remaining = Math.max(0, totalPhotosDetected - curIdx);
    if (remaining === 0) return 0;

    if (policy === 'full') {
      return remaining;
    }

    if (policy === 'percent') {
      const pct = Math.max(25, Math.min(100, config.imageReadPercent ?? 100));
      const targetPage = Math.max(1, Math.min(totalPhotosDetected, Math.round((totalPhotosDetected * pct) / 100)));
      return Math.max(0, targetPage - curIdx);
    }

    const minFlips = Math.max(1, Math.round(config.imageFlipMin || 1));
    const maxFlips = Math.max(minFlips, Math.round(config.imageFlipMax || 4));
    const raw = minFlips + Math.floor(seededFloat(seed + 31) * (maxFlips - minFlips + 1));
    return Math.max(1, Math.min(raw, remaining));
  }

  // Fallback when total page count is not exposed in XML
  const minFlips = Math.max(1, Math.round(config.imageFlipMin || 1));
  const maxFlips = Math.max(minFlips, Math.round(config.imageFlipMax || 4));
  if (policy === 'full') {
    return Math.max(4, maxFlips);
  }
  const raw = minFlips + Math.floor(seededFloat(seed + 31) * (maxFlips - minFlips + 1));
  if (policy === 'percent') {
    const pct = Math.max(25, Math.min(100, config.imageReadPercent ?? 100));
    return Math.max(1, Math.round((raw * pct) / 100));
  }
  return raw;
}

/**
 * Computes planned watch/read duration in seconds.
 * When `isVideo` is true and `detectedVideoDurationSec` is known, honors `config.videoWatchPolicy`:
 *  - 'full': watches the full video length (capped by `videoFullWatchMaxSec`)
 *  - 'percent': watches `videoWatchPercent`% of the video length (clamped between minWatchSec and `videoFullWatchMaxSec`)
 *  - 'range': watches a random duration within `minDwellSec`–`maxDwellSec`
 */
export function computePlannedWatchSeconds(
  config: TideConfig,
  isVideo: boolean,
  seed: number,
  detectedVideoDurationSec?: number
): number {
  const policy = config.videoWatchPolicy ?? 'range';

  if (isVideo && detectedVideoDurationSec && detectedVideoDurationSec > 0) {
    const maxCap = Math.max(15, config.videoFullWatchMaxSec ?? 180);
    const minFloor = Math.max(2, Math.min(config.minWatchSec ?? 5, detectedVideoDurationSec));

    if (policy === 'full') {
      return Math.round(Math.min(detectedVideoDurationSec, maxCap) * 10) / 10;
    }

    if (policy === 'percent') {
      const pct = Math.max(20, Math.min(100, config.videoWatchPercent ?? 80));
      const target = (detectedVideoDurationSec * pct) / 100;
      const clamped = Math.max(minFloor, Math.min(maxCap, target));
      return Math.round(clamped * 10) / 10;
    }
  }

  const minBase = isVideo
    ? Math.max(config.minDwellSec, config.minWatchSec)
    : config.minDwellSec;
  const maxBase = Math.max(minBase + 1, config.maxDwellSec);
  const sec = minBase + seededFloat(seed + 41) * (maxBase - minBase);
  return Math.round(sec * 10) / 10;
}

/**
 * Parses Xiaohongshu comment total count from labels like "共 3 条评论", "共 13 条评论", "共 1.2万 条评论", or "暂无评论".
 */
export function parseCommentTotalCount(labels: string[]): number | undefined {
  for (const raw of labels) {
    const text = raw.trim();
    if (!text) continue;
    if (/^(暂无评论|还没有评论|暂时还没有评论|抢首评|快来发表你的评论)$/.test(text)) {
      return 0;
    }
    const match = text.match(/共\s*(\d+(?:\.\d+)?)\s*(万|w|k|千)?\s*条?评论/i);
    if (match) {
      const base = parseFloat(match[1]);
      if (!Number.isFinite(base)) continue;
      const unit = (match[2] || '').toLowerCase();
      if (unit === '万' || unit === 'w') return Math.round(base * 10000);
      if (unit === '千' || unit === 'k') return Math.round(base * 1000);
      return Math.round(base);
    }
  }
  return undefined;
}

/**
 * Computes a compact deterministic fingerprint of the scrollable middle viewport (14%..88% Y)
 * so the runner can immediately detect when a vertical scroll hit the bottom and stopped moving.
 */
export function computeViewportFingerprint(nodes: ScreenNodeInfo[], screenHeight: number): string {
  const h = Math.max(800, screenHeight);
  const items: string[] = [];
  for (const n of nodes) {
    if (n.cy < h * 0.14 || n.cy > h * 0.88) continue;
    const text = (n.text || n.contentDesc || '').trim().slice(0, 24);
    if (!text) continue;
    const yBucket = Math.round(n.cy / 40);
    items.push(`${yBucket}:${text}`);
    if (items.length >= 18) break;
  }
  return items.join('|');
}

/**
 * Computes adaptive maximum additional comment scrolls based on the user's configured ceiling,
 * total comments detected on the note, and whether the end-of-comments marker is already visible.
 * Guarantees short comment sections (e.g. 0–4 comments or "- 到底了 -" visible) never trigger extra empty segments.
 */
export function computeAdaptiveCommentLimit(
  configuredMaxScrolls: number,
  commentTotalCount?: number,
  hasReachedEnd?: boolean
): number {
  const cap = Math.max(0, Math.min(8, Math.round(configuredMaxScrolls)));
  if (cap === 0 || hasReachedEnd) return 0;
  if (commentTotalCount !== undefined) {
    if (commentTotalCount <= 0) return 0;
    if (commentTotalCount <= 4) return Math.min(cap, 1);
    if (commentTotalCount <= 10) return Math.min(cap, 2);
  }
  return cap;
}

/**
 * Picks an active vertical-niche keyword from the user's keyword library.
 */
export function pickActiveKeyword(config: TideConfig, index: number): string {
  const words = config.keywords.map((k) => k.word.trim()).filter(Boolean);
  if (words.length === 0) return config.niche || '家居收纳';
  return words[Math.abs(index) % words.length];
}
