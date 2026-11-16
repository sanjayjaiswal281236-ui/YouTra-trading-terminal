import React, { useState } from 'react';
import {
  ShieldAlert,
  Activity,
  Zap,
  Smartphone,
  Share2,
  Check,
  Palette,
  BarChart2,
  Briefcase,
  Settings,
  Lock,
  ArrowUpRight,
  Shield,
} from 'lucide-react';
import { PortfolioAccount, Position, SymbolMarket, SymbolEpic } from '../types/trading';
import { useTheme, NavTabId, ThemeId, FontSizeId } from '../context/ThemeContext';
import { useAnimatedNumber } from '../hooks/usePriceFlash';

interface HeaderProps {
  running: boolean;
  globalPaused?: boolean;
  emergencyStop: boolean;
  authStatus?: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  lastAuthError?: string | null;
  onToggleRun: (running: boolean) => void;
  onToggleGlobalPause?: (paused: boolean) => void;
  onPanicStop: () => void;
  onResumeEmergency: () => void;
  portfolios: PortfolioAccount[];
  positions: Position[];
  symbols: Record<string, SymbolMarket>;
  activeTab: NavTabId;
  setActiveTab: (tab: NavTabId) => void;
  onSelectSymbolForChart?: (epic: SymbolEpic) => void;
  connectionDegraded?: boolean;
  onOpenNativeApps?: () => void;
  onLockSession?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  running,
  globalPaused = false,
  emergencyStop,
  authStatus = 'CONNECTED',
  lastAuthError = null,
  onToggleRun,
  onToggleGlobalPause,
  onPanicStop,
  onResumeEmergency,
  portfolios,
  positions,
  symbols,
  activeTab,
  setActiveTab,
  connectionDegraded = false,
  onOpenNativeApps,
  onLockSession,
}) => {
  const {
    theme,
    setTheme,
    fontSize,
    setFontSize,
    headerClass,
    insetClass,
    textPrimary,
    textSecondary,
    textMuted,
    isLight,
  } = useTheme();

  const [copiedLink, setCopiedLink] = useState(false);
  const [showThemeMenu, setShowThemeMenu] = useState(false);

  const primaryAccount = portfolios[0];
  const isConnected = Boolean(primaryAccount?.connected) && authStatus !== 'DISCONNECTED' && authStatus !== 'EXPIRED';

  const connStatus: 'GREEN' | 'AMBER' | 'RED' = emergencyStop
    ? 'RED'
    : authStatus === 'DISCONNECTED' || authStatus === 'EXPIRED'
    ? 'RED'
    : authStatus === 'REFRESHING' || (connectionDegraded && portfolios.length > 0)
    ? 'AMBER'
    : isConnected
    ? 'GREEN'
    : 'RED';

  const symbolList = Object.values(symbols);
  const autoCount = symbolList.filter(s => s.config?.autoMode).length;
  const currentUrl = typeof window !== 'undefined' ? window.location.origin : '';

  // Authoritative Portfolio Figures from Backend Data
  const rawBalance = portfolios.reduce((s, p) => s + (p.balance || p.equity || 0), 0);
  const rawEquity = portfolios.reduce((s, p) => s + (p.equity || 0), 0);
  const rawAvailMargin = portfolios.reduce((s, p) => s + (p.availableMargin || 0), 0);
  const openPositions = positions.filter(
    p => p.orderStatus === 'FILLED' || p.lotType === 'EDGE_STOP' || p.lotType === 'MANUAL_POSITION'
  );
  const pendingOrders = positions.filter(
    p => p.orderStatus === 'WORKING' || p.lotType === 'PULLBACK_50' || p.lotType === 'MANUAL_LIMIT'
  );
  const rawUnrealizedPnl = openPositions.reduce((s, p) => s + (p.unrealizedPnl || 0), 0);
  const rawRealizedPnl = Number((rawEquity - rawBalance - rawUnrealizedPnl).toFixed(2));

  const animBalance = useAnimatedNumber(rawBalance);
  const animEquity = useAnimatedNumber(rawEquity);
  const animMargin = useAnimatedNumber(rawAvailMargin);
  const animUnrealized = useAnimatedNumber(rawUnrealizedPnl);

  const handleCopyLink = () => {
    if (typeof window !== 'undefined') {
      navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    }
  };

  // Streamlined Navigation matching the attached reference screenshot (Zero Dashboard / Zero Instruments page)
  const navItems: Array<{
    id: NavTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'terminal',
      label: 'Trading Chart',
      icon: <BarChart2 className="w-3.5 h-3.5" />,
    },
    {
      id: 'positions',
      label: 'Trade Activity',
      icon: <Briefcase className="w-3.5 h-3.5" />,
      badge: positions.length > 0 ? positions.length : undefined,
    },
    {
      id: 'risk',
      label: 'Risk Monitor',
      icon: <Shield className="w-3.5 h-3.5" />,
    },
    {
      id: 'portfolios',
      label: 'Broker Account',
      icon: <ShieldAlert className="w-3.5 h-3.5" />,
      badge: portfolios.length || 1,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="w-3.5 h-3.5" />,
    },
  ];

  const themeOptions: Array<{ id: ThemeId; label: string }> = [
    { id: 'midnight', label: 'Midnight Dark' },
    { id: 'arctic', label: 'Arctic Light' },
    { id: 'cyber', label: 'Cyber Neon' },
    { id: 'emerald', label: 'Emerald Professional' },
  ];

  const renderStatusDot = (status: 'GREEN' | 'AMBER' | 'RED') => {
    if (status === 'GREEN') {
      return (
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
        </span>
      );
    }
    if (status === 'AMBER') {
      return (
        <span className="relative flex h-2 w-2 shrink-0">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500" />
        </span>
      );
    }
    return <span className="inline-flex rounded-full h-2 w-2 bg-rose-500 shrink-0" />;
  };

  return (
    <header className={`sticky top-0 z-40 backdrop-blur-md transition-colors ${headerClass}`}>
      <div className="w-full max-w-none px-2 sm:px-4 py-2 space-y-2">
        {/* TOP ROW: App Identity + Capital.com Live Status + Right Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* 1. Application Name & Custom Native Icon */}
          <div className="flex items-center gap-3">
            <img
              src="/app-icon.jpg"
              alt="Youtra Multi Portfolio Bot"
              onClick={() => setActiveTab('terminal')}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl shadow-md border border-emerald-400/40 shrink-0 cursor-pointer object-cover"
            />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  onClick={() => setActiveTab('terminal')}
                  className={`font-extrabold text-sm sm:text-base tracking-tight cursor-pointer ${textPrimary}`}
                >
                  Youtra Multi Portfolio Bot
                </span>
                {onOpenNativeApps && (
                  <button
                    type="button"
                    onClick={onOpenNativeApps}
                    title="Download Private Native Applications for iPhone (IPA), iPad (IPA), Android (APK) & MacBook (DMG / .app)"
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-400/50 text-[10px] font-mono font-extrabold transition shadow-sm"
                  >
                    <Smartphone className="w-3 h-3 text-emerald-400" />
                    <span>Native Apps (iPhone · iPad · APK · Mac DMG)</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopyLink}
                  title="Copy 24x7 Multi-Device Cloud Endpoint"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 border border-cyan-500/30 text-[10px] font-mono transition"
                >
                  <span className="hidden sm:inline">{currentUrl.replace(/^https?:\/\//, '').slice(0, 22)}</span>
                  {copiedLink ? <Check className="w-2.5 h-2.5 text-emerald-500" /> : <Share2 className="w-2.5 h-2.5" />}
                </button>
              </div>
              <p className={`text-[11px] hidden md:block ${textMuted}`}>
                Confirmed-Candle Two-Leg Renko ATR Execution Engine · Broker-Authoritative Margin
              </p>
            </div>
          </div>

          {/* 2. Connected Capital.com Account Status Indicator */}
          <div className="flex flex-wrap items-center gap-2">
            <div
              title={
                connStatus === 'GREEN'
                  ? `Capital.com Connected (${primaryAccount?.name || 'Active'})`
                  : connStatus === 'AMBER'
                  ? `Capital.com ${authStatus === 'REFRESHING' ? 'Refreshing Session' : 'Reconnecting / Syncing'}`
                  : `Capital.com ${authStatus}${lastAuthError ? `: ${lastAuthError}` : ''}`
              }
              className={`flex items-center gap-1.5 px-3 py-1 rounded-xl font-mono text-[11px] font-extrabold border transition ${
                connStatus === 'GREEN'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                  : connStatus === 'AMBER'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
              }`}
            >
              {renderStatusDot(connStatus)}
              <span>
                CAPITAL.COM ({primaryAccount?.name || 'Sanjay Jaiswal (Live)'}):{' '}
                {connStatus === 'GREEN'
                  ? 'CONNECTED'
                  : connStatus === 'AMBER'
                  ? authStatus === 'REFRESHING'
                    ? 'REFRESHING'
                    : 'RECONNECTING'
                  : authStatus === 'EXPIRED'
                  ? 'SESSION EXPIRED'
                  : 'OFFLINE'}
              </span>
            </div>
          </div>

          {/* 3. Right Navigation Tabs + Compact Controls */}
          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            {navItems.map(item => {
              const isActive =
                activeTab === item.id ||
                (item.id === 'positions' && (activeTab === 'orders' || activeTab === 'history'));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/45 shadow-sm'
                      : `bg-[#0b101b]/90 ${textSecondary} border-slate-800 hover:${textPrimary} hover:border-slate-700`
                  }`}
                >
                  <span className={isActive ? 'text-emerald-400' : 'opacity-75'}>{item.icon}</span>
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded-md font-extrabold ${
                        isActive ? 'bg-emerald-500 text-slate-950' : 'bg-cyan-500/20 text-cyan-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}

            {/* Theme Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowThemeMenu(!showThemeMenu)}
                className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-xs font-mono font-bold transition ${insetClass}`}
                title="Theme & Font Size Selector"
              >
                <Palette className="w-3.5 h-3.5 text-emerald-500" />
              </button>

              {showThemeMenu && (
                <div
                  className={`absolute right-0 mt-2 w-64 rounded-2xl p-3.5 z-50 border shadow-2xl space-y-3 ${
                    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-[#0b101b] border-slate-700 text-white'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-700/40 pb-2">
                    <span className="text-xs font-extrabold">Theme &amp; Typography</span>
                    <button
                      type="button"
                      onClick={() => setShowThemeMenu(false)}
                      className="text-xs opacity-60 hover:opacity-100"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className={`text-[10px] font-mono uppercase ${textMuted}`}>Select Theme</div>
                    {themeOptions.map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTheme(t.id)}
                        className={`w-full px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center justify-between transition ${
                          theme === t.id
                            ? 'bg-emerald-500/20 text-emerald-500 font-bold'
                            : 'hover:bg-slate-500/10'
                        }`}
                      >
                        <span>{t.label}</span>
                        {theme === t.id && <Check className="w-3.5 h-3.5 text-emerald-500" />}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1 pt-2 border-t border-slate-700/40">
                    <div className={`text-[10px] font-mono uppercase ${textMuted}`}>Font Size</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(['small', 'medium', 'large'] as FontSizeId[]).map(sz => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setFontSize(sz)}
                          className={`py-1 rounded-lg text-xs font-mono font-bold capitalize transition ${
                            fontSize === sz ? 'bg-emerald-500 text-slate-950' : `${insetClass}`
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {onLockSession && (
              <button
                type="button"
                onClick={onLockSession}
                title="Lock Terminal & Revoke Current Session"
                className={`flex items-center gap-1 px-2 py-1.5 rounded-xl text-[11px] font-mono font-bold transition border ${
                  isLight
                    ? 'bg-slate-200 hover:bg-slate-300 text-slate-800 border-slate-300'
                    : 'bg-slate-800/90 hover:bg-slate-700 text-slate-200 border-slate-700'
                }`}
              >
                <Lock className="w-3.5 h-3.5 text-amber-400" />
              </button>
            )}
          </div>
        </div>

        {/* 7-CARD ACCOUNT METRICS STRIP (Account Balance, Equity, Available Margin, Open Positions, Pending Orders, Realized P&L, Unrealized P&L) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 font-mono">
          {/* 1. Account Balance */}
          <div
            className={`px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 transition-colors ${
              animBalance.flash === 'up'
                ? 'animate-flash-up'
                : animBalance.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className="text-[10px] uppercase text-slate-400">ACCOUNT BALANCE</div>
            <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
              ${animBalance.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 2. Equity */}
          <div
            className={`px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 transition-colors ${
              animEquity.flash === 'up'
                ? 'animate-flash-up'
                : animEquity.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className="text-[10px] uppercase text-slate-400">EQUITY</div>
            <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
              ${animEquity.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 3. Available Margin */}
          <div
            className={`px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 transition-colors ${
              animMargin.flash === 'up'
                ? 'animate-flash-up'
                : animMargin.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className="text-[10px] uppercase text-slate-400">AVAILABLE MARGIN</div>
            <div className="text-sm sm:text-base font-extrabold text-cyan-400 tabular-nums mt-0.5">
              ${animMargin.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          {/* 4. Open Positions */}
          <div
            onClick={() => setActiveTab('positions')}
            className="px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 cursor-pointer hover:border-emerald-500/50 transition"
          >
            <div className="text-[10px] uppercase text-slate-400 flex items-center justify-between">
              <span>OPEN POSITIONS</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-white tabular-nums mt-0.5">
              {openPositions.length} Active
            </div>
          </div>

          {/* 5. Pending Orders */}
          <div
            onClick={() => setActiveTab('orders')}
            className="px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 cursor-pointer hover:border-cyan-500/50 transition"
          >
            <div className="text-[10px] uppercase text-slate-400 flex items-center justify-between">
              <span>PENDING ORDERS</span>
              <ArrowUpRight className="w-3 h-3" />
            </div>
            <div className="text-sm sm:text-base font-extrabold text-cyan-400 tabular-nums mt-0.5">
              {pendingOrders.length} Working
            </div>
          </div>

          {/* 6. Realized P&L */}
          <div className="px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90">
            <div className="text-[10px] uppercase text-slate-400">REALIZED P&amp;L</div>
            <div
              className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                rawRealizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {rawRealizedPnl >= 0 ? '+' : '-'}${Math.abs(rawRealizedPnl).toFixed(2)}
            </div>
          </div>

          {/* 7. Unrealized P&L */}
          <div
            className={`px-3 py-2 rounded-xl border border-slate-800/90 bg-[#0b101b]/90 col-span-2 sm:col-span-1 transition-colors ${
              animUnrealized.flash === 'up'
                ? 'animate-flash-up'
                : animUnrealized.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className="text-[10px] uppercase text-slate-400">UNREALIZED P&amp;L</div>
            <div
              className={`text-sm sm:text-base font-extrabold tabular-nums mt-0.5 ${
                animUnrealized.displayValue >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {animUnrealized.displayValue >= 0 ? '+' : '-'}${Math.abs(animUnrealized.displayValue).toFixed(2)}
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
