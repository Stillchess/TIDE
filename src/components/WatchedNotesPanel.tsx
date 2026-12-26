import { useMemo, useState } from 'react';
import { Download, Search, Smartphone, Trash2 } from 'lucide-react';
import {
  KeywordHitStat,
  PrecisionSummary,
  RealScannedNote,
  formatWatchedNotesCsv,
} from '../engine/realTelemetry';
import { TideNavTab } from '../engine/types';

interface WatchedNotesPanelProps {
  notes: RealScannedNote[];
  precision: PrecisionSummary;
  keywordStats: KeywordHitStat[];
  onClearNotes: () => void;
  onNavigate: (tab: TideNavTab) => void;
}

type StatusFilter = 'all' | 'viewed' | 'skipped';
type MediaFilter = 'all' | 'video' | 'image';

export function WatchedNotesPanel({
  notes,
  precision,
  keywordStats,
  onClearNotes,
  onNavigate,
}: WatchedNotesPanelProps) {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all');
  const [query, setQuery] = useState('');

  const viewedCount = useMemo(
    () => notes.filter((n) => n.status === 'viewed').length,
    [notes]
  );
  const skippedCount = useMemo(
    () => notes.filter((n) => n.status === 'skipped').length,
    [notes]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return notes.filter((n) => {
      if (statusFilter === 'viewed' && n.status !== 'viewed') return false;
      if (statusFilter === 'skipped' && n.status !== 'skipped') return false;
      if (mediaFilter !== 'all' && n.type !== mediaFilter) return false;
      if (!q) return true;
      return (
        n.title.toLowerCase().includes(q) ||
        (n.matchedKeyword ?? '').toLowerCase().includes(q) ||
        (n.skipReason ?? '').toLowerCase().includes(q)
      );
    });
  }, [notes, statusFilter, mediaFilter, query]);

  const activeKeywordStats = useMemo(
    () => keywordStats.filter((k) => k.viewedCount > 0).slice(0, 6),
    [keywordStats]
  );

  const handleExportCsv = () => {
    if (notes.length === 0) return;
    const csv = formatWatchedNotesCsv(filtered.length > 0 ? filtered : notes);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tide_watched_notes_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Precision KPI Strip */}
      <section
        aria-label="精准度与拦截统计"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3"
      >
        <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
          <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]">
            {precision.viewedTotal}
          </div>
          <div className="mt-1 text-[11px] text-[#8B99A2]">
            实际已看笔记 · 视频 {precision.videosWatched} / 图文 {precision.imageNotesRead}
          </div>
        </div>

        <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
          <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#1E7A6B]">
            {precision.keywordHitRatePct}
            <span className="text-sm font-normal text-[#8B99A2] ml-0.5">%</span>
          </div>
          <div className="mt-1 text-[11px] text-[#8B99A2] tabular-nums">
            赛道词命中率 · 命中 {precision.keywordHitCount} 篇
          </div>
        </div>

        <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
          <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]">
            {precision.adsSkipped + precision.excludedSkipped}
          </div>
          <div className="mt-1 text-[11px] text-[#8B99A2] tabular-nums">
            已拦截跳过 · 广告/带货 {precision.adsSkipped} · 排除词 {precision.excludedSkipped}
          </div>
        </div>

        <div className="bg-white border border-[#E3E7E3] rounded-[16px] px-4 py-3.5">
          <div className="font-serif text-[26px] font-bold leading-tight tabular-nums text-[#17232E]">
            {precision.driftRecoveries + precision.popupsClosed}
          </div>
          <div className="mt-1 text-[11px] text-[#8B99A2] tabular-nums">
            防偏航纠偏 {precision.driftRecoveries} · 关弹窗 {precision.popupsClosed}
          </div>
        </div>
      </section>

      {/* Keyword Hit Breakdown (shown when keywords have real hits) */}
      {activeKeywordStats.length > 0 && (
        <section
          aria-label="关键词命中效果统计"
          className="bg-white border border-[#E3E7E3] rounded-[18px] p-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#EEF1EE]">
            <h2 className="text-[13px] font-bold text-[#17232E]">
              关键词命中效果
            </h2>
            <span className="text-xs text-[#8B99A2]">
              按实际观看笔记数排序
            </span>
          </div>

          <div className="divide-y divide-[#EEF1EE]">
            {activeKeywordStats.map((item) => (
              <div
                key={item.word}
                className="py-2.5 flex items-center justify-between gap-4 text-xs"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className="font-semibold text-[#17232E] truncate">
                    {item.word}
                  </span>
                  <span aria-hidden="true" className="text-[#C8D0CC]">
                    ·
                  </span>
                  <span className="text-[#8B99A2] tabular-nums whitespace-nowrap">
                    视频 {item.videoCount} / 图文 {item.imageCount}
                  </span>
                </div>
                <div className="flex items-center gap-4 shrink-0 font-mono tabular-nums text-[#4B5B67]">
                  <span>{item.viewedCount} 篇</span>
                  <span className="text-[#1E7A6B]">均停 {item.avgDwellSec.toFixed(1)}s</span>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Watched & Skipped Notes List */}
      <section
        aria-label="实际浏览与拦截笔记清单"
        className="bg-white border border-[#E3E7E3] rounded-[18px] overflow-hidden"
      >
        <div className="p-5 border-b border-[#EEF1EE] space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-[#17232E]">
                真实浏览与拦截清单
              </h2>
              <p className="mt-0.5 text-xs text-[#8B99A2]">
                记录真机每次实际点入观看的笔记详情，以及瀑布流里被自动拦截的广告、直播与排除词卡片
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={notes.length === 0}
                className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-white border border-[#E3E7E3] text-xs font-semibold text-[#D7263D] hover:bg-[#FBEAEC]/50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>导出清单 CSV</span>
              </button>
              <button
                type="button"
                onClick={onClearNotes}
                disabled={notes.length === 0}
                className="h-9 px-3 inline-flex items-center gap-1.5 rounded-[10px] bg-white border border-[#E3E7E3] text-xs font-medium text-[#4B5B67] hover:text-[#D7263D] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>清空</span>
              </button>
            </div>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="按状态筛选笔记"
                className="inline-flex items-center p-1 rounded-[10px] bg-[#F4F5F2]"
              >
                {(
                  [
                    { id: 'all', label: `全部 ${notes.length}` },
                    { id: 'viewed', label: `已观看 ${viewedCount}` },
                    { id: 'skipped', label: `已拦截跳过 ${skippedCount}` },
                  ] as { id: StatusFilter; label: string }[]
                ).map((tab) => {
                  const active = statusFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-3 py-1.5 rounded-[7px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                        active
                          ? 'bg-white text-[#17232E] font-semibold shadow-xs'
                          : 'text-[#6B7A85] hover:text-[#17232E]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="按内容类型筛选"
                className="inline-flex items-center p-1 rounded-[10px] bg-[#F4F5F2]"
              >
                {(
                  [
                    { id: 'all', label: '全部类型' },
                    { id: 'video', label: '视频' },
                    { id: 'image', label: '图文' },
                  ] as { id: MediaFilter; label: string }[]
                ).map((tab) => {
                  const active = mediaFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setMediaFilter(tab.id)}
                      className={`px-2.5 py-1.5 rounded-[7px] text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-[#17232E] font-semibold shadow-xs'
                          : 'text-[#6B7A85] hover:text-[#17232E]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="relative w-full lg:w-64">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8B99A2]"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="搜索笔记清单"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索标题、关键词或跳过原因..."
                className="w-full h-9 pl-8 pr-3 text-xs bg-[#F8F9F7] border border-[#E3E7E3] rounded-[10px] text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:bg-white focus:border-[#D7263D]"
              />
            </div>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-2.5">
            <p className="text-sm font-semibold text-[#17232E]">
              {notes.length === 0 ? '暂无真实浏览或拦截笔记记录' : '当前筛选条件下没有匹配的笔记'}
            </p>
            <p className="text-xs text-[#8B99A2] max-w-md mx-auto leading-relaxed">
              {notes.length === 0
                ? '前往「真机实控」连接手机并启动任务后，系统会自动汇总每篇已观看笔记的标题、停留时长、命中赛道词以及被拦截的广告与排除词卡片。'
                : '可以切换回「全部」状态或清空搜索关键词查看完整记录。'}
            </p>
            {notes.length === 0 && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('simulator')}
                  className="h-9 px-4 inline-flex items-center gap-1.5 rounded-[10px] bg-[#D7263D] text-white text-xs font-semibold hover:bg-[#BE1F34] transition-colors whitespace-nowrap"
                >
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>前往真机实控开始任务</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="divide-y divide-[#EEF1EE]">
            {filtered.map((note) => {
              const isSkipped = note.status === 'skipped';
              return (
                <div
                  key={note.id}
                  className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 hover:bg-[#FAFBF9] transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[#17232E] truncate">
                      {note.title}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#6B7A85]">
                      <span>{note.type === 'video' ? '视频' : '图文'}</span>
                      {note.matchedKeyword && (
                        <>
                          <span aria-hidden="true" className="text-[#C8D0CC]">
                            ·
                          </span>
                          <span className="text-[#1E7A6B] font-medium">
                            命中「{note.matchedKeyword}」
                          </span>
                        </>
                      )}
                      {!isSkipped && note.dwellSec !== undefined && (
                        <>
                          <span aria-hidden="true" className="text-[#C8D0CC]">
                            ·
                          </span>
                          <span className="tabular-nums">停留 {note.dwellSec.toFixed(1)}s</span>
                        </>
                      )}
                      {!isSkipped && note.photosFlipped !== undefined && note.photosFlipped > 0 && (
                        <>
                          <span aria-hidden="true" className="text-[#C8D0CC]">
                            ·
                          </span>
                          <span className="tabular-nums">翻阅 {note.photosFlipped} 页</span>
                        </>
                      )}
                      {isSkipped && note.skipReason && (
                        <>
                          <span aria-hidden="true" className="text-[#C8D0CC]">
                            ·
                          </span>
                          <span
                            className={
                              note.isAdOrLive ? 'text-[#B4690E] font-medium' : 'text-[#6B7A85]'
                            }
                          >
                            跳过原因：{note.skipReason}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0 text-xs">
                    <span
                      className={`font-medium whitespace-nowrap ${
                        isSkipped ? 'text-[#B4690E]' : 'text-[#1E7A6B]'
                      }`}
                    >
                      {isSkipped ? '已拦截跳过' : '已观看'}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[#8B99A2]">
                      {note.timestamp}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
