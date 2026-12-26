import { useEffect } from 'react';
import { X, Check } from 'lucide-react';
import { AuthScopes } from '../engine/types';
import { SemanticStatus, TideLogoMark } from './TidePrimitives';

interface AuthDossierModalProps {
  open: boolean;
  authScopes: AuthScopes;
  onClose: () => void;
  onGoToInteractAuth: () => void;
}

export function AuthDossierModal({
  open,
  authScopes,
  onClose,
  onGoToInteractAuth,
}: AuthDossierModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <button
        type="button"
        aria-label="关闭自用模式说明弹窗"
        onClick={onClose}
        className="fixed inset-0 bg-[#17232E]/50 backdrop-blur-[2px]"
      />
      <div className="relative z-10 w-full max-w-[440px] max-h-[90vh] overflow-y-auto tide-scroll bg-[#F4F5F2] border border-[#E3E7E3] rounded-[24px] p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3.5">
            <TideLogoMark size={48} />
            <div>
              <h2
                id="auth-modal-title"
                className="font-serif text-[28px] font-bold leading-none tracking-[0.08em] text-[#17232E]"
              >
                潮汐
              </h2>
              <p className="mt-1.5 text-xs text-[#4B5B67]">
                小红书观看自动化 · 个人自用控制台
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="h-9 w-9 rounded-full bg-white border border-[#E3E7E3] inline-flex items-center justify-center text-[#4B5B67] hover:text-[#17232E]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Self-Use Mode Card */}
        <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4 divide-y divide-[#EEF1EE] text-[13px]">
          <div className="pb-2.5 flex items-center justify-between">
            <span className="font-bold text-[#17232E]">运行模式</span>
            <SemanticStatus tone="teal" showLiveDot>
              个人自用
            </SemanticStatus>
          </div>
          <div className="py-2.5 flex justify-between">
            <span className="text-[#8B99A2]">使用性质</span>
            <strong className="font-semibold text-[#17232E]">个人自用（非商用）</strong>
          </div>
          <div className="py-2.5 flex justify-between">
            <span className="text-[#8B99A2]">浏览时长</span>
            <strong className="font-semibold text-[#1E7A6B]">不限时长 · 长期可用</strong>
          </div>
          <div className="pt-2.5 flex justify-between">
            <span className="text-[#8B99A2]">数据存储</span>
            <strong className="font-semibold text-[#17232E]">仅本机本地保存</strong>
          </div>
        </div>

        {/* 3-Tier Feature Scope Card */}
        <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4 space-y-1">
          <div className="text-[13px] font-bold text-[#17232E] pb-1">当前可用能力</div>
          <div className="py-2.5 flex items-center gap-3 text-[13px]">
            <span className="h-5 w-5 rounded-[6px] bg-[#E2F1ED] text-[#1E7A6B] flex items-center justify-center shrink-0">
              <Check className="h-3.5 w-3.5" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-[#17232E]">观看与滑动</div>
              <div className="text-[11px] text-[#8B99A2]">推荐页、视频与图文详情</div>
            </div>
            <strong className="text-xs text-[#1E7A6B] shrink-0">已开启</strong>
          </div>

          <div className="py-2.5 border-t border-[#EEF1EE] flex items-center gap-3 text-[13px]">
            <span className="h-5 w-5 rounded-[6px] bg-[#E2F1ED] text-[#1E7A6B] flex items-center justify-center shrink-0">
              <Check className="h-3.5 w-3.5" />
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-[#17232E]">搜索与话题浏览</div>
              <div className="text-[11px] text-[#8B99A2]">关键词搜索、垂直赛道轮换</div>
            </div>
            <strong className="text-xs text-[#1E7A6B] shrink-0">已开启</strong>
          </div>

          <div className="py-2.5 border-t border-[#EEF1EE] flex items-center gap-3 text-[13px]">
            <span
              className={`h-5 w-5 rounded-[6px] flex items-center justify-center shrink-0 text-xs font-bold ${
                authScopes.interact
                  ? 'bg-[#E2F1ED] text-[#1E7A6B]'
                  : 'bg-[#ECEFEC] text-[#8B99A2]'
              }`}
            >
              {authScopes.interact ? <Check className="h-3.5 w-3.5" /> : '–'}
            </span>
            <div className="flex-1 min-w-0">
              <div className="font-medium text-[#17232E]">互动动作</div>
              <div className="text-[11px] text-[#8B99A2]">点赞、收藏、评论、关注</div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClose();
                onGoToInteractAuth();
              }}
              className={`text-xs font-semibold shrink-0 hover:underline ${
                authScopes.interact ? 'text-[#1E7A6B]' : 'text-[#D7263D]'
              }`}
            >
              {authScopes.interact ? '已解锁 ›' : '默认锁定 ›'}
            </button>
          </div>
        </div>

        {/* Self-Use Notes Card */}
        <div className="bg-white border border-[#E3E7E3] rounded-[16px] p-4 space-y-2 text-xs text-[#17232E]">
          <div className="text-[13px] font-bold">自用说明</div>
          <div className="flex items-start gap-2.5">
            <span className="h-4 w-4 rounded-[5px] bg-[#1E7A6B] text-white inline-flex items-center justify-center shrink-0 mt-0.5">
              <Check className="h-3 w-3" />
            </span>
            <span>当前为个人自用版本，无商用授权、有效期或账号备案限制</span>
          </div>
          <div className="flex items-start gap-2.5">
            <span className="h-4 w-4 rounded-[5px] bg-[#1E7A6B] text-white inline-flex items-center justify-center shrink-0 mt-0.5">
              <Check className="h-3 w-3" />
            </span>
            <span>浏览时长默认不限，如有需要可在「节奏与上限」里随时自定义时长或滑动上限</span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="w-full h-11 rounded-[14px] bg-[#D7263D] text-white text-sm font-semibold hover:bg-[#BE1F34] transition-colors"
        >
          确认并返回控制台
        </button>
      </div>
    </div>
  );
}
