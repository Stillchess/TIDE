import { AdbSwipeCommand } from './realDeviceBridge';
import { TideConfig } from './types';

export type RealDeviceWorkflowMode = 'smart_mixed' | 'video_stream' | 'image_notes';

export type RealPageType =
  | 'feed'
  | 'video_detail'
  | 'image_note'
  | 'author_profile'
  | 'search_wrong_tab'
  | 'wrong_bottom_tab'
  | 'ai_answer'
  | 'popup'
  | 'share_sheet'
  | 'input_keyboard'
  | 'publish_editor'
  | 'ad_or_live'
  | 'network_error'
  | 'screen_locked'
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
  selected?: boolean;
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
  adReason?: string | null;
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

export type CardSkipKind = 'ad' | 'excluded' | 'duplicate' | 'wrong_type' | 'no_keyword';

export interface EvaluatedFeedCardSkip {
  card: DetectedNoteCard;
  kind: CardSkipKind;
  reason: string;
}

export interface FeedEvaluationResult {
  eligible: DetectedNoteCard[];
  skipped: EvaluatedFeedCardSkip[];
}

export interface VideoDurationInfo {
  currentSec?: number;
  totalSec: number;
  label: string;
}

export type NoteScrollZone = 'carousel' | 'body_text' | 'comments';

export type FeedSource = 'home_discover' | 'search_results' | 'unknown';

export interface ScreenInspectionResult {
  pageType: RealPageType;
  feedSource?: FeedSource;
  detectedSearchQuery?: string;
  summary: string;
  foregroundPackage: string;
  popupDismissTarget?: { label: string; x: number; y: number };
  isMisclickSheet?: boolean;
  hasAiSummaryCard?: boolean;
  wrongSearchTabName?: string;
  wrongBottomTabName?: '消息' | '我' | '市集';
  homeTabTarget?: { x: number; y: number };
  retryTarget?: { label: string; x: number; y: number };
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
  videoTabNeedsScrollY?: number;
  nodeCount: number;
}

const XHS_PACKAGE = 'com.xingin.xhs';

const AI_SUMMARY_TEXT_RE =
  /ai\s*参考|参考\s*\d+\s*篇笔记生成|参考小红书与全网|由\s*ai\s*生成|以上内容由\s*ai|ai\s*生成|ai\s*总结|ai\s*回答|ai\s*整理|问点点|点点\s*ai|向点点提问|继续追问|智能总结|ai\s*助手/i;

const AI_SUMMARY_RES_RE =
  /ai_summary|ai_answer|ai_card|ai_search|diandian|ask_ai|llm_answer|aigc/i;

const AD_COMMERCE_TEXT_RE =
  /广告|赞助|推广|品牌合作|商业合作|好物推荐|种草推荐|商品卡|立即购买|立即抢购|领券立减|券后|已售\s*\d|¥\s*\d|去逛逛|旗舰店|买手店|橱窗|团购|下单立减/;

const LIVE_TEXT_RE = /直播中|直播预告|正在直播|直播回放|点击进入直播间|连麦|送礼物|^直播$/;

const AD_COMMERCE_RES_RE =
  /ad_tag|ad_badge|ad_label|sponsor|promotion|commercial|goods_card|live_badge|live_tag|shop_card/i;

export const FORBIDDEN_TAP_LABEL_RE =
  /^(发布|发布笔记|立即支付|确认支付|确认下单|去支付|立即购买|立即抢购|开通会员|充值|打赏|送礼|发送|退出登录|注销账号|删除|清空|举报|拉黑|屏蔽作者)$/;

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
      selected: extractAttr(tag, 'selected') === 'true',
      bounds,
      cx: Math.round((x1 + x2) / 2),
      cy: Math.round((y1 + y2) / 2),
      width,
      height,
    });
  }
  return nodes;
}

export interface AndroidHardwareLockState {
  screenOff?: boolean;
  keyguardLocked?: boolean;
  imeVisible?: boolean;
}

/**
 * Parses `adb shell dumpsys input_method` output to detect whether Android's soft keyboard (IME) is open.
 */
export function parseAndroidImeVisible(imeDump: string): boolean {
  if (!imeDump) return false;
  return /mInputShown=true|mIsInputViewShown=true/i.test(imeDump);
}

/**
 * Parses `adb shell dumpsys power` and `adb shell dumpsys window policy` output into
 * reliable hardware screen-off and Keyguard lock flags (works even on completely black AOD/sleep screens).
 */
export function parseAndroidHardwareLockState(
  powerDump: string,
  policyDump: string
): { screenOff: boolean; keyguardLocked: boolean } {
  const screenOff =
    /mWakefulness=(?:Asleep|Dozing|Dreaming)/i.test(powerDump) ||
    /Display Power:\s*state=(?:OFF|DOZE|DOZE_SUSPEND)/i.test(powerDump) ||
    /mInteractive=false/i.test(powerDump);
  const keyguardLocked =
    /isStatusBarKeyguard=true/i.test(policyDump) ||
    /mShowingLockscreen=true/i.test(policyDump) ||
    /mKeyguardShowing=true/i.test(policyDump) ||
    /mInputRestricted=true/i.test(policyDump) ||
    /KeyguardServiceDelegate[\s\S]{0,220}showing=true/i.test(policyDump);
  return { screenOff, keyguardLocked };
}

/**
 * Returns true when a phone paused in lock-screen standby has woken up AND been unlocked
 * so the runner can safely auto-resume.
 */
export function shouldAutoResumeFromLockStandby(state: {
  screenOff?: boolean;
  keyguardLocked?: boolean;
  pageType?: RealPageType;
}): boolean {
  if (state.screenOff === true || state.keyguardLocked === true) return false;
  if (state.pageType === 'screen_locked') return false;
  return true;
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
  expectedDetailType?: 'video' | 'image',
  hardwareState?: AndroidHardwareLockState
): ScreenInspectionResult {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  const allParsedNodes = parseXmlNodes(xml);
  // Ignore strictly offscreen ViewPager sibling pages (e.g. adjacent note detail or profile
  // sitting at x <= 0 or x >= w in Xiaohongshu's horizontal swipe container).
  const visibleNodes = allParsedNodes.filter((n) => {
    const [x1, y1, x2, y2] = n.bounds;
    return x2 > 4 && x1 < w - 4 && y2 > 4 && y1 < h - 4;
  });
  const nodes = visibleNodes.length > 0 ? visibleNodes : allParsedNodes;

  const actPkg = activityName.includes('/') ? activityName.split('/')[0] : '';
  const xhsNodesCount = nodes.filter((n) => n.packageName === XHS_PACKAGE).length;
  const detectedPkg =
    xhsNodesCount > 0
      ? XHS_PACKAGE
      : actPkg || foregroundPackageHint || nodes.find((n) => n.packageName)?.packageName || '';

  // Highest-priority hardware screen-off / Keyguard lock check (overrides stale XML or empty idleBlocked dumps!)
  if (hardwareState?.screenOff || hardwareState?.keyguardLocked) {
    return {
      pageType: 'screen_locked',
      summary: hardwareState.screenOff
        ? '检测到手机硬件已息屏（屏幕关闭），已安全暂停任务并等待解锁后自动恢复'
        : '检测到手机处于锁屏状态（Keyguard），已安全暂停任务并等待解锁后自动恢复',
      foregroundPackage: detectedPkg || 'com.android.systemui',
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // Second-priority hardware IME check: soft keyboard is physically open (even when playing video blocks uiautomator dump!)
  if (hardwareState?.imeVisible) {
    return {
      pageType: 'input_keyboard',
      summary: '检测到系统软键盘已弹出（硬件输入法状态激活），已禁止滑动与发送并立即无感按返回键收起',
      foregroundPackage: detectedPkg || XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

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
    if (actLower.includes('search')) {
      return {
        pageType: 'feed',
        feedSource: 'search_results',
        summary: '小红书关键词搜索流（画面动画中）· 将自动上滑或识别下方笔记',
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount,
      };
    }
    if (actLower.includes('index') || actLower.includes('home')) {
      return {
        pageType: 'feed',
        feedSource: 'home_discover',
        summary: '小红书首页推荐/发现流（画面动画中）· 将自动识别或按搜索锚点重定向',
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

  const labelOf = (n: ScreenNodeInfo) => `${n.text} ${n.contentDesc}`.trim();
  const allLabels = nodes.map(labelOf).filter(Boolean);
  const actLower = activityName.toLowerCase();

  // 0. Lock screen / Keyguard detection (even before other_app check, so we NEVER spam launch-xhs on a locked phone!)
  const isLockScreen =
    /keyguard|lockscreen|bouncer/i.test(actLower) ||
    (detectedPkg === 'com.android.systemui' &&
      allLabels.some((l) => /输入密码|向上滑动解锁|紧急呼叫|图案解锁|锁屏|指纹解锁/.test(l))) ||
    nodes.some((n) => /keyguard|lock_icon|pinEntry/i.test(n.resourceId));
  if (isLockScreen) {
    return {
      pageType: 'screen_locked',
      summary: '检测到手机处于锁屏/息屏状态，已安全暂停任务（避免反复拉起 App）',
      foregroundPackage: detectedPkg || 'com.android.systemui',
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 0b. IME / Soft Keyboard overlay window (never misclassify Sogou/Baidu/Gboard IME as other_app!)
  const isImeOverlayPkg =
    /inputmethod|sogou|baidu\.input|gboard|iflytek|latinime|miui.*ime|com\.touchtype/i.test(
      detectedPkg
    );
  const imeKeyboardKeyHits = nodes.filter(
    (n) =>
      n.cy > h * 0.45 &&
      /^(分词|重输|收起键盘|换行|符号|ABC|DEF|GHI|JKL|MNO|PQRS|TUV|WXYZ)$/.test(
        n.text.trim()
      )
  ).length;
  if (isImeOverlayPkg || imeKeyboardKeyHits >= 2) {
    return {
      pageType: 'input_keyboard',
      summary: '检测到输入法软键盘浮层已弹出，已拦截滑动与「发送」并立即按返回键无感收起',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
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

  // 1b. Network Offline / Load Failed screen -> retry with backoff instead of blind-swiping
  const hasNetworkError = allLabels.some((l) =>
    /网络不给力|网络连接失败|请检查网络|无网络连接|网络开小差|加载失败/.test(l)
  );
  if (hasNetworkError) {
    const retryNode = nodes.find((n) =>
      /^(点击重试|重试|重新加载|刷新重试|刷新)$/.test(labelOf(n))
    );
    return {
      pageType: 'network_error',
      summary: retryNode
        ? `检测到网络异常/加载失败，可自动点击「${labelOf(retryNode)}」退避重试`
        : '检测到网络异常/加载失败，将退避等待并安全重试',
      foregroundPackage: XHS_PACKAGE,
      retryTarget: retryNode
        ? { label: labelOf(retryNode), x: retryNode.cx, y: retryNode.cy }
        : undefined,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 2. Popups (Teen mode / Version update / Splash ad skip / Misclick feedback sheet / System permission / Draft discard)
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

  // 2b. Share / Forward bottom sheet (accidentally opened share menu)
  const shareSheetHits = allLabels.filter((l) =>
    /^(微信好友|朋友圈|微信|QQ好友|复制链接|保存图片|生成长图|转发给好友|分享到|私信好友)$/.test(
      l
    )
  ).length;
  if (shareSheetHits >= 2) {
    return {
      pageType: 'share_sheet',
      summary: '检测到误触打开了「分享/转发」底部弹窗，将立即按返回键收起',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 2c. Accidentally entered Create/Publish Note Editor or Album Picker (strictly forbidden zone!)
  const hasDraftDiscardDialog = allLabels.some((l) => /保存草稿|保留草稿|放弃本次编辑/.test(l));
  if (hasDraftDiscardDialog) {
    const discardBtn = nodes.find((n) => /^(不保存|放弃|直接退出|离开)$/.test(labelOf(n)));
    return {
      pageType: 'popup',
      summary: discardBtn
        ? `检测到误入发笔记草稿提示，将安全点击「${labelOf(discardBtn)}」退出`
        : '检测到误入发笔记草稿提示，将按返回键退出',
      foregroundPackage: XHS_PACKAGE,
      popupDismissTarget: discardBtn
        ? { label: labelOf(discardBtn), x: discardBtn.cx, y: discardBtn.cy }
        : undefined,
      cards: [],
      nodeCount: nodes.length,
    };
  }
  const isPublishEditor =
    /publish|postnote|album|camera|composer/i.test(actLower) ||
    allLabels.some((l) => /^(发布笔记|存草稿|从相册选择|拍同款)$/.test(l)) ||
    (allLabels.some((l) => l === '下一步') &&
      allLabels.some((l) => /所有照片|最近项目|相册|草稿箱/.test(l)));
  if (isPublishEditor) {
    return {
      pageType: 'publish_editor',
      summary: '检测到误入「发笔记/相册发布」禁区，禁止一切点击操作并立即按返回键撤离',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  const hasPopupContext = allLabels.some((l) =>
    /青少年模式|发现新版本|版本更新|升级到最新版|开启通知|隐私政策|定位权限|通讯录|开启个性化|评价一下|允许小红书访问|应用无响应/.test(
      l
    )
  );
  const dismissNode = nodes.find((n) => {
    const l = labelOf(n);
    if (/^跳过(\s*\d+s?)?$/.test(l) || /^跳过广告$/.test(l)) return true;
    if (
      hasPopupContext &&
      /^(我知道了|暂不更新|以后再说|下次再说|暂不开启|残忍拒绝|拒绝|不允许|仅在使用中允许|等待|关闭|取消|不感兴趣)$/.test(
        l
      )
    ) {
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

  // 2d. Comment Input / Soft Keyboard accidentally opened (must close via BACK, NEVER tap "发送" or swipe over keyboard!)
  // Works both when placeholder ("爱评论的人运气都不差") is showing AND after stray characters (e.g. "55") have been typed!
  const hasSendCommentBtn = nodes.some((n) => {
    const t = n.text.trim();
    const d = n.contentDesc.trim();
    return (
      (t === '发送' || d === '发送') &&
      n.cx > w * 0.68 &&
      n.cy > h * 0.22 &&
      n.cy < h * 0.88
    );
  });
  const hasActiveCommentEditText = nodes.some(
    (n) =>
      /EditText/i.test(n.className) &&
      n.cy > h * 0.20 &&
      n.cy < h * 0.85
  );
  const hasCommentComposerPrompt = nodes.some(
    (n) =>
      n.cy > h * 0.20 &&
      n.cy < h * 0.82 &&
      /爱评论的人运气都不差|善语结善缘|说点什么|留下你的想法|有爱评论/.test(labelOf(n))
  );
  const hasBottomNavQuick = allLabels.some((l) => l === '首页') && allLabels.some((l) => l === '我' || l === '消息');
  if (
    hasSendCommentBtn &&
    (hasActiveCommentEditText || hasCommentComposerPrompt || !hasBottomNavQuick)
  ) {
    return {
      pageType: 'input_keyboard',
      summary: '检测到误触弹出了评论输入框与软键盘，已拦截「发送」并立即按返回键无感收起键盘',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // 3. Full-screen Live / Sponsored Ad / Shopping Product Detail check
  const isFullLive =
    allLabels.some((l) => /点击进入直播间|送礼物|连麦|正在直播/.test(l)) &&
    !allLabels.some((l) => l === '首页' || l === '发现');
  const isFullShopDetail =
    !allLabels.some((l) => l === '首页' || l === '发现' || l === '全部') &&
    allLabels.some((l) => /^(加入购物车|立即购买|领券购买|去购买)$/.test(l)) &&
    allLabels.some((l) => /店铺|客服|商品详情|已售|¥\s*\d/.test(l));
  if (isFullLive || isFullShopDetail) {
    return {
      pageType: 'ad_or_live',
      summary: isFullShopDetail
        ? '当前处于商品详情/带货页，将按策略自动返回跳过'
        : '当前处于直播间或广告推广页，将按策略自动跳过',
      foregroundPackage: XHS_PACKAGE,
      cards: [],
      nodeCount: nodes.length,
    };
  }

  // Search bar target & active query extraction (when on Search Results page)
  const searchNode = nodes.find(
    (n) =>
      n.cy < h * 0.16 &&
      (/搜索/.test(labelOf(n)) || /search/i.test(n.resourceId))
  );
  const searchInputTarget = searchNode ? { x: searchNode.cx, y: searchNode.cy } : undefined;

  const searchQueryNode = nodes.find((n) => {
    const t = n.text.trim();
    if (!t || t.length < 1 || t.length > 32) return false;
    if (n.cy <= h * 0.035 || n.cy >= h * 0.16) return false;
    if (n.cx <= w * 0.10 || n.cx >= w * 0.88) return false;
    if (NAV_STOP_WORDS.has(t)) return false;
    if (/^(搜索|搜索你感兴趣的内容|搜一搜|清空|清除|关闭|筛选|5G|4G|Wi-Fi)$/i.test(t)) return false;
    if (/^\d{1,2}:\d{2}$/.test(t) || /^\d{1,3}%$/.test(t)) return false;
    const isSearchBox =
      /EditText/i.test(n.className) ||
      /search|query|keyword|input|et_|tv_search/i.test(n.resourceId);
    return isSearchBox;
  });
  const detectedSearchQuery = searchQueryNode ? searchQueryNode.text.trim() : undefined;

  // Like / Collect / Comment drawer icon targets on detail page.
  // CRITICAL: Strictly reject bottom-left comment input boxes ("说点什么 / 写评论 / 发评论 / EditText / wide bar")
  // so tapping commentTarget ALWAYS opens the read-only comment drawer and NEVER pops up the soft keyboard!
  const likeNode = nodes.find((n) => /点赞|赞\s*\d|喜欢/.test(labelOf(n)) && n.cy > h * 0.45 && n.cx >= w * 0.48);
  const collectNode = nodes.find((n) => /收藏/.test(labelOf(n)) && n.cy > h * 0.45 && n.cx >= w * 0.48);
  const commentNode = nodes.find((n) => {
    const l = labelOf(n);
    if (n.cy <= h * 0.45 || n.cy >= h * 0.96) return false;
    // Comment drawer icon on Xiaohongshu video/image detail is ALWAYS on the right half (never the left input pill!)
    if (n.cx < w * 0.52) return false;
    // Reject text input boxes, wide input pills, and any "write comment" prompt labels
    if (/EditText/i.test(n.className)) return false;
    if (n.width > w * 0.34) return false;
    if (/comment_input|comment_edit|et_comment|input_comment|edit_text|comment_bar|hint/i.test(n.resourceId)) {
      return false;
    }
    if (
      /说点什么|善语结善缘|爱评论|有爱评论|写评论|发评论|发表评论|留下你的想法|让大家听到|评论一下|友善评论/.test(
        l
      )
    ) {
      return false;
    }
    return (
      /^评论(?:\s*[\d.万千wWkK+]+)?$/.test(l) ||
      /^[\d.万千wWkK+]+\s*评论$/.test(l) ||
      /comment_icon|comment_btn|tv_comment/i.test(n.resourceId)
    );
  });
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
  const homeTabNode = hasBottomNav
    ? nodes.find((n) => n.text.trim() === '首页' && n.cy > h * 0.85)
    : undefined;
  const hasFeedTopTabs =
    allLabels.some((l) => l === '发现') &&
    allLabels.some((l) => l === '关注' || l === '附近' || l === '同城');
  const hasSearchResultTabs =
    allLabels.some((l) => l === '全部' || l === '综合') &&
    allLabels.some(
      (l) => l === '图文' || l === '图片' || l === '视频' || l === '用户' || l === '商品' || l === '问点点'
    );

  // 4-pre. Bottom Nav Wrong Tab detection (drifted onto 「消息」/「我」/「市集」 instead of 「首页」)
  if (hasBottomNav && !hasFeedTopTabs && !hasSearchResultTabs) {
    const selectedBottomTab = nodes.find(
      (n) =>
        n.selected === true &&
        n.cy > h * 0.85 &&
        /^(消息|我|市集|购物)$/.test(n.text.trim())
    );
    const isMessagesTab =
      selectedBottomTab?.text.trim() === '消息' ||
      allLabels.some((l) => l === '赞和收藏' || l === '新增关注' || l === '评论和@') ||
      (allLabels.some((l) => l === '消息') && allLabels.some((l) => /发现群聊|清除未读|陌生人消息/.test(l)));
    const isMyProfileTab =
      selectedBottomTab?.text.trim() === '我' ||
      allLabels.some((l) => l === '编辑资料' || l === '创作中心') ||
      (allLabels.some((l) => /^小红书号\s*[:：]/.test(l)) &&
        allLabels.some((l) => /获赞与收藏/.test(l)));
    const isMarketTab =
      !isMessagesTab &&
      !isMyProfileTab &&
      (selectedBottomTab?.text.trim() === '市集' ||
        selectedBottomTab?.text.trim() === '购物' ||
        allLabels.some((l) => l === '购物车' || l === '我的订单' || l === '订单') ||
        allLabels.filter((l) => /¥\s*\d|已售\s*\d|领券|买手推荐/.test(l)).length >= 3);

    if (isMessagesTab || isMyProfileTab || isMarketTab) {
      const tabName: '消息' | '我' | '市集' = isMessagesTab
        ? '消息'
        : isMyProfileTab
          ? '我'
          : '市集';
      return {
        pageType: 'wrong_bottom_tab',
        wrongBottomTabName: tabName,
        homeTabTarget: homeTabNode ? { x: homeTabNode.cx, y: homeTabNode.cy } : undefined,
        summary: `检测到当前处于底部「${tabName}」页（非首页笔记流）· 将自动切回笔记流`,
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        nodeCount: nodes.length,
      };
    }
  }

  // Locate Xiaohongshu search-result tabs ("全部"/"综合" / "图文"/"图片" / "视频") in top 28% of screen
  const allTabNode = hasSearchResultTabs
    ? nodes.find((n) => n.text.trim() === '全部' && n.cy < h * 0.28) ??
      nodes.find((n) => n.text.trim() === '综合' && n.cy < h * 0.28)
    : undefined;
  const imageTabNode = hasSearchResultTabs
    ? nodes.find((n) => (n.text.trim() === '图文' || n.text.trim() === '图片') && n.cy < h * 0.28)
    : undefined;
  const videoTabNode = hasSearchResultTabs
    ? nodes.find((n) => n.text.trim() === '视频' && n.cy < h * 0.28)
    : undefined;
  const askAiTabNode = hasSearchResultTabs
    ? nodes.find((n) => /问点点/.test(labelOf(n)) && n.cy < h * 0.28)
    : undefined;

  // Guard against Xiaohongshu's sticky right-side 「问点点」 button occluding the 「视频」 tab:
  // if 「视频」 is partially or fully covered by 「问点点」, NEVER tap into 「问点点」!
  let safeVideoTabTarget: { x: number; y: number } | undefined;
  let videoTabNeedsScrollY: number | undefined;
  if (videoTabNode) {
    const rightObstacleX = askAiTabNode ? askAiTabNode.bounds[0] : Math.round(w * 0.94);
    const exposedWidth = rightObstacleX - videoTabNode.bounds[0];
    if (videoTabNode.bounds[2] <= rightObstacleX - 10 && videoTabNode.cx < w * 0.84) {
      safeVideoTabTarget = { x: videoTabNode.cx, y: videoTabNode.cy };
    } else if (exposedWidth >= Math.round(w * 0.055)) {
      const safeX = Math.round(
        videoTabNode.bounds[0] + Math.min(exposedWidth * 0.42, Math.round(w * 0.035))
      );
      safeVideoTabTarget = { x: safeX, y: videoTabNode.cy };
    } else {
      // Occluded behind 「问点点」 — signal runner to horizontally scroll the tab bar left first
      videoTabNeedsScrollY = videoTabNode.cy;
    }
  }

  // Detect Search Results context even AFTER scrolling collapses the top 「全部/图片/视频」 tab bar!
  const hasSearchSubmitBtn = nodes.some(
    (n) => n.text.trim() === '搜索' && n.cx > w * 0.74 && n.cy > h * 0.035 && n.cy < h * 0.16
  );
  const hasSearchFilterChipBar =
    nodes.filter(
      (n) =>
        n.cy > h * 0.12 &&
        n.cy < h * 0.78 &&
        /^(综合|最新|最热|筛选)$/.test(n.text.trim())
    ).length >= 2;
  const isSearchResultsContext =
    hasSearchResultTabs ||
    (!hasBottomNav &&
      !hasFeedTopTabs &&
      (hasSearchFilterChipBar ||
        (hasSearchSubmitBtn && Boolean(detectedSearchQuery)) ||
        actLower.includes('search')));

  // 4a. Search Wrong Tab detection (e.g. drifted onto "用户", "商品", or "直播" tab in search results!)
  if (hasSearchResultTabs && !hasBottomNav) {
    const selectedWrongSearchTab = nodes.find(
      (n) =>
        n.selected === true &&
        n.cy < h * 0.28 &&
        /^(用户|商品|直播|群聊|地点|店铺)$/.test(n.text.trim())
    );
    const bodyNodes = nodes.filter((n) => n.cy > h * 0.22);
    const bodyLabels = bodyNodes.map(labelOf).filter(Boolean);
    const userFollowBtnCount = bodyNodes.filter(
      (n) => n.text.trim() === '关注' && n.cx > w * 0.68
    ).length;
    const hasFanStatInList = bodyLabels.some((l) =>
      /(?:^粉丝\s*[\d.]|[\d.万千wWkK+]\s*粉丝)/.test(l)
    );
    const userNoteCountLines = bodyLabels.filter((l) => /^笔记\s*[·・]?\s*\d/.test(l)).length;
    const isUsersTab =
      selectedWrongSearchTab?.text.trim() === '用户' ||
      bodyLabels.some((l) => /小红书号\s*[:：]/.test(l)) ||
      (hasFanStatInList && userFollowBtnCount >= 1) ||
      userNoteCountLines >= 2 ||
      userFollowBtnCount >= 2;
    const isGoodsTab =
      selectedWrongSearchTab?.text.trim() === '商品' ||
      selectedWrongSearchTab?.text.trim() === '店铺' ||
      (!isUsersTab &&
        bodyLabels.filter((l) => /¥\s*\d|已售\s*\d|领券|店铺|买手店|旗舰店/.test(l)).length >= 3);
    const isLiveTab =
      selectedWrongSearchTab?.text.trim() === '直播' ||
      (!isUsersTab &&
        !isGoodsTab &&
        bodyLabels.filter((l) => /直播中|正在直播|观看\s*\d|直播回放/.test(l)).length >= 2);

    if (selectedWrongSearchTab || isUsersTab || isGoodsTab || isLiveTab) {
      const tabName = selectedWrongSearchTab
        ? selectedWrongSearchTab.text.trim()
        : isUsersTab
          ? '用户'
          : isGoodsTab
            ? '商品'
            : '直播';
      return {
        pageType: 'search_wrong_tab',
        feedSource: 'search_results',
        detectedSearchQuery,
        wrongSearchTabName: tabName,
        summary: `检测到搜索页偏移到「${tabName}」栏（非笔记流）· 将自动切回笔记列表`,
        foregroundPackage: XHS_PACKAGE,
        cards: [],
        searchInputTarget,
        allTabTarget: allTabNode ? { x: allTabNode.cx, y: allTabNode.cy } : undefined,
        imageTabTarget: imageTabNode ? { x: imageTabNode.cx, y: imageTabNode.cy } : undefined,
        videoTabTarget: safeVideoTabTarget,
        videoTabNeedsScrollY,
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

  // Unmistakable Author/UP Profile signals that never appear on normal Note Detail pages.
  // Checked strictly by exact/anchored labels and upper-screen bounds so captions never false-trigger,
  // and allowed to override lingering underlying Note Detail comment bars kept in Xiaohongshu's ViewPager/Fragment stack.
  const hasSendDmBtn = nodes.some((n) => {
    const l = labelOf(n);
    return (
      /^(发私信|私信)$/.test(l) &&
      n.cy > h * 0.14 &&
      n.cy < h * 0.72 &&
      n.width < w * 0.55
    );
  });
  const hasXhsIdHeader = nodes.some((n) => {
    const t = n.text.trim();
    const desc = n.contentDesc.trim();
    return (
      n.cy > h * 0.06 &&
      n.cy < h * 0.48 &&
      (/^小红书号\s*[:：]/.test(t) || /^小红书号\s*[:：]/.test(desc))
    );
  });
  const hasLikesAndCollectsStat = nodes.some((n) => {
    const l = labelOf(n);
    return n.cy > h * 0.12 && n.cy < h * 0.56 && l.length <= 24 && /获赞与收藏/.test(l);
  });
  const hasFansStatUpper = nodes.some((n) => {
    const l = labelOf(n);
    return (
      n.cy > h * 0.12 &&
      n.cy < h * 0.56 &&
      l.length <= 16 &&
      (/^粉丝$/.test(l) ||
        /^粉丝\s*[\d.万千wWkK+]+$/.test(l) ||
        /^[\d.万千wWkK+]+\s*粉丝$/.test(l))
    );
  });
  const hasProfileStatsCluster = hasLikesAndCollectsStat && (hasFansStatUpper || hasXhsIdHeader);
  const hasProfileEmptyOrTabs =
    allLabels.some((l) => /TA还没有|获赞与收藏|TA的笔记|TA的收藏|专辑\s*\d/.test(l)) ||
    (allLabels.some((l) => l === '笔记' || /^笔记\s*\d+$/.test(l)) &&
      allLabels.some((l) => l === '收藏' || /^收藏\s*\d+$/.test(l)));
  const hasFollowBtnUpper = nodes.some(
    (n) =>
      /^(关注|已关注|互相关注)$/.test(n.text.trim()) &&
      n.cy > h * 0.12 &&
      n.cy < h * 0.58
  );

  const hasStrongAuthorProfileSignal =
    isAuthorProfileByActivity ||
    hasSendDmBtn ||
    hasProfileStatsCluster ||
    (hasXhsIdHeader && (hasFollowBtnUpper || hasProfileEmptyOrTabs || hasFansStatUpper));

  if (
    !hasBottomNav &&
    !hasFeedTopTabs &&
    !hasSearchResultTabs &&
    !isSearchResultsContext &&
    (hasStrongAuthorProfileSignal ||
      (!hasDetailCommentBar && hasProfileEmptyOrTabs && hasFollowBtnUpper))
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

  if (!hasBottomNav && !hasFeedTopTabs && !hasSearchResultTabs && !isSearchResultsContext) {
    // Detect full-screen Xiaohongshu AI Answer / "问点点" detail screen so we exit immediately.
    // Strictly excluded on Search Results pages (even after scrolling collapses the top tabs!) so inline AI cards never trigger BACK!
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
  const aiSummaryNodes = nodes.filter((n) => {
    const label = labelOf(n);
    if (n.cy <= h * 0.10 || n.cy >= h * 0.80) return false;
    // Exclude the top search tab bar's sticky 「问点点」 tab itself from counting as an inline summary card
    if (/^问点点$/.test(label) && n.cy < h * 0.18) return false;
    return AI_SUMMARY_TEXT_RE.test(label) || AI_SUMMARY_RES_RE.test(n.resourceId);
  });
  const hasAiSummaryCard = aiSummaryNodes.length > 0;
  const aiSummaryBottomY = hasAiSummaryCard
    ? Math.max(...aiSummaryNodes.map((n) => n.bounds[3])) + Math.round(h * 0.03)
    : 0;

  // On search results (even after scrolling collapses the top tabs), a filter chip bar ("综合" + "最新"/"最热"/"筛选") separates the top AI card from the 2-column notes below
  const searchFilterChipNodes = isSearchResultsContext
    ? nodes.filter(
        (n) =>
          n.cy > h * 0.12 &&
          n.cy < h * 0.78 &&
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

    const badgeNearby = nearby.filter((other) => {
      if (other === titleNode) return false;
      const dy = titleNode.cy - other.cy;
      if (dy < -h * 0.05 || dy > h * 0.24) return false;
      // Exclude neighboring card long titles from bleeding down as badges
      if (other.text.trim().length > 16 && !AD_COMMERCE_RES_RE.test(other.resourceId)) {
        return false;
      }
      return true;
    });

    const nearbyLiveHit = badgeNearby.some(
      (other) => LIVE_TEXT_RE.test(labelOf(other)) || /live_badge|live_tag/i.test(other.resourceId)
    );
    const nearbyAdHit = badgeNearby.some(
      (other) =>
        AD_COMMERCE_TEXT_RE.test(labelOf(other)) || AD_COMMERCE_RES_RE.test(other.resourceId)
    );
    const titleAdHit = AD_COMMERCE_TEXT_RE.test(titleNode.text);
    const isAdOrLive = nearbyLiveHit || nearbyAdHit || titleAdHit;
    const adReason = nearbyLiveHit
      ? '直播内容'
      : nearbyAdHit || titleAdHit
        ? '广告/推广/带货卡'
        : null;

    // Match keywords & exclude words case-insensitively across title and nearby card labels/tags
    const cardSearchText = [titleNode.text, titleNode.contentDesc, ...nearby.map(labelOf)]
      .join(' ')
      .toLowerCase();
    const titleLower = `${titleNode.text} ${titleNode.contentDesc}`.toLowerCase();

    const matchedKeyword =
      keywords.find((kw) => titleLower.includes(kw.toLowerCase())) ??
      keywords.find((kw) => kw.length >= 2 && cardSearchText.includes(kw.toLowerCase())) ??
      null;
    const excludedReason =
      excludeWords.find((ew) => titleLower.includes(ew.toLowerCase())) ?? null;

    // Tap slightly above the title (onto the card cover), clamped strictly BELOW any top AI summary card!
    const tapY = Math.max(
      minNoteY + 24,
      Math.round(titleNode.cy - Math.min(110, h * 0.05))
    );

    cards.push({
      title: titleNode.text.trim(),
      type: isVideo ? 'video' : 'image',
      isAdOrLive,
      adReason,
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

  if (hasBottomNav || hasFeedTopTabs || hasSearchResultTabs || isSearchResultsContext || cards.length >= 2) {
    const videoCount = cards.filter((c) => c.type === 'video').length;
    const imageCount = cards.length - videoCount;
    const aiTag = hasAiSummaryCard ? '（已自动排除顶部 AI 回答）' : '';
    const isSearchResultsFeed =
      hasSearchResultTabs ||
      isSearchResultsContext ||
      (!hasBottomNav && !hasFeedTopTabs && (actLower.includes('search') || Boolean(detectedSearchQuery)));
    const isHomeDiscoverFeed =
      !isSearchResultsFeed &&
      (hasBottomNav || hasFeedTopTabs || actLower.includes('index') || actLower.includes('home'));
    const feedSource: FeedSource = isSearchResultsFeed
      ? 'search_results'
      : isHomeDiscoverFeed
        ? 'home_discover'
        : 'unknown';
    const feedTitle =
      feedSource === 'search_results'
        ? detectedSearchQuery
          ? `关键词搜索流（「${detectedSearchQuery}」）`
          : '关键词搜索瀑布流'
        : feedSource === 'home_discover'
          ? '首页推荐/发现流'
          : '发现/搜索瀑布流';
    return {
      pageType: 'feed',
      feedSource,
      detectedSearchQuery: feedSource === 'search_results' ? detectedSearchQuery : undefined,
      hasAiSummaryCard,
      summary:
        cards.length > 0
          ? `${feedTitle}${aiTag} · 识别到 ${cards.length} 篇真实笔记（${videoCount} 视频 / ${imageCount} 图文）`
          : hasAiSummaryCard
            ? '检测到搜索顶部 AI 回答卡片 · 已自动忽略，将上滑浏览下方真实笔记'
            : `${feedTitle} · 准备上滑加载下一屏笔记`,
      foregroundPackage: XHS_PACKAGE,
      cards,
      searchInputTarget,
      allTabTarget: allTabNode ? { x: allTabNode.cx, y: allTabNode.cy } : undefined,
      imageTabTarget: imageTabNode ? { x: imageTabNode.cx, y: imageTabNode.cy } : undefined,
      videoTabTarget: safeVideoTabTarget,
      videoTabNeedsScrollY,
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
 * Evaluates every detected waterfall card against ad/live filters, exclude words,
 * deduplication, strict media-type mode, and optional strict keyword matching,
 * returning both eligible cards and explicit skip reasons for audit & telemetry.
 */
export function evaluateFeedCards(
  cards: DetectedNoteCard[],
  config: TideConfig,
  mode: RealDeviceWorkflowMode,
  visitedTitles: string[]
): FeedEvaluationResult {
  const visitedSet = new Set(visitedTitles);
  const eligible: DetectedNoteCard[] = [];
  const skipped: EvaluatedFeedCardSkip[] = [];

  for (const c of cards) {
    if (config.skipLiveAndAds && c.isAdOrLive) {
      skipped.push({
        card: c,
        kind: 'ad',
        reason: c.adReason || '广告/直播过滤',
      });
      continue;
    }
    if (c.excludedReason) {
      skipped.push({
        card: c,
        kind: 'excluded',
        reason: `命中排除词「${c.excludedReason}」`,
      });
      continue;
    }
    if (config.deduplicateNotes && visitedSet.has(c.title)) {
      skipped.push({
        card: c,
        kind: 'duplicate',
        reason: '已浏览去重',
      });
      continue;
    }
    if (mode === 'video_stream' && c.type !== 'video') {
      skipped.push({
        card: c,
        kind: 'wrong_type',
        reason: '纯视频模式跳过图文',
      });
      continue;
    }
    if (mode === 'image_notes' && c.type !== 'image') {
      skipped.push({
        card: c,
        kind: 'wrong_type',
        reason: '纯图文模式跳过视频',
      });
      continue;
    }
    if (config.strictKeywordMatch && !c.matchedKeyword) {
      skipped.push({
        card: c,
        kind: 'no_keyword',
        reason: '严格模式未命中赛道词',
      });
      continue;
    }
    eligible.push(c);
  }

  return { eligible, skipped };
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
  const { eligible } = evaluateFeedCards(cards, config, mode, visitedTitles);
  if (eligible.length === 0) return null;

  let desiredType: 'video' | 'image';
  if (mode === 'video_stream') {
    desiredType = 'video';
  } else if (mode === 'image_notes') {
    desiredType = 'image';
  } else {
    desiredType = seededFloat(seed + 17) * 100 < config.videoRatio ? 'video' : 'image';
  }

  // Score cards: keyword match > desired media type > top-to-bottom natural reading order
  const scored = eligible.map((card, idx) => {
    let score = 0;
    if (card.matchedKeyword) score += 35;
    if (card.type === desiredType) score += 20;
    // Slight preference for cards in upper/mid viewport
    score += Math.max(0, 10 - idx * 2);
    return { card, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.card ?? null;
}

/**
 * Tracks consecutive identical feed viewport fingerprints to detect dead/bottom-of-feed stalls
 * so the runner can immediately rotate keywords instead of endlessly swiping a frozen screen.
 */
export function detectFeedStuck(
  prevFingerprint: string,
  nextFingerprint: string,
  consecutiveCount: number,
  threshold = 2
): { nextCount: number; isStuck: boolean } {
  if (!nextFingerprint || !prevFingerprint) {
    return { nextCount: 0, isStuck: false };
  }
  if (prevFingerprint === nextFingerprint) {
    const nextCount = consecutiveCount + 1;
    return { nextCount, isStuck: nextCount >= threshold };
  }
  return { nextCount: 0, isStuck: false };
}

export interface AuthorProfileRecoveryDecision {
  action: 'press_back' | 'reanchor_search' | 'relaunch_xhs';
  nextAttempts: number;
  markRecoveredFromAuthor: boolean;
}

/**
 * Decides how to recover when the real phone lands on an Author/UP profile page:
 * - Attempts 1–2: press BACK and flag `markRecoveredFromAuthor = true` so if BACK lands back on
 *   an already-finished note detail, the runner returns straight to the note feed instead of
 *   swiping left back into the author profile in a loop.
 * - Attempt 3+: stop repeating BACK and re-anchor directly via niche keyword search (or relaunch XHS).
 */
export function resolveAuthorProfileRecoveryAction(
  currentAttempts: number,
  canSearch: boolean
): AuthorProfileRecoveryDecision {
  const next = Math.max(0, currentAttempts) + 1;
  if (next <= 2) {
    return {
      action: 'press_back',
      nextAttempts: next,
      markRecoveredFromAuthor: true,
    };
  }
  return {
    action: canSearch ? 'reanchor_search' : 'relaunch_xhs',
    nextAttempts: 0,
    markRecoveredFromAuthor: false,
  };
}

export interface FeedSearchAnchorDecision {
  shouldReanchorSearch: boolean;
  targetKeyword: string | null;
  reason?: string;
}

/**
 * Decides whether landing on a feed screen should immediately re-anchor back to the active
 * keyword search results instead of accidentally browsing the Home Recommend/Discover feed.
 */
export function resolveFeedSearchAnchor(
  inspection: Pick<ScreenInspectionResult, 'pageType' | 'feedSource' | 'detectedSearchQuery'>,
  activeSearchKeyword: string | null | undefined,
  canSearch: boolean
): FeedSearchAnchorDecision {
  const lockedKw = (activeSearchKeyword || '').trim();
  if (!canSearch || !lockedKw) {
    return { shouldReanchorSearch: false, targetKeyword: null };
  }
  if (inspection.pageType === 'feed' && inspection.feedSource === 'home_discover') {
    return {
      shouldReanchorSearch: true,
      targetKeyword: lockedKw,
      reason: `检测到已退回小红书「首页推荐/发现」页，偏离当前搜索词「${lockedKw}」`,
    };
  }
  return { shouldReanchorSearch: false, targetKeyword: null };
}

/**
 * Picks the keyword to use when recovering from navigation drift:
 * preserves the currently anchored search keyword if present, only falling back to the
 * configured niche keyword library when no keyword is anchored.
 */
export function pickRecoverySearchKeyword(
  activeSearchKeyword: string | null | undefined,
  config: TideConfig,
  fallbackCursor: number
): string {
  const locked = (activeSearchKeyword || '').trim();
  if (locked) return locked;
  return pickActiveKeyword(config, fallbackCursor);
}

/**
 * Allows horizontal photo flipping only when the viewport is actively on an image note's photo carousel.
 * Swiping left while scrolled into body text or comments in Xiaohongshu drags straight into the Author Profile.
 */
export function shouldAllowHorizontalFlip(
  inspection: Pick<ScreenInspectionResult, 'pageType' | 'noteScrollZone'>
): boolean {
  if (inspection.pageType !== 'image_note') return false;
  return !inspection.noteScrollZone || inspection.noteScrollZone === 'carousel';
}

export interface SafeTapCheckResult {
  safe: boolean;
  reason?: string;
}

/**
 * Validates that an automated tap target is inside safe screen bounds (avoiding Android system
 * status bar, bottom gesture bar, and edge-back gesture zones) and never hits destructive labels.
 */
export function isSafeTapTarget(
  x: number,
  y: number,
  screenWidth: number,
  screenHeight: number,
  label = ''
): SafeTapCheckResult {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return { safe: false, reason: '无效坐标' };
  }
  const trimmed = label.trim();
  if (trimmed && FORBIDDEN_TAP_LABEL_RE.test(trimmed)) {
    return { safe: false, reason: `命中禁区高危按钮「${trimmed}」` };
  }
  if (y < Math.round(h * 0.05)) {
    return { safe: false, reason: '坐标落入顶部系统状态栏禁区' };
  }
  if (y > Math.round(h * 0.965)) {
    return { safe: false, reason: '坐标落入底部系统手势条禁区' };
  }
  if (x < Math.round(w * 0.03) || x > Math.round(w * 0.97)) {
    return { safe: false, reason: '坐标落入系统侧边返回手势禁区' };
  }
  return { safe: true };
}

/**
 * Clamps a tap coordinate safely inside the interactive viewport away from system bars and edges.
 */
export function clampTapCoordinates(
  x: number,
  y: number,
  screenWidth: number,
  screenHeight: number
): { x: number; y: number } {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));
  return {
    x: Math.max(Math.round(w * 0.04), Math.min(Math.round(w * 0.96), Math.round(x))),
    y: Math.max(Math.round(h * 0.06), Math.min(Math.round(h * 0.95), Math.round(y))),
  };
}

export interface WatchdogEvent {
  key: string;
  at: number;
}

export interface WatchdogEvaluation {
  tripped: boolean;
  count: number;
  nextHistory: WatchdogEvent[];
}

/**
 * Sliding-window Action Loop Watchdog (Circuit Breaker):
 * Trips when the same non-progress recovery action repeats >= `maxRepeats` within `windowMs`,
 * preventing infinite BACK/retry loops on unexpected App UI changes.
 */
export function evaluateActionWatchdog(
  history: WatchdogEvent[],
  key: string,
  now: number,
  windowMs = 45000,
  maxRepeats = 5
): WatchdogEvaluation {
  const cutoff = now - Math.max(5000, windowMs);
  const pruned = history.filter((item) => item.at >= cutoff && item.at <= now + 1000);
  const nextHistory = [...pruned, { key, at: now }].slice(-24);
  const count = nextHistory.filter((item) => item.key === key).length;
  return {
    tripped: count >= Math.max(2, maxRepeats),
    count,
    nextHistory,
  };
}

/**
 * Returns true if the user touched the real phone screen recently enough that an active
 * takeover auto-resume countdown should reset instead of snatching control back.
 */
export function shouldResetTakeoverCountdown(
  msSinceHumanTouch: number | null | undefined,
  thresholdMs = 3500
): boolean {
  if (typeof msSinceHumanTouch !== 'number' || !Number.isFinite(msSinceHumanTouch)) {
    return false;
  }
  return msSinceHumanTouch >= 0 && msSinceHumanTouch < thresholdMs;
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
