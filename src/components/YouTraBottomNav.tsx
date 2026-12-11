import React from 'react';
import { ListFilter, ArrowLeftRight, CandlestickChart, Landmark, UserCircle, ShieldCheck } from 'lucide-react';
import { NavTabId, useTheme } from '../context/ThemeContext';

interface YouTraBottomNavProps {
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  isAdmin: boolean;
}

export const YouTraBottomNav: React.FC<YouTraBottomNavProps> = ({
  activeTab,
  setActiveTab,
  isAdmin,
}) => {
  const { isLight } = useTheme();

  const items: Array<{ id: NavTabId; label: string; icon: React.ReactNode }> = [
    { id: 'watchlist', label: 'Watchlist', icon: <ListFilter className="w-[19px] h-[19px]" strokeWidth={1.9} /> },
    { id: 'trade', label: 'Positions', icon: <ArrowLeftRight className="w-[19px] h-[19px]" strokeWidth={1.9} /> },
    { id: 'chart', label: 'Chart', icon: <CandlestickChart className="w-[19px] h-[19px]" strokeWidth={1.9} /> },
    { id: 'broker', label: 'Broker', icon: <Landmark className="w-[19px] h-[19px]" strokeWidth={1.9} /> },
    { id: 'profile', label: 'Profile', icon: <UserCircle className="w-[19px] h-[19px]" strokeWidth={1.9} /> },
  ];

  if (isAdmin) {
    items.push({
      id: 'admin',
      label: 'Admin',
      icon: <ShieldCheck className="w-[19px] h-[19px]" strokeWidth={1.9} />,
    });
  }

  return (
    <nav
      aria-label="Primary Mobile Navigation"
      className={`shrink-0 z-40 border-t pb-[env(safe-area-inset-bottom)] select-none transition-colors ${
        isLight
          ? 'bg-white/95 backdrop-blur-md border-slate-200'
          : 'bg-[#090c12]/95 backdrop-blur-md border-[#1f2937]'
      }`}
    >
      <div
        className={`max-w-5xl w-full mx-auto px-2 sm:px-5 grid ${
          isAdmin ? 'grid-cols-6' : 'grid-cols-5'
        } h-[56px]`}
      >
        {items.map(item => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[48px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer focus:outline-none ${
                isActive
                  ? isLight
                    ? 'text-slate-950 font-semibold'
                    : 'text-emerald-400 font-semibold'
                  : isLight
                  ? 'text-slate-400 hover:text-slate-700'
                  : 'text-slate-500 hover:text-slate-200'
              }`}
            >
              <span>{item.icon}</span>
              <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
