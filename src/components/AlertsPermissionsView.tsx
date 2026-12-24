import { Check } from 'lucide-react';
import { AlertItem, PermissionItem, TideNavTab } from '../engine/types';
import { SemanticStatus } from './TidePrimitives';

interface AlertsPermissionsViewProps {
  alerts: AlertItem[];
  permissions: PermissionItem[];
  onHandleAlert: (id: string, action: 'resolve' | 'dismiss') => void;
  onTogglePermission: (id: string) => void;
  onNavigate: (tab: TideNavTab) => void;
}

export function AlertsPermissionsView({
  alerts,
  permissions,
  onHandleAlert,
  onTogglePermission,
  onNavigate,
}: AlertsPermissionsViewProps) {
  const pendingAlerts = alerts.filter((a) => a.severity !== 'resolved' && !a.dismissed);
  const grantedCount = permissions.filter((p) => p.granted).length;
  const remainingPerm = permissions.length - grantedCount;
  const permPct = Math.round((grantedCount / Math.max(1, permissions.length)) * 100);

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-serif text-2xl font-bold tracking-[0.03em] text-[#17232E]">
          告警中心与运行前权限检查
        </h1>
        <p className="mt-1 text-xs text-[#8B99A2]">
          版本更新预警、分布偏移检测与设备权限逐项引导（告警仅本机推送，不对外发送）
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left: S12 Alert Center */}
        <section aria-label="告警中心" className="xl:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold text-[#17232E]">告警</h2>
            <SemanticStatus tone={pendingAlerts.length > 0 ? 'crimson' : 'teal'}>
              {pendingAlerts.length > 0 ? `${pendingAlerts.length} 条待处理` : '全部已处理'}
            </SemanticStatus>
          </div>

          {alerts.length === 0 ? (
            <div className="bg-white border border-[#E3E7E3] rounded-[18px] p-8 text-center space-y-1.5">
              <p className="text-sm font-semibold text-[#17232E]">当前无真实异常告警</p>
              <p className="text-xs text-[#8B99A2] leading-relaxed">
                当真机触发小红书安全验证、权限被系统拦截（INJECT_EVENTS）或连接断开时，系统会自动在此生成告警并暂停任务。
              </p>
            </div>
          ) : (
            alerts.map((alert) => {
            const isResolved = alert.severity === 'resolved' || alert.dismissed;
            const isHigh = alert.severity === 'high' && !isResolved;

            return (
              <article
                key={alert.id}
                className={`rounded-[18px] border p-4 sm:p-5 transition-opacity ${
                  isHigh
                    ? 'bg-[#FFFBF4] border-[#F0DDBE]'
                    : 'bg-white border-[#E3E7E3]'
                } ${isResolved ? 'opacity-70' : ''}`}
              >
                <div className="flex items-center gap-2.5">
                  <SemanticStatus
                    tone={
                      isResolved
                        ? 'teal'
                        : alert.severity === 'high'
                          ? 'crimson'
                          : 'amber'
                    }
                  >
                    {isResolved ? '已处理' : alert.severity === 'high' ? '高' : '中'}
                  </SemanticStatus>
                  <h3 className="text-[14px] font-bold text-[#17232E] leading-snug">
                    {alert.title}
                  </h3>
                </div>

                <p className="mt-2 text-[12.5px] leading-relaxed text-[#4B5B67]">
                  {alert.handledNote ?? alert.description}
                </p>

                {!isResolved && (
                  <div className="mt-3.5 flex gap-2">
                    {alert.primaryAction && (
                      <button
                        type="button"
                        onClick={() => {
                          if (alert.id === 'al-2') {
                            onNavigate('pace');
                          } else {
                            onHandleAlert(alert.id, 'resolve');
                          }
                        }}
                        className={`flex-1 h-9 rounded-[10px] text-xs font-semibold transition-colors ${
                          isHigh
                            ? 'bg-[#17232E] text-white hover:bg-[#243442]'
                            : 'bg-white border border-[#E3E7E3] text-[#17232E] hover:bg-[#F4F5F2]'
                        }`}
                      >
                        {alert.primaryAction}
                      </button>
                    )}
                    {alert.secondaryAction && (
                      <button
                        type="button"
                        onClick={() => onHandleAlert(alert.id, 'dismiss')}
                        className="flex-1 h-9 rounded-[10px] bg-white border border-[#E3E7E3] text-xs font-semibold text-[#4B5B67] hover:bg-[#F4F5F2] transition-colors"
                      >
                        {alert.secondaryAction}
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })
          )}
        </section>

        {/* Right: S14 6-Step Running Pre-check Permission Guide */}
        <section aria-label="运行前权限引导" className="xl:col-span-6 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-serif text-lg font-bold text-[#17232E]">运行前检查</h2>
            <SemanticStatus tone={remainingPerm === 0 ? 'teal' : 'amber'}>
              {grantedCount} / {permissions.length}
            </SemanticStatus>
          </div>

          <div className="bg-white border border-[#E3E7E3] rounded-[18px] p-5 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <strong className="text-[13px] font-bold text-[#17232E]">
                {remainingPerm === 0 ? '全部运行权限已就绪' : `还需开启 ${remainingPerm} 项`}
              </strong>
              <span className="text-[#8B99A2]">
                {remainingPerm === 0 ? '可稳定后台运行' : '建议全部完成后启动'}
              </span>
            </div>

            <div className="h-1.5 w-full rounded-full bg-[#E6EAE6] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#1E7A6B] transition-all duration-300"
                style={{ width: `${permPct}%` }}
              />
            </div>

            <div className="divide-y divide-[#EEF1EE] pt-1">
              {permissions.map((perm) => (
                <div key={perm.id} className="py-3 flex items-center gap-3">
                  <span
                    className={`h-6 w-6 rounded-full text-xs font-bold flex items-center justify-center shrink-0 ${
                      perm.granted
                        ? 'bg-[#1E7A6B] text-white'
                        : 'bg-[#E3E7E3] text-[#8B99A2]'
                    }`}
                  >
                    {perm.granted ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : perm.step}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-[#17232E]">{perm.title}</div>
                    <div className="text-[11px] text-[#8B99A2] mt-0.5">{perm.description}</div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onTogglePermission(perm.id)}
                    aria-label={`${perm.granted ? '关闭' : '开启'} ${perm.title}`}
                    className={`text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      perm.granted
                        ? 'text-[#1E7A6B] hover:text-[#135A4E]'
                        : 'text-[#D7263D] hover:underline'
                    }`}
                  >
                    {perm.granted ? '已开启' : '去开启 ›'}
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-[14px] bg-[#E2F1ED] p-3.5 text-xs leading-relaxed text-[#135A4E]">
            <strong className="block text-[13px] mb-0.5">为什么要这些权限？</strong>
            无障碍服务用于识别页面和模拟自然滑动；电池白名单与自启动用于保持稳定运行。潮汐不会读取其他任何应用的数据。
          </div>

          <button
            type="button"
            disabled={remainingPerm > 0}
            onClick={() => onNavigate('live')}
            className={`w-full h-11 rounded-[14px] text-sm font-semibold transition-colors ${
              remainingPerm === 0
                ? 'bg-[#D7263D] text-white hover:bg-[#BE1F34]'
                : 'bg-[#C9D0CD] text-white cursor-not-allowed'
            }`}
          >
            {remainingPerm === 0 ? '检查通过，进入运行态' : '全部开启后可一键启动'}
          </button>
        </section>
      </div>
    </div>
  );
}
