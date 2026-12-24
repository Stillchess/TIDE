import {
  Home,
  Compass,
  Gauge,
  ShieldAlert,
  PlayCircle,
  FileText,
  Bell,
  Smartphone,
  MonitorSmartphone,
  X,
} from 'lucide-react';
import { AuthScopes, TideNavTab } from '../engine/types';
import { TideLogoMark } from './TidePrimitives';

interface SidebarProps {
  activeTab: TideNavTab;
  onSelectTab: (tab: TideNavTab) => void;
  authScopes: AuthScopes;
  connectedDeviceLabel?: string | null;
  pendingAlertCount: number;
  ungrantedPermCount: number;
  onOpenAuthModal: () => void;
  mobileDrawerOpen: boolean;
  onCloseMobileDrawer: () => void;
}

const DESKTOP_NAV: { id: TideNavTab; label: string; icon: typeof Home }[] = [
  { id: 'overview', label: '今日概览', icon: Home },
  { id: 'simulator', label: '真机测试', icon: MonitorSmartphone },
  { id: 'niche', label: '赛道与词库', icon: Compass },
  { id: 'pace', label: '节奏与上限', icon: Gauge },
  { id: 'interact', label: '互动授权', icon: ShieldAlert },
  { id: 'live', label: '运行与悬浮窗', icon: PlayCircle },
  { id: 'logs', label: '审计日志', icon: FileText },
  { id: 'alerts', label: '告警与权限', icon: Bell },
  { id: 'devices', label: '设备与合规', icon: Smartphone },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  authScopes,
  connectedDeviceLabel,
  pendingAlertCount,
  ungrantedPermCount,
  onOpenAuthModal,
  mobileDrawerOpen,
  onCloseMobileDrawer,
}: SidebarProps) {
  const darkRail = (
    <div className="flex h-full flex-col bg-[#17232E] text-white px-4 py-6 select-none">
      {/* Brand header matching W1 */}
      <div className="flex items-center justify-between px-2 pb-6">
        <div className="flex items-center gap-2.5">
          <TideLogoMark size={30} />
          <span className="font-serif text-[22px] font-bold tracking-[0.1em] text-white whitespace-nowrap shrink-0">
            潮汐
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobileDrawer}
          aria-label="关闭侧边导航"
          className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-lg text-white/60 hover:bg-white/10 hover:text-white transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="主导航" className="flex-1 space-y-0.5 overflow-y-auto tide-scroll">
        {DESKTOP_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          const badge =
            item.id === 'alerts' && pendingAlertCount + ungrantedPermCount > 0
              ? pendingAlertCount
              : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobileDrawer();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[10px] text-[13px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5ED9BF]/60 ${
                isActive
                  ? 'bg-white/12 text-white font-semibold'
                  : 'text-white/65 hover:bg-white/[0.06] hover:text-white font-normal'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <Icon className="h-4 w-4 shrink-0 opacity-85" aria-hidden="true" />
                <span>{item.label}</span>
              </span>
              {item.id === 'simulator' && (
                <span
                  className={`text-[10px] font-medium ${
                    connectedDeviceLabel ? 'text-[#5ED9BF]' : 'text-white/45'
                  }`}
                >
                  {connectedDeviceLabel ? '已连机' : 'ADB'}
                </span>
              )}
              {badge !== null && badge > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#F08A97] font-semibold">
                  {badge}
                </span>
              )}
              {item.id === 'interact' && !authScopes.interact && (
                <span className="text-[10px] text-white/40">锁定</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Auth Dossier Card (exact W1 .w-auth) */}
      <button
        type="button"
        onClick={() => {
          onOpenAuthModal();
          onCloseMobileDrawer();
        }}
        className="mt-4 w-full text-left border border-white/15 hover:border-white/30 bg-white/[0.03] hover:bg-white/[0.06] rounded-[14px] p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5ED9BF]/60"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#5ED9BF]">授权有效</span>
          <span className="text-[11px] text-white/45">查看 ›</span>
        </div>
        <div className="mt-1.5 font-mono text-[11px] leading-relaxed text-white/60 tabular-nums">
          <div>{authScopes.authCode}</div>
          <div>
            观看 · 搜索 · {authScopes.interact ? '含互动' : '无互动'}
          </div>
          <div>至 2027-05-31</div>
        </div>
      </button>
    </div>
  );

  // Mobile 5-tab bottom navigation including Real-Device Simulator
  const mobilePrimaryTab =
    activeTab === 'simulator'
      ? 'simulator'
      : activeTab === 'logs'
        ? 'logs'
        : activeTab === 'alerts'
          ? 'alerts'
          : activeTab === 'devices'
            ? 'devices'
            : 'overview';

  return (
    <>
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:block lg:w-[228px] lg:shrink-0 sticky top-0 h-screen">
        {darkRail}
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="关闭导航遮罩"
            onClick={onCloseMobileDrawer}
            className="fixed inset-0 bg-[#17232E]/45 backdrop-blur-[1px]"
          />
          <div className="relative z-10 w-[256px] max-w-[82vw] h-full shadow-2xl">
            {darkRail}
          </div>
        </div>
      )}

      {/* Mobile Bottom 5-Tab Bar (compact <= 15% viewport height) */}
      <nav
        aria-label="移动端快捷导航"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[62px] bg-white/95 backdrop-blur-xs border-t border-[#E3E7E3] grid grid-cols-5 items-center px-1"
      >
        {[
          { id: 'overview' as TideNavTab, label: '首页', icon: Home },
          { id: 'simulator' as TideNavTab, label: '真机', icon: MonitorSmartphone },
          { id: 'logs' as TideNavTab, label: '日志', icon: FileText },
          { id: 'alerts' as TideNavTab, label: '告警', icon: Bell },
          { id: 'devices' as TideNavTab, label: '我的', icon: Smartphone },
        ].map((item) => {
          const Icon = item.icon;
          const active = mobilePrimaryTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 h-12 rounded-lg text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                active ? 'text-[#D7263D]' : 'text-[#8B99A2] hover:text-[#17232E]'
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
