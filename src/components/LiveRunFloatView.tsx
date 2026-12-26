import { useState } from 'react';
import { ShieldAlert, Smartphone, ChevronRight } from 'lucide-react';
import {
  AuditLogEntry,
  ExceptionPolicy,
  TaskStatus,
  TideConfig,
  TideNavTab,
} from '../engine/types';
import {
  computeQuotaStats,
  formatClockTimer,
  formatHoursMins,
} from '../engine/automationEngine';
import { TideSwitch } from './TidePrimitives';

interface LiveRunFloatViewProps {
  config: TideConfig;
  taskStatus: TaskStatus;
  connectedDeviceLabel: string | null;
  screenBlobUrl: string | null;
  phaseLabel: string;
  activeNoteTitle: string;
  sessionElapsedSec: number;
  watchedMin: number;
  videosWatched: number;
  imageNotesRead: number;
  currentDwellSec: number;
  recentLogs: AuditLogEntry[];
  exceptionPolicies: ExceptionPolicy[];
  recoveriesToday: number;
  onEmergencyStop: () => void;
  onChangeConfig: (patch: Partial<TideConfig>) => void;
  onNavigate: (tab: TideNavTab) => void;
}

export function LiveRunFloatView({
  config,
  taskStatus,
  connectedDeviceLabel,
  screenBlobUrl,
  phaseLabel,
  activeNoteTitle,
  sessionElapsedSec,
  watchedMin,
  videosWatched,
  imageNotesRead,
  currentDwellSec,
  recentLogs,
  exceptionPolicies,
  recoveriesToday,
  onEmergencyStop,
  onChangeConfig,
  onNavigate,
}: LiveRunFloatViewProps) {
  const [floatExpanded, setFloatExpanded] = useState(true);

  const { usedPercent, isUnlimited } = computeQuotaStats(watchedMin, config.dailyMaxHours);
  const circumference = 540.4;
  const ringRatio = isUnlimited ? (watchedMin > 0 ? 1 : 0) : usedPercent / 100;
  const strokeOffset = Math.round(circumference * (1 - ringRatio) * 10) / 10;
  const watchedLabel = formatHoursMins(watchedMin).label;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            真实运行态、真机实屏与异常处理
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            实时同步已连接真机的运行计时、真实投屏画面与弹窗/广告/验证码保护策略（无任何模拟假画面）
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('simulator')}
          className="h-9 px-3.5 rounded-[10px] bg-[#17232E] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[#243442] transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Smartphone className="h-3.5 w-3.5 text-[#5ED9BF]" aria-hidden="true" />
          <span>前往真机实控台</span>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Top Interactive Duo: Dark Immersive Real Run Monitor + Real Live Phone Mirror */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left: Deep Oceanic Dark Immersive Real Monitor */}
        <section
          aria-label="暗色沉浸真实运行监控"
          className="xl:col-span-6 tide-dark-surface text-white rounded-[24px] p-6 flex flex-col justify-between shadow-lg"
        >
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#2EC4A8]/15 text-[#5ED9BF] text-[11px] font-semibold">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    taskStatus === 'running'
                      ? 'bg-[#5ED9BF]'
                      : connectedDeviceLabel
                        ? 'bg-amber-400'
                        : 'bg-white/35'
                  }`}
                />
                {taskStatus === 'running'
                  ? '真机运行中'
                  : connectedDeviceLabel
                    ? '真机已连接 · 待机'
                    : '未连接真机'}
              </span>
              <span className="font-mono text-[11px] tracking-[0.04em] text-white/55 truncate max-w-[200px]">
                {connectedDeviceLabel || '等待连接 ADB 设备'}
              </span>
            </div>

            <div className="mt-5">
              <div className="text-[11px] tracking-[0.12em] text-white/50">本次真实运行计时</div>
              <div
                data-testid="dark-run-timer"
                className="mt-1 font-serif text-[48px] sm:text-[54px] font-bold leading-none tracking-[0.04em] tabular-nums"
              >
                {formatClockTimer(sessionElapsedSec)}
              </div>
            </div>

            {/* Quota Ring SVG */}
            <div className="relative w-[178px] h-[178px] mx-auto my-4">
              <svg width="178" height="178" viewBox="0 0 200 200" aria-hidden="true">
                <circle
                  cx="100"
                  cy="100"
                  r="86"
                  fill="none"
                  stroke="rgba(255,255,255,0.1)"
                  strokeWidth="9"
                />
                <circle
                  cx="100"
                  cy="100"
                  r="86"
                  fill="none"
                  stroke={isUnlimited ? '#2EC4A8' : '#D7263D'}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeOffset}
                  transform="rotate(-90 100 100)"
                  className="transition-all duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <strong className="font-serif text-[30px] font-bold tabular-nums">
                  {isUnlimited ? watchedLabel : `${usedPercent}%`}
                </strong>
                <span className="text-[11px] text-white/55">
                  {isUnlimited ? '今日累计 · 不限时长' : '今日额度已用'}
                </span>
              </div>
            </div>

            {/* Active Action Chip */}
            <div className="flex items-center justify-between gap-3 rounded-[14px] bg-white/[0.07] border border-white/10 px-3.5 py-2.5 text-xs">
              <span className="truncate text-white/85">
                {activeNoteTitle
                  ? `当前笔记：「${activeNoteTitle}」`
                  : phaseLabel || '等待连接真机并启动任务'}
              </span>
              <strong className="font-mono tabular-nums text-[#5ED9BF] shrink-0">
                {currentDwellSec > 0 ? `剩余 ${currentDwellSec.toFixed(1)}s` : `视频 ${videosWatched} · 图文 ${imageNotesRead}`}
              </strong>
            </div>

            {/* Recent Real Live Feed lines */}
            <div className="mt-3.5 space-y-2 min-h-[84px]">
              {recentLogs.length === 0 ? (
                <div className="text-xs text-white/45 py-4 text-center">
                  暂无真实真机执行记录
                </div>
              ) : (
                recentLogs.slice(0, 4).map((log) => (
                  <div key={log.id} className="flex items-start gap-2.5 text-xs text-white/75">
                    <span className="font-mono text-[11px] tabular-nums text-white/40 shrink-0">
                      {log.timestamp}
                    </span>
                    <span className="truncate">
                      {log.tag === '恢复' || log.tag === '异常' ? (
                        <em className="not-italic text-[#F08A97] mr-1.5">{log.tag}</em>
                      ) : null}
                      {log.message}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Bottom Controls */}
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="flex-1 h-12 rounded-[14px] bg-white text-[#17232E] text-sm font-semibold hover:bg-[#F4F5F2] transition-colors"
            >
              {connectedDeviceLabel ? '切换至真机操控' : '去连接真机'}
            </button>
            <button
              type="button"
              onClick={onEmergencyStop}
              className="flex-1 h-12 rounded-[14px] bg-transparent border-[1.5px] border-[#D7263D] text-[#FF8C9B] hover:bg-[#D7263D] hover:text-white text-sm font-semibold transition-colors"
            >
              真机熔断停止
            </button>
          </div>
        </section>

        {/* Right: Real Phone Live Mirror Screen + Collapsible HUD Overlay */}
        <section
          aria-label="真机实时画面与悬浮监控"
          className="xl:col-span-6 bg-[#0E151C] text-white rounded-[24px] p-5 relative overflow-hidden min-h-[540px] flex flex-col justify-between shadow-lg border border-[#22303D]"
        >
          <div className="flex items-center justify-between text-xs pb-3 border-b border-white/10">
            <span className="font-semibold text-white/90">
              {connectedDeviceLabel ? `真实手机画面 · ${connectedDeviceLabel}` : '真实手机画面（未连接）'}
            </span>
            <span className="font-mono text-[11px] text-[#5ED9BF]">
              {screenBlobUrl ? '实时 ADB 截屏' : '等待投屏'}
            </span>
          </div>

          {screenBlobUrl ? (
            <div className="relative flex-1 my-3 rounded-[16px] bg-black overflow-hidden flex items-center justify-center">
              <img
                src={screenBlobUrl}
                alt="真实安卓手机小红书实时屏幕"
                className="max-h-[420px] w-full object-contain"
              />
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-6 py-10 space-y-3">
              <div className="h-14 w-14 rounded-[18px] bg-white/10 border border-white/15 flex items-center justify-center">
                <Smartphone className="h-7 w-7 text-[#5ED9BF]" aria-hidden="true" />
              </div>
              <h2 className="font-serif text-lg font-bold">尚未接入真实手机画面</h2>
              <p className="text-xs text-white/60 max-w-sm leading-relaxed">
                已移除全部模拟卡片和假图片。请在「真机测试」连接你的安卓手机（v1.3 ADB 桥接），连接后此处将实时同步真机小红书画面。
              </p>
              <button
                type="button"
                onClick={() => onNavigate('simulator')}
                className="h-10 px-4 rounded-[12px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
              >
                前往连接真机
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Expandable Real HUD Floating Panel */}
          {floatExpanded ? (
            <div
              data-testid="floating-control-panel"
              className="mt-2 rounded-[16px] bg-[#14202B]/95 border border-white/15 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#5ED9BF] font-semibold">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#5ED9BF]" aria-hidden="true" />
                  {taskStatus === 'running' ? '真机执行中' : '待机'} ·{' '}
                  <span className="font-mono tabular-nums">
                    {formatClockTimer(sessionElapsedSec).slice(0, 5)}
                  </span>
                </span>
                <span className="text-[11px] text-white/55 font-mono tabular-nums">
                  {isUnlimited
                    ? `今日 ${watchedLabel} · 不限时长`
                    : `今日 ${watchedLabel} / ${config.dailyMaxHours}h`}
                </span>
              </div>

              <div className="flex items-center gap-2 text-xs text-white/80">
                <span className="text-white/55 shrink-0">状态</span>
                <strong className="text-[#5ED9BF] font-semibold truncate">
                  {phaseLabel || '等待连接真机'}
                </strong>
              </div>

              <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    isUnlimited ? 'bg-[#2EC4A8]' : 'bg-[#D7263D]'
                  }`}
                  style={{ width: `${isUnlimited ? (watchedMin > 0 ? 100 : 0) : usedPercent}%` }}
                />
              </div>

              <div className="flex gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onNavigate('simulator')}
                  className="flex-1 h-9 rounded-[10px] bg-white text-[#17232E] text-xs font-semibold hover:bg-[#F4F5F2] transition-colors"
                >
                  真机实控
                </button>
                <button
                  type="button"
                  onClick={() => setFloatExpanded(false)}
                  className="flex-1 h-9 rounded-[10px] bg-white/12 text-white text-xs font-semibold hover:bg-white/20 transition-colors"
                >
                  收起浮条
                </button>
                <button
                  type="button"
                  onClick={onEmergencyStop}
                  className="flex-1 h-9 rounded-[10px] bg-transparent border border-[#FF8C9B]/60 text-[#FF8C9B] text-xs font-semibold hover:bg-[#D7263D] hover:text-white transition-colors"
                >
                  熔断
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-2 rounded-[14px] bg-[#14202B]/75 border border-white/10 px-3.5 py-2 text-[11px] text-white/65 flex items-center justify-between">
              <span>真实运行浮条已收起</span>
              <button
                type="button"
                onClick={() => setFloatExpanded(true)}
                className="text-[#5ED9BF] font-semibold hover:underline"
              >
                展开浮条
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Bottom: Real Exception Handling Matrix */}
      <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[#1E7A6B]" aria-hidden="true" />
            <h2 className="text-[14px] font-bold text-[#17232E]">
              真机异常处理策略（弹窗 / 直播 / 验证码 / 断网）
            </h2>
          </div>
          <span className="text-xs text-[#8B99A2] font-mono tabular-nums">
            今日真实自动跳过/关闭 {recoveriesToday} 次
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 divide-y md:divide-y-0 border-t border-[#EEF1EE]">
          {exceptionPolicies.map((pol) => (
            <div
              key={pol.id}
              className="py-3 border-b border-[#EEF1EE] flex items-center gap-3"
            >
              <div className="h-9 w-9 rounded-[11px] bg-[#F1F4F1] text-[#17232E] text-sm font-mono flex items-center justify-center shrink-0">
                {pol.icon}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-[#17232E]">{pol.title}</div>
                <div className="text-[11px] text-[#8B99A2] mt-0.5">{pol.detail}</div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-[8px] text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                  pol.mode === 'auto'
                    ? 'bg-[#E2F1ED] text-[#1E7A6B]'
                    : 'bg-[#FAF0DE] text-[#B4690E]'
                }`}
              >
                {pol.badge}
              </span>
            </div>
          ))}
        </div>

        <div className="pt-2 grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#17232E]">误触「不感兴趣 / 举报」时立即撤销</span>
            <TideSwitch
              checked={config.undoMisclick}
              label="误触不感兴趣或举报时立即撤销"
              onChange={(v) => onChangeConfig({ undoMisclick: v })}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-[#17232E]">异常时自动截图留证（已脱敏）</span>
            <TideSwitch
              checked={config.screenshotEvidence}
              label="异常时自动截图留证"
              onChange={(v) => onChangeConfig({ screenshotEvidence: v })}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
