import {
  Home,
  SlidersHorizontal,
  FileText,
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
  { id: 'simulator', label: '真机实控', icon: MonitorSmartphone },
  { id: 'overview', label: '浏览复盘', icon: Home },
  { id: 'strategy', label: '策略配置', icon: SlidersHorizontal },
  { id: 'logs', label: '日志与告警', icon: FileText },
  { id: 'devices', label: '设备与导出', icon: Smartphone },
];

function resolvePrimaryTab(tab: TideNavTab): TideNavTab {
  if (tab === 'live') return 'simulator';
  if (tab === 'niche' || tab === 'pace' || tab === 'interact') return 'strategy';
  if (tab === 'alerts') return 'logs';
  return tab;
}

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
  const primaryActive = resolvePrimaryTab(activeTab);

  const darkRail = (
    <div className="flex h-full flex-col bg-[#17232E] text-white px-4 py-6 select-none">
      {/* Brand header */}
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

      {/* Streamlined 5-Core-Workspace Navigation */}
      <nav aria-label="主导航" className="flex-1 space-y-1 overflow-y-auto tide-scroll">
        {DESKTOP_NAV.map((item) => {
          const Icon = item.icon;
          const isActive = primaryActive === item.id;
          const alertCount =
            item.id === 'logs' && pendingAlertCount > 0 ? pendingAlertCount : null;

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobileDrawer();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-[10px] text-[13.5px] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5ED9BF]/60 ${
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
              {alertCount !== null && (
                <span className="font-mono text-[11px] tabular-nums text-[#F08A97] font-semibold">
                  {alertCount}
                </span>
              )}
              {item.id === 'logs' && alertCount === null && ungrantedPermCount > 0 && (
                <span className="text-[10px] text-white/40">待检</span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Self-Use Mode Card */}
      <button
        type="button"
        onClick={() => {
          onOpenAuthModal();
          onCloseMobileDrawer();
        }}
        className="mt-4 w-full text-left border border-white/15 hover:border-white/30 bg-white/[0.03] hover:bg-white/[0.06] rounded-[14px] p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5ED9BF]/60"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-[#5ED9BF]">个人自用模式</span>
          <span className="text-[11px] text-white/45">查看 ›</span>
        </div>
        <div className="mt-1.5 text-[11px] leading-relaxed text-white/60">
          <div>非商用 · 本机直连</div>
          <div>
            观看 · 搜索 · {authScopes.interact ? '含互动' : '无互动'}
          </div>
          <div>不限时长</div>
        </div>
      </button>
    </div>
  );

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

      {/* Mobile Bottom 5-Tab Bar matching the 5 core workspaces */}
      <nav
        aria-label="移动端快捷导航"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-[62px] bg-white/95 backdrop-blur-xs border-t border-[#E3E7E3] grid grid-cols-5 items-center px-1"
      >
        {[
          { id: 'simulator' as TideNavTab, label: '实控', icon: MonitorSmartphone },
          { id: 'overview' as TideNavTab, label: '复盘', icon: Home },
          { id: 'strategy' as TideNavTab, label: '策略', icon: SlidersHorizontal },
          { id: 'logs' as TideNavTab, label: '日志', icon: FileText },
          { id: 'devices' as TideNavTab, label: '设备', icon: Smartphone },
        ].map((item) => {
          const Icon = item.icon;
          const active = primaryActive === item.id;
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
