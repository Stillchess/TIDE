import { useState } from 'react';
import { ChevronRight, AlertTriangle, Smartphone, OctagonAlert } from 'lucide-react';
import {
  AlertItem,
  AuditLogEntry,
  AuthScopes,
  TaskStatus,
  TideConfig,
  TideNavTab,
} from '../engine/types';
import {
  computeQuotaStats,
  detectPacePreset,
  formatHoursMins,
} from '../engine/automationEngine';
import {
  KeywordHitStat,
  PrecisionSummary,
  RealScannedNote,
} from '../engine/realTelemetry';
import { SemanticStatus } from './TidePrimitives';
import { WatchedNotesPanel } from './WatchedNotesPanel';

interface OverviewViewProps {
  config: TideConfig;
  authScopes: AuthScopes;
  taskStatus: TaskStatus;
  connectedDeviceLabel: string | null;
  watchedMin: number;
  swipesToday: number;
  videosWatched: number;
  imageNotesRead: number;
  avgDwellSec: number;
  recoveriesToday: number;
  hourlyMinutes: number[];
  currentActivityText: string;
  recentLogs: AuditLogEntry[];
  recentNotes: RealScannedNote[];
  precisionSummary: PrecisionSummary;
  keywordStats: KeywordHitStat[];
  topAlert: AlertItem | null;
  onStopSession: () => void;
  onClearNotes: () => void;
  onNavigate: (tab: TideNavTab) => void;
}

const PACE_NAME: Record<string, string> = {
  gentle: '温和档',
  standard: '标准档',
  active: '活跃档',
  custom: '自定义',
};

const TAG_BADGE_STYLE: Record<string, string> = {
  滑动: 'bg-[#E8ECE8] text-[#4B5B67]',
  图文: 'bg-[#E8ECE8] text-[#4B5B67]',
  停留: 'bg-[#E8ECE8] text-[#4B5B67]',
  启动: 'bg-[#E8ECE8] text-[#4B5B67]',
  任务: 'bg-[#E8ECE8] text-[#4B5B67]',
  恢复: 'bg-[#E2F1ED] text-[#1E7A6B]',
  异常: 'bg-[#FBEAEC] text-[#D7263D]',
  互动: 'bg-[#FAF0DE] text-[#B4690E]',
};

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function getRealGreetingAndDate(): { greeting: string; dateStr: string } {
  const now = new Date();
  const h = now.getHours();
  const greeting = h < 12 ? '上午好' : h < 18 ? '下午好' : '晚上好';
  const dateStr = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`;
  return { greeting, dateStr };
}

export function OverviewView({
  config,
  authScopes,
  taskStatus,
  connectedDeviceLabel,
  watchedMin,
  swipesToday,
  videosWatched,
  imageNotesRead,
  avgDwellSec,
  recoveriesToday,
  hourlyMinutes,
  currentActivityText,
  recentLogs,
  recentNotes,
  precisionSummary,
  keywordStats,
  topAlert,
  onStopSession,
  onClearNotes,
  onNavigate,
}: OverviewViewProps) {
  const [subView, setSubView] = useState<'summary' | 'notes'>('summary');
  const { greeting, dateStr } = getRealGreetingAndDate();
  const { hours, mins } = formatHoursMins(watchedMin);
  const { usedPercent, remainingMin, isUnlimited } = computeQuotaStats(
    watchedMin,
    config.dailyMaxHours
  );
  const remainingLabel = isUnlimited ? '不限' : formatHoursMins(remainingMin).label;
  const paceId = detectPacePreset(config);

  const maxHourly = Math.max(0, ...hourlyMinutes);
  const peakHourIdx =
    maxHourly > 0 ? hourlyMinutes.findIndex((v) => v === maxHourly) : -1;

  const statusTone =
    taskStatus === 'running'
      ? 'teal'
      : connectedDeviceLabel
        ? 'teal'
        : 'muted';
  const statusLabel =
    taskStatus === 'running'
      ? '真机运行中'
      : connectedDeviceLabel
        ? '真机已连接 · 待机'
        : '未连接真机';

  return (
    <div className="space-y-5">
      {/* Real Date & Sub-View Switch Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl sm:text-[26px] font-bold tracking-[0.03em] text-[#17232E]">
            {greeting} · 浏览复盘与笔记清单
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            {dateStr} · {connectedDeviceLabel ? `已连真机 ${connectedDeviceLabel}` : '尚未连接真机'} · 命中率 {precisionSummary.keywordHitRatePct}%
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div
            role="tablist"
            aria-label="复盘子视图"
            className="inline-flex items-center p-1 rounded-[12px] bg-[#E8ECE8]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'summary'}
              onClick={() => setSubView('summary')}
              className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subView === 'summary'
                  ? 'bg-white text-[#17232E] shadow-xs'
                  : 'text-[#4B5B67] hover:text-[#17232E]'
              }`}
            >
              今日总览
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subView === 'notes'}
              onClick={() => setSubView('notes')}
              className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                subView === 'notes'
                  ? 'bg-white text-[#17232E] shadow-xs'
                  : 'text-[#4B5B67] hover:text-[#17232E]'
              }`}
            >
              已看笔记清单 ({recentNotes.length})
            </button>
          </div>
        </div>
      </div>

      {subView === 'notes' ? (
        <WatchedNotesPanel
          notes={recentNotes}
          precision={precisionSummary}
          keywordStats={keywordStats}
          onClearNotes={onClearNotes}
          onNavigate={onNavigate}
        />
      ) : (
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-4">
          {/* Hero Real Task Card */}
          <section
            aria-label="今日真实任务概览"
            className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6"
          >
            <div className="flex items-center justify-between gap-3">
              <SemanticStatus tone={statusTone} showLiveDot={taskStatus === 'running'}>
                {statusLabel}
              </SemanticStatus>
              <span className="text-xs text-[#8B99A2] truncate">
                {connectedDeviceLabel || config.accountHandle} · {config.niche}
              </span>
            </div>

            <div className="mt-3 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
              <div>
                <div
                  data-testid="hero-watch-duration"
                  className="font-serif text-[44px] sm:text-[50px] font-bold leading-none tracking-[0.02em] tabular-nums text-[#17232E]"
                >
                  {hours}
                  <span className="text-[22px] font-normal text-[#8B99A2] mx-0.5">h</span>
                  {String(mins).padStart(2, '0')}
                  <span className="text-[22px] font-normal text-[#8B99A2] ml-0.5">m</span>
                </div>
                <p className="mt-1.5 text-xs text-[#8B99A2]">
                  今日真实观看 · {isUnlimited ? '不限时长' : `上限 ${config.dailyMaxHours} 小时`} · {currentActivityText}
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-[#4B5B67]">
                {isUnlimited ? '不限时长' : `已用 ${usedPercent}%`}
              </span>
            </div>

            {/* Quota Progress Bar */}
            <div className="mt-4 h-1.5 w-full rounded-full bg-[#E9EDE9] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  isUnlimited ? 'bg-[#1E7A6B]' : 'bg-[#D7263D]'
                }`}
                style={{ width: `${isUnlimited ? (watchedMin > 0 ? 100 : 0) : usedPercent}%` }}
              />
            </div>

            {/* Primary Real-Device Controls */}
            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => onNavigate('simulator')}
                className="flex-1 min-w-[160px] h-10 inline-flex items-center justify-center gap-1.5 rounded-[12px] bg-[#D7263D] text-[13px] font-semibold text-white hover:bg-[#BE1F34] transition-colors whitespace-nowrap"
              >
                <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {connectedDeviceLabel ? '前往真机实控台操作' : '去连接真实安卓手机'}
                </span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>

              {taskStatus === 'running' && (
                <button
                  type="button"
                  onClick={onStopSession}
                  className="h-10 px-4 inline-flex items-center justify-center gap-1.5 rounded-[12px] bg-[#17232E] text-[13px] font-semibold text-white hover:bg-[#243442] transition-colors whitespace-nowrap shrink-0"
                >
                  <OctagonAlert className="h-3.5 w-3.5 text-[#FF8C9B]" aria-hidden="true" />
                  <span>真机熔断停止</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onNavigate('live')}
                className="h-10 px-3.5 inline-flex items-center justify-center gap-1 rounded-[12px] bg-[#F4F5F2] text-[13px] font-semibold text-[#17232E] hover:bg-[#E8ECE8] transition-colors whitespace-nowrap shrink-0"
              >
                <span>沉浸运行态</span>
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </section>

          {/* 4-KPI Real Grid */}
          <section aria-label="今日真实运行指标" className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
              <div
                data-testid="stat-swipes"
                className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]"
              >
                {swipesToday}
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2] truncate">
                真实滑动 · 视频{videosWatched}/图文{imageNotesRead}
              </div>
            </div>

            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
              <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]">
                {avgDwellSec.toFixed(1)}
                <span className="text-sm font-normal text-[#8B99A2] ml-0.5">s</span>
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2]">实测平均停留</div>
            </div>

            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
              <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]">
                {recoveriesToday + precisionSummary.adsSkipped + precisionSummary.excludedSkipped}
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2]">广告拦截 / 防偏航</div>
            </div>

            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
              <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#1E7A6B]">
                {precisionSummary.viewedTotal > 0 ? `${precisionSummary.keywordHitRatePct}%` : remainingLabel}
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2]">
                {precisionSummary.viewedTotal > 0
                  ? `词库命中 · ${precisionSummary.keywordHitCount}/${precisionSummary.viewedTotal}`
                  : isUnlimited
                    ? '单日时长限制'
                    : '今日剩余额度'}
              </div>
            </div>
          </section>

          {/* 3 Quick-Entry Navigation Cards */}
          <section aria-label="快捷配置入口" className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={() => onNavigate('niche')}
              className="bg-white border border-[#E3E7E3] hover:border-[#17232E]/35 rounded-[14px] px-3 py-3 text-center transition-colors"
            >
              <div className="text-xs sm:text-[13px] font-semibold text-[#17232E]">
                赛道与关键词
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2] truncate">
                {config.niche} · {config.keywords.length} 个词
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pace')}
              className="bg-white border border-[#E3E7E3] hover:border-[#17232E]/35 rounded-[14px] px-3 py-3 text-center transition-colors"
            >
              <div className="text-xs sm:text-[13px] font-semibold text-[#17232E]">
                节奏与上限
              </div>
              <div className="mt-1 text-[11px] text-[#8B99A2] tabular-nums truncate">
                {PACE_NAME[paceId]} · {config.swipeDurationMs}ms
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('interact')}
              className="bg-white border border-[#E3E7E3] hover:border-[#17232E]/35 rounded-[14px] px-3 py-3 text-center transition-colors"
            >
              <div className="text-xs sm:text-[13px] font-semibold text-[#17232E]">
                互动动作
              </div>
              <div
                className={`mt-1 text-[11px] truncate ${
                  authScopes.interact ? 'text-[#1E7A6B] font-medium' : 'text-[#8B99A2]'
                }`}
              >
                {authScopes.interact ? '已解锁 · 可配置' : '安全锁定 · 仅观看'}
              </div>
            </button>
          </section>

          {/* Real 24h Rhythm Bar Chart */}
          <section
            aria-label="今日真实观看节奏分布"
            className="bg-white border border-[#E3E7E3] rounded-[18px] p-5"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[13px] font-bold text-[#17232E] tracking-[0.02em]">
                今日真实节奏
              </h2>
              <span className="text-xs text-[#8B99A2]">
                {maxHourly > 0
                  ? `每小时真实观看分钟 · 峰值 ${String(peakHourIdx).padStart(2, '0')}:00 (${maxHourly}m)`
                  : '今日暂无真机运行记录（全部为 0）'}
              </span>
            </div>
            <div className="mt-4 flex items-end gap-1.5 h-16">
              {hourlyMinutes.map((val, idx) => {
                const isPeak = maxHourly > 0 && idx === peakHourIdx;
                const heightPct = maxHourly > 0 ? Math.max(6, Math.round((val / maxHourly) * 100)) : 4;
                return (
                  <div
                    key={idx}
                    title={`${String(idx).padStart(2, '0')}:00 · ${val} 分钟`}
                    className="flex-1 h-full flex items-end"
                  >
                    <div
                      className={`w-full rounded-t-[2px] transition-all ${
                        isPeak ? 'bg-[#D7263D]' : val > 0 ? 'bg-[#1E7A6B]/65' : 'bg-[#EAEEEA]'
                      }`}
                      style={{ height: `${heightPct}%`, minHeight: '3px' }}
                    />
                  </div>
                );
              })}
            </div>
            <div className="mt-2 flex items-center justify-between font-mono text-[10px] tabular-nums text-[#8B99A2]">
              <span>00:00</span>
              <span>08:00</span>
              <span>
                {peakHourIdx >= 0
                  ? `${String(peakHourIdx).padStart(2, '0')}:00 (今日峰值)`
                  : '12:00'}
              </span>
              <span>20:00</span>
              <span>23:00</span>
            </div>
          </section>
        </div>

        {/* Right Column: Active Real Alert + Live Real Running Log Stream */}
        <div className="xl:col-span-5 space-y-4">
          {topAlert && !topAlert.dismissed && (
            <section
              aria-label="待处理真实告警"
              className="bg-[#FFFBF4] border border-[#F0DDBE] rounded-[18px] p-4 sm:p-5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-[#B4690E] shrink-0" aria-hidden="true" />
                  <h2 className="text-[13px] font-bold text-[#17232E]">{topAlert.title}</h2>
                </div>
                <SemanticStatus tone="crimson">待处理</SemanticStatus>
              </div>
              <p className="text-xs leading-relaxed text-[#4B5B67]">{topAlert.description}</p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('alerts')}
                  className="text-xs font-semibold text-[#D7263D] hover:underline"
                >
                  前往告警中心处理 ›
                </button>
              </div>
            </section>
          )}

          {/* Live Real Running Log Feed Panel */}
          <section
            aria-label="实时真实运行日志"
            className="bg-white border border-[#E3E7E3] rounded-[18px] overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#EEF1EE] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[13px] font-bold text-[#17232E]">真实执行日志</h2>
                <p className="text-[11px] text-[#8B99A2] mt-0.5">
                  仅记录连接真机后实际发出的 ADB 滑动、看视频、翻图与搜索动作
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('logs')}
                className="text-xs font-semibold text-[#D7263D] hover:underline whitespace-nowrap shrink-0"
              >
                全部日志 ›
              </button>
            </div>

            <div className="px-5 py-2 divide-y divide-[#EEF1EE] max-h-[380px] overflow-y-auto tide-scroll">
              {recentLogs.length === 0 ? (
                <div className="py-12 text-center space-y-2">
                  <p className="text-xs text-[#8B99A2]">
                    暂无真实执行日志。请先在「真机测试」连接你的安卓手机并开始任务。
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('simulator')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#D7263D] hover:underline"
                  >
                    前往真机测试 ›
                  </button>
                </div>
              ) : (
                recentLogs.slice(0, 8).map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start gap-3">
                    <span className="font-mono text-[11px] tabular-nums text-[#8B99A2] shrink-0 pt-0.5">
                      {log.timestamp}
                    </span>
                    <div className="min-w-0 flex-1">
                      <span
                        className={`inline-block text-[10px] font-semibold px-1.5 py-0.5 rounded-[5px] mr-2 ${
                          TAG_BADGE_STYLE[log.tag] ?? 'bg-[#E8ECE8] text-[#4B5B67]'
                        }`}
                      >
                        {log.tag}
                      </span>
                      <span className="text-xs text-[#17232E] leading-relaxed break-words">
                        {log.message}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="px-5 py-3 bg-[#F8F9F7] border-t border-[#EEF1EE] flex items-center justify-between text-[11px] text-[#8B99A2]">
              <span>零模拟伪造 · 真实本机数据</span>
              <button
                type="button"
                onClick={() => setSubView('notes')}
                className="font-semibold text-[#1E7A6B] hover:underline"
              >
                查看笔记清单 ({recentNotes.length}) ›
              </button>
            </div>
          </section>
        </div>
      </div>
      )}
    </div>
  );
}
