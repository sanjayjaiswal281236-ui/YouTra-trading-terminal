import React, { useState } from 'react';
import {
  ShieldAlert,
  Share2,
  Check,
  Menu,
  Moon,
  Sun,
  Smartphone,
  Monitor,
} from 'lucide-react';
import { PortfolioAccount, Position, SymbolMarket, SymbolEpic } from '../types/trading';
import { useTheme, NavTabId } from '../context/ThemeContext';
import { useAnimatedNumber } from '../hooks/usePriceFlash';
import { PWAInstallButton } from './PWAInstallButton';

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
  onAuthorizeRevision?: () => Promise<boolean> | void;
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
  emergencyStop,
  authStatus = 'CONNECTED',
  lastAuthError = null,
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
    isMobileLayout,
    setViewMode,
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

  const handleToggleDisplayMode = () => {
    setViewMode(isMobileLayout ? 'desktop' : 'mobile');
  };

  const autoModeActive = !emergencyStop && autoCount > 0;
  const autoTooltipText = autoModeActive
    ? `AUTO mode active on ${autoCount} instrument(s). Manual mode disabled for AUTO instruments.`
    : 'All instruments are in MANUAL mode.';

  return (
    <header className={`shrink-0 z-40 transition-colors pt-[env(safe-area-inset-top)] ${headerClass}`}>
      <div className="w-full h-[52px] flex items-center justify-between">
        {/* LEFT ZONE: Top-Left Logo + Theme Slide Toggle */}
        <div className="flex items-center h-full shrink-0">
          {/* Logo Column matching desktop sidebar width when in desktop layout */}
          <div
            className={`h-full px-3 flex items-center gap-2 shrink-0 ${
              !isMobileLayout ? `w-[180px] border-r ${borderClass}` : ''
            }`}
          >
            {isMobileLayout && onOpenMobileMenu && (
              <button
                type="button"
                onClick={onOpenMobileMenu}
                aria-label="Open navigation menu"
                className={`p-1.5 -ml-1 rounded-lg transition-colors cursor-pointer ${
                  isLight ? 'hover:bg-gray-100 text-gray-800' : 'hover:bg-white/10 text-white'
                }`}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('terminal')}
              className="flex items-center gap-2 min-w-0 text-left cursor-pointer focus:outline-none"
              title="YouTra Multi Portfolio Bot"
            >
              <img
                src="/pwa-192x192.png"
                alt="YouTra"
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-md shrink-0 object-cover"
              />
              <span className="flex flex-col min-w-0">
                <span className={`font-bold text-[16px] tracking-tight leading-none whitespace-nowrap ${textPrimary}`}>
                  YouTra
                </span>
                <span className={`text-[10px] font-medium tracking-tight leading-tight whitespace-nowrap mt-0.5 ${isLight ? 'text-gray-600' : 'text-[#d8a77e]'}`}>
                  Multi Portfolio Bot
                </span>
              </span>
            </button>
          </div>

          {/* Exact Capital.com-style Oval Moon / Sun Theme Slide Button (Only 2 Themes: Dark & Light) */}
          <div className="px-2 sm:px-3 flex items-center shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={isLight}
              aria-label={isLight ? 'Switch to Dark Theme' : 'Switch to Light Theme'}
              title={isLight ? 'Light Theme active — click for Dark Theme' : 'Dark Theme active — click for Light Theme'}
              onClick={toggleTheme}
              className={`relative inline-flex items-center justify-between w-[58px] sm:w-[62px] h-[28px] sm:h-[30px] px-[7px] rounded-full border transition-colors cursor-pointer shrink-0 ${
                isLight
                  ? 'bg-[#fafafa] border-[#d8cfc8] hover:border-[#b07d56]'
                  : 'bg-[#12151c] border-[#2d3440] hover:border-[#b07d56]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute top-[2px] sm:top-[3px] left-[3px] w-[22px] h-[22px] rounded-full bg-[#b07d56] shadow-xs transition-transform duration-200 ease-out ${
                  theme === 'light' ? 'translate-x-[28px] sm:translate-x-[32px]' : 'translate-x-0'
                }`}
              />
              <Moon
                className={`relative z-10 w-[13px] h-[13px] transition-colors duration-200 ${
                  theme === 'dark' ? 'text-white' : 'text-gray-500'
                }`}
              />
              <Sun
                className={`relative z-10 w-[14px] h-[14px] transition-colors duration-200 ${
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

        {/* RIGHT ZONE: Clean Execution Mode Indicator, Live Connection & Share */}
        <div className={`pl-3 pr-3 h-full flex items-center gap-2 shrink-0 border-l ${borderClass}`}>
          {emergencyStop ? (
            <button
              type="button"
              onClick={onResumeEmergency}
              title="Emergency stop is active. Click to resume trading."
              className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Resume Trading</span>
            </button>
          ) : (
            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <span
                title={autoTooltipText}
                className={`text-[11px] font-semibold whitespace-nowrap ${
                  autoModeActive
                    ? isLight
                      ? 'text-emerald-700'
                      : 'text-emerald-400'
                    : textMuted
                }`}
              >
                {autoModeActive ? `AUTO Active (${autoCount})` : 'MANUAL'}
              </span>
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

          <div className="hidden md:flex items-center">
            <PWAInstallButton compact />
          </div>

          <button
            type="button"
            onClick={handleToggleDisplayMode}
            title={isMobileLayout ? 'Switch to Desktop Mode' : 'Switch to Mobile App Mode'}
            aria-label={isMobileLayout ? 'Switch to Desktop Mode' : 'Switch to Mobile App Mode'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition shrink-0 cursor-pointer ${
              isLight
                ? 'border-gray-200 text-gray-600 hover:bg-gray-100 hover:text-gray-900'
                : 'border-[#1f242d] text-gray-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {isMobileLayout ? <Monitor className="w-3.5 h-3.5" /> : <Smartphone className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={handleCopyLink}
            title="Copy Terminal URL"
            aria-label="Copy Terminal URL"
            className={`hidden sm:inline-flex h-7 w-7 items-center justify-center rounded-md border transition shrink-0 cursor-pointer ${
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
