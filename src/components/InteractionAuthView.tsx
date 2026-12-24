import { Heart, Star, MessageCircle, UserPlus, Lock, ShieldCheck } from 'lucide-react';
import { AuthScopes, InteractionConfig, TideConfig } from '../engine/types';
import { SemanticStatus, TideSwitch } from './TidePrimitives';

interface InteractionAuthViewProps {
  config: TideConfig;
  authScopes: AuthScopes;
  onChangeInteractions: (next: InteractionConfig) => void;
  onToggleInteractAuthorization: (authorized: boolean) => void;
}

export function InteractionAuthView({
  config,
  authScopes,
  onChangeInteractions,
  onToggleInteractAuthorization,
}: InteractionAuthViewProps) {
  const locked = !authScopes.interact;
  const inter = config.interactions;

  const updateRule = (
    key: 'like' | 'collect' | 'comment' | 'follow',
    patch: Partial<InteractionConfig['like']>
  ) => {
    onChangeInteractions({
      ...inter,
      [key]: { ...inter[key], ...patch },
    });
  };

  const rows = [
    { key: 'like' as const, label: '随机点赞', icon: Heart, maxProb: 40, maxCap: 60 },
    { key: 'collect' as const, label: '收藏', icon: Star, maxProb: 25, maxCap: 30 },
    { key: 'comment' as const, label: '评论', icon: MessageCircle, maxProb: 10, maxCap: 15 },
    { key: 'follow' as const, label: '关注', icon: UserPlus, maxProb: 10, maxCap: 15 },
  ];

  return (
    <div className="space-y-5 max-w-4xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
            互动动作
          </h1>
          <p className="mt-1 text-xs text-[#8B99A2]">
            高风险互动单独隔离配置，需补充书面授权后才允许解锁概率与每日上限
          </p>
        </div>
        <SemanticStatus tone={locked ? 'amber' : 'teal'}>
          {locked ? '高风险 · 已锁定' : '已单独授权'}
        </SemanticStatus>
      </div>

      {/* Compliance Banner (exact S5 .banner.warn / .banner.ok) */}
      {locked ? (
        <div className="rounded-[16px] bg-[#FAF0DE] border border-[#EED9B4] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#7A4A0A]">
          <div className="flex items-start gap-3">
            <Lock className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <strong className="block text-[13px] mb-0.5">当前授权不含互动动作</strong>
              以下开关已默认锁定。如需开启点赞、收藏等互动，请补充书面授权并完成备案确认。
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleInteractAuthorization(true)}
            className="h-9 px-4 rounded-[10px] bg-[#17232E] text-white text-xs font-semibold hover:bg-[#243442] transition-colors whitespace-nowrap shrink-0"
          >
            补充授权并解锁
          </button>
        </div>
      ) : (
        <div className="rounded-[16px] bg-[#E2F1ED] border border-[#C6E4DC] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-[#135A4E]">
          <div className="flex items-start gap-3">
            <ShieldCheck className="h-4 w-4 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="text-xs leading-relaxed">
              <strong className="block text-[13px] mb-0.5">已解锁互动授权（备案号 {authScopes.authCode}）</strong>
              所有互动行为仍受单日上限与冷却护栏限制，并强制写入本地审计日志。
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleInteractAuthorization(false)}
            className="h-9 px-4 rounded-[10px] bg-white border border-[#1E7A6B]/30 text-[#135A4E] text-xs font-semibold hover:bg-[#F4F5F2] transition-colors whitespace-nowrap shrink-0"
          >
            收回授权并锁定
          </button>
        </div>
      )}

      {/* 4 High-Risk Action Rows (exact S5 .act) */}
      <section className="bg-white border border-[#E3E7E3] rounded-[18px] px-5 divide-y divide-[#EEF1EE]">
        {rows.map((item) => {
          const Icon = item.icon;
          const rule = inter[item.key];
          return (
            <div key={item.key} className="py-4 space-y-3">
              <div className="flex items-center gap-3.5">
                <div className="h-9 w-9 rounded-[11px] bg-[#F1F4F1] text-[#4B5B67] flex items-center justify-center shrink-0">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-semibold text-[#17232E]">{item.label}</div>
                  <div className="text-[11.5px] text-[#8B99A2] font-mono tabular-nums mt-0.5">
                    概率 {rule.probability}% · 上限 {rule.dailyCap} / 日 · {rule.meta}
                  </div>
                </div>
                <TideSwitch
                  checked={rule.enabled && !locked}
                  locked={locked}
                  label={`${item.label} 开关`}
                  onChange={(next) => updateRule(item.key, { enabled: next })}
                />
              </div>

              {!locked && rule.enabled && (
                <div className="pl-12 grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#4B5B67]">
                      <span>触发概率</span>
                      <span className="font-mono font-semibold tabular-nums">{rule.probability}%</span>
                    </div>
                    <input
                      type="range"
                      aria-label={`${item.label} 概率`}
                      min={1}
                      max={item.maxProb}
                      value={rule.probability}
                      onChange={(e) => updateRule(item.key, { probability: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-[#4B5B67]">
                      <span>每日上限</span>
                      <span className="font-mono font-semibold tabular-nums">{rule.dailyCap} 次/日</span>
                    </div>
                    <input
                      type="range"
                      aria-label={`${item.label} 每日上限`}
                      min={1}
                      max={item.maxCap}
                      value={rule.dailyCap}
                      onChange={(e) => updateRule(item.key, { dailyCap: Number(e.target.value) })}
                      className="w-full"
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Guardrail Switches (exact S5 Card 2) */}
      <section className="bg-white border border-[#E3E7E3] rounded-[18px] px-5 divide-y divide-[#EEF1EE] text-[13px]">
        <div className="py-3.5 flex items-center justify-between gap-3">
          <span className="text-[#17232E]">先看够 5 秒再互动</span>
          <TideSwitch
            checked={inter.watchFiveSecFirst}
            locked={locked}
            label="先看够 5 秒再互动"
            onChange={(v) => onChangeInteractions({ ...inter, watchFiveSecFirst: v })}
          />
        </div>
        <div className="py-3.5 flex items-center justify-between gap-3">
          <span className="text-[#17232E]">互动前确认内容属于当前赛道</span>
          <TideSwitch
            checked={inter.verifyNicheFirst}
            locked={locked}
            label="互动前确认内容属于当前赛道"
            onChange={(v) => onChangeInteractions({ ...inter, verifyNicheFirst: v })}
          />
        </div>
        <div className="py-3.5 flex items-center justify-between gap-3">
          <span className="text-[#17232E]">互动结果强制写入审计日志</span>
          <TideSwitch
            checked={inter.writeAuditLog}
            locked={locked}
            label="互动结果强制写入审计日志"
            onChange={(v) => onChangeInteractions({ ...inter, writeAuditLog: v })}
          />
        </div>
      </section>

      <p className="text-center text-[11px] text-[#8B99A2]">
        互动是最容易触发平台风控的动作 · 开启前需单独授权并严格设置单日上限
      </p>
    </div>
  );
}
