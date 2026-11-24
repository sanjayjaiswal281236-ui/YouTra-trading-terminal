import React from 'react';
import { BarChart2, Briefcase, Users, Building2, Settings } from 'lucide-react';
import { NavTabId, useTheme } from '../context/ThemeContext';

interface MobileBottomNavProps {
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  positionsCount: number;
  membersCount: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  setActiveTab,
  positionsCount,
  membersCount,
}) => {
  const { isLight, borderClass } = useTheme();

  const items: Array<{
    id: NavTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'terminal',
      label: 'Chart',
      icon: <BarChart2 className="w-[18px] h-[18px]" />,
    },
    {
      id: 'positions',
      label: 'Trades',
      icon: <Briefcase className="w-[18px] h-[18px]" />,
      badge: positionsCount > 0 ? positionsCount : undefined,
    },
    {
      id: 'members',
      label: 'Members',
      icon: <Users className="w-[18px] h-[18px]" />,
      badge: membersCount > 0 ? membersCount : undefined,
    },
    {
      id: 'portfolios',
      label: 'Broker',
      icon: <Building2 className="w-[18px] h-[18px]" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-[18px] h-[18px]" />,
    },
  ];

  return (
    <nav
      aria-label="Mobile Navigation"
      className={`shrink-0 z-40 border-t select-none pb-[env(safe-area-inset-bottom)] ${borderClass} ${
        isLight ? 'bg-white/95 backdrop-blur-md' : 'bg-[#090b0f]/95 backdrop-blur-md'
      }`}
    >
      <div className="grid grid-cols-5 h-[54px]">
        {items.map(item => {
          const isActive =
            activeTab === item.id ||
            (item.id === 'terminal' && (activeTab === 'overview' || activeTab === 'instruments')) ||
            (item.id === 'positions' && (activeTab === 'orders' || activeTab === 'history'));

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 touch-manipulation transition-colors cursor-pointer ${
                isActive
                  ? isLight
                    ? 'text-[#8d5d39]'
                    : 'text-[#d8a77e]'
                  : isLight
                  ? 'text-gray-500'
                  : 'text-gray-400'
              }`}
            >
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-[2px] rounded-full bg-[#b07d56]" />
              )}
              <span className="relative">
                {item.icon}
                {item.badge !== undefined && (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-emerald-600 text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] leading-none ${isActive ? 'font-bold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
