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
  X,
  ExternalLink,
} from 'lucide-react';
import { NavTabId, useTheme } from '../../context/ThemeContext';
import { SupportedBrokerType, PortfolioAccount, SymbolMarket, SymbolEpic } from '../../types/trading';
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
  symbols,
  isAdmin = false,
  onPanicStop,
  onOpenSearchModal,
  children,
}) => {
  const { isLight, toggleTheme } = useTheme();
  const [brokerMenuOpen, setBrokerMenuOpen] = useState<boolean>(false);

  const activePortfolios = portfolios.filter(
    p => resolvePortfolioBroker(p.brokerType) === activeBroker
  );
  const isConnected = activePortfolios.some(p => p.connected && !p.manuallyDisconnected);
  const primaryPort = activePortfolios.find(p => p.connected && !p.manuallyDisconnected) || activePortfolios[0];

  const navItems: Array<{ id: NavTabId; label: string; icon: React.ReactNode }> = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: <LayoutDashboard className="w-4 h-4" />,
    },
    {
      id: 'chart',
      label: 'Trading Chart',
      icon: <LineChart className="w-4 h-4" />,
    },
    {
      id: 'trades',
      label: 'Trades',
      icon: <ArrowLeftRight className="w-4 h-4" />,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-4 h-4" />,
    },
  ];

  if (isAdmin) {
    navItems.push({
      id: 'admin',
      label: 'Admin',
      icon: <ShieldCheck className="w-4 h-4" />,
    });
  }

  // Determine current active selection in sidebar
  const currentNavTab: NavTabId =
    activeTab === 'watchlist' || activeTab === 'trade'
      ? 'dashboard'
      : activeTab === 'broker' || activeTab === 'profile'
      ? 'settings'
      : activeTab;

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[#0A0D18] text-slate-100 font-sans select-none antialiased">
      {/* 1. Left Sidebar (Desktop / Large Screens >= 1024px) */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 bg-[#0E1220] border-r border-[#1C2237] z-20 justify-between">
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
              <div className="text-base font-extrabold text-white tracking-tight flex items-center gap-1.5 leading-none">
                <span>YouTra</span>
              </div>
              <div className="text-[11px] text-[#8B93B2] font-medium tracking-tight mt-1">
                Multi Portfolio Bot
              </div>
            </div>
          </div>

          {/* Section: WORKSPACE */}
          <div className="space-y-1 pt-2">
            <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-[#6B7494] px-3 pb-1">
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
                      ? 'bg-[#24243B] text-white border border-indigo-500/30 shadow-xs'
                      : 'text-[#8B93B2] hover:text-white hover:bg-[#1A2035]'
                  }`}
                >
                  <span className={isActive ? 'text-indigo-400' : 'text-[#8B93B2]'}>
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Bottom Workspace Status Card */}
        <div className="p-4 border-t border-[#1C2237] space-y-2">
          <div className="p-3.5 rounded-xl bg-[#141827] border border-[#222942] space-y-2 text-xs">
            <div className="flex items-center gap-2">
              <span
                className={`w-2 h-2 rounded-full ${
                  isConnected ? 'bg-emerald-400 shadow-[0_0_8px_#34D399]' : 'bg-amber-400'
                }`}
              />
              <span className="font-bold text-white">
                {isConnected
                  ? `${getBrokerDisplayLabel(activeBroker)} workspace`
                  : 'Demo workspace'}
              </span>
            </div>
            <p className="text-[11px] text-[#8B93B2] leading-tight">
              {isConnected
                ? `${primaryPort?.name || 'LIVE'} connected`
                : 'No live broker connection.'}
            </p>
            <div className="pt-1.5 flex flex-col gap-1 border-t border-[#1F263E] text-[11px]">
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="text-left text-[#8B93B2] hover:text-indigo-400 font-semibold cursor-pointer"
              >
                Back to home &gt;
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('broker')}
                className="text-left text-[#8B93B2] hover:text-indigo-400 font-semibold cursor-pointer"
              >
                Broker accounts &gt;
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* 2. Main Content Container (Auto-detecting screen size) */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden">
        {/* Top Header Bar across all views */}
        <header className="shrink-0 h-14 bg-[#0E1220] border-b border-[#1C2237] px-4 sm:px-6 flex items-center justify-between gap-3 z-10">
          {/* Left: Search Bar input */}
          <div className="flex-1 max-w-md">
            <button
              type="button"
              onClick={onOpenSearchModal}
              className="w-full h-9 px-3.5 rounded-xl bg-[#141827] border border-[#222942] text-xs text-[#8B93B2] hover:text-white hover:border-indigo-500/50 flex items-center gap-2.5 cursor-pointer transition"
            >
              <Search className="w-3.5 h-3.5 opacity-70" />
              <span>Find an instrument</span>
            </button>
          </div>

          {/* Right: Broker Switcher + Theme Toggle + Emergency Stop */}
          <div className="flex items-center gap-2.5">
            {/* Broker Dropdown Pill */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setBrokerMenuOpen(!brokerMenuOpen)}
                className="h-9 px-3 rounded-xl bg-[#141827] border border-[#222942] text-xs font-bold text-white flex items-center gap-2 hover:border-indigo-500/50 cursor-pointer transition"
              >
                <Building2 className="w-3.5 h-3.5 text-indigo-400" />
                <span>{getBrokerDisplayLabel(activeBroker)}</span>
                <ChevronDown className="w-3.5 h-3.5 opacity-70" />
              </button>
              {brokerMenuOpen && (
                <div className="absolute right-0 top-10 z-50 w-44 rounded-xl bg-[#181E32] border border-[#2C3452] shadow-2xl py-1 text-xs">
                  {ALL_BROKERS.map(b => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => {
                        onChangeActiveBroker(b);
                        setBrokerMenuOpen(false);
                      }}
                      className={`w-full px-3.5 py-2 text-left font-semibold flex items-center justify-between hover:bg-[#232946] ${
                        activeBroker === b ? 'text-indigo-400 font-bold' : 'text-slate-300'
                      }`}
                    >
                      <span>{getBrokerDisplayLabel(b)}</span>
                      {activeBroker === b && <Check className="w-3.5 h-3.5 text-indigo-400" />}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Theme Toggle Button */}
            <button
              type="button"
              onClick={toggleTheme}
              className="w-9 h-9 rounded-xl bg-[#141827] border border-[#222942] flex items-center justify-center text-[#8B93B2] hover:text-white transition cursor-pointer"
              title="Toggle theme"
            >
              {isLight ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-400" />}
            </button>

            {/* Emergency Stop Button */}
            <button
              type="button"
              onClick={onPanicStop}
              className="h-9 px-3.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-xs"
            >
              <AlertOctagon className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>
          </div>
        </header>

        {/* View Content Viewport */}
        <main className="flex-1 min-w-0 overflow-y-auto px-3.5 sm:px-6 py-4">
          {children}
        </main>

        {/* 3. Mobile Bottom Navigation Bar (< 1024px / lg:hidden) */}
        <nav
          aria-label="Mobile Bottom Navigation"
          className="lg:hidden shrink-0 h-14 bg-[#0E1220]/95 backdrop-blur-md border-t border-[#1C2237] grid grid-cols-4 px-2 pb-[env(safe-area-inset-bottom)] z-30"
        >
          {navItems.slice(0, 4).map(item => {
            const isActive = currentNavTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 cursor-pointer transition ${
                  isActive ? 'text-indigo-400 font-bold' : 'text-[#8B93B2] hover:text-white'
                }`}
              >
                <span>{item.icon}</span>
                <span className="text-[10px] leading-none">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
