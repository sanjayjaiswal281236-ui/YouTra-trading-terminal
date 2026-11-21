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
  autoTradingEnabled?: boolean;
  workerEnabled?: boolean;
  workerLeaseIsLeader?: boolean;
  workerLeaseDenialReason?: string | null;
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
  autoTradingEnabled = false,
  workerEnabled = false,
  workerLeaseIsLeader = false,
  workerLeaseDenialReason = null,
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

  const connStatus: 'GREEN' | 'AMBER' | 'RED' =
    authStatus === 'DISCONNECTED' || authStatus === 'EXPIRED'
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
    <header className={`shrink-0 z-40 backdrop-blur-md transition-colors border-b border-slate-800/90 ${headerClass}`}>
      <div className="w-full max-w-none px-2 sm:px-3 py-1 space-y-1">
        {/* HEADER ROW 1: App Logo & Name · Account Connection Status · Main Navigation · Settings & Account Controls */}
        <div className="flex items-center justify-between gap-2 min-h-[34px]">
          {/* Zone 1: Application Logo, Name & Account Connection Status */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <img
              src="/app-icon.jpg"
              alt="Youtra Multi Portfolio Bot"
              onClick={() => setActiveTab('terminal')}
              referrerPolicy="no-referrer"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg shadow border border-emerald-400/40 shrink-0 cursor-pointer object-cover"
            />
            <span
              onClick={() => setActiveTab('terminal')}
              className={`font-extrabold text-xs sm:text-sm tracking-tight cursor-pointer whitespace-nowrap truncate ${textPrimary}`}
            >
              Youtra Multi Portfolio Bot
            </span>

            {/* Connected Capital.com Account Status Badge */}
            <div
              title={
                connStatus === 'GREEN'
                  ? `Capital.com Connected (${primaryAccount?.name || 'Active'})`
                  : connStatus === 'AMBER'
                  ? `Capital.com ${authStatus === 'REFRESHING' ? 'Refreshing Session' : 'Reconnecting / Syncing'}`
                  : `Capital.com ${authStatus}${lastAuthError ? `: ${lastAuthError}` : ''}`
              }
              className={`inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 rounded-lg font-mono text-[10px] sm:text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                connStatus === 'GREEN'
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/40'
                  : connStatus === 'AMBER'
                  ? 'bg-amber-500/15 text-amber-400 border-amber-500/40'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/40'
              }`}
            >
              {renderStatusDot(connStatus)}
              <span className="hidden md:inline">
                CAPITAL.COM ({primaryAccount?.name || 'Sanjay Jaiswal (Live)'}):{' '}
              </span>
              <span>
                {connStatus === 'GREEN'
                  ? 'CONNECTED'
                  : connStatus === 'AMBER'
                  ? authStatus === 'REFRESHING'
                    ? 'REFRESHING'
                    : 'RECONNECTING'
                  : authStatus === 'EXPIRED'
                  ? 'EXPIRED'
                  : 'OFFLINE'}
              </span>
            </div>

            {emergencyStop ? (
              <button
                type="button"
                onClick={onResumeEmergency}
                title="Emergency stop is active. Click to unlock manual trading (AUTO remains disabled)."
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600/25 hover:bg-rose-600/40 border border-rose-500/60 text-rose-200 font-mono text-[10px] font-extrabold whitespace-nowrap shrink-0 transition"
              >
                <ShieldAlert className="w-3 h-3 text-rose-400" />
                <span>EMERGENCY HALT · Unlock Manual</span>
              </button>
            ) : (
              (() => {
                const autoArmedConfirmed =
                  autoTradingEnabled && workerEnabled && workerLeaseIsLeader && !globalPaused && !emergencyStop && autoCount > 0;
                const autoStatusText = autoArmedConfirmed
                  ? `ARMED (${autoCount})`
                  : !workerEnabled
                  ? 'WORKER OFF'
                  : !workerLeaseIsLeader
                  ? 'NO LEASE'
                  : globalPaused
                  ? 'PAUSED'
                  : autoCount === 0
                  ? 'OFF'
                  : 'BLOCKED';
                const tooltipText = autoArmedConfirmed
                  ? `Manual and autonomous trading active (${autoCount} instrument(s) set to AUTO with verified singleton worker lease).`
                  : !workerEnabled
                  ? 'Manual trading enabled; autonomous worker is disabled (ENABLE_TRADING_WORKER=false).'
                  : !workerLeaseIsLeader
                  ? `Manual trading enabled; autonomous worker does not hold the active singleton lease${
                      workerLeaseDenialReason ? ` (${workerLeaseDenialReason})` : ''
                    }.${globalPaused ? ' Global execution pause is also active.' : ''}`
                  : globalPaused
                  ? 'Manual trading enabled; autonomous trading is globally paused. Click Resume Auto to enable.'
                  : 'Manual trading enabled; all instruments are set to MANUAL.';
                return (
                  <div className="hidden sm:inline-flex items-center gap-1.5 shrink-0">
                    <span
                      title={tooltipText}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900/90 border border-slate-700/80 font-mono text-[10px] font-bold whitespace-nowrap shrink-0 text-slate-300"
                    >
                      <span className="text-emerald-400">MANUAL: READY</span>
                      <span className="text-slate-600">·</span>
                      <span className={autoArmedConfirmed ? 'text-cyan-300' : 'text-amber-300'}>
                        AUTO: {autoStatusText}
                      </span>
                    </span>
                    {globalPaused && onToggleGlobalPause ? (
                      <button
                        type="button"
                        onClick={() => onToggleGlobalPause(false)}
                        title="Resume Global Autonomous Execution"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/50 text-white font-mono text-[10px] font-extrabold whitespace-nowrap shrink-0 transition shadow-sm"
                      >
                        <Zap className="w-3 h-3" />
                        <span>Resume Auto</span>
                      </button>
                    ) : !globalPaused && onToggleGlobalPause && autoCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => onToggleGlobalPause(true)}
                        title="Pause Global Autonomous Execution (keeps positions & MANUAL mode untouched)"
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-slate-900/90 hover:bg-amber-950/60 border border-slate-700/80 hover:border-amber-500/50 text-slate-400 hover:text-amber-300 font-mono text-[10px] font-bold whitespace-nowrap shrink-0 transition"
                      >
                        <span>Pause Auto</span>
                      </button>
                    ) : null}
                  </div>
                );
              })()
            )}
          </div>

          {/* Zone 2: Main Navigation Tabs (Scrollable horizontally on mobile, centered/aligned on desktop) */}
          <nav
            aria-label="Main Terminal Navigation"
            className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5"
          >
            {navItems.map(item => {
              const isActive =
                activeTab === item.id ||
                (item.id === 'positions' && (activeTab === 'orders' || activeTab === 'history'));
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`h-7 px-2 sm:px-2.5 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 border touch-manipulation ${
                    isActive
                      ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/45 shadow-sm'
                      : `bg-[#0b101b]/90 ${textSecondary} border-slate-800 hover:${textPrimary} hover:border-slate-700`
                  }`}
                >
                  <span className={isActive ? 'text-emerald-400' : 'opacity-75'}>{item.icon}</span>
                  <span>{item.label}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1 rounded font-extrabold tabular-nums ${
                        isActive ? 'bg-emerald-500 text-slate-950' : 'bg-cyan-500/20 text-cyan-400'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Essential Account & App Controls */}
          <div className="flex items-center gap-1 shrink-0">
            {!emergencyStop ? (
              <button
                type="button"
                onClick={onPanicStop}
                title="Emergency Stop (Halts all manual and autonomous trading)"
                className="h-7 px-2 rounded-lg bg-rose-500/15 hover:bg-rose-600/30 text-rose-300 border border-rose-500/40 text-[10px] font-mono font-extrabold flex items-center gap-1 transition whitespace-nowrap"
              >
                <ShieldAlert className="w-3 h-3 text-rose-400" />
                <span className="hidden md:inline">STOP</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onResumeEmergency}
                title="Unlock manual trading (keeps AUTO disabled)"
                className="h-7 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-300 border border-emerald-400/50 text-[10px] font-mono font-extrabold flex items-center gap-1 transition whitespace-nowrap"
              >
                <Shield className="w-3 h-3 text-emerald-400" />
                <span className="hidden md:inline">Unlock Manual</span>
              </button>
            )}

            {onOpenNativeApps && (
              <button
                type="button"
                onClick={onOpenNativeApps}
                title="Download Native Apps for iPhone (IPA), iPad (IPA), Android (APK) & Mac (DMG)"
                className="hidden xl:inline-flex h-7 items-center gap-1 px-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-400/40 text-[10px] font-mono font-bold transition whitespace-nowrap"
              >
                <Smartphone className="w-3 h-3 text-emerald-400" />
                <span>Native Apps</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyLink}
              title="Copy Cloud Endpoint URL"
              className="hidden sm:inline-flex h-7 items-center gap-1 px-2 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-400 border border-cyan-500/30 text-[10px] font-mono transition whitespace-nowrap"
            >
              <span className="hidden 2xl:inline">{currentUrl.replace(/^https?:\/\//, '').slice(0, 18)}</span>
              {copiedLink ? <Check className="w-3 h-3 text-emerald-400" /> : <Share2 className="w-3 h-3" />}
            </button>

            {/* Theme & Font Size Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowThemeMenu(!showThemeMenu)}
                className={`h-7 px-2 rounded-lg text-xs font-mono font-bold flex items-center gap-1 transition ${insetClass}`}
                title="Theme & Font Size Selector"
                aria-label="Theme and Typography"
              >
                <Palette className="w-3.5 h-3.5 text-emerald-500" />
              </button>

              {showThemeMenu && (
                <div
                  className={`absolute right-0 mt-1.5 w-60 rounded-xl p-3 z-50 border shadow-2xl space-y-2.5 ${
                    isLight ? 'bg-white border-slate-300 text-slate-900' : 'bg-[#0b101b] border-slate-700 text-white'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-700/40 pb-1.5">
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
                aria-label="Lock Terminal Session"
                className={`h-7 px-2 rounded-lg text-[11px] font-mono font-bold flex items-center gap-1 transition border ${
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

        {/* HEADER ROW 2: COMPACT 7-METRIC ACCOUNT SUMMARY STRIP (Single-row grid on desktop, horizontal scroller on tablet/mobile) */}
        <div className="flex lg:grid lg:grid-cols-7 gap-1.5 overflow-x-auto no-scrollbar font-mono">
          {/* 1. Account Balance */}
          <div
            className={`min-w-[128px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 transition-colors ${
              animBalance.flash === 'up'
                ? 'animate-flash-up'
                : animBalance.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold whitespace-nowrap">Balance</span>
            <span className="text-xs sm:text-[13px] font-extrabold text-white tabular-nums whitespace-nowrap">
              ${animBalance.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* 2. Equity */}
          <div
            className={`min-w-[128px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 transition-colors ${
              animEquity.flash === 'up'
                ? 'animate-flash-up'
                : animEquity.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold whitespace-nowrap">Equity</span>
            <span className="text-xs sm:text-[13px] font-extrabold text-white tabular-nums whitespace-nowrap">
              ${animEquity.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* 3. Available Margin */}
          <div
            className={`min-w-[138px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 transition-colors ${
              animMargin.flash === 'up'
                ? 'animate-flash-up'
                : animMargin.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold whitespace-nowrap">Avail Margin</span>
            <span className="text-xs sm:text-[13px] font-extrabold text-cyan-300 tabular-nums whitespace-nowrap">
              ${animMargin.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* 4. Open Positions */}
          <div
            onClick={() => setActiveTab('positions')}
            className="min-w-[126px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 cursor-pointer hover:border-emerald-500/50 transition"
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold flex items-center gap-0.5 whitespace-nowrap">
              <span>Positions</span>
              <ArrowUpRight className="w-3 h-3" />
            </span>
            <span className="text-xs sm:text-[13px] font-extrabold text-white tabular-nums whitespace-nowrap">
              {openPositions.length} Active
            </span>
          </div>

          {/* 5. Pending Orders */}
          <div
            onClick={() => setActiveTab('orders')}
            className="min-w-[126px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 cursor-pointer hover:border-cyan-500/50 transition"
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold flex items-center gap-0.5 whitespace-nowrap">
              <span>Orders</span>
              <ArrowUpRight className="w-3 h-3" />
            </span>
            <span className="text-xs sm:text-[13px] font-extrabold text-cyan-300 tabular-nums whitespace-nowrap">
              {pendingOrders.length} Working
            </span>
          </div>

          {/* 6. Realized P&L */}
          <div className="min-w-[128px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold whitespace-nowrap">Realized P&amp;L</span>
            <span
              className={`text-xs sm:text-[13px] font-extrabold tabular-nums whitespace-nowrap ${
                rawRealizedPnl >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {rawRealizedPnl >= 0 ? '+' : '-'}${Math.abs(rawRealizedPnl).toFixed(2)}
            </span>
          </div>

          {/* 7. Unrealized P&L */}
          <div
            className={`min-w-[134px] lg:min-w-0 px-2.5 py-1 rounded-lg border border-slate-800/90 bg-[#0b101b]/95 flex items-center justify-between gap-2 shrink-0 transition-colors ${
              animUnrealized.flash === 'up'
                ? 'animate-flash-up'
                : animUnrealized.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <span className="text-[10.5px] uppercase tracking-wide text-slate-300 font-semibold whitespace-nowrap">Unrealized P&amp;L</span>
            <span
              className={`text-xs sm:text-[13px] font-extrabold tabular-nums whitespace-nowrap ${
                animUnrealized.displayValue >= 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {animUnrealized.displayValue >= 0 ? '+' : '-'}${Math.abs(animUnrealized.displayValue).toFixed(2)}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
