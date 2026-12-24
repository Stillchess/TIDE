import { useState } from 'react';
import { Download, Trash2, Search } from 'lucide-react';
import { AuditLogCategory, AuditLogEntry } from '../engine/types';
import { filterAuditLogs, formatAuditLogsCsv } from '../engine/automationEngine';

interface AuditLogViewProps {
  logs: AuditLogEntry[];
  onClearLogs: () => void;
}

const FILTER_CHIPS: { id: AuditLogCategory | 'all'; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'action', label: '动作' },
  { id: 'exception', label: '异常' },
  { id: 'recovery', label: '恢复' },
  { id: 'interact', label: '互动' },
];

const TAG_STYLE: Record<string, string> = {
  滑动: 'bg-[#E8ECE8] text-[#4B5B67]',
  图文: 'bg-[#E8ECE8] text-[#4B5B67]',
  停留: 'bg-[#E8ECE8] text-[#4B5B67]',
  启动: 'bg-[#E8ECE8] text-[#4B5B67]',
  任务: 'bg-[#E8ECE8] text-[#4B5B67]',
  恢复: 'bg-[#E2F1ED] text-[#1E7A6B]',
  异常: 'bg-[#FBEAEC] text-[#D7263D]',
  互动: 'bg-[#FAF0DE] text-[#B4690E]',
};

export function AuditLogView({ logs, onClearLogs }: AuditLogViewProps) {
  const [category, setCategory] = useState<AuditLogCategory | 'all'>('all');
  const [query, setQuery] = useState('');

  const filtered = filterAuditLogs(logs, category, query);

  const handleExportCsv = () => {
    if (logs.length === 0) return;
    const csv = formatAuditLogsCsv(filtered.length > 0 ? filtered : logs);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tide_audit_logs_${Date.now()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            审计日志
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            动作、异常、恢复、互动全链路时间轴可回溯 · 保留 30 天 · 仅本机存储
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={logs.length === 0}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-white border border-[#E3E7E3] text-xs font-semibold text-[#D7263D] hover:bg-[#FBEAEC]/50 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>导出 CSV</span>
          </button>
          <button
            type="button"
            onClick={onClearLogs}
            disabled={logs.length === 0}
            className="h-9 px-3.5 inline-flex items-center gap-1.5 rounded-[10px] bg-white border border-[#E3E7E3] text-xs font-medium text-[#4B5B67] hover:text-[#D7263D] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>清空日志</span>
          </button>
        </div>
      </div>

      {/* Filter chips + search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div role="group" aria-label="日志分类筛选" className="flex flex-wrap gap-1.5">
          {FILTER_CHIPS.map((c) => {
            const active = category === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCategory(c.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#17232E] text-white'
                    : 'bg-[#E8ECE8] text-[#4B5B67] hover:bg-[#DCE2DC] hover:text-[#17232E]'
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8B99A2]"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="搜索审计日志"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索关键词、弹窗或时间..."
            className="w-full h-9 pl-8 pr-3 text-xs bg-white border border-[#E3E7E3] rounded-full text-[#17232E] placeholder:text-[#8B99A2] focus:outline-none focus:border-[#D7263D]"
          />
        </div>
      </div>

      {/* Exact S11 Timeline List */}
      <section className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 sm:p-6">
        {filtered.length === 0 ? (
          <div className="py-16 text-center space-y-1.5">
            <p className="text-sm font-semibold text-[#17232E]">
              {logs.length === 0 ? '暂无审计日志' : '当前筛选条件下暂无记录'}
            </p>
            <p className="text-xs text-[#8B99A2]">
              {logs.length === 0
                ? '连接真实手机并在「真机测试」中执行浏览、翻图或搜索动作后，这里会自动记录每一条真实执行轨迹。'
                : '请尝试切换分类为「全部」或清空搜索框。'}
            </p>
          </div>
        ) : (
          <div className="space-y-1">
            {filtered.map((entry) => (
              <div key={entry.id} className="flex items-start gap-3 py-2">
                <span className="font-mono text-[11px] tabular-nums text-[#8B99A2] w-16 shrink-0 pt-0.5">
                  {entry.timestamp}
                </span>
                <div className="flex-1 min-w-0 pl-3.5 border-l-2 border-[#E1E6E1]">
                  <span
                    className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-[6px] ${
                      TAG_STYLE[entry.tag] ?? 'bg-[#E8ECE8] text-[#4B5B67]'
                    }`}
                  >
                    {entry.tag}
                  </span>
                  <p className="mt-1 text-[13px] leading-relaxed text-[#4B5B67] break-words">
                    {entry.message}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <p className="text-center text-[11px] text-[#8B99A2]">
        共显示 {filtered.length} / {logs.length} 条记录 · 已脱敏 · 仅本机存储
      </p>
    </div>
  );
}
