import React, { useState } from 'react';
import {
  ShieldAlert,
  Zap,
  Share2,
  Check,
  Menu,
  Moon,
  Sun,
} from 'lucide-react';
import { PortfolioAccount, Position, SymbolMarket, SymbolEpic } from '../types/trading';
import { useTheme, NavTabId } from '../context/ThemeContext';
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
  onOpenMobileMenu?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  globalPaused = false,
  emergencyStop,
  autoTradingEnabled = false,
  workerEnabled = false,
  workerLeaseIsLeader = false,
  workerLeaseDenialReason = null,
  authStatus = 'CONNECTED',
  lastAuthError = null,
  onToggleGlobalPause,
  onResumeEmergency,
  portfolios,
  positions,
  symbols,
  setActiveTab,
  connectionDegraded = false,
  onOpenMobileMenu,
}) => {
  const {
    theme,
    toggleTheme,
    headerClass,
    textPrimary,
    textMuted,
    borderClass,
    isLight,
  } = useTheme();

  const [copiedLink, setCopiedLink] = useState(false);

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

  const autoTooltipText = autoArmedConfirmed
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
    <header className={`shrink-0 z-40 transition-colors ${headerClass}`}>
      <div className="w-full h-[52px] flex items-center justify-between">
        {/* LEFT ZONE: Top-Left Logo (aligned above vertical sidebar) + Exact Capital.com Moon/Sun Slide Toggle */}
        <div className="flex items-center h-full shrink-0">
          {/* Logo Column matching desktop sidebar width */}
          <div className={`h-full px-3 lg:w-[180px] flex items-center gap-2 lg:border-r shrink-0 ${borderClass}`}>
            {onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Open navigation menu"
                className={`lg:hidden p-1.5 -ml-1 rounded-lg transition-colors ${
                  isLight ? 'hover:bg-gray-100 text-gray-800' : 'hover:bg-white/10 text-white'
                }`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('terminal')}
              className="flex items-center gap-2 min-w-0 cursor-pointer focus:outline-none"
              title="YouTra Multi Portfolio Bot"
            >
              <img
                src="/app-icon.jpg"
                alt="YouTra"
                referrerPolicy="no-referrer"
                className="w-7 h-7 rounded-md shrink-0 object-cover"
              />
              <span className={`font-bold text-[18px] tracking-tight leading-none whitespace-nowrap ${textPrimary}`}>
                YouTra
              </span>
            </button>
          </div>

          {/* Exact Capital.com-style Oval Moon / Sun Theme Slide Button (Only 2 Themes: Dark & Light) */}
          <div className="px-3 flex items-center shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isLight}
              aria-label={isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme'}
              title={isLight ? 'Light Theme active — click for Dark Theme' : 'Dark Theme active — click for Light Theme'}
              onClick={toggleTheme}
              className={`relative inline-flex items-center justify-between w-[62px] h-[30px] px-[7px] rounded-full border transition-colors cursor-pointer shrink-0 ${
                isLight
                  ? 'bg-[#fafafa] border-[#d8cfc8] hover:border-[#b07d56]'
                  : 'bg-[#12151c] border-[#2d3440] hover:border-[#b07d56]'
              }`}
            >
              {/* Sliding Warm Bronze Circle Knob */}
              <span
                aria-hidden="true"
                className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full bg-[#b07d56] shadow-xs transition-transform duration-200 ease-out ${
                  theme === 'light' ? 'translate-x-[32px]' : 'translate-x-0'
                }`}
              />
              {/* Left Icon: Moon (Dark Theme) */}
              <Moon
                className={`relative z-10 w-[14px] h-[14px] transition-colors duration-200 ${
                  theme === 'dark' ? 'text-white' : 'text-gray-500'
                }`}
              />
              {/* Right Icon: Sun (Light Theme) */}
              <Sun
                className={`relative z-10 w-[15px] h-[15px] transition-colors duration-200 ${
                  theme === 'light' ? 'text-white' : 'text-gray-400'
                }`}
              />
            </button>
          </div>
        </div>

        {/* CENTER ZONE: Clean Capital.com-Style Account Summary Metrics (11px label + 13px Roboto tabular value) */}
        <div className="flex-1 min-w-0 px-2 flex items-center justify-center lg:justify-end gap-4 xl:gap-6 overflow-x-auto no-scrollbar tabular-nums">
          <div
            className={`shrink-0 leading-tight px-1 rounded transition-colors ${
              animBalance.flash === 'up'
                ? 'animate-flash-up'
                : animBalance.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Balance</div>
            <div className={`text-[13px] font-bold whitespace-nowrap ${textPrimary}`}>
              ${animBalance.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          <div
            className={`shrink-0 leading-tight px-1 rounded transition-colors ${
              animEquity.flash === 'up'
                ? 'animate-flash-up'
                : animEquity.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Equity</div>
            <div className={`text-[13px] font-bold whitespace-nowrap ${textPrimary}`}>
              ${animEquity.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          <div
            className={`shrink-0 leading-tight px-1 rounded transition-colors ${
              animMargin.flash === 'up'
                ? 'animate-flash-up'
                : animMargin.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Available</div>
            <div className={`text-[13px] font-bold whitespace-nowrap ${textPrimary}`}>
              ${animMargin.displayValue.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab('positions')}
            className="shrink-0 leading-tight text-left hover:opacity-80 transition cursor-pointer"
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Positions</div>
            <div className={`text-[13px] font-bold whitespace-nowrap ${textPrimary}`}>
              {openPositions.length} Active
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className="shrink-0 leading-tight text-left hover:opacity-80 transition cursor-pointer"
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Orders</div>
            <div className={`text-[13px] font-bold whitespace-nowrap ${textPrimary}`}>
              {pendingOrders.length} Working
            </div>
          </button>

          <div className="hidden md:block shrink-0 leading-tight">
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Realized P&amp;L</div>
            <div
              className={`text-[13px] font-bold whitespace-nowrap ${
                rawRealizedPnl >= 0
                  ? isLight
                    ? 'text-emerald-700'
                    : 'text-emerald-400'
                  : isLight
                  ? 'text-rose-700'
                  : 'text-rose-400'
              }`}
            >
              {rawRealizedPnl >= 0 ? '+' : '-'}${Math.abs(rawRealizedPnl).toFixed(2)}
            </div>
          </div>

          <div
            className={`hidden sm:block shrink-0 leading-tight px-1 rounded transition-colors ${
              animUnrealized.flash === 'up'
                ? 'animate-flash-up'
                : animUnrealized.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            <div className={`text-[11px] font-normal whitespace-nowrap ${textMuted}`}>Unrealized P&amp;L</div>
            <div
              className={`text-[13px] font-bold whitespace-nowrap ${
                rawUnrealizedPnl >= 0
                  ? isLight
                    ? 'text-emerald-700'
                    : 'text-emerald-400'
                  : isLight
                  ? 'text-rose-700'
                  : 'text-rose-400'
              }`}
            >
              {rawUnrealizedPnl >= 0 ? '+' : '-'}${Math.abs(animUnrealized.displayValue).toFixed(2)}
            </div>
          </div>
        </div>

        {/* RIGHT ZONE: Execution Mode Status, One-Click Resume/Pause Auto, Live Connection & Share */}
        <div className={`pl-3 pr-3 h-full flex items-center gap-2 shrink-0 border-l ${borderClass}`}>
          {emergencyStop ? (
            <button
              type="button"
              onClick={onResumeEmergency}
              title="Emergency stop is active. Click to unlock manual trading (AUTO remains disabled)."
              className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Unlock Manual</span>
            </button>
          ) : (
            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <span
                title={autoTooltipText}
                className={`text-[11px] font-medium whitespace-nowrap ${textMuted}`}
              >
                <span className={isLight ? 'text-emerald-700 font-semibold' : 'text-emerald-400 font-semibold'}>
                  MANUAL
                </span>
                <span className="mx-1 opacity-50">·</span>
                <span
                  className={
                    autoArmedConfirmed
                      ? isLight
                        ? 'text-emerald-700 font-semibold'
                        : 'text-emerald-400 font-semibold'
                      : isLight
                      ? 'text-amber-700 font-semibold'
                      : 'text-amber-400 font-semibold'
                  }
                >
                  AUTO: {autoStatusText}
                </span>
              </span>
              {globalPaused && onToggleGlobalPause ? (
                <button
                  type="button"
                  onClick={() => onToggleGlobalPause(false)}
                  title="Resume Global Autonomous Execution"
                  className="h-7 px-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition"
                >
                  <Zap className="w-3 h-3" />
                  <span>Resume Auto</span>
                </button>
              ) : !globalPaused && onToggleGlobalPause && autoCount > 0 ? (
                <button
                  type="button"
                  onClick={() => onToggleGlobalPause(true)}
                  title="Pause Global Autonomous Execution"
                  className={`h-7 px-2 rounded-md border text-[11px] font-medium whitespace-nowrap shrink-0 transition ${
                    isLight
                      ? 'border-gray-300 text-gray-700 hover:bg-gray-100'
                      : 'border-[#2d3440] text-gray-300 hover:bg-white/10'
                  }`}
                >
                  Pause Auto
                </button>
              ) : null}
            </div>
          )}

          {/* Live Broker Connection Status */}
          <div
            title={
              connStatus === 'GREEN'
                ? `Capital.com Live Connected (${primaryAccount?.name || 'Active'})`
                : connStatus === 'AMBER'
                ? `Capital.com ${authStatus === 'REFRESHING' ? 'Refreshing Session' : 'Reconnecting'}`
                : `Capital.com ${authStatus}${lastAuthError ? `: ${lastAuthError}` : ''}`
            }
            className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              connStatus === 'GREEN'
                ? isLight
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-400'
                : connStatus === 'AMBER'
                ? isLight
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-amber-500/10 border-amber-500/35 text-amber-400'
                : isLight
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-rose-500/10 border-rose-500/35 text-rose-400'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${
                connStatus === 'GREEN'
                  ? 'bg-emerald-500'
                  : connStatus === 'AMBER'
                  ? 'bg-amber-500'
                  : 'bg-rose-500'
              }`}
            />
            <span>
              {connStatus === 'GREEN'
                ? 'Live'
                : connStatus === 'AMBER'
                ? 'Syncing'
                : 'Offline'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleCopyLink}
            title="Copy Terminal URL"
            aria-label="Copy Terminal URL"
            className={`hidden sm:inline-flex h-7 w-7 items-center justify-center rounded-md border transition shrink-0 ${
              isLight
                ? 'border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                : 'border-[#1f242d] text-gray-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Share2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>
    </header>
  );
};
