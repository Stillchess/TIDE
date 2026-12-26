import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import {
  AlertItem,
  AuditLogCategory,
  AuditLogEntry,
  AuditTagType,
  AuthScopes,
  DeviceUnit,
  InteractionConfig,
  PermissionItem,
  TaskStatus,
  TideConfig,
  TideNavTab,
} from './engine/types';
import {
  DEFAULT_AUTH_SCOPES,
  DEFAULT_EXCEPTION_POLICIES,
  DEFAULT_TIDE_CONFIG,
  INITIAL_PERMISSIONS,
} from './engine/presets';
import {
  formatTimeStamp,
  validateTideConfig,
} from './engine/automationEngine';
import { AdbDeviceInfo } from './engine/realDeviceBridge';
import { DetectedNoteCard } from './engine/realDeviceWorkflow';
import {
  RealTelemetryEvent,
  RealTelemetryState,
  createEmptyTelemetry,
  getKeywordHitStats,
  getLast7DaysReport,
  getPrecisionSummary,
  getTodaySummary,
  recordRealAction,
} from './engine/realTelemetry';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { NicheKeywordsView } from './components/NicheKeywordsView';
import { PaceCapsView } from './components/PaceCapsView';
import { InteractionAuthView } from './components/InteractionAuthView';
import { LiveRunFloatView } from './components/LiveRunFloatView';
import { AuditLogView } from './components/AuditLogView';
import { AlertsPermissionsView } from './components/AlertsPermissionsView';
import { DevicesComplianceView } from './components/DevicesComplianceView';
import { PhoneSimulatorView } from './components/PhoneSimulatorView';
import { FmeaGuardrailsPanel } from './components/FmeaGuardrailsPanel';
import { AuthDossierModal } from './components/AuthDossierModal';
import { SemanticStatus } from './components/TidePrimitives';
import { RealDeviceQaRecord, RealDeviceQaStatus } from './engine/fmeaGuardrails';

const STORAGE_CONFIG_KEY = 'tide_xhs_config_v3';
const STORAGE_AUTH_KEY = 'tide_xhs_auth_v3';
const STORAGE_PERMS_KEY = 'tide_xhs_perms_v3';
const STORAGE_TELEMETRY_KEY = 'tide_real_telemetry_v1';
const STORAGE_LOGS_KEY = 'tide_real_logs_v1';
const STORAGE_ALERTS_KEY = 'tide_real_alerts_v1';
const STORAGE_QA_KEY = 'tide_real_device_qa_v1';

const STORAGE_UNLIMITED_MIGRATED_KEY = 'tide_selfuse_unlimited_migrated_v1';

const TAB_TITLES: Record<TideNavTab, string> = {
  overview: '浏览复盘与笔记清单',
  simulator: '真机实控 · 真实小红书',
  strategy: '策略配置',
  niche: '策略配置 · 赛道与词库',
  pace: '策略配置 · 节奏与上限',
  interact: '策略配置 · 互动控制',
  live: '真机实控 · 沉浸运行态',
  logs: '日志与告警',
  alerts: '日志与告警 · 告警与权限',
  devices: '设备与导出',
};

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TideNavTab>('simulator');
  const [simulatorSubTab, setSimulatorSubTab] = useState<'console' | 'live' | 'qa'>('console');
  const [strategySubTab, setStrategySubTab] = useState<'niche' | 'pace' | 'interact'>('niche');
  const [logsSubTab, setLogsSubTab] = useState<'logs' | 'alerts'>('logs');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const navigateTo = useCallback((tab: TideNavTab) => {
    if (tab === 'live') {
      setActiveTab('simulator');
      setSimulatorSubTab('live');
      return;
    }
    if (tab === 'simulator') {
      setActiveTab('simulator');
      setSimulatorSubTab('console');
      return;
    }
    if (tab === 'niche' || tab === 'pace' || tab === 'interact') {
      setActiveTab('strategy');
      setStrategySubTab(tab);
      return;
    }
    if (tab === 'alerts') {
      setActiveTab('logs');
      setLogsSubTab('alerts');
      return;
    }
    if (tab === 'logs') {
      setActiveTab('logs');
      setLogsSubTab('logs');
      return;
    }
    setActiveTab(tab);
  }, []);

  const [config, setConfig] = useState<TideConfig>(() => {
    const stored = loadStored<Partial<TideConfig>>(STORAGE_CONFIG_KEY, {});
    const merged: TideConfig = {
      ...DEFAULT_TIDE_CONFIG,
      ...stored,
    };
    try {
      if (!localStorage.getItem(STORAGE_UNLIMITED_MIGRATED_KEY)) {
        // One-time migration: clear legacy default 4h cap to unlimited (0) while preserving user niche/keywords/pace
        if (stored.dailyMaxHours === 4 || stored.dailyMaxHours === 2.5 || stored.dailyMaxHours === 5) {
          merged.dailyMaxHours = 0;
          merged.stopOnCapReached = false;
        }
        localStorage.setItem(STORAGE_UNLIMITED_MIGRATED_KEY, '1');
      }
    } catch {
      // ignore storage errors
    }
    return merged;
  });
  const [authScopes, setAuthScopes] = useState<AuthScopes>(() => {
    const stored = loadStored<Partial<AuthScopes>>(STORAGE_AUTH_KEY, {});
    const merged: AuthScopes = {
      ...DEFAULT_AUTH_SCOPES,
      ...stored,
    };
    if (
      merged.authCode === 'AUTH-2026-1201' ||
      merged.organization === '潮汐新媒体工作室' ||
      merged.validRange === '2026-12-01 — 2027-05-31'
    ) {
      merged.authCode = DEFAULT_AUTH_SCOPES.authCode;
      merged.organization = DEFAULT_AUTH_SCOPES.organization;
      merged.validRange = DEFAULT_AUTH_SCOPES.validRange;
      merged.remainingDays = 0;
    }
    return merged;
  });
  const [permissions, setPermissions] = useState<PermissionItem[]>(() =>
    loadStored<PermissionItem[]>(STORAGE_PERMS_KEY, INITIAL_PERMISSIONS)
  );

  // 100% Real local telemetry, real logs & real alerts (ZERO mock/seeded demo data)
  const [telemetry, setTelemetry] = useState<RealTelemetryState>(() =>
    loadStored<RealTelemetryState>(STORAGE_TELEMETRY_KEY, createEmptyTelemetry())
  );
  const [logs, setLogs] = useState<AuditLogEntry[]>(() =>
    loadStored<AuditLogEntry[]>(STORAGE_LOGS_KEY, [])
  );
  const [alerts, setAlerts] = useState<AlertItem[]>(() =>
    loadStored<AlertItem[]>(STORAGE_ALERTS_KEY, [])
  );
  const [qaRecords, setQaRecords] = useState<Record<string, RealDeviceQaRecord>>(() =>
    loadStored<Record<string, RealDeviceQaRecord>>(STORAGE_QA_KEY, {})
  );

  // Live synced real-phone state from RealDeviceAdbPanel (stays mounted across tabs!)
  const [realAdbDevices, setRealAdbDevices] = useState<AdbDeviceInfo[]>([]);
  const [selectedAdbDevice, setSelectedAdbDevice] = useState<AdbDeviceInfo | null>(null);
  const [bridgeVersion, setBridgeVersion] = useState<string>('');
  const [screenBlobUrl, setScreenBlobUrl] = useState<string | null>(null);
  const [runnerActive, setRunnerActive] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState<string>('待机就绪');
  const [dwellCountdown, setDwellCountdown] = useState<number>(0);
  const [activeNoteTitle, setActiveNoteTitle] = useState<string>('');
  const [detectedCards, setDetectedCards] = useState<DetectedNoteCard[]>([]);
  const [sessionElapsedSec, setSessionElapsedSec] = useState<number>(0);
  const [emergencyStopNonce, setEmergencyStopNonce] = useState<number>(0);

  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore storage quota
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_AUTH_KEY, JSON.stringify(authScopes));
    } catch {
      // ignore
    }
  }, [authScopes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PERMS_KEY, JSON.stringify(permissions));
    } catch {
      // ignore
    }
  }, [permissions]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_TELEMETRY_KEY, JSON.stringify(telemetry));
    } catch {
      // ignore
    }
  }, [telemetry]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(logs));
    } catch {
      // ignore
    }
  }, [logs]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ALERTS_KEY, JSON.stringify(alerts));
    } catch {
      // ignore
    }
  }, [alerts]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_QA_KEY, JSON.stringify(qaRecords));
    } catch {
      // ignore
    }
  }, [qaRecords]);

  const handleUpdateQaRecord = useCallback(
    (id: string, status: RealDeviceQaStatus, note?: string) => {
      setQaRecords((prev) => ({
        ...prev,
        [id]: {
          status,
          note: note ?? prev[id]?.note ?? '',
          updatedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
        },
      }));
    },
    []
  );

  const handleResetQaRecords = useCallback(() => {
    setQaRecords({});
  }, []);

  // Increment real session timer ONLY while real on-device runner is actively running
  useEffect(() => {
    if (!runnerActive) return;
    const timer = window.setInterval(() => {
      setSessionElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runnerActive]);

  const validation = useMemo(() => validateTideConfig(config), [config]);
  const todaySummary = useMemo(() => getTodaySummary(telemetry), [telemetry]);
  const precisionSummary = useMemo(() => getPrecisionSummary(telemetry), [telemetry]);
  const keywordStats = useMemo(
    () =>
      getKeywordHitStats(
        telemetry,
        config.keywords.map((k) => k.word)
      ),
    [telemetry, config.keywords]
  );
  const sevenDayReport = useMemo(() => getLast7DaysReport(telemetry), [telemetry]);

  const taskStatus: TaskStatus = runnerActive ? 'running' : 'idle';
  const connectedDeviceLabel = selectedAdbDevice
    ? `${selectedAdbDevice.model} (${selectedAdbDevice.serial})`
    : null;

  // Map real connected ADB devices into DeviceUnit[] for DevicesComplianceView
  const realDeviceUnits: DeviceUnit[] = useMemo(() => {
    const capMin = config.dailyMaxHours > 0 ? Math.max(30, Math.round(config.dailyMaxHours * 60)) : 0;
    return realAdbDevices.map((dev) => {
      const isSelected = selectedAdbDevice?.serial === dev.serial;
      const isOnline = dev.state === 'device';
      return {
        id: dev.serial,
        name: dev.model || 'Android 设备',
        slot: dev.serial,
        status: !isOnline ? 'offline' : isSelected && runnerActive ? 'running' : 'idle',
        account: config.accountHandle,
        nicheLabel: config.niche,
        activity: !isOnline
          ? `USB 状态：${dev.state}`
          : isSelected && runnerActive
            ? phaseLabel || '真机智能浏览中'
            : `已连接 ADB v${bridgeVersion || '1.3'} · 待机`,
        watchedMin: isSelected ? todaySummary.watchedMin : 0,
        dailyCapMin: capMin,
        swipes: isSelected ? todaySummary.swipesToday : 0,
        avgDwellSec: isSelected ? todaySummary.avgDwellSec : 0,
        osInfo: `${dev.width}×${dev.height}`,
      };
    });
  }, [
    realAdbDevices,
    selectedAdbDevice,
    runnerActive,
    phaseLabel,
    bridgeVersion,
    config.dailyMaxHours,
    config.accountHandle,
    config.niche,
    todaySummary.watchedMin,
    todaySummary.swipesToday,
    todaySummary.avgDwellSec,
  ]);

  const pushLog = useCallback(
    (tag: AuditTagType, category: AuditLogCategory, message: string) => {
      const entry: AuditLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: formatTimeStamp(),
        tag,
        category,
        message,
      };
      setLogs((prev) => [entry, ...prev].slice(0, 200));
    },
    []
  );

  const handleRecordRealEvent = useCallback(
    (event: RealTelemetryEvent) => {
      setTelemetry((prev) =>
        recordRealAction(prev, {
          ...event,
          timestamp: formatTimeStamp(),
        })
      );

      // Accumulate real viewedCount & avgDwellSec onto matching keyword in NicheKeywordsView
      if (
        event.matchedKeyword &&
        (event.kind === 'video' || event.kind === 'image_note') &&
        event.dwellSec &&
        event.dwellSec > 0
      ) {
        const kwWord = event.matchedKeyword;
        const dwell = event.dwellSec;
        setConfig((prev) => ({
          ...prev,
          keywords: prev.keywords.map((k) => {
            if (k.word !== kwWord) return k;
            const nextCount = k.viewedCount + 1;
            const nextAvg =
              Math.round(((k.avgDwellSec * k.viewedCount + dwell) / nextCount) * 10) / 10;
            return { ...k, viewedCount: nextCount, avgDwellSec: nextAvg };
          }),
        }));
      }
    },
    []
  );

  const handleSyncRealDevices = useCallback(
    (devs: AdbDeviceInfo[], selected: AdbDeviceInfo | null, ver: string) => {
      setRealAdbDevices(devs);
      setSelectedAdbDevice(selected);
      if (ver) setBridgeVersion(ver);
    },
    []
  );

  const handleUpdateRunnerState = useCallback(
    (active: boolean, phase: string, dwellSec: number, noteTitle?: string) => {
      setRunnerActive(active);
      setPhaseLabel(phase);
      setDwellCountdown(dwellSec);
      if (noteTitle) {
        setActiveNoteTitle(noteTitle);
      }
    },
    []
  );

  const handleRaiseRealAlert = useCallback(
    (title: string, description: string, severity: 'high' | 'medium') => {
      setAlerts((prev) => {
        const alreadyPending = prev.some(
          (a) => a.title === title && a.severity !== 'resolved' && !a.dismissed
        );
        if (alreadyPending) return prev;
        return [
          {
            id: `al-real-${Date.now()}`,
            severity,
            title,
            description,
            primaryAction: '我已处理',
            secondaryAction: '忽略',
          },
          ...prev,
        ].slice(0, 30);
      });
    },
    []
  );

  const handleEmergencyStop = useCallback(() => {
    setEmergencyStopNonce((n) => n + 1);
    setRunnerActive(false);
    setDwellCountdown(0);
    setPhaseLabel('已触发全局熔断停止');
    pushLog('异常', 'exception', '触发全局熔断：已立即向真机下发停止并返回桌面指令');
  }, [pushLog]);

  const handleChangeConfig = (patch: Partial<TideConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const handleChangeInteractions = (next: InteractionConfig) => {
    setConfig((prev) => ({ ...prev, interactions: next }));
  };

  const handleToggleInteractAuth = (authorized: boolean) => {
    setAuthScopes((prev) => ({ ...prev, interact: authorized }));
    if (!authorized) {
      setConfig((prev) => ({
        ...prev,
        interactions: {
          ...prev.interactions,
          like: { ...prev.interactions.like, enabled: false },
          collect: { ...prev.interactions.collect, enabled: false },
          comment: { ...prev.interactions.comment, enabled: false },
          follow: { ...prev.interactions.follow, enabled: false },
        },
      }));
      pushLog('任务', 'system', '已重新锁定互动动作开关（仅观看与搜索）');
    } else {
      pushLog('任务', 'system', '已解锁本机互动动作开关配置（个人自用）');
    }
  };

  const handleAlertAction = (id: string, action: 'resolve' | 'dismiss') => {
    setAlerts((prev) =>
      prev.map((a) =>
        a.id === id
          ? {
              ...a,
              severity: 'resolved',
              dismissed: action === 'dismiss',
              handledNote:
                action === 'resolve'
                  ? '已确认在真机处理完成。'
                  : '已手动忽略此条提醒。',
            }
          : a
      )
    );
    pushLog('恢复', 'recovery', `告警中心状态更新：已${action === 'resolve' ? '处理' : '忽略'}告警`);
  };

  const handleTogglePermission = (id: string) => {
    setPermissions((prev) =>
      prev.map((p) => (p.id === id ? { ...p, granted: !p.granted } : p))
    );
  };

  const handleClearNotes = useCallback(() => {
    setTelemetry((prev) => ({ ...prev, recentNotes: [] }));
  }, []);

  const pendingAlerts = alerts.filter((a) => a.severity !== 'resolved' && !a.dismissed);
  const ungrantedPermCount = permissions.filter((p) => !p.granted).length;

  const breadcrumbLabel =
    activeTab === 'simulator'
      ? simulatorSubTab === 'live'
        ? '真机实控 / 沉浸运行态'
        : '真机实控'
      : activeTab === 'strategy'
        ? strategySubTab === 'niche'
          ? '策略配置 / 赛道与词库'
          : strategySubTab === 'pace'
            ? '策略配置 / 节奏与上限'
            : '策略配置 / 互动控制'
        : activeTab === 'logs'
          ? logsSubTab === 'alerts'
            ? '日志与告警 / 告警与权限'
            : '日志与告警 / 审计日志'
          : TAB_TITLES[activeTab];

  return (
    <div className="min-h-screen flex bg-[#F4F5F2] text-[#17232E]">
      {/* Left Deep-Ink Sidebar + Mobile Drawer & Bottom Bar */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={navigateTo}
        authScopes={authScopes}
        connectedDeviceLabel={connectedDeviceLabel}
        pendingAlertCount={pendingAlerts.length}
        ungrantedPermCount={ungrantedPermCount}
        onOpenAuthModal={() => setAuthModalOpen(true)}
        mobileDrawerOpen={mobileDrawerOpen}
        onCloseMobileDrawer={() => setMobileDrawerOpen(false)}
      />

      {/* Right Main Area */}
      <div className="flex-1 min-w-0 flex flex-col pb-20 lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-16 bg-[#F4F5F2]/92 backdrop-blur-xs border-b border-[#E3E7E3] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="打开完整导航菜单"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-[10px] bg-white border border-[#E3E7E3] text-[#17232E] shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <nav aria-label="页面路径" className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-serif font-bold text-[#17232E] whitespace-nowrap shrink-0">
                潮汐
              </span>
              <span aria-hidden="true" className="text-[#8B99A2]">
                /
              </span>
              <span className="font-semibold text-[#4B5B67] truncate">
                {breadcrumbLabel}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div className="hidden md:flex items-center gap-2">
              <SemanticStatus
                tone={connectedDeviceLabel ? 'teal' : 'muted'}
                showLiveDot={Boolean(connectedDeviceLabel)}
              >
                {connectedDeviceLabel ? `已连 ${selectedAdbDevice?.model}` : '未连接真机'}
              </SemanticStatus>
              <SemanticStatus
                tone={taskStatus === 'running' ? 'teal' : 'muted'}
                showLiveDot={taskStatus === 'running'}
              >
                {taskStatus === 'running' ? '真机运行中' : '待机中'}
              </SemanticStatus>
            </div>

            {taskStatus === 'running' ? (
              <button
                type="button"
                onClick={handleEmergencyStop}
                className="h-9 px-4 rounded-[11px] bg-[#D7263D] text-white text-xs sm:text-[13px] font-semibold tracking-[0.04em] hover:bg-[#BE1F34] transition-colors whitespace-nowrap shrink-0"
              >
                全局熔断
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigateTo('simulator')}
                className="h-9 px-4 rounded-[11px] bg-[#17232E] text-white text-xs sm:text-[13px] font-semibold tracking-[0.04em] hover:bg-[#243442] transition-colors whitespace-nowrap shrink-0"
              >
                {connectedDeviceLabel ? '进入真机实控' : '连接真实手机'}
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Sub-tab switch inside 真机实控 (Console vs Live Floating Mode) */}
          {activeTab === 'simulator' && (
            <div className="mb-4 flex items-center justify-between gap-3">
              <div
                role="tablist"
                aria-label="真机实控视图切换"
                className="inline-flex items-center p-1 rounded-[12px] bg-[#E8ECE8]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={simulatorSubTab === 'console'}
                  onClick={() => setSimulatorSubTab('console')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    simulatorSubTab === 'console'
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  实时实控台
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={simulatorSubTab === 'live'}
                  onClick={() => setSimulatorSubTab('live')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    simulatorSubTab === 'live'
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  沉浸运行态与悬浮窗
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={simulatorSubTab === 'qa'}
                  onClick={() => setSimulatorSubTab('qa')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    simulatorSubTab === 'qa'
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  防呆矩阵与真机测试
                </button>
              </div>
              <button
                type="button"
                onClick={() => navigateTo('overview')}
                className="text-xs font-semibold text-[#1E7A6B] hover:underline whitespace-nowrap shrink-0"
              >
                查看已看笔记清单 ({telemetry.recentNotes.length}) ›
              </button>
            </div>
          )}

          {/* Keep RealDeviceAdbPanel mounted persistently so switching tabs NEVER drops live ADB connection or running automation loop */}
          <div className={activeTab === 'simulator' && simulatorSubTab === 'console' ? '' : 'hidden'}>
            <PhoneSimulatorView
              config={config}
              authScopes={authScopes}
              todayWatchedMin={todaySummary.watchedMin}
              emergencyStopNonce={emergencyStopNonce}
              onChangeConfig={handleChangeConfig}
              onPushAuditLog={pushLog}
              onRecordRealEvent={handleRecordRealEvent}
              onSyncRealDevices={handleSyncRealDevices}
              onUpdateScreenSnapshot={setScreenBlobUrl}
              onUpdateRunnerState={handleUpdateRunnerState}
              onSyncDetectedCards={setDetectedCards}
              onRaiseRealAlert={handleRaiseRealAlert}
            />
          </div>

          {activeTab === 'simulator' && simulatorSubTab === 'live' && (
            <LiveRunFloatView
              config={config}
              taskStatus={taskStatus}
              connectedDeviceLabel={connectedDeviceLabel}
              screenBlobUrl={screenBlobUrl}
              phaseLabel={phaseLabel}
              activeNoteTitle={activeNoteTitle}
              sessionElapsedSec={sessionElapsedSec}
              watchedMin={todaySummary.watchedMin}
              videosWatched={todaySummary.videosWatched}
              imageNotesRead={todaySummary.imageNotesRead}
              currentDwellSec={dwellCountdown}
              recentLogs={logs}
              exceptionPolicies={DEFAULT_EXCEPTION_POLICIES}
              recoveriesToday={todaySummary.recoveriesToday}
              onEmergencyStop={handleEmergencyStop}
              onChangeConfig={handleChangeConfig}
              onNavigate={navigateTo}
            />
          )}

          {activeTab === 'simulator' && simulatorSubTab === 'qa' && (
            <FmeaGuardrailsPanel
              deviceLabel={connectedDeviceLabel}
              bridgeVersion={bridgeVersion}
              precisionSummary={precisionSummary}
              videosWatched={todaySummary.videosWatched}
              imageNotesRead={todaySummary.imageNotesRead}
              qaRecords={qaRecords}
              onUpdateQaRecord={handleUpdateQaRecord}
              onResetQaRecords={handleResetQaRecords}
            />
          )}

          {activeTab === 'overview' && (
            <OverviewView
              config={config}
              authScopes={authScopes}
              taskStatus={taskStatus}
              connectedDeviceLabel={connectedDeviceLabel}
              watchedMin={todaySummary.watchedMin}
              swipesToday={todaySummary.swipesToday}
              videosWatched={todaySummary.videosWatched}
              imageNotesRead={todaySummary.imageNotesRead}
              avgDwellSec={todaySummary.avgDwellSec}
              recoveriesToday={todaySummary.recoveriesToday}
              hourlyMinutes={todaySummary.hourlyMinutes}
              currentActivityText={
                runnerActive
                  ? phaseLabel
                  : connectedDeviceLabel
                    ? '真机已连接 · 等待启动任务'
                    : '未连接真机'
              }
              recentLogs={logs}
              recentNotes={telemetry.recentNotes}
              precisionSummary={precisionSummary}
              keywordStats={keywordStats}
              topAlert={pendingAlerts[0] ?? null}
              onStopSession={handleEmergencyStop}
              onClearNotes={handleClearNotes}
              onNavigate={navigateTo}
            />
          )}

          {activeTab === 'strategy' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div
                  role="tablist"
                  aria-label="策略配置分项"
                  className="inline-flex items-center p-1 rounded-[12px] bg-[#E8ECE8]"
                >
                  {(
                    [
                      { id: 'niche', label: '赛道与词库' },
                      { id: 'pace', label: '节奏与上限' },
                      {
                        id: 'interact',
                        label: authScopes.interact ? '互动控制（已解锁）' : '互动控制（锁定）',
                      },
                    ] as const
                  ).map((sub) => {
                    const active = strategySubTab === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setStrategySubTab(sub.id)}
                        className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-white text-[#17232E] shadow-xs'
                            : 'text-[#4B5B67] hover:text-[#17232E]'
                        }`}
                      >
                        {sub.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {strategySubTab === 'niche' && (
                <NicheKeywordsView
                  config={config}
                  realNotes={telemetry.recentNotes}
                  detectedCards={detectedCards}
                  onChangeConfig={handleChangeConfig}
                  onNavigate={navigateTo}
                />
              )}

              {strategySubTab === 'pace' && (
                <PaceCapsView
                  config={config}
                  validation={validation}
                  onChangeConfig={handleChangeConfig}
                />
              )}

              {strategySubTab === 'interact' && (
                <InteractionAuthView
                  config={config}
                  authScopes={authScopes}
                  onChangeInteractions={handleChangeInteractions}
                  onToggleInteractAuthorization={handleToggleInteractAuth}
                />
              )}
            </div>
          )}

          {activeTab === 'logs' && (
            <div className="space-y-5">
              <div
                role="tablist"
                aria-label="日志与告警视图切换"
                className="inline-flex items-center p-1 rounded-[12px] bg-[#E8ECE8]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={logsSubTab === 'logs'}
                  onClick={() => setLogsSubTab('logs')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    logsSubTab === 'logs'
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  审计日志 ({logs.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={logsSubTab === 'alerts'}
                  onClick={() => setLogsSubTab('alerts')}
                  className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    logsSubTab === 'alerts'
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  告警与权限检查{pendingAlerts.length > 0 ? ` (${pendingAlerts.length})` : ''}
                </button>
              </div>

              {logsSubTab === 'logs' ? (
                <AuditLogView logs={logs} onClearLogs={() => setLogs([])} />
              ) : (
                <AlertsPermissionsView
                  alerts={alerts}
                  permissions={permissions}
                  onHandleAlert={handleAlertAction}
                  onTogglePermission={handleTogglePermission}
                  onNavigate={navigateTo}
                />
              )}
            </div>
          )}

          {activeTab === 'devices' && (
            <DevicesComplianceView
              config={config}
              authScopes={authScopes}
              devices={realDeviceUnits}
              sevenDayReport={sevenDayReport}
              onChangeConfig={handleChangeConfig}
              onOpenAuthModal={() => setAuthModalOpen(true)}
              onEmergencyStopAll={handleEmergencyStop}
              onNavigate={navigateTo}
            />
          )}
        </main>
      </div>

      {/* Personal Self-Use Info Modal */}
      <AuthDossierModal
        open={authModalOpen}
        authScopes={authScopes}
        onClose={() => setAuthModalOpen(false)}
        onGoToInteractAuth={() => navigateTo('interact')}
      />
    </div>
  );
}
