import { useState } from 'react';
import { Copy, Check, Download, Smartphone, FileText, ChevronRight } from 'lucide-react';
import {
  AuthScopes,
  DeviceUnit,
  TideConfig,
  TideNavTab,
} from '../engine/types';
import { RealSevenDaySummary } from '../engine/realTelemetry';
import { formatHoursMins } from '../engine/automationEngine';
import {
  ExportRuntime,
  generateAutoXScript,
  generatePythonScript,
} from '../engine/scriptGenerator';
import { SemanticStatus, TideSwitch } from './TidePrimitives';

interface DevicesComplianceViewProps {
  config: TideConfig;
  authScopes: AuthScopes;
  devices: DeviceUnit[];
  sevenDayReport: RealSevenDaySummary;
  onChangeConfig: (patch: Partial<TideConfig>) => void;
  onOpenAuthModal: () => void;
  onEmergencyStopAll: () => void;
  onNavigate: (tab: TideNavTab) => void;
}

export function DevicesComplianceView({
  config,
  authScopes,
  devices,
  sevenDayReport,
  onChangeConfig,
  onOpenAuthModal,
  onEmergencyStopAll,
  onNavigate,
}: DevicesComplianceViewProps) {
  const [subTab, setSubTab] = useState<'pool' | 'report' | 'script'>('pool');
  const [runtime, setRuntime] = useState<ExportRuntime>('autoxjs');
  const [copied, setCopied] = useState(false);

  const onlineCount = devices.filter((d) => d.status !== 'offline').length;
  const activeCount = devices.filter((d) => d.status === 'running').length;
  const totalMin = devices.reduce((acc, d) => acc + d.watchedMin, 0);

  const code =
    runtime === 'autoxjs'
      ? generateAutoXScript(config, authScopes)
      : generatePythonScript(config, authScopes);
  const filename =
    runtime === 'autoxjs' ? 'tide_xhs_autox.js' : 'tide_xhs_u2.py';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore clipboard fallback
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const maxDayHours = Math.max(0.1, ...sevenDayReport.points.map((p) => p.hours));
  const rangeStart = sevenDayReport.points[0]?.dateKey.slice(5).replace('-', '/') ?? '';
  const rangeEnd =
    sevenDayReport.points[sevenDayReport.points.length - 1]?.dateKey
      .slice(5)
      .replace('-', '/') ?? '';

  return (
    <div className="space-y-5">
      {/* Header + Sub-tab Switcher */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            真实设备池、自用设置与近 7 日复盘
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            {devices.length > 0
              ? `已检测 ${devices.length} 台真实 USB/ADB 设备 · ${activeCount} 个任务运行中`
              : '当前未接入真实 ADB 设备（已清除全部模拟设备）'}{' '}
            · 个人自用模式（不限时长）
          </p>
        </div>

        <div
          role="group"
          aria-label="视图切换"
          className="inline-flex bg-[#E8ECE8] rounded-[12px] p-1 self-start md:self-auto"
        >
          {[
            { id: 'pool' as const, label: '设备与设置' },
            { id: 'report' as const, label: '近 7 日复盘' },
            { id: 'script' as const, label: '脚本代码导出' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-3.5 py-1.5 rounded-[9px] text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                subTab === t.id
                  ? 'bg-white text-[#17232E] shadow-xs'
                  : 'text-[#4B5B67] hover:text-[#17232E]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Sub-tab 1: Real Connected Device Pool + Compliance Settings */}
      {subTab === 'pool' && (
        <div className="space-y-5">
          {/* 4-KPI Real Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-4">
              <div className="text-xs text-[#8B99A2]">在线真机</div>
              <div className="mt-1 font-serif text-[30px] font-bold leading-tight tabular-nums text-[#17232E]">
                {onlineCount}
                <span className="text-base font-normal text-[#8B99A2]"> / {devices.length}</span>
              </div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-4">
              <div className="text-xs text-[#8B99A2]">真机今日总观看</div>
              <div className="mt-1 font-serif text-[30px] font-bold leading-tight tabular-nums text-[#17232E]">
                {formatHoursMins(totalMin).label}
              </div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-4">
              <div className="text-xs text-[#8B99A2]">运行中真机任务</div>
              <div className="mt-1 font-serif text-[30px] font-bold leading-tight tabular-nums text-[#17232E]">
                {activeCount}
              </div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-4">
              <div className="text-xs text-[#8B99A2]">单日时长限制</div>
              <div className="mt-1 font-serif text-[28px] font-bold leading-tight tabular-nums text-[#1E7A6B]">
                {config.dailyMaxHours <= 0 ? '不限时长' : `${config.dailyMaxHours} 小时`}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {/* Real Connected Device Grid */}
            <section aria-label="真实设备池列表" className="xl:col-span-7">
              {devices.length === 0 ? (
                <div className="bg-white border border-[#E3E7E3] rounded-[18px] p-8 text-center space-y-3">
                  <div className="mx-auto h-12 w-12 rounded-[14px] bg-[#F4F5F2] flex items-center justify-center">
                    <Smartphone className="h-6 w-6 text-[#4B5B67]" aria-hidden="true" />
                  </div>
                  <h2 className="text-sm font-bold text-[#17232E]">尚未检测到已连接的真实手机</h2>
                  <p className="text-xs text-[#8B99A2] max-w-md mx-auto leading-relaxed">
                    所有演示手机均已移除。请前往「真机测试」启动 v1.3 ADB 桥接并点击「检测并连接真机」，你的真实手机型号、分辨率与今日执行数据会自动出现在这里。
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('simulator')}
                    className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>前往真机测试连接手机</span>
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {devices.map((dev) => {
                    const isUnlimitedCap = dev.dailyCapMin <= 0;
                    const pct = isUnlimitedCap
                      ? dev.watchedMin > 0
                        ? 100
                        : 0
                      : Math.min(100, Math.round((dev.watchedMin / Math.max(1, dev.dailyCapMin)) * 100));
                    const tone =
                      dev.status === 'running'
                        ? 'teal'
                        : dev.status === 'idle'
                          ? 'teal'
                          : 'muted';
                    const statusLabel =
                      dev.status === 'running' ? '真机运行中' : dev.status === 'idle' ? '已连接待机' : '未连接/离线';

                    return (
                      <article
                        key={dev.id}
                        className="bg-white border border-[#E3E7E3] rounded-[16px] p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Smartphone className="h-4 w-4 text-[#17232E] shrink-0" aria-hidden="true" />
                              <strong className="text-[13.5px] font-bold text-[#17232E] truncate">
                                {dev.name}
                              </strong>
                            </div>
                            <SemanticStatus tone={tone} showLiveDot={dev.status === 'running'}>
                              {statusLabel}
                            </SemanticStatus>
                          </div>

                          <div className="mt-2 text-xs text-[#4B5B67] truncate">
                            序列号 {dev.slot} · {dev.nicheLabel} · {dev.activity}
                          </div>

                          <div className="mt-2.5 h-1.5 w-full rounded-full bg-[#E9EDE9] overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${pct}%`,
                                backgroundColor:
                                  dev.status === 'offline'
                                    ? '#C7CECB'
                                    : isUnlimitedCap
                                      ? '#1E7A6B'
                                      : '#D7263D',
                              }}
                            />
                          </div>

                          <div className="mt-2 flex items-center justify-between font-mono text-[11px] tabular-nums text-[#8B99A2]">
                            <span>
                              {isUnlimitedCap
                                ? `${formatHoursMins(dev.watchedMin).label} · 不限时长`
                                : `${formatHoursMins(dev.watchedMin).label} / ${Math.round(dev.dailyCapMin / 60)}h`}
                            </span>
                            <span>
                              {dev.swipes > 0 ? `实滑 ${dev.swipes} · 停留 ${dev.avgDwellSec}s` : dev.osInfo}
                            </span>
                          </div>
                        </div>

                        <div className="flex gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => onNavigate('simulator')}
                            className="h-8 px-3 rounded-[9px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442] transition-colors whitespace-nowrap"
                          >
                            前往实控
                          </button>
                          <button
                            type="button"
                            onClick={onOpenAuthModal}
                            className="h-8 px-3 rounded-[9px] border border-[#E3E7E3] text-xs font-medium text-[#4B5B67] hover:bg-[#F4F5F2] transition-colors whitespace-nowrap"
                          >
                            运行说明
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right: Compliance & Safety Controls */}
            <section
              aria-label="合规与安全设置"
              className="xl:col-span-5 bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-4"
            >
              <div>
                <div className="text-[11px] font-bold tracking-[0.1em] text-[#8B99A2] mb-2">
                  运行模式
                </div>
                <div className="divide-y divide-[#EEF1EE] text-[13px]">
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[#8B99A2]">使用性质</span>
                    <button
                      type="button"
                      onClick={onOpenAuthModal}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E7A6B] hover:underline"
                    >
                      <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>个人自用（非商用）›</span>
                    </button>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[#8B99A2]">功能范围</span>
                    <strong className="font-semibold text-[#17232E]">
                      观看 · 搜索（{authScopes.interact ? '含互动' : '不含互动'}）
                    </strong>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[#8B99A2]">浏览时长</span>
                    <strong className="font-semibold text-[#1E7A6B]">
                      {config.dailyMaxHours <= 0 ? '不限时长 · 长期可用' : `自定义上限 ${config.dailyMaxHours} 小时`}
                    </strong>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#EEF1EE]">
                <div className="text-[11px] font-bold tracking-[0.1em] text-[#8B99A2] mb-1">
                  安全护栏
                </div>
                <div className="divide-y divide-[#EEF1EE] text-[13px]">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#17232E]">超限自动停止</span>
                    <TideSwitch
                      checked={config.stopOnCapReached}
                      label="超限自动停止"
                      onChange={(v) => onChangeConfig({ stopOnCapReached: v })}
                    />
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#17232E]">远程熔断</span>
                    <TideSwitch
                      checked={config.remoteCircuitBreaker}
                      label="远程熔断"
                      onChange={(v) => onChangeConfig({ remoteCircuitBreaker: v })}
                    />
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#17232E]">仅本机存储日志与配置</span>
                    <TideSwitch
                      checked={config.localOnlyStorage}
                      label="仅本机存储日志与配置"
                      onChange={(v) => onChangeConfig({ localOnlyStorage: v })}
                    />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={onEmergencyStopAll}
                className="w-full h-11 rounded-[14px] border-[1.5px] border-[#D7263D] text-[#D7263D] hover:bg-[#D7263D] hover:text-white text-sm font-semibold transition-colors"
              >
                紧急停止所有真机任务
              </button>
            </section>
          </div>
        </div>
      )}

      {/* Sub-tab 2: Real 7-Day Behavioral Report (100% Real Local Telemetry) */}
      {subTab === 'report' && (
        <div className="space-y-4 max-w-4xl">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4">
              <div className="font-serif text-[28px] font-bold tabular-nums text-[#17232E]">
                {sevenDayReport.totalHours.toFixed(1)}
                <span className="text-sm font-normal text-[#8B99A2] ml-0.5">h</span>
              </div>
              <div className="mt-1 text-xs text-[#8B99A2]">近 7 日真实总观看</div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4">
              <div className="font-serif text-[28px] font-bold tabular-nums text-[#17232E]">
                {sevenDayReport.totalSwipes.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-[#8B99A2]">累计真实滑动次数</div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4">
              <div className="font-serif text-[28px] font-bold tabular-nums text-[#17232E]">
                {sevenDayReport.avgDwellSec.toFixed(1)}
                <span className="text-sm font-normal text-[#8B99A2] ml-0.5">s</span>
              </div>
              <div className="mt-1 text-xs text-[#8B99A2]">实测平均单条停留</div>
            </div>
            <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4">
              <div className="font-serif text-[28px] font-bold tabular-nums text-[#17232E]">
                {sevenDayReport.totalRecoveries}
              </div>
              <div className="mt-1 text-xs text-[#8B99A2]">弹窗/广告自动跳过</div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[13px] font-bold text-[#17232E]">每日真实观看时长</h2>
                <span className="text-xs text-[#8B99A2]">
                  小时（{rangeStart} – {rangeEnd}）
                </span>
              </div>
              <div className="mt-5 flex items-end gap-3 h-32 px-2">
                {sevenDayReport.points.map((pt) => {
                  const pct =
                    pt.hours > 0
                      ? Math.max(8, Math.round((pt.hours / maxDayHours) * 100))
                      : 4;
                  return (
                    <div
                      key={pt.dateKey}
                      className="flex-1 h-full flex flex-col items-center justify-end gap-1.5"
                    >
                      <span className="font-mono text-[10px] tabular-nums text-[#8B99A2]">
                        {pt.hours.toFixed(1)}h
                      </span>
                      <div
                        className={`w-full rounded-t-[6px] transition-all ${
                          pt.isToday && pt.hours > 0
                            ? 'bg-[#D7263D]'
                            : pt.hours > 0
                              ? 'bg-[#1E7A6B]/70'
                              : 'bg-[#EAEEEA]'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="font-mono text-[11px] text-[#4B5B67]">{pt.day}日</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-bold text-[#17232E]">真实内容类型分布</h2>
                  <span className="text-xs text-[#8B99A2]">
                    视频 {sevenDayReport.videosWatched} 条 · 图文 {sevenDayReport.imageNotesRead} 篇
                  </span>
                </div>
                <div className="mt-5 space-y-4">
                  <div className="flex items-center gap-3 text-[13px]">
                    <span className="w-10 text-[#4B5B67]">视频</span>
                    <div className="flex-1 h-2.5 rounded-full bg-[#EDF0ED] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#D7263D] transition-all"
                        style={{ width: `${sevenDayReport.videoPct}%` }}
                      />
                    </div>
                    <strong className="w-10 text-right font-mono text-xs tabular-nums">
                      {sevenDayReport.videoPct}%
                    </strong>
                  </div>
                  <div className="flex items-center gap-3 text-[13px]">
                    <span className="w-10 text-[#4B5B67]">图文</span>
                    <div className="flex-1 h-2.5 rounded-full bg-[#EDF0ED] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#17232E] transition-all"
                        style={{ width: `${sevenDayReport.imagePct}%` }}
                      />
                    </div>
                    <strong className="w-10 text-right font-mono text-xs tabular-nums">
                      {sevenDayReport.imagePct}%
                    </strong>
                  </div>
                </div>
              </div>

              <div className="rounded-[14px] bg-[#FAF0DE] p-3.5 text-xs leading-relaxed text-[#7A4A0A]">
                <strong className="block text-[13px] mb-0.5">真实统计说明</strong>
                此处所有数据均来自本机真实 ADB 联调累计，零预设演示数据。账号曝光与互动受内容质量与平台算法影响，本工具不做承诺。
              </div>
            </section>
          </div>
        </div>
      )}

      {/* Sub-tab 3: Live Synced Script Code Exporter */}
      {subTab === 'script' && (
        <section className="bg-white border border-[#E3E7E3] rounded-[18px] overflow-hidden">
          <div className="p-5 border-b border-[#EEF1EE] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex bg-[#E8ECE8] rounded-[10px] p-1 self-start">
              <button
                type="button"
                onClick={() => setRuntime('autoxjs')}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap ${
                  runtime === 'autoxjs' ? 'bg-white text-[#17232E] shadow-xs' : 'text-[#4B5B67]'
                }`}
              >
                AutoX.js (安卓独立运行)
              </button>
              <button
                type="button"
                onClick={() => setRuntime('uiautomator2')}
                className={`px-3 py-1.5 rounded-[7px] text-xs font-semibold transition-colors whitespace-nowrap ${
                  runtime === 'uiautomator2' ? 'bg-white text-[#17232E] shadow-xs' : 'text-[#4B5B67]'
                }`}
              >
                Python + uiautomator2
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopy}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] border border-[#E3E7E3] text-xs font-semibold text-[#17232E] hover:bg-[#F4F5F2] transition-colors whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>复制脚本</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-[#D7263D] text-white text-xs font-semibold hover:bg-[#BE1F34] transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>下载 {filename}</span>
              </button>
            </div>
          </div>

          <div className="bg-[#14202B] p-5 overflow-x-auto">
            <pre className="font-mono text-xs leading-6 text-slate-200 whitespace-pre">
              <code>{code}</code>
            </pre>
          </div>
        </section>
      )}
    </div>
  );
}
