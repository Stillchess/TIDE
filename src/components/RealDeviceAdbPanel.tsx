import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowUp,
  Check,
  Copy,
  Download,
  ExternalLink,
  Film,
  Hand,
  Home,
  Image as ImageIcon,
  Info,
  Lock,
  MessageSquare,
  OctagonAlert,
  Pause,
  Play,
  Plug,
  RefreshCw,
  ScanSearch,
  Search,
  Smartphone,
  Terminal,
  Undo2,
  Wifi,
} from 'lucide-react';
import {
  AuditLogCategory,
  AuditTagType,
  AuthScopes,
  ImageReadPolicy,
  TideConfig,
  UserTakeoverMode,
  VideoWatchPolicy,
} from '../engine/types';
import {
  AdbDeviceInfo,
  AdbErrorDiagnosis,
  BridgeHealthResponse,
  DEFAULT_BRIDGE_URL,
  buildAdbSwipeCommand,
  generateLocalNodeBridgeScript,
  generateLocalPythonBridgeScript,
  parseAdbCommandError,
  validateBridgeUrl,
} from '../engine/realDeviceBridge';
import {
  DetectedNoteCard,
  RealDeviceWorkflowMode,
  ScreenInspectionResult,
  WatchdogEvent,
  buildCommentScrollCommand,
  buildHorizontalFlipCommand,
  chooseNextFeedCard,
  clampTapCoordinates,
  computeAdaptiveCommentLimit,
  computeCommentScrollPlan,
  computePlannedImageFlips,
  computePlannedWatchSeconds,
  detectFeedStuck,
  evaluateActionWatchdog,
  evaluateFeedCards,
  formatSecondsToClock,
  isSafeTapTarget,
  isWithinQuietHours,
  parseAndroidUiXml,
  pickActiveKeyword,
  pickRecoverySearchKeyword,
  resolveAuthorProfileRecoveryAction,
  resolveFeedSearchAnchor,
  shouldAllowHorizontalFlip,
  shouldAutoResumeFromLockStandby,
  shouldResetTakeoverCountdown,
} from '../engine/realDeviceWorkflow';
import { RealTelemetryEvent } from '../engine/realTelemetry';
import { generateAutoXScript } from '../engine/scriptGenerator';
import { formatNicheDisplay, formatTimeStamp } from '../engine/automationEngine';
import { SemanticStatus, TideSwitch } from './TidePrimitives';
import { ApkImportExportSection } from './ApkImportExportSection';

interface RealDeviceAdbPanelProps {
  config: TideConfig;
  authScopes: AuthScopes;
  todayWatchedMin?: number;
  emergencyStopNonce?: number;
  onChangeConfig: (patch: Partial<TideConfig>) => void;
  onPushAuditLog: (tag: AuditTagType, category: AuditLogCategory, message: string) => void;
  onRecordRealEvent: (event: RealTelemetryEvent) => void;
  onSyncRealDevices?: (devices: AdbDeviceInfo[], selected: AdbDeviceInfo | null, bridgeVersion: string) => void;
  onUpdateScreenSnapshot?: (blobUrl: string | null) => void;
  onUpdateRunnerState?: (active: boolean, phase: string, dwellSec: number, activeNoteTitle?: string) => void;
  onSyncDetectedCards?: (cards: DetectedNoteCard[]) => void;
  onRaiseRealAlert?: (title: string, description: string, severity: 'high' | 'medium') => void;
}

type BridgeScriptTab = 'node' | 'python' | 'autox' | 'apk';

interface RealBridgeLog {
  id: string;
  time: string;
  level: 'teal' | 'amber' | 'crimson' | 'neutral';
  text: string;
}

interface RealTaskMetrics {
  videosWatched: number;
  imageNotesRead: number;
  photosFlipped: number;
  swipesCount: number;
  skippedAds: number;
  popupsClosed: number;
}

const WORKFLOW_MODES: { id: RealDeviceWorkflowMode; label: string; desc: string }[] = [
  { id: 'smart_mixed', label: '智能混合（视频+图文）', desc: '自动识别页面，按比例进视频/翻图文/跳广告' },
  { id: 'video_stream', label: '纯刷视频流', desc: '严格只看视频，遇图文秒退并切搜索「视频」栏' },
  { id: 'image_notes', label: '纯看图文笔记', desc: '严格只看图文，遇视频秒退并切搜索「图文」栏' },
];

export function RealDeviceAdbPanel({
  config,
  authScopes,
  todayWatchedMin = 0,
  emergencyStopNonce = 0,
  onChangeConfig,
  onPushAuditLog,
  onRecordRealEvent,
  onSyncRealDevices,
  onUpdateScreenSnapshot,
  onUpdateRunnerState,
  onSyncDetectedCards,
  onRaiseRealAlert,
}: RealDeviceAdbPanelProps) {
  const [bridgeUrl, setBridgeUrl] = useState(DEFAULT_BRIDGE_URL);
  const [bridgeStatus, setBridgeStatus] = useState<'idle' | 'checking' | 'connected' | 'error'>('idle');
  const [bridgeVersion, setBridgeVersion] = useState<string>('');
  const [bridgeError, setBridgeError] = useState<string>('');
  const [commandDiagnosis, setCommandDiagnosis] = useState<AdbErrorDiagnosis | null>(null);
  const [devices, setDevices] = useState<AdbDeviceInfo[]>([]);
  const [selectedSerial, setSelectedSerial] = useState<string>('');

  const [autoMirror, setAutoMirror] = useState(true);
  const [screenBlobUrl, setScreenBlobUrl] = useState<string | null>(null);
  const [screenLoading, setScreenLoading] = useState(false);

  const [workflowMode, setWorkflowMode] = useState<RealDeviceWorkflowMode>('smart_mixed');
  const [autoSearchRotation, setAutoSearchRotation] = useState(true);
  const [realRunnerActive, setRealRunnerActive] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>('待机就绪');
  const [dwellCountdown, setDwellCountdown] = useState<number>(0);

  const [lastInspection, setLastInspection] = useState<ScreenInspectionResult | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [bridgeNeedsUpgrade, setBridgeNeedsUpgrade] = useState(false);
  const [takeoverInfo, setTakeoverInfo] = useState<{
    reason: string;
    startedAt: number;
    autoResumeRemainSec: number | null;
  } | null>(null);
  const [lockedStandbyInfo, setLockedStandbyInfo] = useState<{
    reason: string;
    pausedAt: number;
  } | null>(null);

  const [metrics, setMetrics] = useState<RealTaskMetrics>({
    videosWatched: 0,
    imageNotesRead: 0,
    photosFlipped: 0,
    swipesCount: 0,
    skippedAds: 0,
    popupsClosed: 0,
  });

  const [scriptTab, setScriptTab] = useState<BridgeScriptTab>('node');
  const [showCodePreview, setShowCodePreview] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [quickSearchDraft, setQuickSearchDraft] = useState('');
  const [activeSearchKeyword, setActiveSearchKeyword] = useState<string>('');

  const [bridgeLogs, setBridgeLogs] = useState<RealBridgeLog[]>([
    {
      id: 'rb-init',
      time: formatTimeStamp(),
      level: 'neutral',
      text: '等待连接本机真机桥接服务 (http://127.0.0.1:18610) · 全站仅记录真实手机执行数据',
    },
  ]);

  const seedRef = useRef(1);
  const configRef = useRef(config);
  configRef.current = config;
  const authScopesRef = useRef(authScopes);
  authScopesRef.current = authScopes;
  const workflowModeRef = useRef(workflowMode);
  workflowModeRef.current = workflowMode;
  const autoSearchRef = useRef(autoSearchRotation);
  autoSearchRef.current = autoSearchRotation;
  const runnerActiveRef = useRef(realRunnerActive);
  runnerActiveRef.current = realRunnerActive;
  const todayWatchedMinRef = useRef(todayWatchedMin);
  todayWatchedMinRef.current = todayWatchedMin;
  const currentNoteTitleRef = useRef<string>('');
  const currentNoteTypeRef = useRef<'video' | 'image' | undefined>(undefined);
  const currentMatchedKwRef = useRef<string | null>(null);
  const currentVideoDurationSecRef = useRef<number | undefined>(undefined);
  const currentImageTotalPagesRef = useRef<number | undefined>(undefined);
  const searchTabSwitchedRef = useRef<boolean>(false);
  const unknownRecoveryCountRef = useRef<number>(0);
  const authorProfileRecoveryCountRef = useRef<number>(0);
  const justExitedAuthorProfileRef = useRef<boolean>(false);
  const watchdogHistoryRef = useRef<WatchdogEvent[]>([]);
  const inspectFailCountRef = useRef<number>(0);
  const networkRetryCountRef = useRef<number>(0);
  const activeSearchKeywordRef = useRef<string>('');
  const lockedStandbyRef = useRef<boolean>(false);
  const deviceStateSupportedRef = useRef<boolean>(true);
  const tabBarScrolledForVideoRef = useRef<boolean>(false);

  const setAnchoredKeyword = useCallback((kw: string) => {
    const cleaned = kw.trim();
    activeSearchKeywordRef.current = cleaned;
    setActiveSearchKeyword(cleaned);
  }, []);

  useEffect(() => {
    searchTabSwitchedRef.current = false;
    tabBarScrolledForVideoRef.current = false;
  }, [workflowMode]);

  const visitedTitlesRef = useRef<string[]>([]);
  const recordedSkippedTitlesRef = useRef<Set<string>>(new Set());
  const lastFeedFingerprintRef = useRef<string>('');
  const stuckFeedCountRef = useRef<number>(0);
  const feedSwipesSinceSearchRef = useRef(0);
  const keywordCursorRef = useRef(0);
  const screenBlobUrlRef = useRef<string | null>(null);

  const urlCheck = useMemo(() => validateBridgeUrl(bridgeUrl), [bridgeUrl]);
  const selectedDevice = useMemo(
    () => devices.find((d) => d.serial === selectedSerial) ?? devices[0] ?? null,
    [devices, selectedSerial]
  );

  // Sync live state upward to App.tsx so Overview / Live / Devices views always show 100% real data
  useEffect(() => {
    onSyncRealDevices?.(devices, selectedDevice, bridgeVersion);
  }, [devices, selectedDevice, bridgeVersion, onSyncRealDevices]);

  useEffect(() => {
    onUpdateScreenSnapshot?.(screenBlobUrl);
  }, [screenBlobUrl, onUpdateScreenSnapshot]);

  useEffect(() => {
    onUpdateRunnerState?.(realRunnerActive, phaseLabel, dwellCountdown, currentNoteTitleRef.current || undefined);
  }, [realRunnerActive, phaseLabel, dwellCountdown, onUpdateRunnerState]);

  const pushRealLog = useCallback((level: RealBridgeLog['level'], text: string) => {
    setBridgeLogs((prev) =>
      [
        {
          id: `rb-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          time: formatTimeStamp(),
          level,
          text,
        },
        ...prev,
      ].slice(0, 40)
    );
  }, []);

  useEffect(() => {
    return () => {
      if (screenBlobUrlRef.current) {
        URL.revokeObjectURL(screenBlobUrlRef.current);
      }
    };
  }, []);

  const urlCheckRef = useRef(urlCheck);
  urlCheckRef.current = urlCheck;
  const selectedDeviceRef = useRef(selectedDevice);
  selectedDeviceRef.current = selectedDevice;
  const onEnterTakeoverRef = useRef<(reason: string) => void>(() => {});
  const onEnterLockStandbyRef = useRef<(reason: string) => void>(() => {});

  const sleepCancellable = useCallback(async (seconds: number, label: string) => {
    const totalMs = Math.max(200, Math.round(seconds * 1000));
    const started = Date.now();
    let lastFastPollAt = started;
    setPhaseLabel(label);
    while (runnerActiveRef.current) {
      const now = Date.now();
      const remaining = Math.max(0, (totalMs - (now - started)) / 1000);
      setDwellCountdown(Math.round(remaining * 10) / 10);
      if (remaining <= 0) return true;

      // Fast ~1s hardware lock & touch check during dwell (60ms endpoint, skips on 404 for older bridge)
      if (
        deviceStateSupportedRef.current &&
        totalMs >= 900 &&
        now - lastFastPollAt >= 1000 &&
        urlCheckRef.current.valid &&
        selectedDeviceRef.current
      ) {
        lastFastPollAt = now;
        try {
          const res = await fetch(
            `${urlCheckRef.current.normalized}/api/device-state?serial=${encodeURIComponent(selectedDeviceRef.current.serial)}&t=${now}`,
            { cache: 'no-store' }
          );
          if (res.status === 404) {
            deviceStateSupportedRef.current = false;
          } else if (res.ok) {
            const data = await res.json();
            if (!runnerActiveRef.current) break;
            if (data?.screenOff || data?.keyguardLocked) {
              onEnterLockStandbyRef.current(
                data.screenOff
                  ? '检测到手机硬件息屏（屏幕已关闭），已即时暂停等待解锁后自动恢复'
                  : '检测到手机已进入锁屏状态，已即时暂停等待解锁后自动恢复'
              );
              setDwellCountdown(0);
              return false;
            }
            if (data?.humanTouchDetected) {
              onEnterTakeoverRef.current('检测到你在真机屏幕上手动操作，脚本已立即暂停交出控制权');
              setDwellCountdown(0);
              return false;
            }
          }
        } catch {
          // Ignore transient poll errors during dwell
        }
      }

      if (!runnerActiveRef.current) break;
      await new Promise((r) => window.setTimeout(r, Math.min(350, remaining * 1000)));
    }
    setDwellCountdown(0);
    return false;
  }, []);

  const fetchRealScreenshot = useCallback(
    async (baseUrl: string, serial: string) => {
      if (!serial) return;
      setScreenLoading(true);
      try {
        const res = await fetch(
          `${baseUrl}/api/screenshot?serial=${encodeURIComponent(serial)}&t=${Date.now()}`,
          { cache: 'no-store' }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const nextUrl = URL.createObjectURL(blob);
        if (screenBlobUrlRef.current) {
          URL.revokeObjectURL(screenBlobUrlRef.current);
        }
        screenBlobUrlRef.current = nextUrl;
        setScreenBlobUrl(nextUrl);
      } catch (err) {
        pushRealLog(
          'amber',
          `真机截屏刷新失败：${err instanceof Error ? err.message : '网络中断'}`
        );
      } finally {
        setScreenLoading(false);
      }
    },
    [pushRealLog]
  );

  const handleCheckBridge = useCallback(async () => {
    const check = validateBridgeUrl(bridgeUrl);
    if (!check.valid) {
      setBridgeStatus('error');
      setBridgeError(check.error || '地址格式不正确');
      pushRealLog('amber', check.error || '地址格式不正确');
      return;
    }

    setBridgeStatus('checking');
    setBridgeError('');
    pushRealLog('neutral', `正在检测本机 ADB 桥接服务：${check.normalized}/api/health`);

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`${check.normalized}/api/health`, {
        signal: controller.signal,
      });
      window.clearTimeout(timeoutId);

      if (!res.ok) {
        throw new Error(`桥接返回状态码 ${res.status}`);
      }
      const data = (await res.json()) as BridgeHealthResponse;
      setBridgeVersion(data.bridgeVersion || '1.0.0');
      const isLegacy = !data.bridgeVersion || !data.bridgeVersion.startsWith('1.4');
      setBridgeNeedsUpgrade(isLegacy);

      if (!data.ok || !data.adbAvailable) {
        setBridgeStatus('error');
        setDevices([]);
        const msg = data.error || '本机未检测到 adb，请先安装 Android Platform Tools';
        setBridgeError(msg);
        pushRealLog('crimson', msg);
        return;
      }

      const onlineDevices = data.devices.filter((d) => d.state === 'device');
      setDevices(data.devices);

      if (onlineDevices.length === 0) {
        setBridgeStatus('error');
        setSelectedSerial('');
        const firstDev = data.devices[0];
        let msg: string;
        if (firstDev && firstDev.state === 'offline') {
          msg = `检测到手机 ${firstDev.serial}，但当前 ADB 状态为 offline（休眠/拔插后常见假死）。请解锁手机屏幕、将 USB 模式切为「传输文件」，并在电脑终端执行 adb kill-server && adb start-server 后重试。`;
        } else if (firstDev && firstDev.state === 'unauthorized') {
          msg = `检测到手机 ${firstDev.serial}，当前状态为 unauthorized（未授权）。请解锁手机查看是否弹出「允许 USB 调试」并勾选「一律允许」；若未弹窗，请在开发者选项里点「撤销 USB 调试授权」后重新插拔数据线。`;
        } else if (firstDev) {
          msg = `检测到手机 ${firstDev.serial}，当前状态为「${firstDev.state}」（非就绪状态）。请解锁手机、将 USB 连接方式改为「传输文件 (MTP)」后重新插拔并重试。`;
        } else {
          msg = '本机桥接已就绪，但未检测到 USB 连接的安卓真机。请检查数据线与「USB 调试」开关。';
        }
        setBridgeError(msg);
        pushRealLog('amber', msg);
        return;
      }

      const firstSerial = onlineDevices[0].serial;
      setSelectedSerial(firstSerial);
      setBridgeStatus('connected');
      setBridgeError('');
      setCommandDiagnosis(null);
      pushRealLog(
        'teal',
        `真机连接成功：${onlineDevices[0].model} (${firstSerial}) · ${onlineDevices[0].width}×${onlineDevices[0].height} · 桥接 v${data.bridgeVersion || '1.0'}`
      );
      onPushAuditLog(
        '启动',
        'system',
        `[真机ADB] 已连接真实手机 ${onlineDevices[0].model} (${firstSerial})`
      );
      await fetchRealScreenshot(check.normalized, firstSerial);
    } catch {
      setBridgeStatus('error');
      setDevices([]);
      setSelectedSerial('');
      const isIframe = typeof window !== 'undefined' && window.self !== window.top;
      const msg = isIframe
        ? '浏览器拦截了当前预览窗口对 http://127.0.0.1:18610 的访问（或桥接未启动）。若终端已显示「已启动: http://127.0.0.1:18610」，请重新下载最新版 v1.3 tide-adb-bridge.mjs 运行后，直接在电脑浏览器新标签页打开 http://127.0.0.1:18610 即可同源直控真机。'
        : '未连接到本机桥接服务。请确认地址为 http://127.0.0.1:18610（不要填手机 IP），并在电脑终端运行 node tide-adb-bridge.mjs 后再次检测。';
      setBridgeError(msg);
      pushRealLog('amber', msg);
    }
  }, [bridgeUrl, fetchRealScreenshot, onPushAuditLog, pushRealLog]);

  const sendBridgePost = useCallback(
    async (path: string, body: Record<string, unknown>) => {
      if (!urlCheck.valid || !selectedDevice) return false;
      try {
        const res = await fetch(`${urlCheck.normalized}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serial: selectedDevice.serial, ...body }),
        });
        if (res.status === 404 && path === '/api/search-xhs') {
          setBridgeNeedsUpgrade(true);
          pushRealLog('amber', '当前运行的旧版桥接脚本不支持关键词直达搜索，请重新下载最新版 v1.3 tide-adb-bridge.mjs 并重启。');
          return false;
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        setCommandDiagnosis(null);
        return true;
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : '连接断开';
        const diagnosis = parseAdbCommandError(rawMsg);
        setCommandDiagnosis(diagnosis);
        if (diagnosis.shouldPauseRunner) {
          runnerActiveRef.current = false;
          setRealRunnerActive(false);
          setPhaseLabel('已因权限/连接异常自动暂停');
          onRaiseRealAlert?.(
            diagnosis.code === 'INJECT_EVENTS_DENIED'
              ? '手机拦截了 USB 模拟点击权限 (INJECT_EVENTS)'
              : '真机 ADB 指令执行受阻',
            diagnosis.shortMessage,
            'high'
          );
        }
        pushRealLog('crimson', `真机指令被拦截 (${path})：${diagnosis.shortMessage}`);
        return false;
      }
    },
    [urlCheck, selectedDevice, pushRealLog, onRaiseRealAlert]
  );

  const enterScreenLockedStandby = useCallback(
    (reason: string) => {
      if (lockedStandbyRef.current && !runnerActiveRef.current) return;
      runnerActiveRef.current = false;
      setRealRunnerActive(false);
      setTakeoverInfo(null);
      setDwellCountdown(0);
      lockedStandbyRef.current = true;
      setLockedStandbyInfo({ reason, pausedAt: Date.now() });
      setPhaseLabel('手机已息屏/锁屏，已安全暂停（解锁后自动恢复）');
      pushRealLog('amber', reason);
      onPushAuditLog('异常', 'exception', `[真机ADB] ${reason}`);
      onRaiseRealAlert?.(
        '真机已锁屏或息屏（等待解锁自动恢复）',
        `${reason}。解锁亮屏后脚本将自动恢复继续执行，无需手动重按开始。`,
        'high'
      );
    },
    [pushRealLog, onPushAuditLog, onRaiseRealAlert]
  );

  const resumeFromLockStandby = useCallback(async () => {
    lockedStandbyRef.current = false;
    setLockedStandbyInfo(null);
    setTakeoverInfo(null);
    // Clear touch flag so the user's unlock swipe/PIN is NOT misread as manual takeover!
    if (urlCheck.valid && selectedDevice) {
      try {
        await fetch(`${urlCheck.normalized}/api/clear-takeover`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serial: selectedDevice.serial }),
        });
      } catch {
        // Older bridge without /api/clear-takeover; safe to ignore
      }
    }
    unknownRecoveryCountRef.current = 0;
    authorProfileRecoveryCountRef.current = 0;
    justExitedAuthorProfileRef.current = false;
    inspectFailCountRef.current = 0;
    networkRetryCountRef.current = 0;
    watchdogHistoryRef.current = [];
    currentNoteTypeRef.current = undefined;
    currentNoteTitleRef.current = '';
    currentVideoDurationSecRef.current = undefined;
    currentImageTotalPagesRef.current = undefined;
    setCommandDiagnosis(null);
    setRealRunnerActive(true);
    pushRealLog('teal', '检测到手机已解锁亮屏，已自动恢复真机巡航');
    onPushAuditLog('恢复', 'recovery', '[真机ADB] 检测到手机已解锁亮屏，已自动恢复任务执行');
  }, [urlCheck, selectedDevice, pushRealLog, onPushAuditLog]);

  const enterUserTakeover = useCallback(
    (reason: string) => {
      runnerActiveRef.current = false;
      setRealRunnerActive(false);
      lockedStandbyRef.current = false;
      setLockedStandbyInfo(null);
      setDwellCountdown(0);
      setPhaseLabel('人工临时接管中 · 已让出手机控制权');
      const cfg = configRef.current;
      const autoSec =
        cfg.userTakeoverMode === 'auto_resume'
          ? Math.max(10, Math.min(120, Math.round(cfg.userTakeoverAutoResumeSec ?? 25)))
          : null;
      setTakeoverInfo({
        reason,
        startedAt: Date.now(),
        autoResumeRemainSec: autoSec,
      });
      pushRealLog(
        'amber',
        `${reason}${autoSec ? `（无人工触控 ${autoSec}s 后自动恢复，或随时手动恢复）` : '（请自由操作，结束后点击「结束接管 · 恢复巡航」）'}`
      );
      onPushAuditLog('任务', 'system', `[真机ADB] 人工临时接管：${reason}`);
    },
    [pushRealLog, onPushAuditLog]
  );

  onEnterTakeoverRef.current = enterUserTakeover;
  onEnterLockStandbyRef.current = enterScreenLockedStandby;

  const handleResumeFromTakeover = useCallback(async () => {
    setTakeoverInfo(null);
    lockedStandbyRef.current = false;
    setLockedStandbyInfo(null);
    if (urlCheck.valid && selectedDevice) {
      try {
        await fetch(`${urlCheck.normalized}/api/clear-takeover`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ serial: selectedDevice.serial }),
        });
      } catch {
        // v1.3 bridge does not expose /api/clear-takeover; safe to ignore
      }
    }
    unknownRecoveryCountRef.current = 0;
    authorProfileRecoveryCountRef.current = 0;
    justExitedAuthorProfileRef.current = false;
    inspectFailCountRef.current = 0;
    networkRetryCountRef.current = 0;
    watchdogHistoryRef.current = [];
    currentNoteTypeRef.current = undefined;
    currentNoteTitleRef.current = '';
    currentMatchedKwRef.current = null;
    currentVideoDurationSecRef.current = undefined;
    currentImageTotalPagesRef.current = undefined;
    setCommandDiagnosis(null);
    setRealRunnerActive(true);
    pushRealLog('teal', '已结束人工临时接管，正在重新识别真机当前页面并恢复自动巡航');
    onPushAuditLog('恢复', 'recovery', '[真机ADB] 结束人工临时接管，恢复自动巡航');
  }, [urlCheck, selectedDevice, pushRealLog, onPushAuditLog]);

  // Countdown & auto-resume effect when userTakeoverMode === 'auto_resume'
  // Enterprise guardrail: resets countdown whenever physical screen touches are still active!
  useEffect(() => {
    if (!takeoverInfo || takeoverInfo.autoResumeRemainSec === null) return;
    if (takeoverInfo.autoResumeRemainSec <= 0) {
      void handleResumeFromTakeover();
      return;
    }
    const timer = window.setTimeout(() => {
      setTakeoverInfo((prev) =>
        prev && prev.autoResumeRemainSec !== null
          ? { ...prev, autoResumeRemainSec: Math.max(0, prev.autoResumeRemainSec - 1) }
          : prev
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [takeoverInfo, handleResumeFromTakeover]);

  // Poll bridge touch recency while takeover auto-resume is ticking so we NEVER snatch control while user is still swiping
  useEffect(() => {
    if (!takeoverInfo || takeoverInfo.autoResumeRemainSec === null) return;
    if (!urlCheck.valid || !selectedDevice) return;
    const pollId = window.setInterval(async () => {
      try {
        const res = await fetch(
          `${urlCheck.normalized}/api/inspect?serial=${encodeURIComponent(selectedDevice.serial)}&t=${Date.now()}`,
          { cache: 'no-store' }
        );
        if (!res.ok) return;
        const data = await res.json();
        if (shouldResetTakeoverCountdown(data?.msSinceHumanTouch, 3500)) {
          const resetSec = Math.max(
            10,
            Math.min(120, Math.round(configRef.current.userTakeoverAutoResumeSec ?? 25))
          );
          setTakeoverInfo((prev) =>
            prev && prev.autoResumeRemainSec !== null && prev.autoResumeRemainSec < resetSec
              ? { ...prev, autoResumeRemainSec: resetSec }
              : prev
          );
        }
      } catch {
        // Ignore transient poll errors during takeover
      }
    }, 2000);
    return () => window.clearInterval(pollId);
  }, [Boolean(takeoverInfo && takeoverInfo.autoResumeRemainSec !== null), urlCheck.valid, urlCheck.normalized, selectedDevice]);

  const sendSafeTap = useCallback(
    async (target: { x: number; y: number }, label = '') => {
      if (!selectedDevice) return false;
      const check = isSafeTapTarget(
        target.x,
        target.y,
        selectedDevice.width,
        selectedDevice.height,
        label
      );
      if (!check.safe) {
        pushRealLog('amber', `安全点击护栏已拦截高危/越界点击：${check.reason}`);
        onRecordRealEvent({ kind: 'drift_recovery' });
        return false;
      }
      const clamped = clampTapCoordinates(
        target.x,
        target.y,
        selectedDevice.width,
        selectedDevice.height
      );
      return sendBridgePost('/api/tap', clamped);
    },
    [selectedDevice, sendBridgePost, pushRealLog, onRecordRealEvent]
  );

  const inspectRealScreen = useCallback(async (): Promise<
    (ScreenInspectionResult & { humanTouchDetected?: boolean; msSinceHumanTouch?: number | null }) | null
  > => {
    if (!urlCheck.valid || !selectedDevice) return null;
    setInspectLoading(true);
    try {
      const res = await fetch(
        `${urlCheck.normalized}/api/inspect?serial=${encodeURIComponent(selectedDevice.serial)}&t=${Date.now()}`,
        { cache: 'no-store' }
      );
      if (res.status === 404) {
        setBridgeNeedsUpgrade(true);
        return null;
      }
      const data = await res.json();
      if (!res.ok || !data.ok || typeof data.xml !== 'string') {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      if (data.bridgeVersion) {
        setBridgeVersion(String(data.bridgeVersion));
        setBridgeNeedsUpgrade(!String(data.bridgeVersion).startsWith('1.4'));
      }
      const parsed = parseAndroidUiXml(
        data.xml,
        selectedDevice.width,
        selectedDevice.height,
        configRef.current,
        selectedDevice.foregroundPackage || '',
        typeof data.activityName === 'string' ? data.activityName : '',
        Boolean(data.idleBlocked),
        currentNoteTypeRef.current,
        {
          screenOff: Boolean(data.screenOff),
          keyguardLocked: Boolean(data.keyguardLocked),
          imeVisible: Boolean(data.imeVisible),
        }
      );
      setLastInspection(parsed);
      if (
        parsed.detectedSearchQuery &&
        (parsed.feedSource === 'search_results' || parsed.pageType === 'search_wrong_tab')
      ) {
        setAnchoredKeyword(parsed.detectedSearchQuery);
      }
      if (parsed.cards.length > 0) {
        onSyncDetectedCards?.(parsed.cards);
      }
      return {
        ...parsed,
        humanTouchDetected: Boolean(data.humanTouchDetected),
        msSinceHumanTouch:
          typeof data.msSinceHumanTouch === 'number' ? data.msSinceHumanTouch : null,
      };
    } catch (err) {
      pushRealLog(
        'amber',
        `真机页面节点识别暂不可用：${err instanceof Error ? err.message : '超时'}（将按安全节奏重试）`
      );
      return null;
    } finally {
      setInspectLoading(false);
    }
  }, [urlCheck, selectedDevice, pushRealLog, onSyncDetectedCards, setAnchoredKeyword]);

  const handleLaunchRealXhs = useCallback(async () => {
    if (!selectedDevice) return;
    pushRealLog('teal', `正在真机 ${selectedDevice.model} 上启动真实小红书 (com.xingin.xhs)…`);
    const ok = await sendBridgePost('/api/launch-xhs', {});
    if (ok) {
      onPushAuditLog('启动', 'system', `[真机ADB] 已在 ${selectedDevice.model} 启动真实小红书 App`);
      window.setTimeout(() => {
        void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
      }, 1500);
    }
  }, [selectedDevice, sendBridgePost, onPushAuditLog, fetchRealScreenshot, urlCheck.normalized, pushRealLog]);

  const handleSearchKeywordOnPhone = useCallback(
    async (keyword: string) => {
      if (!selectedDevice) return false;
      const cleaned = keyword.trim();
      if (!cleaned) return false;
      pushRealLog('teal', `正在真机小红书搜索垂直赛道词：「${cleaned}」…`);
      const ok = await sendBridgePost('/api/search-xhs', { keyword: cleaned });
      if (ok) {
        setAnchoredKeyword(cleaned);
        searchTabSwitchedRef.current = false;
        tabBarScrolledForVideoRef.current = false;
        currentNoteTypeRef.current = undefined;
        currentVideoDurationSecRef.current = undefined;
        currentImageTotalPagesRef.current = undefined;
        onPushAuditLog('任务', 'action', `[真机ADB] 搜索垂直赛道词「${cleaned}」`);
        window.setTimeout(() => {
          void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
        }, 1600);
      }
      return ok;
    },
    [selectedDevice, sendBridgePost, onPushAuditLog, fetchRealScreenshot, urlCheck.normalized, pushRealLog, setAnchoredKeyword]
  );

  const handleRealSwipeOnce = useCallback(async () => {
    if (!selectedDevice) return false;
    const cfg = configRef.current;
    const cmd = buildAdbSwipeCommand(
      cfg,
      selectedDevice.width,
      selectedDevice.height,
      seedRef.current++
    );
    const ok = await sendBridgePost('/api/swipe', {
      x1: cmd.x1,
      y1: cmd.y1,
      x2: cmd.x2,
      y2: cmd.y2,
      durationMs: cmd.durationMs,
    });
    if (ok) {
      setMetrics((m) => ({ ...m, swipesCount: m.swipesCount + 1 }));
      onRecordRealEvent({ kind: 'swipe', dwellSec: 0 });
      pushRealLog(
        'teal',
        `真机上滑刷流：(${cmd.x1},${cmd.y1})→(${cmd.x2},${cmd.y2}) · ${cmd.durationMs}ms`
      );
      onPushAuditLog(
        '滑动',
        'action',
        `[真机ADB] ${selectedDevice.model} 上滑 ${cmd.screenFraction} 屏 (${cmd.durationMs}ms)`
      );
      window.setTimeout(() => {
        void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
      }, cmd.durationMs + 350);
    }
    return ok;
  }, [
    selectedDevice,
    sendBridgePost,
    onRecordRealEvent,
    pushRealLog,
    onPushAuditLog,
    fetchRealScreenshot,
    urlCheck.normalized,
  ]);

  const handleHorizontalFlipOnce = useCallback(async () => {
    if (!selectedDevice) return false;
    const cmd = buildHorizontalFlipCommand(
      selectedDevice.width,
      selectedDevice.height,
      configRef.current.humanBezierJitter,
      seedRef.current++
    );
    const ok = await sendBridgePost('/api/swipe', {
      x1: cmd.x1,
      y1: cmd.y1,
      x2: cmd.x2,
      y2: cmd.y2,
      durationMs: cmd.durationMs,
    });
    if (ok) {
      setMetrics((m) => ({ ...m, photosFlipped: m.photosFlipped + 1 }));
      onRecordRealEvent({ kind: 'photo_flip' });
      pushRealLog('teal', `图文笔记横向翻页：左滑看下一张图 (${cmd.durationMs}ms)`);
      onPushAuditLog('图文', 'action', `[真机ADB] 图文笔记左滑翻页 (${cmd.durationMs}ms)`);
      window.setTimeout(() => {
        void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
      }, 650);
    }
    return ok;
  }, [
    selectedDevice,
    sendBridgePost,
    onRecordRealEvent,
    pushRealLog,
    onPushAuditLog,
    fetchRealScreenshot,
    urlCheck.normalized,
  ]);

  const handleScrollCommentsOnce = useCallback(async () => {
    if (!selectedDevice) return false;
    const cmd = buildCommentScrollCommand(
      selectedDevice.width,
      selectedDevice.height,
      configRef.current.humanBezierJitter,
      seedRef.current++
    );
    const ok = await sendBridgePost('/api/swipe', {
      x1: cmd.x1,
      y1: cmd.y1,
      x2: cmd.x2,
      y2: cmd.y2,
      durationMs: cmd.durationMs,
    });
    if (ok) {
      pushRealLog('neutral', `已下滑阅读笔记正文与评论区 (${cmd.durationMs}ms)`);
      window.setTimeout(() => {
        void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
      }, 650);
    }
    return ok;
  }, [selectedDevice, sendBridgePost, pushRealLog, fetchRealScreenshot, urlCheck.normalized]);

  const handleTapDetectedCard = useCallback(
    async (card: DetectedNoteCard) => {
      if (!selectedDevice) return false;
      const ok = await sendSafeTap({ x: card.cx, y: card.cy }, card.title);
      if (ok) {
        visitedTitlesRef.current = [card.title, ...visitedTitlesRef.current].slice(0, 60);
        authorProfileRecoveryCountRef.current = 0;
        justExitedAuthorProfileRef.current = false;
        currentNoteTitleRef.current = card.title;
        currentNoteTypeRef.current = card.type;
        currentMatchedKwRef.current = card.matchedKeyword;
        currentVideoDurationSecRef.current = card.durationSec;
        currentImageTotalPagesRef.current = card.totalPages;
        const metaNote =
          card.type === 'video' && card.durationLabel
            ? ` · 时长 ${card.durationLabel}`
            : card.type === 'image' && card.totalPages
              ? ` · 共 ${card.totalPages} 页`
              : '';
        pushRealLog(
          'teal',
          `点进真实${card.type === 'video' ? '视频' : '图文'}笔记：「${card.title.slice(0, 22)}」${metaNote}${card.matchedKeyword ? `（命中词：${card.matchedKeyword}）` : ''}`
        );
        window.setTimeout(() => {
          void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
        }, 1200);
      }
      return ok;
    },
    [selectedDevice, sendBridgePost, pushRealLog, fetchRealScreenshot, urlCheck.normalized]
  );

  const handleTapOnMirror = async (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!selectedDevice) return;
    if (runnerActiveRef.current) {
      enterUserTakeover('你点击了真机实时画面，已自动切换为人工临时接管');
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const realX = Math.round(relX * selectedDevice.width);
    const realY = Math.round(relY * selectedDevice.height);
    const ok = await sendBridgePost('/api/tap', { x: realX, y: realY });
    if (ok) {
      pushRealLog('neutral', `真机点按坐标：(${realX}, ${realY})`);
      window.setTimeout(() => {
        void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
      }, 450);
    }
  };

  const handleRealKey = useCallback(
    async (key: 'BACK' | 'HOME') => {
      if (!selectedDevice) return false;
      const ok = await sendBridgePost('/api/key', { key });
      if (ok) {
        pushRealLog('neutral', `已向真机发送系统键：${key === 'BACK' ? '返回' : '回到桌面'}`);
        window.setTimeout(() => {
          void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
        }, 500);
      }
      return ok;
    },
    [selectedDevice, sendBridgePost, pushRealLog, fetchRealScreenshot, urlCheck.normalized]
  );

  // Live screenshot polling when connected and autoMirror is enabled
  useEffect(() => {
    if (bridgeStatus !== 'connected' || !selectedDevice || !autoMirror || !urlCheck.valid) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial);
    }, 2200);
    return () => window.clearInterval(timer);
  }, [bridgeStatus, selectedDevice, autoMirror, urlCheck.valid, urlCheck.normalized, fetchRealScreenshot]);

  // Auto-resume polling when paused in lock-screen standby: resumes automatically once phone is unlocked!
  useEffect(() => {
    if (!lockedStandbyInfo || bridgeStatus !== 'connected' || !selectedDevice || !urlCheck.valid) {
      return;
    }
    let cancelled = false;
    let inFlight = false;
    const pollId = window.setInterval(async () => {
      if (cancelled || inFlight || !lockedStandbyRef.current) return;
      inFlight = true;
      try {
        let unlocked = false;
        if (deviceStateSupportedRef.current) {
          const res = await fetch(
            `${urlCheck.normalized}/api/device-state?serial=${encodeURIComponent(selectedDevice.serial)}&t=${Date.now()}`,
            { cache: 'no-store' }
          );
          if (res.status === 404) {
            deviceStateSupportedRef.current = false;
          } else if (res.ok) {
            const data = await res.json();
            unlocked = shouldAutoResumeFromLockStandby({
              screenOff: Boolean(data.screenOff),
              keyguardLocked: Boolean(data.keyguardLocked),
            });
          }
        }
        if (!deviceStateSupportedRef.current) {
          const check = await inspectRealScreen();
          if (check) {
            unlocked = shouldAutoResumeFromLockStandby({ pageType: check.pageType });
          }
        }
        if (unlocked && !cancelled && lockedStandbyRef.current) {
          setPhaseLabel('检测到手机已解锁，正在准备自动恢复巡航…');
          await new Promise((r) => window.setTimeout(r, 1200));
          if (!cancelled && lockedStandbyRef.current) {
            await resumeFromLockStandby();
          }
        }
      } catch {
        // Ignore transient poll errors while locked
      } finally {
        inFlight = false;
      }
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(pollId);
    };
  }, [lockedStandbyInfo, bridgeStatus, selectedDevice, urlCheck.valid, urlCheck.normalized, inspectRealScreen, resumeFromLockStandby]);

  // Respond to global emergency stop triggered from header or other views
  useEffect(() => {
    if (emergencyStopNonce <= 0) return;
    runnerActiveRef.current = false;
    setRealRunnerActive(false);
    lockedStandbyRef.current = false;
    setLockedStandbyInfo(null);
    setDwellCountdown(0);
    setPhaseLabel('已响应全局熔断停止');
    if (bridgeStatus === 'connected' && selectedDevice) {
      void handleRealKey('HOME');
      pushRealLog('crimson', '已响应全局熔断：立即停止真机任务并返回桌面');
    }
  }, [emergencyStopNonce, bridgeStatus, selectedDevice, handleRealKey, pushRealLog]);

  // REAL ON-DEVICE SMART AUTOMATION LOOP (Video watching + Image note multi-photo flipping + Comment scroll + Niche search + Ad skip)
  useEffect(() => {
    if (!realRunnerActive || bridgeStatus !== 'connected' || !selectedDevice) {
      return;
    }

    let cancelled = false;
    runnerActiveRef.current = true;

    const runSmartLoop = async () => {
      while (!cancelled && runnerActiveRef.current) {
        const cfg = configRef.current;
        const mode = workflowModeRef.current;

        // Guard 1: Enforce daily watch-time cap only when a custom positive cap (> 0) is enabled
        if (
          cfg.stopOnCapReached &&
          cfg.dailyMaxHours > 0 &&
          todayWatchedMinRef.current >= cfg.dailyMaxHours * 60
        ) {
          runnerActiveRef.current = false;
          setRealRunnerActive(false);
          setPhaseLabel(`已达今日观看上限 (${cfg.dailyMaxHours}h)，自动停止`);
          pushRealLog('amber', `今日真实观看已达到上限 ${cfg.dailyMaxHours} 小时，已按安全策略自动停止任务`);
          onPushAuditLog('任务', 'system', `[真机ADB] 达到单日上限 ${cfg.dailyMaxHours}h，已自动停止`);
          break;
        }

        // Guard 2: Enforce quiet hours (e.g. "23:00 – 07:00")
        if (cfg.nightQuietEnabled && cfg.nightQuietWindow) {
          const parts = cfg.nightQuietWindow.split(/[-–—~]/).map((s) => s.trim());
          const quietStart = parts[0] || '23:00';
          const quietEnd = parts[1] || '07:00';
          if (isWithinQuietHours(quietStart, quietEnd)) {
            runnerActiveRef.current = false;
            setRealRunnerActive(false);
            setPhaseLabel(`当前处于夜间静默时段 (${cfg.nightQuietWindow})，已暂停`);
            pushRealLog('amber', `当前处于夜间静默时段 (${cfg.nightQuietWindow})，任务已自动暂停保护账号（如需夜间测试，可在左侧「节奏与上限」关闭夜间静默）`);
            onPushAuditLog('任务', 'system', `[真机ADB] 命中夜间静默时段 (${cfg.nightQuietWindow})，自动暂停`);
            break;
          }
        }

        setPhaseLabel('正在识别真机当前页面…');
        const inspection = await inspectRealScreen();
        if (cancelled || !runnerActiveRef.current) break;

        // CASE A: Bridge UI/Activity inspection succeeded — execute real page-aware workflow!
        if (inspection) {
          inspectFailCountRef.current = 0;

          const checkWatchdog = (key: string, desc: string): boolean => {
            const evalRes = evaluateActionWatchdog(
              watchdogHistoryRef.current,
              key,
              Date.now(),
              45000,
              5
            );
            watchdogHistoryRef.current = evalRes.nextHistory;
            if (evalRes.tripped) {
              runnerActiveRef.current = false;
              setRealRunnerActive(false);
              setPhaseLabel(`触发防死循环熔断：${desc}`);
              pushRealLog(
                'crimson',
                `防死循环看门狗已熔断暂停：45 秒内连续触发 ${evalRes.count} 次「${desc}」，已停止避免异常重复操作`
              );
              onPushAuditLog('异常', 'exception', `[真机ADB] 触发防死循环看门狗熔断：${desc}`);
              onRaiseRealAlert?.(
                '真机防死循环看门狗熔断',
                `45 秒内连续触发 ${evalRes.count} 次「${desc}」，任务已自动安全暂停，请查看手机当前页面状态。`,
                'high'
              );
              return true;
            }
            return false;
          };

          // Highest priority 1: Screen off / Keyguard lock -> pause immediately & auto-resume once unlocked!
          if (inspection.pageType === 'screen_locked') {
            enterScreenLockedStandby(inspection.summary);
            break;
          }

          // Highest priority 2: Real physical finger touch detected on the phone -> immediately yield control!
          if (inspection.humanTouchDetected) {
            enterUserTakeover('检测到你在真机屏幕上手动操作，脚本已立即暂停交出控制权');
            break;
          }

          if (inspection.pageType === 'captcha') {
            runnerActiveRef.current = false;
            setRealRunnerActive(false);
            setPhaseLabel('检测到安全验证/登录页，已暂停等待人工处理');
            pushRealLog('crimson', inspection.summary);
            onPushAuditLog('异常', 'exception', `[真机ADB] ${inspection.summary}`);
            onRaiseRealAlert?.(
              '真机触发小红书安全验证/登录页',
              `${inspection.summary}。任务已自动暂停，请在手机上人工完成后恢复。`,
              'high'
            );
            break;
          }

          if (inspection.pageType === 'network_error') {
            networkRetryCountRef.current += 1;
            const retryNo = networkRetryCountRef.current;
            if (retryNo > 3) {
              runnerActiveRef.current = false;
              setRealRunnerActive(false);
              setPhaseLabel('网络连续加载失败，已安全暂停等待网络恢复');
              pushRealLog('crimson', '真机连续 3 次网络加载失败，已触发断网熔断暂停，避免无意义空滑');
              onPushAuditLog('异常', 'exception', '[真机ADB] 连续 3 次网络加载失败，自动熔断暂停');
              onRaiseRealAlert?.(
                '真机网络异常/内容加载失败',
                '小红书连续 3 次提示网络异常，任务已自动安全暂停，请检查手机 Wi-Fi 或移动网络。',
                'medium'
              );
              break;
            }
            onRecordRealEvent({ kind: 'drift_recovery' });
            const waitSec = retryNo * 3;
            if (inspection.retryTarget) {
              setPhaseLabel(`网络异常，点击「${inspection.retryTarget.label}」退避重试 (${retryNo}/3)…`);
              pushRealLog('amber', `${inspection.summary}（第 ${retryNo}/3 次退避重试）`);
              await sendSafeTap(inspection.retryTarget, inspection.retryTarget.label);
            } else {
              setPhaseLabel(`检测到网络异常，退避等待 ${waitSec}s 后重试 (${retryNo}/3)…`);
              pushRealLog('amber', `检测到网络开小差，退避 ${waitSec}s 后重检 (${retryNo}/3)`);
            }
            await sleepCancellable(waitSec, `等待网络恢复 (${retryNo}/3)…`);
            continue;
          }
          networkRetryCountRef.current = 0;

          if (inspection.pageType === 'other_app') {
            if (checkWatchdog('other_app_launch', '反复重新拉起小红书')) break;
            setPhaseLabel('小红书不在前台，正在重新拉起…');
            pushRealLog('amber', inspection.summary);
            await sendBridgePost('/api/launch-xhs', {});
            await sleepCancellable(2.5, '等待小红书回到前台…');
            continue;
          }

          // FORBIDDEN ZONE GUARD: Publish / Camera / Album editor -> NEVER tap anything, BACK immediately!
          if (inspection.pageType === 'publish_editor') {
            if (checkWatchdog('publish_editor_back', '撤离发笔记禁区')) break;
            setPhaseLabel('检测到误入发笔记/相册禁区，禁止点击并立即返回撤离…');
            onRecordRealEvent({ kind: 'drift_recovery' });
            pushRealLog('crimson', inspection.summary);
            onPushAuditLog('恢复', 'recovery', '[真机ADB] 拦截误入发笔记/相册禁区，已立即返回撤离');
            await handleRealKey('BACK');
            await sleepCancellable(1.2, '已撤离发笔记禁区…');
            continue;
          }

          // OVERLAY GUARDS: Share sheet / Comment soft-keyboard accidentally opened -> silent BACK immediately (double-BACK if composer bar persists)!
          if (inspection.pageType === 'share_sheet' || inspection.pageType === 'input_keyboard') {
            if (checkWatchdog('overlay_dismiss_back', '收起误触分享窗/输入法键盘')) break;
            setPhaseLabel(
              inspection.pageType === 'input_keyboard'
                ? '检测到软键盘误弹，正在无感收起防误发…'
                : '检测到误触打开分享面板，立即按返回键收起…'
            );
            setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
            onRecordRealEvent({ kind: 'popup_closed' });
            pushRealLog('amber', inspection.summary);
            onPushAuditLog('恢复', 'recovery', `[真机ADB] ${inspection.summary}`);
            await handleRealKey('BACK');
            await sleepCancellable(0.65, '已无感收起误触浮层…');
            if (inspection.pageType === 'input_keyboard' && runnerActiveRef.current) {
              const verifyDismiss = await inspectRealScreen();
              if (verifyDismiss?.pageType === 'input_keyboard' && !verifyDismiss.humanTouchDetected) {
                await handleRealKey('BACK');
                await sleepCancellable(0.55, '二次返回彻底关闭评论输入条…');
              }
            }
            continue;
          }

          // BOTTOM NAV WRONG TAB GUARD: Drifted onto 「消息」/「我」/「市集」 -> re-anchor keyword search or tap 「首页」!
          if (inspection.pageType === 'wrong_bottom_tab') {
            if (checkWatchdog('wrong_bottom_tab_tap', `从底部「${inspection.wrongBottomTabName}」切回笔记流`)) break;
            onRecordRealEvent({ kind: 'drift_recovery' });
            const lockedKw = activeSearchKeywordRef.current.trim();
            if (lockedKw && authScopesRef.current.search) {
              setPhaseLabel(`检测到位于底部「${inspection.wrongBottomTabName}」页，重新定位关键词「${lockedKw}」…`);
              pushRealLog(
                'amber',
                `检测到当前位于底部「${inspection.wrongBottomTabName}」页，已直接重定位回搜索词「${lockedKw}」`
              );
              onPushAuditLog(
                '恢复',
                'recovery',
                `[真机ADB] 从底部「${inspection.wrongBottomTabName}」页重定位回关键词「${lockedKw}」搜索流`
              );
              await handleSearchKeywordOnPhone(lockedKw);
              await sleepCancellable(2.2, `重新加载「${lockedKw}」搜索流…`);
            } else if (inspection.homeTabTarget) {
              setPhaseLabel(`检测到位于底部「${inspection.wrongBottomTabName}」页，点击「首页」返回…`);
              pushRealLog('amber', inspection.summary);
              onPushAuditLog('恢复', 'recovery', `[真机ADB] 从「${inspection.wrongBottomTabName}」页自动切回「首页」发现流`);
              await sendSafeTap(inspection.homeTabTarget, '首页');
              await sleepCancellable(1.4, '正在切回小红书首页发现流…');
            } else {
              await sendBridgePost('/api/launch-xhs', {});
              await sleepCancellable(2.0, '重新定位小红书首页…');
            }
            continue;
          }

          // ANTI-DRIFT GUARD 1: Author / UP Profile page -> NEVER swipe! Escalate BACK -> re-anchor active search/home!
          if (inspection.pageType === 'author_profile') {
            if (checkWatchdog('author_profile_recover', '作者主页反复重定向')) break;
            currentNoteTypeRef.current = undefined;
            currentNoteTitleRef.current = '';
            currentVideoDurationSecRef.current = undefined;
            currentImageTotalPagesRef.current = undefined;
            const decision = resolveAuthorProfileRecoveryAction(
              authorProfileRecoveryCountRef.current,
              authScopesRef.current.search
            );
            authorProfileRecoveryCountRef.current = decision.nextAttempts;
            justExitedAuthorProfileRef.current = decision.markRecoveredFromAuthor;
            onRecordRealEvent({ kind: 'drift_recovery' });

            if (decision.action === 'press_back') {
              setPhaseLabel(
                `检测到位于作者/UP主主页，按返回键重定向回笔记流 (${decision.nextAttempts}/2)…`
              );
              pushRealLog(
                'amber',
                `检测到当前处于作者/UP主个人主页（非笔记），已立即按返回键重定向回笔记流 (${decision.nextAttempts}/2)`
              );
              onPushAuditLog(
                '恢复',
                'recovery',
                `[真机ADB] 检测到位于作者主页，已自动返回重定向 (${decision.nextAttempts}/2)`
              );
              await handleRealKey('BACK');
              await sleepCancellable(1.3, '已退出作者主页，正在重新定位笔记流…');
            } else if (decision.action === 'reanchor_search') {
              const kw = pickRecoverySearchKeyword(
                activeSearchKeywordRef.current,
                cfg,
                keywordCursorRef.current
              );
              setPhaseLabel(`连续停留在作者主页，重新搜索「${kw}」直达真实笔记流…`);
              pushRealLog(
                'amber',
                `连续按返回键仍处于作者主页，已自动重新定位关键词「${kw}」搜索笔记流`
              );
              onPushAuditLog(
                '恢复',
                'recovery',
                `[真机ADB] 作者主页连续返回未退出，已重新定位搜索「${kw}」`
              );
              await handleSearchKeywordOnPhone(kw);
              await sleepCancellable(2.3, `重新加载「${kw}」笔记流…`);
            } else {
              setPhaseLabel('连续停留在作者主页，正在重新定位小红书首页…');
              pushRealLog('amber', '连续按返回键仍处于作者主页，已重新拉起小红书首页恢复浏览');
              await sendBridgePost('/api/launch-xhs', {});
              await sleepCancellable(2.0, '重新定位小红书首页…');
            }
            continue;
          }

          // ANTI-DRIFT GUARD 2: Search drifted onto 「用户」 / 「商品」 / 「直播」 tab -> tap back to 全部/图片/视频!
          if (inspection.pageType === 'search_wrong_tab') {
            if (checkWatchdog('search_wrong_tab_recover', '搜索栏偏移切回')) break;
            justExitedAuthorProfileRef.current = false;
            authorProfileRecoveryCountRef.current = 0;
            const redirectTarget =
              mode === 'image_notes'
                ? inspection.imageTabTarget ?? inspection.allTabTarget
                : mode === 'video_stream'
                  ? inspection.videoTabTarget ?? inspection.allTabTarget
                  : inspection.allTabTarget ?? inspection.imageTabTarget;
            onRecordRealEvent({ kind: 'drift_recovery' });
            if (redirectTarget) {
              setPhaseLabel(`检测到搜索页偏移到「${inspection.wrongSearchTabName}」栏，自动切回笔记栏…`);
              pushRealLog(
                'amber',
                `检测到搜索结果偏移至「${inspection.wrongSearchTabName}」栏，已自动点击切回笔记列表`
              );
              onPushAuditLog(
                '恢复',
                'recovery',
                `[真机ADB] 搜索偏移至「${inspection.wrongSearchTabName}」栏，已自动切回笔记流`
              );
              await sendSafeTap(redirectTarget, '切回笔记栏');
              await sleepCancellable(1.5, '正在切回真实笔记搜索结果…');
            } else {
              const kw = pickRecoverySearchKeyword(
                activeSearchKeywordRef.current,
                cfg,
                keywordCursorRef.current
              );
              setPhaseLabel(`搜索页处于「${inspection.wrongSearchTabName}」栏，正在重新定位「${kw}」…`);
              pushRealLog('amber', `搜索页偏移至「${inspection.wrongSearchTabName}」栏，正在重新定位搜索「${kw}」笔记流`);
              await handleSearchKeywordOnPhone(kw);
              await sleepCancellable(2.2, `重新加载「${kw}」笔记流…`);
            }
            continue;
          }

          if (inspection.pageType === 'popup' && inspection.isMisclickSheet) {
            if (checkWatchdog('misclick_sheet_back', '撤销误触反馈菜单')) break;
            setPhaseLabel('检测到误触反馈菜单，立即按返回键撤销…');
            setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
            onRecordRealEvent({ kind: 'popup_closed' });
            pushRealLog('amber', inspection.summary);
            onPushAuditLog('恢复', 'recovery', '[真机ADB] 检测到误触「不感兴趣/举报」菜单，已立即返回撤销');
            await handleRealKey('BACK');
            await sleepCancellable(1.0, '已撤销误触菜单…');
            continue;
          }

          if (inspection.pageType === 'popup' && inspection.popupDismissTarget) {
            if (checkWatchdog('popup_dismiss_tap', `关闭弹窗「${inspection.popupDismissTarget.label}」`)) break;
            const target = inspection.popupDismissTarget;
            setPhaseLabel(`自动关闭弹窗「${target.label}」`);
            const ok = await sendSafeTap({ x: target.x, y: target.y }, target.label);
            if (ok) {
              setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
              onRecordRealEvent({ kind: 'popup_closed' });
              pushRealLog('teal', `已自动关闭真机弹窗：「${target.label}」`);
              onPushAuditLog('恢复', 'recovery', `[真机ADB] 自动关闭弹窗「${target.label}」`);
            }
            await sleepCancellable(1.2, '弹窗已关闭，刷新页面…');
            continue;
          }

          if (inspection.pageType === 'ad_or_live' && cfg.skipLiveAndAds) {
            if (checkWatchdog('ad_or_live_back', '跳过广告/直播/商品页')) break;
            setPhaseLabel('检测到直播/商品/广告推广，立即跳过…');
            setMetrics((m) => ({ ...m, skippedAds: m.skippedAds + 1 }));
            onRecordRealEvent({
              kind: 'skipped_note',
              noteTitle: currentNoteTitleRef.current || inspection.summary,
              noteType: currentNoteTypeRef.current || 'video',
              isAdOrLive: true,
              skipReason: inspection.summary.includes('商品') ? '商品详情/带货页' : '全屏直播/广告推广',
            });
            onRecordRealEvent({ kind: 'drift_recovery' });
            pushRealLog('amber', inspection.summary);
            onPushAuditLog('恢复', 'recovery', `[真机ADB] ${inspection.summary}`);
            await handleRealKey('BACK');
            await sleepCancellable(1.0, '已跳过广告/直播/商品页…');
            continue;
          }

          if (inspection.pageType === 'ai_answer') {
            if (checkWatchdog('ai_answer_back', '退出问点点AI页')) break;
            setPhaseLabel('检测到小红书 AI 回答（问点点）页，立即返回跳过…');
            currentNoteTypeRef.current = undefined;
            onRecordRealEvent({ kind: 'drift_recovery' });
            pushRealLog('amber', '识别到小红书 AI 回答/问点点页面（非真实笔记），已立即返回跳过');
            onPushAuditLog('恢复', 'recovery', '[真机ADB] 识别到小红书 AI 回答页，已自动返回跳过');
            await handleRealKey('BACK');
            await sleepCancellable(1.1, '已退出 AI 回答页，返回真实笔记列表…');
            continue;
          }

          // ANTI-DRIFT GUARD 3: Unknown / sparse-node page -> NEVER blind-flip horizontally!
          // Safely press BACK up to 2 times to return to feed/note, then re-anchor via keyword search.
          if (inspection.pageType === 'unknown') {
            unknownRecoveryCountRef.current += 1;
            const tries = unknownRecoveryCountRef.current;
            if (tries <= 2) {
              setPhaseLabel(`页面结构未识别（${inspection.nodeCount} 节点），自动返回重定向 (${tries}/2)…`);
              pushRealLog(
                'amber',
                `当前页面未识别（${inspection.nodeCount} 节点，避免误操作停止翻页），已自动按返回键重定向 (${tries}/2)`
              );
              onRecordRealEvent({ kind: 'drift_recovery' });
              await handleRealKey('BACK');
              await sleepCancellable(1.4, '等待返回后重新识别页面…');
              continue;
            }
            unknownRecoveryCountRef.current = 0;
            if (authScopesRef.current.search) {
              const kw = pickRecoverySearchKeyword(
                activeSearchKeywordRef.current,
                cfg,
                keywordCursorRef.current
              );
              setPhaseLabel(`连续未识别，重新定位「${kw}」定向回真实笔记流…`);
              pushRealLog('amber', `连续未识别页面，已自动重新定位赛道词「${kw}」返回真实笔记列表`);
              await handleSearchKeywordOnPhone(kw);
              await sleepCancellable(2.4, `重新定位「${kw}」笔记流…`);
            } else {
              await sendBridgePost('/api/launch-xhs', {});
              await sleepCancellable(2.0, '重新定位小红书首页…');
            }
            continue;
          }

          // Recognized real page -> reset unknown recovery counter
          unknownRecoveryCountRef.current = 0;

          // REAL VIDEO DETAIL PAGE:
          if (inspection.pageType === 'video_detail') {
            authorProfileRecoveryCountRef.current = 0;
            if (justExitedAuthorProfileRef.current) {
              justExitedAuthorProfileRef.current = false;
              currentNoteTypeRef.current = undefined;
              currentVideoDurationSecRef.current = undefined;
              if (mode === 'video_stream') {
                setPhaseLabel('已从作者主页返回视频，上滑切下一条新视频…');
                pushRealLog('teal', '已从作者主页退回原视频，自动上滑切换至下一条新视频');
                await handleRealSwipeOnce();
                await sleepCancellable(1.4, '切换下一条视频…');
              } else {
                setPhaseLabel('已从作者主页退回原视频，继续返回笔记列表…');
                pushRealLog('teal', '已从作者主页退回原视频，自动返回笔记首页/瀑布流继续巡航');
                await handleRealKey('BACK');
                await sleepCancellable(1.3, '返回笔记瀑布流…');
              }
              continue;
            }
            if (mode === 'image_notes') {
              setPhaseLabel('纯图文模式：检测到视频页，立即返回列表寻找图文…');
              pushRealLog('amber', '当前为「纯看图文笔记」模式，跳过视频流并立即返回瀑布流找图文');
              currentNoteTypeRef.current = undefined;
              currentVideoDurationSecRef.current = undefined;
              await handleRealKey('BACK');
              await sleepCancellable(1.2, '已退出视频，返回瀑布流寻找图文…');
              continue;
            }

            const detectedVideoSec =
              inspection.videoDuration?.totalSec ?? currentVideoDurationSecRef.current;
            if (inspection.videoDuration?.totalSec) {
              currentVideoDurationSecRef.current = inspection.videoDuration.totalSec;
            }
            const watchSec = computePlannedWatchSeconds(
              cfg,
              true,
              seedRef.current++,
              detectedVideoSec
            );
            const videoPolicyLabel =
              cfg.videoWatchPolicy === 'full'
                ? '完整看完'
                : cfg.videoWatchPolicy === 'percent'
                  ? `按比例 ${cfg.videoWatchPercent}%`
                  : '设定区间';
            const durationBadge = detectedVideoSec
              ? `（视频总长 ${formatSecondsToClock(detectedVideoSec)} · 按「${videoPolicyLabel}」）`
              : `（按「${videoPolicyLabel}」）`;
            const title = currentNoteTitleRef.current || '真实视频笔记';
            const kw = currentMatchedKwRef.current;
            pushRealLog(
              'teal',
              `正在真机观看视频笔记「${title.slice(0, 18)}」${durationBadge}，计划停留 ${watchSec.toFixed(1)}s`
            );
            const finished = await sleepCancellable(
              watchSec,
              detectedVideoSec
                ? `观看视频 (${formatSecondsToClock(detectedVideoSec)}) · 计划停留 ${watchSec.toFixed(1)}s`
                : `正在观看真实视频 · 计划停留 ${watchSec.toFixed(1)}s`
            );
            if (!finished) break;

            // POST-DWELL ANTI-SNATCH & PAGE VERIFICATION:
            // Never tap old video comment/like targets or swipe if the user touched the screen or left the video during playback!
            const postVideoCheck = await inspectRealScreen();
            if (postVideoCheck?.pageType === 'screen_locked') {
              enterScreenLockedStandby(postVideoCheck.summary);
              break;
            }
            if (postVideoCheck?.humanTouchDetected) {
              enterUserTakeover('检测到你在视频播放期间亲自触屏操作，脚本已暂停交出控制权');
              break;
            }
            if (postVideoCheck && postVideoCheck.pageType !== 'video_detail') {
              pushRealLog(
                'amber',
                `视频停留期间页面已切换为「${postVideoCheck.pageType}」，取消旧视频评论/滑动操作并重新定位`
              );
              continue;
            }

            // Adaptive comment section reading on video detail when comment button is detected
            let commentDwellTotal = 0;
            const commentPlan = computeCommentScrollPlan(cfg, seedRef.current++);
            if (commentPlan.enabled && inspection.commentTarget && runnerActiveRef.current) {
              setPhaseLabel('打开视频评论区 · 智能识别评论长度…');
              const opened = await sendSafeTap(inspection.commentTarget, '评论');
              if (opened) {
                if (!(await sleepCancellable(1.1, '正在加载视频评论区…'))) break;
                let interruptedByUser = false;
                let shouldSendCloseCommentBack = true;
                const firstCheck = await inspectRealScreen();
                if (firstCheck?.pageType === 'screen_locked') {
                  enterScreenLockedStandby(firstCheck.summary);
                  interruptedByUser = true;
                  shouldSendCloseCommentBack = false;
                } else if (firstCheck?.humanTouchDetected) {
                  enterUserTakeover('检测到你在视频评论区手动滑屏，脚本已暂停让出控制权');
                  interruptedByUser = true;
                  shouldSendCloseCommentBack = false;
                } else if (
                  firstCheck?.pageType === 'input_keyboard' ||
                  firstCheck?.pageType === 'share_sheet' ||
                  firstCheck?.pageType === 'publish_editor'
                ) {
                  // CRITICAL: Never swipe over a soft keyboard (prevents typing stray digits like "55" or tapping "发送")!
                  shouldSendCloseCommentBack = false;
                  setPhaseLabel('检测到误触弹出软键盘，正在无感收起并恢复视频巡航…');
                  setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
                  onRecordRealEvent({ kind: 'popup_closed' });
                  pushRealLog(
                    'amber',
                    '打开视频评论区时检测到误触软键盘/输入浮层，已立即无感按返回键收起（零滑动、零误发）'
                  );
                  onPushAuditLog(
                    '恢复',
                    'recovery',
                    '[真机ADB] 视频评论区误触软键盘，已无感返回收起防误打字与误发'
                  );
                  await handleRealKey('BACK');
                  await sleepCancellable(0.6, '无感收起软键盘…');
                  const verifyKey = await inspectRealScreen();
                  if (verifyKey?.pageType === 'input_keyboard' && !verifyKey.humanTouchDetected) {
                    await handleRealKey('BACK');
                    await sleepCancellable(0.5, '二次返回彻底关闭评论输入条…');
                  }
                } else if (
                  firstCheck?.pageType === 'author_profile' ||
                  firstCheck?.pageType === 'feed' ||
                  firstCheck?.pageType === 'search_wrong_tab'
                ) {
                  shouldSendCloseCommentBack = false;
                  pushRealLog('amber', '评论区未展开且页面已切换，跳过本条视频评论浏览');
                } else if (firstCheck?.commentTotalCount === 0) {
                  pushRealLog('neutral', '该视频暂无评论（0 条），智能跳过并收起评论区');
                } else {
                  const vidCount = firstCheck?.commentTotalCount;
                  const vidCountTag = vidCount !== undefined ? `（共 ${vidCount} 条）` : '';
                  const dwell = commentPlan.perScrollDwellSec;
                  if (firstCheck?.hasReachedCommentsEnd) {
                    pushRealLog('teal', `视频评论区${vidCountTag} 1 段已全览到底，阅读后直接收起`);
                    if (
                      await sleepCancellable(
                        dwell,
                        `浏览视频评论（1 段已全览${vidCountTag}）· 停留 ${dwell}s`
                      )
                    ) {
                      commentDwellTotal += dwell;
                    }
                  } else {
                    const maxVidSegs =
                      1 +
                      computeAdaptiveCommentLimit(
                        Math.min(commentPlan.scrolls, 3) - 1,
                        vidCount,
                        false
                      );
                    if (
                      await sleepCancellable(
                        dwell,
                        maxVidSegs === 1
                          ? `浏览视频评论（1 段${vidCountTag}）· 停留 ${dwell}s`
                          : `浏览视频评论第 1/${maxVidSegs} 段${vidCountTag} · 停留 ${dwell}s`
                      )
                    ) {
                      commentDwellTotal += dwell;
                    }
                    let lastVidFp = firstCheck?.viewportFingerprint || '';
                    for (let s = 2; s <= maxVidSegs; s++) {
                      if (!runnerActiveRef.current) break;
                      await handleScrollCommentsOnce();
                      if (!(await sleepCancellable(0.45, '校验视频评论区滚动位置…'))) break;
                      const cCheck = await inspectRealScreen();
                      if (cCheck?.pageType === 'screen_locked') {
                        enterScreenLockedStandby(cCheck.summary);
                        interruptedByUser = true;
                        shouldSendCloseCommentBack = false;
                        break;
                      }
                      if (cCheck?.humanTouchDetected) {
                        enterUserTakeover('检测到你在视频评论区手动滑屏，脚本已暂停让出控制权');
                        interruptedByUser = true;
                        shouldSendCloseCommentBack = false;
                        break;
                      }
                      if (
                        cCheck?.pageType === 'input_keyboard' ||
                        cCheck?.pageType === 'share_sheet' ||
                        cCheck?.pageType === 'publish_editor'
                      ) {
                        setPhaseLabel('滑动评论时检测到软键盘弹出，立即无感收起…');
                        setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
                        onRecordRealEvent({ kind: 'popup_closed' });
                        pushRealLog(
                          'amber',
                          '滑动视频评论区时误触弹出软键盘/浮层，已立即停止滑动并无感返回收起'
                        );
                        onPushAuditLog(
                          '恢复',
                          'recovery',
                          '[真机ADB] 滑动视频评论时误触软键盘，已无感返回收起'
                        );
                        await handleRealKey('BACK');
                        await sleepCancellable(0.6, '无感收起软键盘…');
                        const verifyMidKey = await inspectRealScreen();
                        if (
                          verifyMidKey?.pageType === 'input_keyboard' &&
                          !verifyMidKey.humanTouchDetected
                        ) {
                          await handleRealKey('BACK');
                          await sleepCancellable(0.5, '二次返回彻底关闭评论输入条…');
                        }
                        break;
                      }
                      const nextFp = cCheck?.viewportFingerprint || '';
                      if (nextFp && lastVidFp && nextFp === lastVidFp) {
                        pushRealLog('neutral', '视频评论区已无更多内容，提前结束');
                        break;
                      }
                      const hitEnd = Boolean(cCheck?.hasReachedCommentsEnd);
                      if (
                        !(await sleepCancellable(
                          dwell,
                          hitEnd
                            ? `浏览视频评论（第 ${s} 段 · 已到底）· 停留 ${dwell}s`
                            : `浏览视频评论第 ${s}/${maxVidSegs} 段${vidCountTag} · 停留 ${dwell}s`
                        ))
                      ) {
                        break;
                      }
                      commentDwellTotal += dwell;
                      lastVidFp = nextFp;
                      if (hitEnd) {
                        pushRealLog('neutral', '已滑到视频评论区底部，准备收起评论区');
                        break;
                      }
                    }
                  }
                }
                if (interruptedByUser || !runnerActiveRef.current) break;
                if (shouldSendCloseCommentBack) {
                  await handleRealKey('BACK');
                  await sleepCancellable(0.9, '收起视频评论区…');
                }
              }
            }

            const totalVideoDwell = Math.round((watchSec + commentDwellTotal) * 10) / 10;
            setMetrics((m) => ({ ...m, videosWatched: m.videosWatched + 1 }));
            onRecordRealEvent({
              kind: 'video',
              dwellSec: totalVideoDwell,
              noteTitle: title,
              matchedKeyword: kw,
            });
            onPushAuditLog(
              '停留',
              'action',
              `[真机ADB] 观看真实视频「${title.slice(0, 18)}」${detectedVideoSec ? `(总长 ${formatSecondsToClock(detectedVideoSec)}) ` : ''}${totalVideoDwell.toFixed(1)} 秒`
            );

            // Strictly respect compliance interaction lock
            if (
              authScopesRef.current.interact &&
              cfg.interactions.like.enabled &&
              inspection.likeTarget &&
              Math.random() * 100 < cfg.interactions.like.probability
            ) {
              await sendBridgePost('/api/tap', inspection.likeTarget);
              pushRealLog('teal', '已按授权规则完成视频点赞');
              onPushAuditLog('互动', 'interact', '[真机ADB] 观看满 5 秒后执行点赞');
            }

            currentVideoDurationSecRef.current = undefined;
            if (mode === 'video_stream' || seedRef.current % 2 === 0) {
              setPhaseLabel('视频看完，上滑切下一条视频…');
              await handleRealSwipeOnce();
              await sleepCancellable(1.5, '等待下一条视频加载…');
            } else {
              setPhaseLabel('视频看完，返回瀑布流切换内容…');
              currentNoteTypeRef.current = undefined;
              await handleRealKey('BACK');
              await sleepCancellable(1.3, '已返回发现/搜索流…');
            }
            continue;
          }

          // REAL IMAGE NOTE DETAIL PAGE:
          if (inspection.pageType === 'image_note') {
            authorProfileRecoveryCountRef.current = 0;
            // If we just backed out of an Author Profile page back onto the note we had swiped out of,
            // return one more step straight to the note feed/home waterfall so we NEVER loop back into that profile!
            if (justExitedAuthorProfileRef.current) {
              justExitedAuthorProfileRef.current = false;
              currentNoteTypeRef.current = undefined;
              currentImageTotalPagesRef.current = undefined;
              setPhaseLabel('已从作者主页退回原图文，继续返回笔记瀑布流…');
              pushRealLog(
                'teal',
                '已从作者主页退回原图文笔记，自动再返回一步回到笔记瀑布流继续巡航（防重复翻页滑入主页）'
              );
              onPushAuditLog('恢复', 'recovery', '[真机ADB] 从作者主页退回原图文后，自动返回笔记列表');
              await handleRealKey('BACK');
              await sleepCancellable(1.3, '返回笔记首页/瀑布流…');
              continue;
            }

            if (mode === 'video_stream') {
              setPhaseLabel('纯视频模式：检测到图文页，立即返回列表寻找视频…');
              pushRealLog('amber', '当前为「纯刷视频流」模式，跳过图文笔记并立即返回瀑布流找视频');
              currentNoteTypeRef.current = undefined;
              currentImageTotalPagesRef.current = undefined;
              await handleRealKey('BACK');
              await sleepCancellable(1.2, '已退出图文，返回瀑布流寻找视频…');
              continue;
            }

            let totalPages =
              inspection.imageProgress?.total ?? currentImageTotalPagesRef.current;
            const currentPage = inspection.imageProgress?.current ?? 1;
            const allowHorizontalFlip = shouldAllowHorizontalFlip(inspection);
            const flips = allowHorizontalFlip
              ? computePlannedImageFlips(cfg, totalPages, seedRef.current++, currentPage)
              : 0;
            const imagePolicyLabel =
              cfg.imageReadPolicy === 'full'
                ? '全部翻完'
                : cfg.imageReadPolicy === 'percent'
                  ? `翻看 ${cfg.imageReadPercent}%`
                  : '设定张数';
            const perPhotoSec =
              flips === 0
                ? Math.max(2.4, Math.min(5.0, cfg.minDwellSec))
                : Math.max(
                    2.0,
                    Math.min(
                      4.5,
                      Math.round(
                        (computePlannedWatchSeconds(cfg, false, seedRef.current++) /
                          Math.min(flips + 1, 5)) *
                          10
                      ) / 10
                    )
                  );
            if (!allowHorizontalFlip) {
              pushRealLog(
                'neutral',
                `当前已位于图文${inspection.noteScrollZone === 'comments' ? '评论区' : '正文区'}，跳过横向翻图（防误滑入作者主页）`
              );
            } else {
              pushRealLog(
                'teal',
                `进入真实图文笔记${totalPages ? `（共 ${totalPages} 页 · 按「${imagePolicyLabel}」）` : `（按「${imagePolicyLabel}」）`}，计划横向翻 ${flips} 页 · 每页停留 ${perPhotoSec}s`
              );
            }

            // Dwell on current/cover image first (only when on photo carousel)
            if (
              allowHorizontalFlip &&
              !(await sleepCancellable(
                perPhotoSec,
                `阅读图文第 ${currentPage}${totalPages ? `/${totalPages}` : ''} 页 · 停留 ${perPhotoSec}s`
              ))
            ) {
              break;
            }

            let actualFlips = 0;
            let lastSeenPage = currentPage;
            let lastFlipFp = inspection.viewportFingerprint || '';
            let exitedNoteEarly = false;
            let takenOverByHuman = false;

            for (let i = 1; i <= flips; i++) {
              if (!runnerActiveRef.current) break;
              // Guard: stop immediately if we already know we're on the last page!
              if (totalPages && lastSeenPage >= totalPages) {
                break;
              }
              const pageLabel = `${lastSeenPage + 1}${totalPages ? `/${totalPages}` : ''}`;
              setPhaseLabel(`图文笔记翻页中：第 ${pageLabel} 页`);
              const flipped = await handleHorizontalFlipOnce();
              if (!flipped) break;
              actualFlips += 1;

              // MID-FLIP ANTI-DRIFT & HUMAN-TOUCH CHECK:
              // Prevents over-swiping past the last photo into Author Profile Page!
              await sleepCancellable(0.65, `校验第 ${pageLabel} 页状态…`);
              if (!runnerActiveRef.current) break;
              const flipCheck = await inspectRealScreen();
              if (!flipCheck) {
                break;
              }
              if (flipCheck.pageType === 'screen_locked') {
                enterScreenLockedStandby(flipCheck.summary);
                takenOverByHuman = true;
                break;
              }
              if (flipCheck.humanTouchDetected) {
                enterUserTakeover('检测到你在翻看图文时亲自触屏，脚本已暂停交出控制权');
                takenOverByHuman = true;
                break;
              }
              if (flipCheck.pageType === 'author_profile') {
                pushRealLog(
                  'amber',
                  '翻图越过末页滑进了作者/UP主主页，已立即停止翻页并按返回键重定向回当前图文'
                );
                onRecordRealEvent({ kind: 'drift_recovery' });
                onPushAuditLog('恢复', 'recovery', '[真机ADB] 翻图误入作者主页，已立即停止翻页并返回');
                await handleRealKey('BACK');
                await sleepCancellable(1.2, '已从作者主页返回，校验当前页面…');
                const afterBack = await inspectRealScreen();
                if (afterBack?.humanTouchDetected) {
                  enterUserTakeover('检测到你在真机屏幕上手动操作，脚本已暂停交出控制权');
                  takenOverByHuman = true;
                  break;
                }
                if (!afterBack || afterBack.pageType !== 'image_note') {
                  // Still on author_profile or already back on feed -> let outer loop handle cleanly
                  exitedNoteEarly = true;
                }
                break;
              }
              if (flipCheck.pageType === 'input_keyboard' || flipCheck.pageType === 'share_sheet') {
                setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
                onRecordRealEvent({ kind: 'popup_closed' });
                pushRealLog('amber', '翻图时检测到误触弹出软键盘/浮层，已立即无感返回收起');
                onPushAuditLog('恢复', 'recovery', '[真机ADB] 图文翻页误触软键盘/浮层，已无感返回收起');
                await handleRealKey('BACK');
                await sleepCancellable(0.6, '无感收起软键盘…');
                const afterKb = await inspectRealScreen();
                if (afterKb?.pageType === 'input_keyboard' && !afterKb.humanTouchDetected) {
                  await handleRealKey('BACK');
                  await sleepCancellable(0.5, '二次返回关闭输入条…');
                }
                break;
              }
              if (flipCheck.pageType !== 'image_note') {
                exitedNoteEarly = true;
                break;
              }
              if (flipCheck.noteScrollZone === 'comments') {
                break;
              }
              if (flipCheck.imageProgress) {
                totalPages = flipCheck.imageProgress.total;
                const nextPage = flipCheck.imageProgress.current;
                if (nextPage <= lastSeenPage) {
                  // Page counter did not advance -> already at end of carousel
                  break;
                }
                lastSeenPage = nextPage;
              } else {
                const nextFlipFp = flipCheck.viewportFingerprint || '';
                if (nextFlipFp && lastFlipFp && nextFlipFp === lastFlipFp) {
                  pushRealLog(
                    'neutral',
                    '检测到翻图后画面未变化（已至末页），已提前停止左滑防误入作者主页'
                  );
                  break;
                }
                if (nextFlipFp) lastFlipFp = nextFlipFp;
                lastSeenPage += 1;
              }

              const remainDwell = Math.max(1.2, Math.round((perPhotoSec - 0.65) * 10) / 10);
              if (
                !(await sleepCancellable(
                  remainDwell,
                  `浏览图文第 ${lastSeenPage}${totalPages ? `/${totalPages}` : ''} 页 · 停留 ${remainDwell}s`
                ))
              ) {
                break;
              }
              if (totalPages && lastSeenPage >= totalPages) {
                break;
              }
            }
            if (takenOverByHuman || !runnerActiveRef.current) break;

            // TWO-PHASE SMART BODY TEXT + ADAPTIVE COMMENT READING
            // Phase A: Detect & read long post body copy separately (never consumes comment segments!)
            // Phase B: Once in real comments ("共 X 条评论"), stop after 1 segment if already at end ("- 到底了 -") or short!
            let bodyDwellTotal = 0;
            let bodySegmentsRead = 0;
            let commentDwellTotal = 0;
            let commentSegmentsRead = 0;
            const commentPlan = computeCommentScrollPlan(cfg, seedRef.current++);
            if (!exitedNoteEarly && commentPlan.enabled) {
              let zoneState: (ScreenInspectionResult & { humanTouchDetected?: boolean }) | null = null;
              let lastBodyFp = '';
              let enteredComments = false;

              // Phase A: Scroll past gallery & long post body text until real comment section dominates viewport
              const MAX_BODY_SCROLLS = 4;
              for (let b = 1; b <= MAX_BODY_SCROLLS; b++) {
                if (!runnerActiveRef.current) break;
                setPhaseLabel(b === 1 ? '下滑进入图文正文与评论区…' : `继续滑过图文长文案（第 ${b} 段）…`);
                const scrolled = await handleScrollCommentsOnce();
                if (!scrolled) break;
                if (!(await sleepCancellable(0.45, '识别当前处于正文文案还是评论区…'))) break;

                const check = await inspectRealScreen();
                if (check?.pageType === 'screen_locked') {
                  enterScreenLockedStandby(check.summary);
                  takenOverByHuman = true;
                  break;
                }
                if (check?.humanTouchDetected) {
                  enterUserTakeover('检测到你在阅读图文正文/评论时亲自触屏，脚本已暂停让出手机');
                  takenOverByHuman = true;
                  break;
                }
                if (check?.pageType === 'author_profile') {
                  pushRealLog('amber', '下滑阅读时检测到误入作者主页，已立即返回重定向');
                  onRecordRealEvent({ kind: 'drift_recovery' });
                  await handleRealKey('BACK');
                  await sleepCancellable(1.1, '已退出作者主页…');
                  exitedNoteEarly = true;
                  break;
                }
                if (
                  check?.pageType === 'input_keyboard' ||
                  check?.pageType === 'share_sheet' ||
                  check?.pageType === 'publish_editor'
                ) {
                  setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
                  onRecordRealEvent({ kind: 'popup_closed' });
                  pushRealLog('amber', '下滑正文时误触弹出软键盘/浮层，已立即无感返回收起');
                  onPushAuditLog('恢复', 'recovery', '[真机ADB] 图文正文滑动误触软键盘，已无感返回收起');
                  await handleRealKey('BACK');
                  await sleepCancellable(0.6, '无感收起软键盘…');
                  const afterKb = await inspectRealScreen();
                  if (afterKb?.pageType === 'input_keyboard' && !afterKb.humanTouchDetected) {
                    await handleRealKey('BACK');
                    await sleepCancellable(0.5, '二次返回关闭输入条…');
                  }
                  break;
                }
                if (check?.pageType === 'feed' || check?.pageType === 'search_wrong_tab') {
                  exitedNoteEarly = true;
                  break;
                }

                zoneState = check;
                const fp = check?.viewportFingerprint || '';

                if (check?.noteScrollZone === 'comments' || check?.hasReachedCommentsEnd) {
                  enteredComments = true;
                  break;
                }

                if (fp && lastBodyFp && fp === lastBodyFp) {
                  // Page did not move -> already at bottom of note
                  break;
                }
                lastBodyFp = fp;

                // Still in long post body copy (e.g. long text list / hashtags / "共 X 条评论" still at bottom)
                bodySegmentsRead += 1;
                const bodyDwell = Math.round((1.8 + ((seedRef.current++ % 5) * 0.2)) * 10) / 10;
                if (bodySegmentsRead === 1) {
                  pushRealLog(
                    'neutral',
                    '识别到图文长文案正文区（尚未进入评论区），先阅读正文，不占用评论浏览段数'
                  );
                }
                if (
                  !(await sleepCancellable(
                    bodyDwell,
                    `阅读图文长文案正文（第 ${bodySegmentsRead} 段）· 停留 ${bodyDwell}s`
                  ))
                ) {
                  break;
                }
                bodyDwellTotal += bodyDwell;
              }

              if (takenOverByHuman || exitedNoteEarly || !runnerActiveRef.current) {
                if (takenOverByHuman || !runnerActiveRef.current) break;
              } else if (enteredComments && zoneState) {
                // Phase B: Real Comment Section — adaptive early stop when comments are short or already at "- 到底了 -"
                const detectedCount = zoneState.commentTotalCount;
                const countTag = detectedCount !== undefined ? `（共 ${detectedCount} 条评论）` : '';
                const dwell = commentPlan.perScrollDwellSec;

                if (detectedCount === 0) {
                  pushRealLog('neutral', '识别到该笔记暂无评论（0 条），智能跳过评论区下滑');
                } else if (zoneState.hasReachedCommentsEnd) {
                  // Entire comment section fits in 1 screen (e.g., 共 3 条评论 + - 到底了 -) -> read once and STOP!
                  commentSegmentsRead = 1;
                  pushRealLog(
                    'teal',
                    `进入评论区${countTag}：检测到「到底了」，1 段即可全览完毕，不再继续多段下滑`
                  );
                  if (
                    await sleepCancellable(
                      dwell,
                      `阅读评论区（1 段已全览${countTag}）· 停留 ${dwell}s`
                    )
                  ) {
                    commentDwellTotal += dwell;
                  }
                } else {
                  const extraScrolls = computeAdaptiveCommentLimit(
                    commentPlan.scrolls - 1,
                    detectedCount,
                    false
                  );
                  const maxSegments = 1 + extraScrolls;
                  pushRealLog(
                    'teal',
                    `进入真实评论区${countTag}：智能最多浏览 ${maxSegments} 段（若提前到底将自动结束）`
                  );

                  // Read Segment 1 (already visible right now!)
                  commentSegmentsRead = 1;
                  if (
                    await sleepCancellable(
                      dwell,
                      maxSegments === 1
                        ? `阅读评论区（1 段浏览${countTag}）· 停留 ${dwell}s`
                        : `阅读评论区第 1/${maxSegments} 段${countTag} · 停留 ${dwell}s`
                    )
                  ) {
                    commentDwellTotal += dwell;
                  }

                  let lastCommentFp = zoneState.viewportFingerprint || '';
                  for (let s = 2; s <= maxSegments; s++) {
                    if (!runnerActiveRef.current) break;
                    setPhaseLabel(`继续下滑评论区（第 ${s}/${maxSegments} 段）…`);
                    const scrolled = await handleScrollCommentsOnce();
                    if (!scrolled) break;
                    if (!(await sleepCancellable(0.45, '检测评论区是否已到底部…'))) break;

                    const cCheck = await inspectRealScreen();
                    if (cCheck?.pageType === 'screen_locked') {
                      enterScreenLockedStandby(cCheck.summary);
                      takenOverByHuman = true;
                      break;
                    }
                    if (cCheck?.humanTouchDetected) {
                      enterUserTakeover('检测到你在浏览评论区时亲自触屏接管，脚本已暂停让出手机');
                      takenOverByHuman = true;
                      break;
                    }
                    if (cCheck?.pageType === 'author_profile') {
                      pushRealLog('amber', '浏览评论区时检测到误入作者主页，已立即返回重定向');
                      onRecordRealEvent({ kind: 'drift_recovery' });
                      await handleRealKey('BACK');
                      await sleepCancellable(1.1, '已退出作者主页…');
                      exitedNoteEarly = true;
                      break;
                    }
                    if (
                      cCheck?.pageType === 'input_keyboard' ||
                      cCheck?.pageType === 'share_sheet' ||
                      cCheck?.pageType === 'publish_editor'
                    ) {
                      setMetrics((m) => ({ ...m, popupsClosed: m.popupsClosed + 1 }));
                      onRecordRealEvent({ kind: 'popup_closed' });
                      pushRealLog('amber', '下滑图文评论区时误触弹出软键盘/浮层，已立即停止滑动并无感返回收起');
                      onPushAuditLog('恢复', 'recovery', '[真机ADB] 图文评论区滑动误触软键盘，已无感返回收起');
                      await handleRealKey('BACK');
                      await sleepCancellable(0.6, '无感收起软键盘…');
                      const afterKb = await inspectRealScreen();
                      if (afterKb?.pageType === 'input_keyboard' && !afterKb.humanTouchDetected) {
                        await handleRealKey('BACK');
                        await sleepCancellable(0.5, '二次返回关闭输入条…');
                      }
                      break;
                    }
                    if (cCheck?.pageType === 'feed' || cCheck?.pageType === 'search_wrong_tab') {
                      exitedNoteEarly = true;
                      break;
                    }

                    const nextFp = cCheck?.viewportFingerprint || '';
                    if (nextFp && lastCommentFp && nextFp === lastCommentFp) {
                      pushRealLog(
                        'neutral',
                        `评论区已到底（画面无新增评论，共浏览 ${commentSegmentsRead} 段），智能提前结束`
                      );
                      break;
                    }

                    const reachedEndNow = Boolean(cCheck?.hasReachedCommentsEnd);
                    commentSegmentsRead = s;
                    if (
                      !(await sleepCancellable(
                        dwell,
                        reachedEndNow
                          ? `阅读评论区（第 ${s} 段 · 已到底${countTag}）· 停留 ${dwell}s`
                          : `阅读评论区第 ${s}/${maxSegments} 段${countTag} · 停留 ${dwell}s`
                      ))
                    ) {
                      break;
                    }
                    commentDwellTotal += dwell;
                    lastCommentFp = nextFp;

                    if (reachedEndNow) {
                      pushRealLog(
                        'neutral',
                        `评论区已滑到底部（共浏览 ${commentSegmentsRead} 段），准备返回列表`
                      );
                      break;
                    }
                  }
                }
              }
            }
            if (takenOverByHuman || !runnerActiveRef.current) break;

            const totalDwell =
              Math.round((perPhotoSec * (actualFlips + 1) + bodyDwellTotal + commentDwellTotal) * 10) /
              10;
            const title = currentNoteTitleRef.current || '真实图文笔记';
            const kw = currentMatchedKwRef.current;
            setMetrics((m) => ({ ...m, imageNotesRead: m.imageNotesRead + 1 }));
            onRecordRealEvent({
              kind: 'image_note',
              dwellSec: totalDwell,
              noteTitle: title,
              matchedKeyword: kw,
            });
            onPushAuditLog(
              '图文',
              'action',
              `[真机ADB] 浏览真实图文「${title.slice(0, 18)}」· 翻阅 ${actualFlips + 1}${totalPages ? `/${totalPages}` : ''} 页${bodySegmentsRead > 0 ? ` + 长文案 ${bodySegmentsRead} 段` : ''} + 评论 ${commentSegmentsRead} 段 · 共停留 ${totalDwell}s`
            );

            currentNoteTypeRef.current = undefined;
            currentImageTotalPagesRef.current = undefined;
            if (!exitedNoteEarly) {
              setPhaseLabel('图文与评论阅读完成，返回笔记列表…');
              await handleRealKey('BACK');
              await sleepCancellable(1.4, '返回发现/搜索瀑布流…');
            }
            continue;
          }

          // REAL FEED / SEARCH WATERFALL: enforce active search keyword anchor, auto-switch search tab, then pick card
          if (inspection.pageType === 'feed') {
            authorProfileRecoveryCountRef.current = 0;
            justExitedAuthorProfileRef.current = false;
            currentNoteTypeRef.current = undefined;
            currentVideoDurationSecRef.current = undefined;
            currentImageTotalPagesRef.current = undefined;

            // SEARCH CONTEXT ANCHOR GUARD:
            // If we have an active searched keyword, NEVER silently browse Home Recommend/Discover after returning
            // from an author profile or drift — immediately re-anchor back to the keyword search results!
            const anchorDecision = resolveFeedSearchAnchor(
              inspection,
              activeSearchKeywordRef.current,
              authScopesRef.current.search
            );
            if (anchorDecision.shouldReanchorSearch && anchorDecision.targetKeyword) {
              if (checkWatchdog('reanchor_keyword_search', `从推荐页重定向回「${anchorDecision.targetKeyword}」`)) {
                break;
              }
              onRecordRealEvent({ kind: 'drift_recovery' });
              setPhaseLabel(`检测到退回首页推荐页，正在重新定位「${anchorDecision.targetKeyword}」搜索流…`);
              pushRealLog(
                'amber',
                `检测到返回后落入「首页推荐/发现」页，已拦截误刷推荐流并自动重新定位回关键词「${anchorDecision.targetKeyword}」搜索浏览`
              );
              onPushAuditLog(
                '恢复',
                'recovery',
                `[真机ADB] 检测到偏离至首页推荐页，已自动重定向回关键词「${anchorDecision.targetKeyword}」搜索流`
              );
              await handleSearchKeywordOnPhone(anchorDecision.targetKeyword);
              await sleepCancellable(2.3, `正在重新定位「${anchorDecision.targetKeyword}」搜索结果…`);
              continue;
            }

            // If on Search Results with "图文/图片 / 视频" tabs, switch directly to the matching tab!
            if (mode === 'image_notes' && inspection.imageTabTarget && !searchTabSwitchedRef.current) {
              searchTabSwitchedRef.current = true;
              setPhaseLabel('搜索页自动切换至「图片/图文」Tab…');
              const ok = await sendSafeTap(inspection.imageTabTarget, '图文');
              if (ok) {
                pushRealLog('teal', '已自动点击搜索结果「图片/图文」标签，仅浏览图文笔记');
                await sleepCancellable(1.5, '加载纯图文搜索结果…');
                continue;
              }
            } else if (
              mode === 'video_stream' &&
              !searchTabSwitchedRef.current &&
              inspection.videoTabTarget
            ) {
              searchTabSwitchedRef.current = true;
              setPhaseLabel('搜索页自动切换至「视频」Tab…');
              const ok = await sendSafeTap(inspection.videoTabTarget, '视频');
              if (ok) {
                pushRealLog('teal', '已自动点击搜索结果「视频」标签，仅浏览视频流');
                await sleepCancellable(1.5, '加载纯视频搜索结果…');
                continue;
              }
            } else if (
              mode === 'video_stream' &&
              !searchTabSwitchedRef.current &&
              !tabBarScrolledForVideoRef.current &&
              inspection.videoTabNeedsScrollY &&
              selectedDevice
            ) {
              // 「视频」 tab is occluded by sticky 「问点点」 button -> scroll the top tab bar left first so we NEVER misclick 问点点!
              tabBarScrolledForVideoRef.current = true;
              setPhaseLabel('「视频」栏被右侧「问点点」遮挡，先左滑标签栏露出完整「视频」入口…');
              pushRealLog('amber', '检测到「视频」标签被右侧「问点点」遮挡，已先左滑顶部标签栏避开误触');
              await sendBridgePost('/api/swipe', {
                x1: Math.round(selectedDevice.width * 0.62),
                y1: inspection.videoTabNeedsScrollY,
                x2: Math.round(selectedDevice.width * 0.24),
                y2: inspection.videoTabNeedsScrollY,
                durationMs: 260,
              });
              await sleepCancellable(0.9, '正在露出完整「视频」标签…');
              continue;
            }

            // Evaluate every detected card on screen & record intercepted ads / excluded notes into real telemetry
            const evaluation = evaluateFeedCards(
              inspection.cards,
              cfg,
              mode,
              visitedTitlesRef.current
            );
            let newlySkippedAds = 0;
            for (const skip of evaluation.skipped) {
              if (skip.kind !== 'ad' && skip.kind !== 'excluded') continue;
              if (recordedSkippedTitlesRef.current.has(skip.card.title)) continue;
              recordedSkippedTitlesRef.current.add(skip.card.title);
              if (skip.kind === 'ad') newlySkippedAds += 1;
              onRecordRealEvent({
                kind: 'skipped_note',
                noteTitle: skip.card.title,
                noteType: skip.card.type,
                matchedKeyword: skip.card.matchedKeyword,
                isAdOrLive: skip.kind === 'ad',
                skipReason: skip.reason,
              });
            }
            if (newlySkippedAds > 0) {
              setMetrics((m) => ({ ...m, skippedAds: m.skippedAds + newlySkippedAds }));
              pushRealLog('amber', `瀑布流自动拦截 ${newlySkippedAds} 条广告/带货/直播卡片（未点入）`);
            }

            const picked = chooseNextFeedCard(
              inspection.cards,
              cfg,
              mode,
              visitedTitlesRef.current,
              seedRef.current++
            );

            if (picked) {
              feedSwipesSinceSearchRef.current = 0;
              stuckFeedCountRef.current = 0;
              lastFeedFingerprintRef.current = '';
              setPhaseLabel(
                `打开真实${picked.type === 'video' ? '视频' : '图文'}：「${picked.title.slice(0, 14)}」`
              );
              const ok = await handleTapDetectedCard(picked);
              if (!ok) break;
              await sleepCancellable(2.0, '正在打开笔记详情页…');
              continue;
            }

            // ANTI-STALL GUARD: detect frozen/bottom-of-feed viewport fingerprint and rotate keyword immediately
            const currentFp = inspection.viewportFingerprint ?? '';
            const stuckState = detectFeedStuck(
              lastFeedFingerprintRef.current,
              currentFp,
              stuckFeedCountRef.current,
              2
            );
            lastFeedFingerprintRef.current = currentFp;
            stuckFeedCountRef.current = stuckState.nextCount;

            if (stuckState.isStuck && authScopesRef.current.search) {
              stuckFeedCountRef.current = 0;
              lastFeedFingerprintRef.current = '';
              feedSwipesSinceSearchRef.current = 0;
              const kw = pickActiveKeyword(cfg, keywordCursorRef.current++);
              onRecordRealEvent({ kind: 'drift_recovery' });
              setPhaseLabel(`检测到列表已滑到底/画面停滞，自动切换词「${kw}」…`);
              pushRealLog('amber', `检测到瀑布流连续 2 次滑动无变化，已自动切换赛道词「${kw}」防止空滑`);
              onPushAuditLog('恢复', 'recovery', `[真机ADB] 检测到列表触底停滞，自动切换搜索「${kw}」`);
              await handleSearchKeywordOnPhone(kw);
              await sleepCancellable(2.4, `重新加载「${kw}」真实笔记流…`);
              continue;
            }

            // If top AI summary card pushed real notes off-screen, swipe past it first without prematurely rotating keywords
            if (inspection.hasAiSummaryCard) {
              setPhaseLabel('已自动排除顶部 AI 回答卡片，上滑浏览下方真实笔记…');
              pushRealLog('amber', '检测到搜索页顶部 AI 回答卡片，已自动排除并上滑进入下方真实笔记流');
              const swiped = await handleRealSwipeOnce();
              if (!swiped) break;
              await sleepCancellable(1.5, '已滑过 AI 回答区，正在识别下方真实笔记…');
              continue;
            }

            // No eligible new card on screen -> swipe feed or rotate niche keyword search
            // In pure video/image modes, allow more swipes (6) before rotating keyword so we don't prematurely reset search!
            feedSwipesSinceSearchRef.current += 1;
            const rotateAfterSwipes = mode === 'smart_mixed' ? 4 : 6;
            if (
              autoSearchRef.current &&
              authScopesRef.current.search &&
              feedSwipesSinceSearchRef.current >= rotateAfterSwipes
            ) {
              feedSwipesSinceSearchRef.current = 0;
              stuckFeedCountRef.current = 0;
              lastFeedFingerprintRef.current = '';
              const kw = pickActiveKeyword(cfg, keywordCursorRef.current++);
              setPhaseLabel(`切换垂直赛道词搜索：「${kw}」`);
              await handleSearchKeywordOnPhone(kw);
              await sleepCancellable(2.5, `加载「${kw}」搜索结果…`);
              continue;
            }

            setPhaseLabel(
              cfg.strictKeywordMatch
                ? '严格模式：当前屏无命中词笔记，上滑继续筛选…'
                : mode === 'image_notes'
                  ? '当前屏无未读图文，上滑寻找图文笔记…'
                  : mode === 'video_stream'
                    ? '当前屏无未看视频，上滑寻找视频笔记…'
                    : '当前屏已浏览完毕，上滑加载新笔记…'
            );
            const swiped = await handleRealSwipeOnce();
            if (!swiped) break;
            await sleepCancellable(1.6, '等待瀑布流加载新卡片…');
            continue;
          }
        }

        // CASE B: Fail-Closed Circuit Breaker when /api/inspect itself failed!
        // Enterprise SRE rule: NEVER blind-swipe when screen perception is unavailable!
        inspectFailCountRef.current += 1;
        const failCount = inspectFailCountRef.current;
        if (failCount >= 4) {
          runnerActiveRef.current = false;
          setRealRunnerActive(false);
          setPhaseLabel('页面节点识别连续失败，已触发防盲操熔断暂停');
          pushRealLog(
            'crimson',
            '页面节点识别连续失败 4 次（可能是 USB 线松动、桥接离线或无障碍超时），已触发 Fail-Closed 熔断暂停，绝不盲滑'
          );
          onPushAuditLog('异常', 'exception', '[真机ADB] 页面节点识别连续 4 次失败，已触发防盲操熔断暂停');
          onRaiseRealAlert?.(
            '真机页面识别中断 · 已熔断防盲操',
            '连续 4 次无法读取手机页面节点（已禁止盲目滑动以防误触）。请检查 USB 连接与本机桥接服务后重试。',
            'high'
          );
          break;
        }
        if (!(await sleepCancellable(2.5, `页面节点识别重试中 (${failCount}/3) · 禁止盲滑…`))) {
          break;
        }
      }
    };

    void runSmartLoop();

    return () => {
      cancelled = true;
      runnerActiveRef.current = false;
    };
  }, [
    realRunnerActive,
    bridgeStatus,
    selectedDevice,
    inspectRealScreen,
    enterUserTakeover,
    sendBridgePost,
    sendSafeTap,
    sleepCancellable,
    handleRealKey,
    handleRealSwipeOnce,
    handleHorizontalFlipOnce,
    handleScrollCommentsOnce,
    handleTapDetectedCard,
    handleSearchKeywordOnPhone,
    onRecordRealEvent,
    onPushAuditLog,
    onRaiseRealAlert,
    pushRealLog,
  ]);

  const activeScriptData = useMemo(() => {
    if (scriptTab === 'node') {
      return {
        filename: 'tide-adb-bridge.mjs',
        command: 'node tide-adb-bridge.mjs',
        subtitle:
          '推荐 v1.4：修复小米/HyperOS 仅返回 6 节点问题（改用完整 UI 节点导出）+ 新增真机物理触屏监听（用户摸手机自动临时接管不抢控）+ 防滑入作者主页重定向',
        content: generateLocalNodeBridgeScript(18610, config),
      };
    }
    if (scriptTab === 'python') {
      return {
        filename: 'tide_adb_bridge.py',
        command: 'pip install uiautomator2 pillow && python tide_adb_bridge.py',
        subtitle: 'v1.4 uiautomator2 原生接口，改用完整 UI 节点导出（修复小米 6 节点），支持视频观看、图文翻页、深度评论浏览与防偏移重定向',
        content: generateLocalPythonBridgeScript(18610),
      };
    }
    return {
      filename: 'tide-xhs-autox.js',
      command: '导入手机端 AutoX.js -> 开启无障碍与悬浮窗 -> 直接运行',
      subtitle: '免电脑方案：直接在已登录真实小红书的安卓手机本机运行（已同步你当前的潮汐配置）',
      content: generateAutoXScript(config, authScopes),
    };
  }, [scriptTab, config, authScopes]);

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors in restricted frames
    }
  };

  const handleDownloadScript = () => {
    const blob = new Blob([activeScriptData.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeScriptData.filename;
    a.click();
    URL.revokeObjectURL(url);
    pushRealLog('teal', `已下载最新版真机脚本：${activeScriptData.filename}`);
  };

  const isConnected = bridgeStatus === 'connected' && Boolean(selectedDevice);

  return (
    <div className="space-y-5">
      {/* Honest Architecture Banner */}
      <div className="rounded-[16px] bg-white border border-[#E3E7E3] px-4 py-3.5 flex items-start gap-3 text-xs text-[#4B5B67] leading-relaxed">
        <Info className="h-4 w-4 text-[#1E7A6B] shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <strong className="text-[#17232E]">真实小红书全功能真机联调（v1.4 · 防偏移与人工接管）：</strong>
          已修复小米 6 节点导致误滑进作者主页/用户栏的问题，支持
          <strong className="text-[#17232E]">自动重定向回笔记</strong>、
          <strong className="text-[#17232E]">评论区多段下滑深度停留</strong>、
          <strong className="text-[#17232E]">用户摸手机/点控台自动临时接管不抢控</strong>，以及视频时长与图文页数全览控制。
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Real Phone Live Mirror Screen */}
        <section aria-label="真实安卓手机画面" className="xl:col-span-5 space-y-3">
          <div className="w-full max-w-[384px] mx-auto rounded-[44px] bg-[#141A20] p-[11px] shadow-[0_24px_60px_rgba(23,35,46,0.24)] border border-[#2C3945]">
            <div className="relative w-full h-[640px] rounded-[34px] overflow-hidden bg-[#0E151C] text-white flex flex-col">
              {/* Top Phone Status Strip */}
              <div className="h-9 px-5 pt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums bg-[#0E151C] border-b border-white/10">
                <span className="truncate max-w-[155px]">
                  {isConnected ? selectedDevice?.model : '等待连接真机'}
                </span>
                <span className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isConnected ? 'bg-[#5ED9BF]' : 'bg-white/30'
                    }`}
                  />
                  <span>{isConnected ? `ADB v${bridgeVersion || '1.3'}` : '未连接'}</span>
                </span>
              </div>

              {/* Screen Viewport */}
              {isConnected && screenBlobUrl ? (
                <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden">
                  <button
                    type="button"
                    onClick={handleTapOnMirror}
                    aria-label="点击真机屏幕发送真实触控点按"
                    className="relative h-full w-full flex items-center justify-center focus-visible:outline-none"
                  >
                    <img
                      src={screenBlobUrl}
                      alt={`${selectedDevice?.model} 真实小红书屏幕画面`}
                      className="h-full w-full object-contain"
                    />
                  </button>

                  {realRunnerActive && (
                    <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-[12px] bg-[#14202B]/92 border border-white/15 px-3 py-2 text-[11px] space-y-1 backdrop-blur-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#5ED9BF] font-semibold truncate">{phaseLabel}</span>
                        {dwellCountdown > 0 && (
                          <span className="font-mono text-white/85 tabular-nums shrink-0">
                            {dwellCountdown.toFixed(1)}s
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-white/65 font-mono tabular-nums">
                        <span>视频 {metrics.videosWatched}</span>
                        <span>图文 {metrics.imageNotesRead} ({metrics.photosFlipped}张)</span>
                        <span>实滑 {metrics.swipesCount}</span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex-1 p-6 flex flex-col justify-between tide-dark-surface">
                  <div className="pt-4 text-center space-y-2.5">
                    <div className="mx-auto h-14 w-14 rounded-[18px] bg-white/10 border border-white/15 flex items-center justify-center">
                      <Smartphone className="h-7 w-7 text-[#5ED9BF]" aria-hidden="true" />
                    </div>
                    <h3 className="font-serif text-lg font-bold tracking-[0.04em]">
                      连接你的真实安卓手机
                    </h3>
                    <p className="text-xs text-white/60 leading-relaxed">
                      连接后可实时观看你真机上的真实小红书，自动点进视频观看、图文横向翻页、滑动看评论与垂直关键词搜索
                    </p>
                  </div>

                  {/* 3-Step Visual Checklist */}
                  <div className="space-y-2.5 text-xs">
                    {[
                      {
                        step: '01',
                        title: '手机开启 USB 调试与模拟点击权限',
                        desc: '小米开「USB调试(安全设置)」，OPPO开「禁止权限监控」，vivo开「USB模拟点击」',
                      },
                      {
                        step: '02',
                        title: '电脑启动最新版 v1.4 桥接脚本',
                        desc: '在右侧下载 tide-adb-bridge.mjs，终端执行 node tide-adb-bridge.mjs',
                      },
                      {
                        step: '03',
                        title: '启动真实小红书并开启智能任务',
                        desc: '按赛道词自动看视频、翻图文、读评论、跳广告，全程真实执行',
                      },
                    ].map((item) => (
                      <div
                        key={item.step}
                        className="rounded-[14px] bg-white/[0.06] border border-white/10 p-3 flex items-start gap-3"
                      >
                        <span className="font-mono text-[11px] font-bold text-[#5ED9BF] shrink-0 mt-0.5">
                          {item.step}
                        </span>
                        <div>
                          <div className="font-semibold text-white">{item.title}</div>
                          <div className="mt-0.5 text-[11px] text-white/55 leading-relaxed">
                            {item.desc}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={handleCheckBridge}
                    disabled={bridgeStatus === 'checking'}
                    className="w-full h-11 rounded-[14px] bg-[#D7263D] hover:bg-[#BE1F34] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <Plug className="h-4 w-4" aria-hidden="true" />
                    {bridgeStatus === 'checking' ? '正在检测本机桥接…' : '检测并连接真实手机'}
                  </button>
                </div>
              )}

              {/* Bottom Real-Device Hardware Controls */}
              <div className="h-11 px-3 bg-[#0B0F13] border-t border-white/10 flex items-center justify-between text-[11px] text-white/75">
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => {
                    if (runnerActiveRef.current) {
                      enterUserTakeover('你点击了真机「返回」键，脚本已自动让出控制权');
                    }
                    void handleRealKey('BACK');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 disabled:opacity-35"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  返回
                </button>
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => {
                    if (runnerActiveRef.current) {
                      enterUserTakeover('你点击了真机「桌面」键，脚本已自动让出控制权');
                    }
                    void handleRealKey('HOME');
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 disabled:opacity-35"
                >
                  <Home className="h-3.5 w-3.5" aria-hidden="true" />
                  桌面
                </button>
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => {
                    if (runnerActiveRef.current) {
                      enterUserTakeover('你手动触发了「翻图」，脚本已暂停进入人工临时接管');
                    }
                    void handleHorizontalFlipOnce();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 disabled:opacity-35 text-[#F6C473]"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                  翻图
                </button>
                <button
                  type="button"
                  disabled={!isConnected}
                  onClick={() => {
                    if (runnerActiveRef.current) {
                      enterUserTakeover('你手动触发了「上滑」，脚本已暂停进入人工临时接管');
                    }
                    void handleRealSwipeOnce();
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 disabled:opacity-35 text-[#5ED9BF]"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  上滑
                </button>
                <button
                  type="button"
                  disabled={!isConnected || screenLoading}
                  onClick={() =>
                    selectedDevice &&
                    void fetchRealScreenshot(urlCheck.normalized, selectedDevice.serial)
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded hover:bg-white/10 disabled:opacity-35"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${screenLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  刷新
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: Real Bridge Connection, Smart Video/Image/Search Controls, Script Download & Logs */}
        <div className="xl:col-span-7 space-y-5">
          {/* Card 1: Connection & Real-Device Smart Automation Controls */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wifi className="h-4 w-4 text-[#1E7A6B]" aria-hidden="true" />
                <h2 className="text-[14px] font-bold text-[#17232E]">
                  1. 本机 ADB 真机连接与智能任务控台
                </h2>
              </div>
              <SemanticStatus
                tone={
                  isConnected
                    ? 'teal'
                    : bridgeStatus === 'error'
                      ? 'amber'
                      : 'muted'
                }
                showLiveDot={isConnected}
              >
                {isConnected
                  ? `已连接 ${selectedDevice?.model}`
                  : bridgeStatus === 'checking'
                    ? '检测中…'
                    : '未连接真机'}
              </SemanticStatus>
            </div>

            {/* Bridge URL + Connect Button */}
            <div className="space-y-1.5">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1 flex items-center gap-2">
                  <label htmlFor="adb-bridge-url" className="sr-only">
                    本机真机桥接服务地址
                  </label>
                  <input
                    id="adb-bridge-url"
                    type="text"
                    value={bridgeUrl}
                    onChange={(e) => setBridgeUrl(e.target.value)}
                    placeholder="http://127.0.0.1:18610"
                    className="w-full h-10 px-3.5 rounded-[11px] bg-[#F4F5F2] border border-[#E3E7E3] font-mono text-xs text-[#17232E] focus:outline-none focus:border-[#17232E]"
                  />
                  {bridgeUrl.trim() !== DEFAULT_BRIDGE_URL && (
                    <button
                      type="button"
                      onClick={() => {
                        setBridgeUrl(DEFAULT_BRIDGE_URL);
                        setBridgeError('');
                      }}
                      className="h-10 px-3 rounded-[11px] bg-[#F4F5F2] hover:bg-[#EAECE9] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      恢复默认
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCheckBridge}
                  disabled={bridgeStatus === 'checking'}
                  className="h-10 px-4 rounded-[11px] bg-[#17232E] hover:bg-[#243442] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Plug className="h-3.5 w-3.5" aria-hidden="true" />
                  {bridgeStatus === 'checking' ? '检测中…' : '检测并连接真机'}
                </button>
              </div>
              <p className="text-[11px] text-[#8B99A2]">
                此处固定填电脑本机桥接地址 <span className="font-mono text-[#4B5B67]">http://127.0.0.1:18610</span>，不要填手机的 192.168.x.x IP。
              </p>
            </div>

            {!urlCheck.valid && (
              <p data-testid="bridge-url-invalid" className="text-xs text-[#D7263D] leading-relaxed">
                {urlCheck.error}
              </p>
            )}

            {bridgeError && (
              <div
                data-testid="bridge-error-box"
                className="rounded-[12px] bg-[#FAF0DE] border border-[#EED9B4] px-3.5 py-2.5 text-xs text-[#8C520A] leading-relaxed"
              >
                {bridgeError}
              </div>
            )}

            {bridgeNeedsUpgrade && isConnected && (
              <div
                data-testid="bridge-upgrade-notice"
                className="rounded-[12px] bg-[#FAF0DE] border border-[#EED9B4] px-3.5 py-2.5 text-xs text-[#8C520A] leading-relaxed flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  检测到电脑正在运行旧版桥接（v{bridgeVersion || '1.3'}）。下载并重启最新版 <strong>v1.4 tide-adb-bridge.mjs</strong> 可修复小米仅识别 6 节点导致的滑偏问题，并支持真机物理触屏自动临时接管！
                </span>
                <button
                  type="button"
                  onClick={handleDownloadScript}
                  className="h-7 px-2.5 rounded-[8px] bg-[#17232E] text-white text-[11px] font-semibold shrink-0"
                >
                  立即下载 v1.4
                </button>
              </div>
            )}

            {takeoverInfo && (
              <div
                data-testid="user-takeover-banner"
                className="rounded-[14px] bg-[#FAF0DE] border border-[#E6C587] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#7D4908]"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-[#6A3C04] inline-flex items-center gap-1.5">
                    <Hand className="h-4 w-4 text-[#B4690E]" aria-hidden="true" />
                    <span>人工临时接管中 · 脚本已暂停并让出控制权</span>
                  </div>
                  <div className="text-[11px] text-[#8C520A]">
                    {takeoverInfo.reason}
                    {takeoverInfo.autoResumeRemainSec !== null
                      ? ` · 约 ${takeoverInfo.autoResumeRemainSec}s 无触控后自动恢复`
                      : ' · 自由看完后点击右侧按钮无缝继续'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleResumeFromTakeover()}
                  className="h-8 px-3.5 rounded-[9px] bg-[#1E7A6B] hover:bg-[#176457] text-white text-xs font-semibold shrink-0"
                >
                  结束接管 · 恢复巡航
                </button>
              </div>
            )}

            {lockedStandbyInfo && (
              <div
                data-testid="locked-standby-banner"
                className="rounded-[14px] bg-[#EEF3F7] border border-[#C6D5E2] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#17232E]"
              >
                <div className="space-y-0.5">
                  <div className="font-bold text-[#17232E] inline-flex items-center gap-1.5">
                    <Lock className="h-4 w-4 text-[#1E7A6B]" aria-hidden="true" />
                    <span>手机已息屏/锁屏 · 已安全暂停（解锁亮屏后将自动恢复）</span>
                  </div>
                  <div className="text-[11px] text-[#4B5B67]">
                    {lockedStandbyInfo.reason}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void resumeFromLockStandby()}
                    className="h-8 px-3 rounded-[9px] bg-[#1E7A6B] hover:bg-[#176457] text-white text-xs font-semibold"
                  >
                    已解锁 · 立即恢复
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      lockedStandbyRef.current = false;
                      setLockedStandbyInfo(null);
                      setPhaseLabel('已手动取消锁屏自动恢复');
                      pushRealLog('neutral', '已取消锁屏自动恢复并彻底停止任务');
                    }}
                    className="h-8 px-3 rounded-[9px] bg-white border border-[#C6D5E2] text-[#4B5B67] hover:text-[#17232E] text-xs font-semibold"
                  >
                    彻底停止
                  </button>
                </div>
              </div>
            )}

            {commandDiagnosis && (
              <div
                data-testid="adb-diagnosis-box"
                className="rounded-[14px] bg-[#FBEAEC] border border-[#F0C9CF] p-4 space-y-2.5 text-xs text-[#8E1B2A]"
              >
                <div className="font-bold text-[#B81D31]">
                  {commandDiagnosis.code === 'INJECT_EVENTS_DENIED'
                    ? '已自动暂停：手机系统拦截了 USB 模拟滑动权限 (INJECT_EVENTS)'
                    : '真机指令执行受阻'}
                </div>
                <p className="leading-relaxed">{commandDiagnosis.shortMessage}</p>
                {commandDiagnosis.brandChecklist && (
                  <div className="rounded-[10px] bg-white/85 border border-[#F0C9CF] p-3 space-y-1.5 text-[#17232E]">
                    {commandDiagnosis.brandChecklist.map((item) => (
                      <div key={item.brand} className="flex flex-wrap gap-x-2">
                        <span className="font-semibold shrink-0">{item.brand}：</span>
                        <span className="text-[#4B5B67]">{item.setting}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCommandDiagnosis(null);
                      void handleRealSwipeOnce();
                    }}
                    className="h-8 px-3 rounded-[9px] bg-[#D7263D] hover:bg-[#BE1F34] text-white font-semibold"
                  >
                    已开启，重试实测上滑
                  </button>
                  <button
                    type="button"
                    onClick={() => setScriptTab('autox')}
                    className="h-8 px-3 rounded-[9px] bg-white border border-[#E3E7E3] text-[#17232E] font-semibold hover:bg-[#F4F5F2]"
                  >
                    改用免电脑 AutoX.js（无需此开关）
                  </button>
                </div>
              </div>
            )}

            {/* Workflow Mode Selector (Video + Image Note + Search) */}
            <div className="pt-3 border-t border-[#EEF1EE] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <span className="text-xs font-bold text-[#17232E]">真机浏览模式（同步赛道与精准过滤）</span>
                <div className="flex flex-wrap items-center gap-4 text-xs text-[#4B5B67]">
                  <div className="flex items-center gap-2">
                    <span>严格仅看命中词</span>
                    <TideSwitch
                      checked={Boolean(config.strictKeywordMatch)}
                      label="严格仅看命中赛道关键词的笔记"
                      onChange={(v) => onChangeConfig({ strictKeywordMatch: v })}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span>自动轮换搜索词</span>
                    <TideSwitch
                      checked={autoSearchRotation}
                      label="自动轮换垂直赛道关键词搜索"
                      onChange={setAutoSearchRotation}
                    />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {WORKFLOW_MODES.map((m) => {
                  const active = workflowMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setWorkflowMode(m.id)}
                      className={`text-left rounded-[12px] p-3 border transition-colors ${
                        active
                          ? 'bg-[#17232E] text-white border-[#17232E]'
                          : 'bg-[#F8F9F7] text-[#17232E] border-[#E3E7E3] hover:bg-[#EFF1EE]'
                      }`}
                    >
                      <div className="text-xs font-bold flex items-center gap-1.5">
                        {m.id === 'video_stream' ? (
                          <Film className="h-3.5 w-3.5 text-[#5ED9BF]" />
                        ) : m.id === 'image_notes' ? (
                          <ImageIcon className="h-3.5 w-3.5 text-[#F6C473]" />
                        ) : (
                          <ScanSearch className="h-3.5 w-3.5 text-[#5ED9BF]" />
                        )}
                        <span>{m.label}</span>
                      </div>
                      <div className={`mt-1 text-[11px] leading-snug ${active ? 'text-white/70' : 'text-[#6B7A85]'}`}>
                        {m.desc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Connected Device Selector, Real-Task Metrics & Action Controls */}
            {isConnected && selectedDevice && (
              <div className="pt-3 border-t border-[#EEF1EE] space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <label htmlFor="adb-device-select" className="text-[#8B99A2]">
                      当前真机：
                    </label>
                    <select
                      id="adb-device-select"
                      value={selectedDevice.serial}
                      onChange={(e) => setSelectedSerial(e.target.value)}
                      className="h-8 px-2.5 rounded-[8px] bg-[#F4F5F2] border border-[#E3E7E3] font-mono text-xs text-[#17232E]"
                    >
                      {devices
                        .filter((d) => d.state === 'device')
                        .map((dev) => (
                          <option key={dev.serial} value={dev.serial}>
                            {dev.model} ({dev.serial}) · {dev.width}×{dev.height}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[#4B5B67]">自动投屏刷新</span>
                    <TideSwitch
                      checked={autoMirror}
                      label="自动刷新真机屏幕"
                      onChange={setAutoMirror}
                    />
                  </div>
                </div>

                {/* Live Real-Execution Metrics Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="rounded-[10px] bg-[#F4F5F2] px-3 py-2">
                    <div className="text-[10px] text-[#8B99A2]">观看真实视频</div>
                    <div className="font-mono font-bold text-[#17232E] tabular-nums mt-0.5">
                      {metrics.videosWatched} 条
                    </div>
                  </div>
                  <div className="rounded-[10px] bg-[#F4F5F2] px-3 py-2">
                    <div className="text-[10px] text-[#8B99A2]">图文笔记 / 翻图</div>
                    <div className="font-mono font-bold text-[#17232E] tabular-nums mt-0.5">
                      {metrics.imageNotesRead} 篇 · {metrics.photosFlipped} 张
                    </div>
                  </div>
                  <div className="rounded-[10px] bg-[#F4F5F2] px-3 py-2">
                    <div className="text-[10px] text-[#8B99A2]">真机上滑次数</div>
                    <div className="font-mono font-bold text-[#17232E] tabular-nums mt-0.5">
                      {metrics.swipesCount} 次
                    </div>
                  </div>
                  <div className="rounded-[10px] bg-[#F4F5F2] px-3 py-2">
                    <div className="text-[10px] text-[#8B99A2]">跳过广告 / 弹窗</div>
                    <div className="font-mono font-bold text-[#1E7A6B] tabular-nums mt-0.5">
                      {metrics.skippedAds} / {metrics.popupsClosed}
                    </div>
                  </div>
                </div>

                {/* Primary Controls */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleLaunchRealXhs()}
                    className="h-10 px-4 rounded-[11px] bg-[#FF2442] hover:bg-[#E01E39] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    启动真机小红书
                  </button>

                  {realRunnerActive ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          runnerActiveRef.current = false;
                          setRealRunnerActive(false);
                          setTakeoverInfo(null);
                          lockedStandbyRef.current = false;
                          setLockedStandbyInfo(null);
                          setPhaseLabel('已手动暂停');
                          pushRealLog('amber', '已暂停真机智能任务');
                        }}
                        className="h-10 px-4 rounded-[11px] bg-[#17232E] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                        暂停真机智能任务
                      </button>
                      <button
                        type="button"
                        onClick={() => enterUserTakeover('你点击了「临时接管」，脚本已暂停，可直接在手机上自由操作')}
                        className="h-10 px-3.5 rounded-[11px] bg-[#FAF0DE] border border-[#E6C587] text-[#7D4908] hover:bg-[#F5E4C5] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Hand className="h-3.5 w-3.5" aria-hidden="true" />
                        临时接管
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCommandDiagnosis(null);
                        setTakeoverInfo(null);
                        lockedStandbyRef.current = false;
                        setLockedStandbyInfo(null);
                        unknownRecoveryCountRef.current = 0;
                        authorProfileRecoveryCountRef.current = 0;
                        justExitedAuthorProfileRef.current = false;
                        inspectFailCountRef.current = 0;
                        networkRetryCountRef.current = 0;
                        watchdogHistoryRef.current = [];
                        setRealRunnerActive(true);
                        pushRealLog(
                          'teal',
                          `已启动真机智能任务（模式：${WORKFLOW_MODES.find((w) => w.id === workflowMode)?.label} · 评论下滑 ${config.commentReadEnabled ? `${config.commentScrollCount ?? 3} 段` : '关闭'}）`
                        );
                      }}
                      className="h-10 px-4 rounded-[11px] bg-[#1E7A6B] hover:bg-[#176457] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 fill-white" aria-hidden="true" />
                      {takeoverInfo ? '结束接管并继续' : lockedStandbyInfo ? '立即恢复巡航' : '开始真机智能任务'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      runnerActiveRef.current = false;
                      setRealRunnerActive(false);
                      setTakeoverInfo(null);
                      lockedStandbyRef.current = false;
                      setLockedStandbyInfo(null);
                      setPhaseLabel('已触发真机熔断');
                      void handleRealKey('HOME');
                      pushRealLog('crimson', '已触发真机熔断：立即停止并返回手机桌面');
                    }}
                    className="h-10 px-3.5 rounded-[11px] bg-white border border-[#F0C9CF] text-[#D7263D] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#FBEAEC] whitespace-nowrap"
                  >
                    <OctagonAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    真机熔断
                  </button>
                </div>

                {/* Granular 1-Click Real Actions (Inspect / Flip Photo / Read Comments / Swipe Up) */}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={inspectLoading}
                    onClick={async () => {
                      const res = await inspectRealScreen();
                      if (res) {
                        pushRealLog('teal', `[页面识别] ${res.summary}`);
                      }
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#E8F4F1] border border-[#C8E4DD] text-[#145C50] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#DAEEE9] whitespace-nowrap"
                  >
                    <ScanSearch className="h-3.5 w-3.5" aria-hidden="true" />
                    {inspectLoading ? '正在识别节点…' : '智能识别当前页'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (runnerActiveRef.current) enterUserTakeover('你手动点击了「图文横向翻页」，已进入人工临时接管');
                      void handleHorizontalFlipOnce();
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#F4F5F2] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EAECE9] whitespace-nowrap"
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                    图文横向翻页
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (runnerActiveRef.current) enterUserTakeover('你手动点击了「下滑看评论」，已进入人工临时接管');
                      void handleScrollCommentsOnce();
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#F4F5F2] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EAECE9] whitespace-nowrap"
                  >
                    <MessageSquare className="h-3.5 w-3.5 text-[#4B5B67]" aria-hidden="true" />
                    下滑看评论
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (runnerActiveRef.current) enterUserTakeover('你手动点击了「实测上滑一次」，已进入人工临时接管');
                      void handleRealSwipeOnce();
                    }}
                    className="h-9 px-3 rounded-[10px] bg-[#F4F5F2] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EAECE9] whitespace-nowrap"
                  >
                    <ArrowUp className="h-3.5 w-3.5 text-[#D7263D]" aria-hidden="true" />
                    实测上滑一次
                  </button>
                </div>

                {/* Vertical-Niche Keyword One-Click Real Search */}
                <div className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold text-[#17232E] inline-flex items-center gap-1.5">
                      <Search className="h-3.5 w-3.5 text-[#1E7A6B]" />
                      一键在真机小红书直达搜索（{formatNicheDisplay(config.niche, config.subNiche)}）
                    </span>
                    <span className="text-[#8B99A2]">
                      实时同步「赛道与词库」({config.keywords.length} 词)
                    </span>
                  </div>
                  {activeSearchKeyword && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[#E8F4F1] border border-[#C8E4DD] px-2.5 py-1.5 text-[11px] text-[#145C50]">
                      <span>
                        已锁定搜索锚点：<strong>「{activeSearchKeyword}」</strong>（退出作者主页或误返首页推荐将自动重定位回来）
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAnchoredKeyword('');
                          pushRealLog('neutral', '已清除搜索词锚点，允许自由浏览首页推荐流');
                        }}
                        className="px-2 py-0.5 rounded-[6px] bg-white border border-[#BBDCD3] text-[#145C50] font-semibold hover:bg-[#F4FAF8]"
                      >
                        清除锚定
                      </button>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {[...config.keywords]
                      .sort((a, b) => {
                        const rank = { active: 0, queued: 1, low: 2 };
                        return rank[a.status] - rank[b.status];
                      })
                      .slice(0, 12)
                      .map((kw) => (
                        <button
                          key={kw.id}
                          type="button"
                          onClick={() => void handleSearchKeywordOnPhone(kw.word)}
                          className={`h-7 px-2.5 rounded-[8px] border text-xs font-medium transition-colors ${
                            kw.status === 'active'
                              ? 'bg-[#E8F4F1] border-[#BBDCD3] text-[#145C50] hover:border-[#1E7A6B]'
                              : 'bg-white border-[#DCE2DC] text-[#17232E] hover:border-[#17232E]'
                          }`}
                        >
                          搜「{kw.word}」
                        </button>
                      ))}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const q = quickSearchDraft.trim();
                      if (!q) return;
                      void handleSearchKeywordOnPhone(q);
                      setQuickSearchDraft('');
                    }}
                    className="flex gap-1.5 pt-0.5"
                  >
                    <input
                      type="text"
                      aria-label="自定义搜索关键词"
                      value={quickSearchDraft}
                      onChange={(e) => setQuickSearchDraft(e.target.value)}
                      placeholder="临时搜任意词，如：通勤穿搭..."
                      className="flex-1 h-8 px-2.5 text-xs bg-white border border-[#DCE2DC] rounded-[8px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#1E7A6B]"
                    />
                    <button
                      type="submit"
                      className="h-8 px-3 rounded-[8px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442] whitespace-nowrap"
                    >
                      立即搜
                    </button>
                  </form>
                </div>

                {/* Live Detected Screen State & Clickable Real Note Cards */}
                {lastInspection && (
                  <div
                    data-testid="screen-inspection-box"
                    className="rounded-[12px] bg-[#F4F8F7] border border-[#CFE5DF] p-3 space-y-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#145C50]">{lastInspection.summary}</span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {lastInspection.videoDuration && (
                          <span className="px-1.5 py-0.5 rounded bg-[#17232E] text-white font-mono text-[10px]">
                            视频总长 {lastInspection.videoDuration.label}
                          </span>
                        )}
                        {lastInspection.imageProgress && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E8F4F1] border border-[#BBDCD3] text-[#145C50] font-mono text-[10px]">
                            共 {lastInspection.imageProgress.total} 页 (第 {lastInspection.imageProgress.current} 页)
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-[#5F7B75]">
                          {lastInspection.nodeCount} 节点
                        </span>
                      </div>
                    </div>
                    {lastInspection.cards.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {lastInspection.cards.slice(0, 4).map((card, idx) => (
                          <button
                            key={`${card.title}-${idx}`}
                            type="button"
                            onClick={() => void handleTapDetectedCard(card)}
                            className="text-left rounded-[9px] bg-white border border-[#DCE8E4] hover:border-[#1E7A6B] px-2.5 py-2 transition-colors"
                          >
                            <div className="flex items-center gap-1.5 text-[10px] mb-0.5 flex-wrap">
                              <span
                                className={`px-1.5 py-0.5 rounded font-semibold font-mono ${
                                  card.type === 'video'
                                    ? 'bg-[#17232E] text-white'
                                    : 'bg-[#E8F4F1] text-[#145C50]'
                                }`}
                              >
                                {card.type === 'video'
                                  ? card.durationLabel
                                    ? `视频 · ${card.durationLabel}`
                                    : '视频'
                                  : card.totalPages
                                    ? `图文 · ${card.totalPages}页`
                                    : '图文'}
                              </span>
                              {card.matchedKeyword && (
                                <span className="text-[#1E7A6B] font-medium">
                                  命中「{card.matchedKeyword}」
                                </span>
                              )}
                              {card.isAdOrLive && (
                                <span className="text-[#D7263D] font-medium">
                                  {card.adReason || '广告/直播'}
                                </span>
                              )}
                              {!card.isAdOrLive && card.excludedReason && (
                                <span className="text-[#B4690E] font-medium">
                                  排除词「{card.excludedReason}」
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#17232E] truncate font-medium">
                              {card.title}
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Video Completion & Image Total-Page Reading Policy Controls */}
            <div className="pt-3 border-t border-[#EEF1EE] grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {/* Video Watch Completion Policy */}
              <div className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#17232E] inline-flex items-center gap-1.5">
                    <Film className="h-3.5 w-3.5 text-[#17232E]" aria-hidden="true" />
                    视频完播策略（自动读取视频总长）
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="视频完播策略"
                  className="grid grid-cols-3 gap-1 bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
                >
                  {(
                    [
                      { id: 'range', label: '按设定区间' },
                      { id: 'percent', label: '按比例看' },
                      { id: 'full', label: '完整看完' },
                    ] as { id: VideoWatchPolicy; label: string }[]
                  ).map((opt) => {
                    const active = (config.videoWatchPolicy ?? 'range') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeConfig({ videoWatchPolicy: opt.id })}
                        className={`py-1.5 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#17232E] shadow-xs'
                            : 'text-[#4B5B67] hover:text-[#17232E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {(config.videoWatchPolicy ?? 'range') === 'percent' && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="real-video-watch-pct" className="text-[#4B5B67]">
                        观看视频总时长比例
                      </label>
                      <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                        {config.videoWatchPercent ?? 80}%
                      </span>
                    </div>
                    <input
                      id="real-video-watch-pct"
                      type="range"
                      min={20}
                      max={100}
                      step={10}
                      value={config.videoWatchPercent ?? 80}
                      onChange={(e) =>
                        onChangeConfig({ videoWatchPercent: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                )}
                {(config.videoWatchPolicy ?? 'range') !== 'range' ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="real-video-max-cap" className="text-[#4B5B67]">
                        超长视频单条封顶时长
                      </label>
                      <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                        ≤ {config.videoFullWatchMaxSec ?? 180}s
                      </span>
                    </div>
                    <input
                      id="real-video-max-cap"
                      type="range"
                      min={30}
                      max={600}
                      step={15}
                      value={config.videoFullWatchMaxSec ?? 180}
                      onChange={(e) =>
                        onChangeConfig({ videoFullWatchMaxSec: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                ) : (
                  <p className="text-[11px] text-[#6B7A85] leading-snug">
                    按下方「单条停留范围 ({config.minDwellSec}s–{config.maxDwellSec}s)」随机观看，不依赖视频总时长。
                  </p>
                )}
              </div>

              {/* Image Note Total-Pages Reading Policy */}
              <div className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#17232E] inline-flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                    图文翻完策略（自动读取总页数）
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="图文翻完策略"
                  className="grid grid-cols-3 gap-1 bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
                >
                  {(
                    [
                      { id: 'partial', label: '按设定张数' },
                      { id: 'percent', label: '按比例翻' },
                      { id: 'full', label: '全部翻完' },
                    ] as { id: ImageReadPolicy; label: string }[]
                  ).map((opt) => {
                    const active = (config.imageReadPolicy ?? 'partial') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeConfig({ imageReadPolicy: opt.id })}
                        className={`py-1.5 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#17232E] shadow-xs'
                            : 'text-[#4B5B67] hover:text-[#17232E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {(config.imageReadPolicy ?? 'partial') === 'percent' && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="real-image-read-pct" className="text-[#4B5B67]">
                        翻阅图文总页数比例
                      </label>
                      <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                        {config.imageReadPercent ?? 100}%
                      </span>
                    </div>
                    <input
                      id="real-image-read-pct"
                      type="range"
                      min={25}
                      max={100}
                      step={25}
                      value={config.imageReadPercent ?? 100}
                      onChange={(e) =>
                        onChangeConfig({ imageReadPercent: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                )}
                {(config.imageReadPolicy ?? 'partial') === 'full' && (
                  <p className="text-[11px] text-[#145C50] leading-snug">
                    自动识别图文右上角页码（如 1/6），完整翻完所有页后再下滑浏览评论区。
                  </p>
                )}
                {(config.imageReadPolicy ?? 'partial') === 'partial' && (
                  <p className="text-[11px] text-[#6B7A85] leading-snug">
                    按下方「图文翻图上限 ({config.imageFlipMin}–{config.imageFlipMax} 张)」随机翻阅，不强制看完末页。
                  </p>
                )}
              </div>

              {/* Deep Multi-Segment Comment Reading Controls */}
              <div className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#17232E] inline-flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-[#4B5B67]" aria-hidden="true" />
                    评论区智能浏览（区分长文案 · 到底即停）
                  </span>
                  <TideSwitch
                    checked={config.commentReadEnabled ?? true}
                    label="真机评论区深度浏览开关"
                    onChange={(v) => onChangeConfig({ commentReadEnabled: v })}
                  />
                </div>
                {(config.commentReadEnabled ?? true) ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-3.5">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="real-comment-scrolls" className="text-[#4B5B67]">
                            最多下滑
                          </label>
                          <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                            ≤ {config.commentScrollCount ?? 3} 段
                          </span>
                        </div>
                        <input
                          id="real-comment-scrolls"
                          type="range"
                          min={1}
                          max={8}
                          step={1}
                          value={config.commentScrollCount ?? 3}
                          onChange={(e) =>
                            onChangeConfig({ commentScrollCount: Number(e.target.value) })
                          }
                          className="w-full"
                        />
                      </div>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <label htmlFor="real-comment-dwell" className="text-[#4B5B67]">
                            每段停留
                          </label>
                          <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                            {config.commentScrollDwellSec ?? 3.5}s
                          </span>
                        </div>
                        <input
                          id="real-comment-dwell"
                          type="range"
                          min={2}
                          max={10}
                          step={0.5}
                          value={config.commentScrollDwellSec ?? 3.5}
                          onChange={(e) =>
                            onChangeConfig({ commentScrollDwellSec: Number(e.target.value) })
                          }
                          className="w-full"
                        />
                      </div>
                    </div>
                    <p className="text-[11px] text-[#6B7A85] leading-snug">
                      先独立识别图文长文案正文，再进入「共 X 条评论」；若 1 段已全览或见「到底了」则直接结束，绝不空滑后续段数。
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#6B7A85] leading-snug">
                    已关闭评论区浏览，图文/视频看完后将直接返回或切下一条。
                  </p>
                )}
              </div>

              {/* User Temporary Takeover & Anti-Drift Guard */}
              <div className="rounded-[12px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#17232E] inline-flex items-center gap-1.5">
                    <Hand className="h-3.5 w-3.5 text-[#B4690E]" aria-hidden="true" />
                    用户临时接管策略（防抢控）
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="用户临时接管策略"
                  className="grid grid-cols-2 gap-1 bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
                >
                  {(
                    [
                      { id: 'pause_until_resume', label: '暂停等手动恢复' },
                      { id: 'auto_resume', label: '无触控自动恢复' },
                    ] as { id: UserTakeoverMode; label: string }[]
                  ).map((opt) => {
                    const active = (config.userTakeoverMode ?? 'pause_until_resume') === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeConfig({ userTakeoverMode: opt.id })}
                        className={`py-1.5 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-[#17232E] shadow-xs'
                            : 'text-[#4B5B67] hover:text-[#17232E]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                {(config.userTakeoverMode ?? 'pause_until_resume') === 'auto_resume' ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="real-takeover-sec" className="text-[#4B5B67]">
                        停止人工操作后自动接回等待
                      </label>
                      <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                        {config.userTakeoverAutoResumeSec ?? 25}s
                      </span>
                    </div>
                    <input
                      id="real-takeover-sec"
                      type="range"
                      min={10}
                      max={120}
                      step={5}
                      value={config.userTakeoverAutoResumeSec ?? 25}
                      onChange={(e) =>
                        onChangeConfig({ userTakeoverAutoResumeSec: Number(e.target.value) })
                      }
                      className="w-full"
                    />
                  </div>
                ) : (
                  <p className="text-[11px] text-[#6B7A85] leading-snug">
                    检测真机触屏或点控台操作时立即让出控制权；误入 UP 主主页/用户栏则自动返回重定向。
                  </p>
                )}
              </div>
            </div>

            {/* Live Synced ADB Speed, Dwell, Video Ratio & Image Flip Parameters */}
            <div className="pt-3 border-t border-[#EEF1EE] grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="real-swipe-ms" className="font-semibold text-[#17232E]">
                    真机滑动耗时（直接下发给 ADB）
                  </label>
                  <span className="font-mono font-semibold text-[#D7263D] tabular-nums">
                    {config.swipeDurationMs} ms
                  </span>
                </div>
                <input
                  id="real-swipe-ms"
                  type="range"
                  min={200}
                  max={1200}
                  step={20}
                  value={config.swipeDurationMs}
                  onChange={(e) =>
                    onChangeConfig({ swipeDurationMs: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="real-dwell-max" className="font-semibold text-[#17232E]">
                    真机单条停留范围（视频/图文）
                  </label>
                  <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                    {config.minDwellSec}s – {config.maxDwellSec}s
                  </span>
                </div>
                <input
                  id="real-dwell-max"
                  type="range"
                  min={Math.max(4, config.minDwellSec + 1)}
                  max={30}
                  step={1}
                  value={Math.min(30, config.maxDwellSec)}
                  onChange={(e) =>
                    onChangeConfig({ maxDwellSec: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="real-video-ratio" className="font-semibold text-[#17232E]">
                    视频 / 图文笔记观看占比
                  </label>
                  <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                    视频 {config.videoRatio}% / 图文 {100 - config.videoRatio}%
                  </span>
                </div>
                <input
                  id="real-video-ratio"
                  type="range"
                  min={0}
                  max={100}
                  step={10}
                  value={config.videoRatio}
                  onChange={(e) =>
                    onChangeConfig({ videoRatio: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="real-image-flip" className="font-semibold text-[#17232E]">
                    图文笔记横向翻图张数上限
                  </label>
                  <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                    {config.imageFlipMin} – {config.imageFlipMax} 张
                  </span>
                </div>
                <input
                  id="real-image-flip"
                  type="range"
                  min={Math.max(2, config.imageFlipMin)}
                  max={9}
                  step={1}
                  value={Math.min(9, config.imageFlipMax)}
                  onChange={(e) =>
                    onChangeConfig({ imageFlipMax: Number(e.target.value) })
                  }
                  className="w-full"
                />
              </div>
            </div>
          </section>

          {/* Card 2: Download Local Bridge / On-Phone AutoX.js Script */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-[14px] font-bold text-[#17232E]">
                2. 获取真机桥接程序 (v1.4) / 云端一键出完整独立 APK
              </h2>
              <span className="text-[11px] text-[#8B99A2]">
                支持 GitHub Actions 2 分钟云端签名出完整 .apk（独立分支构建，不覆盖主分支）
              </span>
            </div>

            {/* Mode Tabs */}
            <div className="inline-flex flex-wrap rounded-[11px] bg-[#ECEFEC] p-1 gap-1 text-xs">
              {(
                [
                  { id: 'node', label: 'Node.js 桥接 v1.4' },
                  { id: 'python', label: 'Python 桥接 v1.4' },
                  { id: 'autox', label: 'AutoX.js 直跑' },
                  { id: 'apk', label: '完整 APK 云端出包' },
                ] as { id: BridgeScriptTab; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setScriptTab(tab.id)}
                  className={`px-3 py-1.5 rounded-[8px] font-medium transition-colors whitespace-nowrap ${
                    scriptTab === tab.id
                      ? 'bg-white text-[#17232E] shadow-xs font-semibold'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {scriptTab === 'apk' ? (
              <ApkImportExportSection
                config={config}
                authScopes={authScopes}
                isConnected={isConnected}
                bridgeBaseUrl={urlCheck.normalized}
                selectedDevice={selectedDevice}
                onPushRealLog={pushRealLog}
                onPushAuditLog={onPushAuditLog}
              />
            ) : (
              <>
                <p className="text-xs text-[#4B5B67]">{activeScriptData.subtitle}</p>

                {/* Quick Run Command Box */}
                <div className="rounded-[12px] bg-[#17232E] text-white px-4 py-3 flex items-center justify-between gap-3">
                  <code className="font-mono text-xs text-[#5ED9BF] truncate">
                    {activeScriptData.command}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyText('cmd', activeScriptData.command)}
                    className="inline-flex items-center gap-1 text-[11px] text-white/80 hover:text-white shrink-0"
                  >
                    {copiedKey === 'cmd' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#5ED9BF]" /> 已复制
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> 复制命令
                      </>
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadScript}
                    className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    下载 {activeScriptData.filename}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleCopyText('code', activeScriptData.content)}
                    className="h-9 px-3.5 rounded-[10px] bg-[#F4F5F2] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#EAECE9] whitespace-nowrap"
                  >
                    {copiedKey === 'code' ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#1E7A6B]" /> 已复制源码
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> 复制完整源码
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowCodePreview((v) => !v)}
                    className="h-9 px-3 rounded-[10px] text-xs font-medium text-[#4B5B67] hover:text-[#17232E]"
                  >
                    {showCodePreview ? '收起源码预览' : '查看源码'}
                  </button>
                </div>

                {showCodePreview && (
                  <pre className="max-h-[260px] overflow-auto tide-scroll rounded-[12px] bg-[#14202B] text-[#E6ECE8] p-4 font-mono text-[11px] leading-relaxed">
                    {activeScriptData.content}
                  </pre>
                )}
              </>
            )}
          </section>

          {/* Card 3: Real-Device Bridge Log */}
          <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Terminal className="h-4 w-4 text-[#17232E]" aria-hidden="true" />
                <h2 className="text-[14px] font-bold text-[#17232E]">
                  3. 真机 ADB 通信与执行日志
                </h2>
              </div>
              <span className="text-[11px] text-[#8B99A2]">无模拟伪造数据</span>
            </div>

            <div className="max-h-[210px] overflow-y-auto tide-scroll divide-y divide-[#EEF1EE]">
              {bridgeLogs.map((log) => (
                <div key={log.id} className="py-2 flex items-start gap-2.5 text-xs">
                  <span className="font-mono text-[11px] text-[#8B99A2] tabular-nums shrink-0 mt-0.5">
                    {log.time}
                  </span>
                  <span
                    className={
                      log.level === 'teal'
                        ? 'text-[#1E7A6B]'
                        : log.level === 'crimson'
                          ? 'text-[#D7263D]'
                          : log.level === 'amber'
                            ? 'text-[#B4690E]'
                            : 'text-[#17232E]'
                    }
                  >
                    {log.text}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
