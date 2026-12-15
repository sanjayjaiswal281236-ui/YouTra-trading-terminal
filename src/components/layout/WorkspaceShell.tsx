import React, { useState } from 'react';
import {
  LayoutDashboard,
  LineChart,
  ArrowLeftRight,
  Settings,
  ShieldCheck,
  Search,
  Sun,
  Moon,
  AlertOctagon,
  ChevronDown,
  Check,
  Building2,
} from 'lucide-react';
import { NavTabId, useTheme } from '../../context/ThemeContext';
import { SupportedBrokerType, PortfolioAccount, SymbolMarket } from '../../types/trading';
import {
  ALL_BROKERS,
  getBrokerDisplayLabel,
  getBrokerShortLabel,
  resolvePortfolioBroker,
} from '../../utils/brokerScope';

interface WorkspaceShellProps {
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (b: SupportedBrokerType) => void;
  portfolios: PortfolioAccount[];
  symbols: Record<string, SymbolMarket>;
  isAdmin?: boolean;
  onPanicStop: () => void;
  onOpenSearchModal: () => void;
  children: React.ReactNode;
}

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  activeTab,
  setActiveTab,
  activeBroker,
  onChangeActiveBroker,
  portfolios,
  isAdmin = false,
  onPanicStop,
  onOpenSearchModal,
  children,
}) => {
  const { isLight, toggleTheme, isMobileLayout } = useTheme();
  const [brokerMenuOpen, setBrokerMenuOpen] = useState<boolean>(false);

  const activePortfolios = portfolios.filter(
    p => resolvePortfolioBroker(p.brokerType) === activeBroker
  );
  const isConnected = activePortfolios.some(p => p.connected && !p.manuallyDisconnected);
  const primaryPort = activePortfolios.find(p => p.connected && !p.manuallyDisconnected) || activePortfolios[0];

  const navItems: Array<{ id: NavTabId; label: string; shortLabel: string; icon: React.ReactNode }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      shortLabel: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'chart',
      label: 'Trading Chart',
      shortLabel: 'Chart',
      icon: <LineChart className="w-4 h-4" />,
    },
    {
      id: 'trades',
      label: 'Trades',
      shortLabel: 'Trades',
      icon: <ArrowLeftRight className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      shortLabel: 'Settings',
      icon: <Settings className="w-4 h-4" />,
    },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'admin',
      label: 'Admin',
      shortLabel: 'Admin',
      icon: <ShieldCheck className="w-4 h-4" />,
    });
  }

  const currentNavTab: NavTabId =
    activeTab === 'watchlist' || activeTab === 'trade'
      ? 'dashboard'
      : activeTab === 'broker' || activeTab === 'profile'
      ? 'settings'
      : activeTab;

  return (
    <div className="h-terminal-viewport w-screen overflow-hidden flex bg-slate-50 dark:bg-[#0A0D18] text-slate-900 dark:text-slate-100 font-sans select-none antialiased">
      {/* 1. Left Sidebar (Desktop / Wide Viewports when !isMobileLayout) */}
      {!isMobileLayout && (
        <aside className="flex flex-col w-60 shrink-0 bg-white dark:bg-[#0E1220] border-r border-slate-200 dark:border-[#1C2237] z-20 justify-between">
          <div className="flex flex-col space-y-4 p-4">
            {/* Logo & Brand Header */}
            <div
              onClick={() => setActiveTab('dashboard')}
              className="flex items-center gap-3 cursor-pointer group px-2 py-1"
            >
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center shadow-lg shadow-indigo-600/30 text-white shrink-0 group-hover:scale-105 transition-transform">
                <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                  <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
                </svg>
              </div>
              <div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white tracking-tight flex items-center gap-1.5 leading-none">
                  <span>YouTra</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-[#8B93B2] font-medium tracking-tight mt-1">
                  Multi Portfolio Bot
                </div>
              </div>
            </div>

            {/* Section: WORKSPACE */}
            <div className="space-y-1 pt-2">
              <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-slate-400 dark:text-[#6B7494] px-3 pb-1">
                WORKSPACE
              </div>
              {navItems.map(item => {
                const isActive = currentNavTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`w-full h-10 px-3.5 rounded-xl text-xs font-semibold flex items-center gap-3 transition cursor-pointer ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-[#24243B] dark:text-white dark:border-indigo-500/30 shadow-xs'
                        : 'text-slate-600 hover:text-slate-950 hover:bg-slate-100 dark:text-[#8B93B2] dark:hover:text-white dark:hover:bg-[#1A2035]'
                    }`}
                  >
                    <span className={isActive ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-500 dark:text-[#8B93B2]'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom Workspace Status Card */}
          <div className="p-4 border-t border-slate-200 dark:border-[#1C2237] space-y-2">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#141827] border border-slate-200 dark:border-[#222942] space-y-2 text-xs">
              <div className="flex items-center gap-2">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isConnected ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-amber-400'
                  }`}
                />
                <span className="font-bold text-slate-900 dark:text-white truncate">
                  {isConnected
                    ? `${getBrokerDisplayLabel(activeBroker)} workspace`
                    : `${getBrokerDisplayLabel(activeBroker)} offline`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-[#8B93B2] leading-tight truncate">
                {isConnected
                  ? `${primaryPort?.name || 'Live account'} connected`
                  : 'Connect broker credentials to trade live.'}
              </p>
              <div className="pt-1.5 flex flex-col gap-1 border-t border-slate-200 dark:border-[#1F263E] text-[11px]">
                <button
                  type="button"
                  onClick={() => setActiveTab('dashboard')}
                  className="text-left text-slate-600 hover:text-indigo-600 dark:text-[#8B93B2] dark:hover:text-indigo-400 font-semibold cursor-pointer"
                >
                  Back to home &gt;
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('broker')}
                  className="text-left text-slate-600 hover:text-indigo-600 dark:text-[#8B93B2] dark:hover:text-indigo-400 font-semibold cursor-pointer"
                >
                  Broker accounts &gt;
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* 2. Main Content Container (Auto-detects phone, tablet, desktop) */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Top Header Bar */}
        <header className="shrink-0 h-12 bg-white dark:bg-[#0E1220] border-b border-slate-200 dark:border-[#1C2237] px-3 sm:px-5 flex items-center justify-between gap-2 sm:gap-3 z-10">
          {/* Mobile Brand Mark (shown when sidebar is hidden) */}
          {isMobileLayout && (
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className="w-8 h-8 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-500 flex items-center justify-center shadow-md shadow-indigo-600/25 text-white shrink-0 cursor-pointer"
              title="YouTra Home"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5" />
              </svg>
            </button>
          )}

          {/* Left: Search Bar Trigger */}
          <div className="flex-1 min-w-0 max-w-md">
            <button
              type="button"
              onClick={onOpenSearchModal}
              className="w-full h-9 px-2.5 sm:px-3.5 rounded-xl bg-slate-100 dark:bg-[#141827] border border-slate-200 dark:border-[#222942] text-xs text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white hover:border-indigo-500/50 flex items-center gap-2 cursor-pointer transition min-w-0"
            >
              <Search className="w-3.5 h-3.5 opacity-70 shrink-0" />
              <span className="truncate">Find an instrument</span>
            </button>
          </div>

          {/* Right: Broker Switcher + Theme Toggle + Emergency Stop */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Broker Dropdown Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setBrokerMenuOpen(prev => !prev)}
                className="h-9 px-2 sm:px-3 rounded-xl bg-slate-100 dark:bg-[#141827] border border-slate-200 dark:border-[#222942] text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5 hover:border-indigo-500/50 cursor-pointer transition whitespace-nowrap"
              >
                <Building2 className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span className="sm:hidden">{getBrokerShortLabel(activeBroker)}</span>
                <span className="hidden sm:inline">{getBrokerDisplayLabel(activeBroker)}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-70 shrink-0" />
              </button>
              {brokerMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setBrokerMenuOpen(false)}
                  />
                  <div className="absolute right-0 top-10 z-50 w-44 rounded-xl bg-white dark:bg-[#181E32] border border-slate-200 dark:border-[#2C3452] shadow-2xl py-1 text-xs">
                    {ALL_BROKERS.map(b => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          onChangeActiveBroker(b);
                          setBrokerMenuOpen(false);
                        }}
                        className={`w-full px-3.5 py-2 text-left font-semibold flex items-center justify-between hover:bg-indigo-50 dark:hover:bg-[#232946] cursor-pointer ${
                          activeBroker === b
                            ? 'text-indigo-600 dark:text-indigo-400 font-bold'
                            : 'text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <span>{getBrokerDisplayLabel(b)}</span>
                        {activeBroker === b && <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Theme Toggle Pill */}
            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#141827] border border-slate-200 dark:border-[#222942] flex items-center justify-center text-slate-600 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white transition cursor-pointer shrink-0"
              title={isLight ? 'Switch to dark mode' : 'Switch to light mode'}
              aria-label="Toggle theme"
            >
              {isLight ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-indigo-400" />}
            </button>

            {/* Emergency Stop Button */}
            <button
              type="button"
              onClick={onPanicStop}
              className="h-9 px-2.5 sm:px-3.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs shrink-0"
            >
              <AlertOctagon className="w-3.5 h-3.5 shrink-0" />
              <span>Stop</span>
            </button>
          </div>
        </header>

        {/* View Content Viewport */}
        <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-y-auto px-3 sm:px-5 py-2 sm:py-2.5">
          {children}
        </main>

        {/* 3. Mobile / Tablet Bottom Navigation Bar */}
        {isMobileLayout && (
          <nav
            aria-label="Mobile Bottom Navigation"
            className="shrink-0 min-h-14 bg-white/95 dark:bg-[#0E1220]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#1C2237] grid grid-cols-4 px-1.5 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] z-30"
          >
            {navItems.slice(0, 4).map(item => {
              const isActive = currentNavTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex flex-col items-center justify-center gap-1 py-1 rounded-xl cursor-pointer transition ${
                    isActive
                      ? 'text-indigo-600 dark:text-indigo-400 font-bold'
                      : 'text-slate-500 dark:text-[#8B93B2] hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span>{item.icon}</span>
                  <span className="text-[10px] leading-none">{item.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
};
