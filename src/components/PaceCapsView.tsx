import { AlertCircle } from 'lucide-react';
import {
  ConfigValidationResult,
  ImageReadPolicy,
  TideConfig,
  UserTakeoverMode,
  VideoWatchPolicy,
} from '../engine/types';
import { PACE_PRESETS } from '../engine/presets';
import { buildBezierPreviewPath, detectPacePreset } from '../engine/automationEngine';
import { TideSwitch } from './TidePrimitives';

interface PaceCapsViewProps {
  config: TideConfig;
  validation: ConfigValidationResult;
  onChangeConfig: (patch: Partial<TideConfig>) => void;
}

export function PaceCapsView({ config, validation, onChangeConfig }: PaceCapsViewProps) {
  const activePreset = detectPacePreset(config);
  const bezierPath = buildBezierPreviewPath(config.swipeDurationMs, config.humanBezierJitter);

  const handleSelectPreset = (id: 'gentle' | 'standard' | 'active') => {
    const p = PACE_PRESETS.find((x) => x.id === id);
    if (!p) return;
    onChangeConfig({
      swipeDurationMs: p.swipeDurationMs,
      minDwellSec: p.minDwellSec,
      maxDwellSec: p.maxDwellSec,
      swipeIntervalMinSec: p.swipeIntervalMinSec,
      swipeIntervalMaxSec: p.swipeIntervalMaxSec,
      dailyMaxSwipes: p.dailyMaxSwipes,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            节奏与上限
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            调节视频停留时间、滑动速度与间隔、图文翻页及每日安全熔断上限
          </p>
        </div>

        {/* Exact S4 Segmented Bar: 温和 / 标准 / 活跃 */}
        <div
          role="group"
          aria-label="节奏档位预设"
          className="inline-flex bg-[#E8ECE8] rounded-[14px] p-1 w-full sm:w-[280px]"
        >
          {PACE_PRESETS.map((p) => {
            const selected = activePreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectPreset(p.id)}
                className={`flex-1 py-2 text-[13px] font-semibold rounded-[10px] transition-all whitespace-nowrap shrink-0 ${
                  selected
                    ? 'bg-white text-[#17232E] shadow-xs'
                    : 'text-[#4B5B67] hover:text-[#17232E]'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {!validation.valid && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-[14px] bg-[#FBEAEC] border border-[#D7263D]/25 px-4 py-3 text-xs font-medium text-[#D7263D]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{Object.values(validation.errors)[0]}</span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Card: 观看节奏 (S4 Card 1 + Swipe Speed Curve) */}
        <section className="xl:col-span-7 bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 divide-y divide-[#EEF1EE]">
          {/* Video Dwell Time Range */}
          <div className="pb-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold text-[#17232E]">观看节奏 · 停留时间</h2>
              <span className="font-mono text-sm font-semibold tabular-nums text-[#17232E]">
                {config.minDwellSec} – {config.maxDwellSec} 秒
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pace-min-dwell" className="text-[#4B5B67]">
                    视频最短停留 (秒)
                  </label>
                  <input
                    id="pace-min-dwell"
                    type="number"
                    min={2}
                    max={60}
                    value={config.minDwellSec}
                    onChange={(e) => onChangeConfig({ minDwellSec: Number(e.target.value) })}
                    className="w-16 h-7 px-2 text-right font-mono text-xs font-semibold tabular-nums bg-[#F4F5F2] border border-[#E3E7E3] rounded-md text-[#17232E] focus:outline-none focus:border-[#D7263D]"
                  />
                </div>
                <input
                  aria-label="最短停留时间滑块"
                  type="range"
                  min={2}
                  max={60}
                  step={1}
                  value={Math.min(60, Math.max(2, config.minDwellSec))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onChangeConfig({
                      minDwellSec: v,
                      maxDwellSec: Math.max(config.maxDwellSec, v + 1),
                    });
                  }}
                  className="w-full"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pace-max-dwell" className="text-[#4B5B67]">
                    视频最长停留 (秒)
                  </label>
                  <input
                    id="pace-max-dwell"
                    type="number"
                    min={3}
                    max={120}
                    value={config.maxDwellSec}
                    onChange={(e) => onChangeConfig({ maxDwellSec: Number(e.target.value) })}
                    className="w-16 h-7 px-2 text-right font-mono text-xs font-semibold tabular-nums bg-[#F4F5F2] border border-[#E3E7E3] rounded-md text-[#17232E] focus:outline-none focus:border-[#D7263D]"
                  />
                </div>
                <input
                  aria-label="最长停留时间滑块"
                  type="range"
                  min={3}
                  max={120}
                  step={1}
                  value={Math.min(120, Math.max(3, config.maxDwellSec))}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    onChangeConfig({
                      maxDwellSec: v,
                      minDwellSec: Math.min(config.minDwellSec, Math.max(2, v - 1)),
                    });
                  }}
                  className="w-full"
                />
              </div>
            </div>

            {/* Video Completion Policy (synced with RealDeviceAdbPanel) */}
            <div className="pt-3 border-t border-[#EEF1EE] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#17232E]">视频完播方式（识别真实总时长）</span>
                <div
                  role="group"
                  aria-label="节奏页视频完播方式"
                  className="inline-flex bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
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
                        className={`px-2.5 py-1 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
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
              </div>

              {(config.videoWatchPolicy ?? 'range') !== 'range' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-[11px] bg-[#F8F9F7] border border-[#E3E7E3] p-3">
                  {(config.videoWatchPolicy ?? 'range') === 'percent' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="pace-video-pct" className="text-[#4B5B67]">
                          观看比例
                        </label>
                        <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                          {config.videoWatchPercent ?? 80}%
                        </span>
                      </div>
                      <input
                        id="pace-video-pct"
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
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="pace-video-cap" className="text-[#4B5B67]">
                        单条超长视频封顶
                      </label>
                      <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                        ≤ {config.videoFullWatchMaxSec ?? 180} 秒
                      </span>
                    </div>
                    <input
                      id="pace-video-cap"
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
                </div>
              )}
            </div>
          </div>

          {/* Swipe Speed & Bezier Curve */}
          <div className="py-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
              <div className="md:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="pace-swipe-speed" className="text-[#4B5B67] font-medium">
                    单次上滑耗时（滑动速度）
                  </label>
                  <span
                    data-testid="pace-swipe-ms"
                    className="font-mono text-sm font-semibold tabular-nums text-[#17232E]"
                  >
                    {config.swipeDurationMs} ms
                  </span>
                </div>
                <input
                  id="pace-swipe-speed"
                  type="range"
                  min={200}
                  max={1200}
                  step={20}
                  value={config.swipeDurationMs}
                  onChange={(e) => onChangeConfig({ swipeDurationMs: Number(e.target.value) })}
                  className="w-full"
                />
                <div className="flex justify-between font-mono text-[10px] tabular-nums text-[#8B99A2]">
                  <span>200ms 偏快</span>
                  <span>480ms 标准</span>
                  <span>1200ms 温和</span>
                </div>
              </div>

              <div className="md:col-span-5 rounded-[12px] bg-[#F4F5F2] border border-[#E3E7E3] px-3 py-2">
                <div className="flex items-center justify-between text-[10px] text-[#8B99A2] mb-1">
                  <span>贝塞尔轨迹曲线</span>
                  <span className="font-mono">{config.humanBezierJitter ? '±15% 拟人' : '匀速'}</span>
                </div>
                <svg viewBox="0 0 240 68" className="w-full h-14" aria-hidden="true">
                  <line x1="16" y1="58" x2="224" y2="58" stroke="#DCE2DC" strokeWidth="1" />
                  <path
                    d={bezierPath}
                    fill="none"
                    stroke="#D7263D"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                  <circle cx="16" cy="58" r="3.5" fill="#fff" stroke="#D7263D" strokeWidth="2" />
                  <circle cx="224" cy="12" r="3.5" fill="#D7263D" />
                </svg>
              </div>
            </div>

            <div className="flex items-center justify-between text-[13px] pt-1">
              <span className="text-[#4B5B67]">启用贝塞尔随机偏移与变速</span>
              <TideSwitch
                checked={config.humanBezierJitter}
                label="启用贝塞尔随机偏移与变速"
                onChange={(v) => onChangeConfig({ humanBezierJitter: v })}
              />
            </div>
          </div>

          {/* Swipe Interval & Image Flipping */}
          <div className="pt-5 space-y-3 text-[13px]">
            <div className="flex items-center justify-between">
              <span className="text-[#8B99A2]">滑动间隔</span>
              <strong className="font-mono text-xs tabular-nums text-[#17232E]">
                {config.swipeIntervalMinSec} – {config.swipeIntervalMaxSec} 秒
              </strong>
            </div>
            <input
              aria-label="最长滑动间隔"
              type="range"
              min={1.5}
              max={8}
              step={0.5}
              value={config.swipeIntervalMaxSec}
              onChange={(e) => {
                const maxV = Number(e.target.value);
                onChangeConfig({
                  swipeIntervalMaxSec: maxV,
                  swipeIntervalMinSec: Math.min(config.swipeIntervalMinSec, Math.max(1, maxV - 0.5)),
                });
              }}
              className="w-full"
            />

            <div className="pt-2 border-t border-[#EEF1EE] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#8B99A2]">图文翻页方式（识别真实总页数）</span>
                <div
                  role="group"
                  aria-label="节奏页图文翻页方式"
                  className="inline-flex bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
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
                        className={`px-2.5 py-1 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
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
              </div>

              {(config.imageReadPolicy ?? 'partial') === 'percent' ? (
                <div className="rounded-[11px] bg-[#F8F9F7] border border-[#E3E7E3] p-3 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="pace-image-pct" className="text-[#4B5B67]">
                      按总页数翻阅比例
                    </label>
                    <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                      {config.imageReadPercent ?? 100}%
                    </span>
                  </div>
                  <input
                    id="pace-image-pct"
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
              ) : (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8B99A2]">
                    {(config.imageReadPolicy ?? 'partial') === 'full'
                      ? '当前策略'
                      : '图文翻页张数'}
                  </span>
                  <strong className="font-mono text-xs tabular-nums text-[#17232E]">
                    {(config.imageReadPolicy ?? 'partial') === 'full'
                      ? '自动读取总页数，翻至最后一页'
                      : `${config.imageFlipMin} – ${config.imageFlipMax} 张 · 每张 2 – 6 秒`}
                  </strong>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#EEF1EE] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[#17232E] font-medium">评论区智能浏览（区分长文案 · 到底即停）</span>
                <TideSwitch
                  checked={config.commentReadEnabled ?? true}
                  label="开启评论区深度浏览"
                  onChange={(v) => onChangeConfig({ commentReadEnabled: v })}
                />
              </div>
              {(config.commentReadEnabled ?? true) && (
                <div className="space-y-2 rounded-[11px] bg-[#F8F9F7] border border-[#E3E7E3] p-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <label htmlFor="pace-comment-scrolls" className="text-[#4B5B67]">
                          评论区最多下滑
                        </label>
                        <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                          ≤ {config.commentScrollCount ?? 3} 段
                        </span>
                      </div>
                      <input
                        id="pace-comment-scrolls"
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
                        <label htmlFor="pace-comment-dwell" className="text-[#4B5B67]">
                          每段停留时长
                        </label>
                        <span className="font-mono font-semibold text-[#1E7A6B] tabular-nums">
                          {config.commentScrollDwellSec ?? 3.5} 秒
                        </span>
                      </div>
                      <input
                        id="pace-comment-dwell"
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
                    智能区分长正文文案与真实评论区；若评论仅几条（1 段已全览或检测到「到底了」），读完即停不再强行多滑。
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-[#EEF1EE] flex items-center justify-between">
              <span className="text-[#17232E]">视频自动连播时暂停等待</span>
              <TideSwitch
                checked={config.pauseOnAutoPlay}
                label="视频自动连播时暂停等待"
                onChange={(v) => onChangeConfig({ pauseOnAutoPlay: v })}
              />
            </div>
          </div>
        </section>

        {/* Right Card: 每日上限 (可选，默认不限时长) */}
        <section className="xl:col-span-5 bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-bold text-[#17232E]">时长与防疲劳设置</h2>
            <span className="text-[11px] font-semibold text-[#1E7A6B]">
              {config.dailyMaxHours <= 0 ? '当前不限时长' : `上限 ${config.dailyMaxHours} 小时`}
            </span>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-[13px]">
              <span className="text-[#8B99A2]">单日观看时长</span>
              <div
                role="group"
                aria-label="单日观看时长模式"
                className="inline-flex bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  aria-pressed={config.dailyMaxHours <= 0}
                  onClick={() => onChangeConfig({ dailyMaxHours: 0, stopOnCapReached: false })}
                  className={`px-2.5 py-1 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
                    config.dailyMaxHours <= 0
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  不限时长
                </button>
                <button
                  type="button"
                  aria-pressed={config.dailyMaxHours > 0}
                  onClick={() =>
                    onChangeConfig({
                      dailyMaxHours: config.dailyMaxHours > 0 ? config.dailyMaxHours : 4,
                      stopOnCapReached: true,
                    })
                  }
                  className={`px-2.5 py-1 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
                    config.dailyMaxHours > 0
                      ? 'bg-white text-[#17232E] shadow-xs'
                      : 'text-[#4B5B67] hover:text-[#17232E]'
                  }`}
                >
                  自定义上限
                </button>
              </div>
            </div>

            {config.dailyMaxHours > 0 ? (
              <div className="space-y-1.5 rounded-[11px] bg-[#F8F9F7] border border-[#E3E7E3] p-3">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="daily-hours-cap" className="text-[#4B5B67]">
                    单日观看上限
                  </label>
                  <strong className="font-mono text-sm tabular-nums text-[#17232E]">
                    {config.dailyMaxHours} 小时
                  </strong>
                </div>
                <input
                  id="daily-hours-cap"
                  type="range"
                  min={0.5}
                  max={24}
                  step={0.5}
                  value={config.dailyMaxHours}
                  onChange={(e) => onChangeConfig({ dailyMaxHours: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            ) : (
              <p className="text-[11px] text-[#6B7A85] rounded-[11px] bg-[#F8F9F7] border border-[#E3E7E3] px-3 py-2">
                已设为不限时长，不会因达到 4 小时等限制自动停止，直到你手动暂停或触发熔断。
              </p>
            )}
          </div>

          <div className="divide-y divide-[#EEF1EE] text-[13px]">
            <div className="py-3 flex items-center justify-between gap-3">
              <label htmlFor="hourly-max-min" className="text-[#8B99A2]">
                每小时最多观看
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="hourly-max-min"
                  type="number"
                  min={10}
                  max={60}
                  value={config.hourlyMaxMinutes}
                  onChange={(e) =>
                    onChangeConfig({
                      hourlyMaxMinutes: Math.max(10, Math.min(60, Number(e.target.value) || 60)),
                    })
                  }
                  className="w-16 h-8 px-2 text-right font-mono text-xs font-semibold tabular-nums bg-[#F4F5F2] border border-[#E3E7E3] rounded-md text-[#17232E]"
                />
                <span className="text-xs text-[#4B5B67]">分钟</span>
              </div>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <label htmlFor="daily-swipes-cap" className="text-[#8B99A2]">
                单日滑动上限（0 为不限）
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="daily-swipes-cap"
                  type="number"
                  min={0}
                  max={5000}
                  step={20}
                  value={config.dailyMaxSwipes}
                  onChange={(e) => onChangeConfig({ dailyMaxSwipes: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-20 h-8 px-2 text-right font-mono text-xs font-semibold tabular-nums bg-[#F4F5F2] border border-[#E3E7E3] rounded-md text-[#17232E]"
                />
                <span className="text-xs text-[#4B5B67]">
                  {config.dailyMaxSwipes <= 0 ? '不限' : '次'}
                </span>
              </div>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <span className="text-[#8B99A2]">连续观看后休息</span>
              <strong className="font-semibold text-[#17232E] tabular-nums">
                每 {config.restEveryMinutes} 分钟歇 {config.restDurationMinutes} 分钟
              </strong>
            </div>

            <div className="py-3 flex items-center justify-between gap-3">
              <div>
                <span className="text-[#17232E] block">夜间静默</span>
                <span className="font-mono text-[11px] text-[#8B99A2]">
                  {config.nightQuietWindow}
                </span>
              </div>
              <TideSwitch
                checked={config.nightQuietEnabled}
                label="夜间静默开关"
                onChange={(v) => onChangeConfig({ nightQuietEnabled: v })}
              />
            </div>

            <div className="py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[#17232E]">用户临时接管策略</span>
                <div
                  role="group"
                  aria-label="节奏页用户接管策略"
                  className="inline-flex bg-[#E8ECE8] rounded-[9px] p-0.5 text-[11px]"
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
                        className={`px-2 py-1 rounded-[7px] font-semibold transition-colors whitespace-nowrap ${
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
              </div>
              {(config.userTakeoverMode ?? 'pause_until_resume') === 'auto_resume' && (
                <div className="space-y-1 pt-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="pace-takeover-sec" className="text-[#4B5B67]">
                      无人工触控后等待恢复时间
                    </label>
                    <span className="font-mono font-semibold text-[#17232E] tabular-nums">
                      {config.userTakeoverAutoResumeSec ?? 25} 秒
                    </span>
                  </div>
                  <input
                    id="pace-takeover-sec"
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
              )}
            </div>
          </div>

          <p className="pt-1 text-[11px] text-[#8B99A2] text-center">
            仅当你设置了自定义上限时才会自动停止，默认不限时长
          </p>
        </section>
      </div>
    </div>
  );
}
