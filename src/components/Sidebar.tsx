import React from 'react';
import {
  BarChart2,
  Briefcase,
  Shield,
  Users,
  Building2,
  Settings,
  ShieldAlert,
  Lock,
  Smartphone,
  Monitor,
  Laptop,
  X,
} from 'lucide-react';
import { useTheme, NavTabId, ViewMode } from '../context/ThemeContext';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  positionsCount: number;
  portfoliosCount: number;
  emergencyStop: boolean;
  onPanicStop: () => void;
  onResumeEmergency: () => void;
  onOpenNativeApps?: () => void;
  onLockSession?: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  positionsCount,
  portfoliosCount,
  emergencyStop,
  onPanicStop,
  onResumeEmergency,
  onOpenNativeApps,
  onLockSession,
  mobileOpen = false,
  onCloseMobile,
}) => {
  const {
    isLight,
    isMobileLayout,
    viewMode,
    setViewMode,
    sidebarClass,
    borderClass,
    textPrimary,
    textSecondary,
    textMuted,
  } = useTheme();

  const navItems: Array<{
    id: NavTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'terminal',
      label: 'Trading Chart',
      icon: <BarChart2 className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'positions',
      label: 'Trade Activity',
      icon: <Briefcase className="w-[18px] h-[18px] shrink-0" />,
      badge: positionsCount > 0 ? positionsCount : undefined,
    },
    {
      id: 'risk',
      label: 'Portfolio',
      icon: <Shield className="w-[18px] h-[18px] shrink-0" />,
    },
    {
      id: 'members',
      label: 'Members',
      icon: <Users className="w-[18px] h-[18px] shrink-0" />,
      badge: portfoliosCount > 0 ? portfoliosCount : undefined,
    },
    {
      id: 'portfolios',
      label: 'Broker Account',
      icon: <Building2 className="w-[18px] h-[18px] shrink-0" />,
      badge: portfoliosCount > 0 ? portfoliosCount : undefined,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-[18px] h-[18px] shrink-0" />,
    },
  ];

  const handleSelectTab = (tab: NavTabId) => {
    setActiveTab(tab);
    if (onCloseMobile) onCloseMobile();
  };

  const viewModes: Array<{ id: ViewMode; label: string; icon: React.ReactNode }> = [
    { id: 'auto', label: 'Auto', icon: <Laptop className="w-3 h-3" /> },
    { id: 'mobile', label: 'Mobile', icon: <Smartphone className="w-3 h-3" /> },
    { id: 'desktop', label: 'Desktop', icon: <Monitor className="w-3 h-3" /> },
  ];

  const renderSidebarBody = () => (
    <div className={`h-full flex flex-col justify-between select-none ${sidebarClass}`}>
      {/* Primary Vertical Menu */}
      <nav aria-label="Main Terminal Navigation" className="py-2.5 px-2 space-y-0.5 overflow-y-auto">
        {navItems.map(item => {
          const isActive =
            activeTab === item.id ||
            (item.id === 'terminal' && (activeTab === 'overview' || activeTab === 'instruments')) ||
            (item.id === 'positions' && (activeTab === 'orders' || activeTab === 'history'));

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelectTab(item.id)}
              className={`w-full h-10 px-3 rounded-lg text-[13px] font-medium flex items-center justify-between gap-2 transition-colors whitespace-nowrap touch-manipulation cursor-pointer ${
                isActive
                  ? isLight
                    ? 'bg-[#b07d56]/12 text-[#8d5d39] font-semibold'
                    : 'bg-[#b07d56]/18 text-[#d8a77e] font-semibold'
                  : isLight
                  ? `${textPrimary} hover:bg-gray-100`
                  : `${textSecondary} hover:bg-white/[0.06] hover:text-white`
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <span
                  className={
                    isActive
                      ? isLight
                        ? 'text-[#9a6740]'
                        : 'text-[#d8a77e]'
                      : isLight
                      ? 'text-gray-700'
                      : 'text-gray-400'
                  }
                >
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    isActive
                      ? isLight
                        ? 'text-[#8d5d39]'
                        : 'text-[#d8a77e]'
                      : textMuted
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Anchored Display Mode, PWA Install, Safety & Session Actions */}
      <div className={`p-2 border-t space-y-1.5 ${borderClass}`}>
        {/* Auto / Mobile / Desktop Display Switch */}
        <div className="px-1">
          <div className={`text-[10px] font-medium mb-1 ${textMuted}`}>Display Mode</div>
          <div
            className={`grid grid-cols-3 gap-0.5 p-0.5 rounded-lg border ${
              isLight ? 'bg-gray-100 border-gray-200' : 'bg-[#050608] border-[#1f242d]'
            }`}
          >
            {viewModes.map(m => {
              const active = viewMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setViewMode(m.id);
                    if (onCloseMobile) onCloseMobile();
                  }}
                  title={`Switch to ${m.label} display mode`}
                  className={`h-7 rounded-md text-[10px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer ${
                    active
                      ? isLight
                        ? 'bg-white text-gray-900 shadow-xs'
                        : 'bg-[#1a1f29] text-white'
                      : textMuted
                  }`}
                >
                  {m.icon}
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="px-1">
          <PWAInstallButton compact />
        </div>

        {!emergencyStop ? (
          <button
            type="button"
            onClick={() => {
              onPanicStop();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Emergency Stop (Halts all manual and autonomous trading)"
            className={`w-full h-9 px-3 rounded-lg text-[13px] font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer ${
              isLight
                ? 'text-rose-700 hover:bg-rose-50'
                : 'text-rose-400 hover:bg-rose-500/10'
            }`}
          >
            <ShieldAlert className="w-[17px] h-[17px] shrink-0" />
            <span>Emergency Stop</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              onResumeEmergency();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Resume trading and clear emergency stop"
            className="w-full h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[12px] font-semibold flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Shield className="w-4 h-4 shrink-0" />
            <span>Resume Trading</span>
          </button>
        )}

        {onOpenNativeApps && (
          <button
            type="button"
            onClick={() => {
              onOpenNativeApps();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Install Native Apps for Desktop, iPad, iPhone & Android"
            className={`w-full h-9 px-3 rounded-lg text-[13px] font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer ${
              isLight
                ? `${textSecondary} hover:bg-gray-100 hover:text-gray-900`
                : `${textSecondary} hover:bg-white/[0.06] hover:text-white`
            }`}
          >
            <Smartphone className="w-[17px] h-[17px] shrink-0 opacity-80" />
            <span>Apps</span>
          </button>
        )}

        {onLockSession && (
          <button
            type="button"
            onClick={() => {
              onLockSession();
              if (onCloseMobile) onCloseMobile();
            }}
            title="Lock Terminal & Revoke Current Session"
            className={`w-full h-9 px-3 rounded-lg text-[13px] font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap cursor-pointer ${
              isLight
                ? `${textSecondary} hover:bg-gray-100 hover:text-gray-900`
                : `${textSecondary} hover:bg-white/[0.06] hover:text-white`
            }`}
          >
            <Lock className="w-[17px] h-[17px] shrink-0 opacity-80" />
            <span>Lock</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Vertical Left Sidebar (rendered whenever Desktop Layout is active) */}
      {!isMobileLayout && (
        <aside className="w-[180px] shrink-0 h-full overflow-hidden">
          {renderSidebarBody()}
        </aside>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className={`relative z-10 w-[240px] max-w-[82vw] h-full flex flex-col shadow-2xl ${sidebarClass}`}>
            <div className={`h-12 px-3 flex items-center justify-between border-b ${borderClass}`}>
              <div className="flex items-center gap-2">
                <img
                  src="/pwa-192x192.png"
                  alt="YouTra"
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded object-cover"
                />
                <div className="flex flex-col leading-tight">
                  <span className={`font-bold text-sm tracking-tight leading-none ${textPrimary}`}>YouTra</span>
                  <span className={`text-[10px] font-medium leading-tight mt-0.5 ${isLight ? 'text-gray-600' : 'text-[#d8a77e]'}`}>
                    Multi Portfolio Bot
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation menu"
                className={`p-1.5 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-gray-100 text-gray-600' : 'hover:bg-white/10 text-gray-300'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">{renderSidebarBody()}</div>
          </aside>
        </div>
      )}
    </>
  );
};
