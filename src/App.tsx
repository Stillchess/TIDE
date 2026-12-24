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
  RealTelemetryState,
  createEmptyTelemetry,
  getLast7DaysReport,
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
import { AuthDossierModal } from './components/AuthDossierModal';
import { SemanticStatus } from './components/TidePrimitives';

const STORAGE_CONFIG_KEY = 'tide_xhs_config_v3';
const STORAGE_AUTH_KEY = 'tide_xhs_auth_v3';
const STORAGE_PERMS_KEY = 'tide_xhs_perms_v3';
const STORAGE_TELEMETRY_KEY = 'tide_real_telemetry_v1';
const STORAGE_LOGS_KEY = 'tide_real_logs_v1';
const STORAGE_ALERTS_KEY = 'tide_real_alerts_v1';

const TAB_TITLES: Record<TideNavTab, string> = {
  overview: '今日概览',
  simulator: '真机测试 · 真实小红书',
  niche: '赛道与词库',
  pace: '节奏与上限',
  interact: '互动授权',
  live: '运行与悬浮窗',
  logs: '审计日志',
  alerts: '告警与权限',
  devices: '设备与合规',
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
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [config, setConfig] = useState<TideConfig>(() => ({
    ...DEFAULT_TIDE_CONFIG,
    ...loadStored<Partial<TideConfig>>(STORAGE_CONFIG_KEY, {}),
  }));
  const [authScopes, setAuthScopes] = useState<AuthScopes>(() => ({
    ...DEFAULT_AUTH_SCOPES,
    ...loadStored<Partial<AuthScopes>>(STORAGE_AUTH_KEY, {}),
  }));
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
  const sevenDayReport = useMemo(() => getLast7DaysReport(telemetry), [telemetry]);

  const taskStatus: TaskStatus = runnerActive ? 'running' : 'idle';
  const connectedDeviceLabel = selectedAdbDevice
    ? `${selectedAdbDevice.model} (${selectedAdbDevice.serial})`
    : null;

  // Map real connected ADB devices into DeviceUnit[] for DevicesComplianceView
  const realDeviceUnits: DeviceUnit[] = useMemo(() => {
    const capMin = Math.max(30, Math.round(config.dailyMaxHours * 60));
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
    (event: {
      kind: 'video' | 'image_note' | 'swipe' | 'photo_flip' | 'recovery';
      dwellSec?: number;
      photosFlipped?: number;
      noteTitle?: string;
      matchedKeyword?: string | null;
    }) => {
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
      pushLog('任务', 'system', '已收回互动动作授权，所有高风险互动开关已重新锁定');
    } else {
      pushLog('任务', 'system', `已通过补充授权备案 (${authScopes.authCode}) 解锁互动动作配置`);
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

  const pendingAlerts = alerts.filter((a) => a.severity !== 'resolved' && !a.dismissed);
  const ungrantedPermCount = permissions.filter((p) => !p.granted).length;

  return (
    <div className="min-h-screen flex bg-[#F4F5F2] text-[#17232E]">
      {/* Left Deep-Ink Sidebar + Mobile Drawer & Bottom Bar */}
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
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
                {TAB_TITLES[activeTab]}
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
                onClick={() => setActiveTab('simulator')}
                className="h-9 px-4 rounded-[11px] bg-[#17232E] text-white text-xs sm:text-[13px] font-semibold tracking-[0.04em] hover:bg-[#243442] transition-colors whitespace-nowrap shrink-0"
              >
                {connectedDeviceLabel ? '进入真机实控' : '连接真实手机'}
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 w-full max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Keep RealDeviceAdbPanel mounted persistently so switching tabs NEVER drops live ADB connection or running automation loop */}
          <div className={activeTab === 'simulator' ? '' : 'hidden'}>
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
              topAlert={pendingAlerts[0] ?? null}
              onStopSession={handleEmergencyStop}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'niche' && (
            <NicheKeywordsView
              config={config}
              realNotes={telemetry.recentNotes}
              detectedCards={detectedCards}
              onChangeConfig={handleChangeConfig}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'pace' && (
            <PaceCapsView
              config={config}
              validation={validation}
              onChangeConfig={handleChangeConfig}
            />
          )}

          {activeTab === 'interact' && (
            <InteractionAuthView
              config={config}
              authScopes={authScopes}
              onChangeInteractions={handleChangeInteractions}
              onToggleInteractAuthorization={handleToggleInteractAuth}
            />
          )}

          {activeTab === 'live' && (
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
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'logs' && (
            <AuditLogView logs={logs} onClearLogs={() => setLogs([])} />
          )}

          {activeTab === 'alerts' && (
            <AlertsPermissionsView
              alerts={alerts}
              permissions={permissions}
              onHandleAlert={handleAlertAction}
              onTogglePermission={handleTogglePermission}
              onNavigate={setActiveTab}
            />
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
              onNavigate={setActiveTab}
            />
          )}
        </main>
      </div>

      {/* Authorization Dossier Modal */}
      <AuthDossierModal
        open={authModalOpen}
        authScopes={authScopes}
        onClose={() => setAuthModalOpen(false)}
        onGoToInteractAuth={() => setActiveTab('interact')}
      />
    </div>
  );
}
