import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Sun,
  Moon,
  X,
  Plus,
  Check,
  BarChart2,
  ListChecks,
  Loader2,
  AlertCircle,
  Building2,
  ChevronDown,
  Timer,
} from 'lucide-react';
import {
  PortfolioAccount,
  SymbolMarket,
  SymbolEpic,
  ProtectionSettings,
  ProtectionStatusSnapshot,
} from '../types/trading';
import { useTheme, NavTabId } from '../context/ThemeContext';
import { useAnimatedNumber } from '../hooks/usePriceFlash';
import { apiFetch } from '../utils/nativeBridge';

function formatDigitalCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

interface BrokerSearchMarket {
  broker?: string;
  brokerEpic: string;
  name: string;
  instrumentType: string;
  category: string;
  currency: string;
  bid: number | null;
  offer: number | null;
  percentageChange: number | null;
  marketStatus: string;
  alreadyAdded: boolean;
  existingAppEpic: string | null;
  isCore: boolean;
  dhanSecurityId?: string;
  dhanExchangeSegment?: string;
  dhanInstrumentType?: string;
}

type BrokerSearchFilter = 'EXNESS' | 'CAPITAL_COM' | 'DHAN' | 'ALL';

interface YouTraProHeaderProps {
  portfolios: PortfolioAccount[];
  symbols: SymbolMarket[];
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onLogoClick: () => void;
  activeTab: NavTabId;
  onInstrumentAdded: (epic: SymbolEpic, openInChart: boolean) => Promise<void> | void;
  onOpenChartForEpic: (epic: SymbolEpic) => void;
  onOpenWatchlistForEpic: (epic: SymbolEpic) => void;
  onOpenBrokerTab: () => void;
  protectionSettings?: ProtectionSettings;
  protectionStatus?: ProtectionStatusSnapshot | null;
  onOpenProtectionModal?: () => void;
  userTimerEnabled?: boolean;
  onToggleUserTimer?: (enabled: boolean) => Promise<void> | void;
}

export const YouTraProHeader: React.FC<YouTraProHeaderProps> = ({
  portfolios,
  symbols,
  searchQuery,
  onSearchChange,
  onLogoClick,
  onInstrumentAdded,
  onOpenChartForEpic,
  onOpenWatchlistForEpic,
  onOpenBrokerTab,
  protectionSettings,
  protectionStatus,
  onOpenProtectionModal,
  userTimerEnabled = true,
  onToggleUserTimer,
}) => {
  const { theme, toggleTheme, isLight } = useTheme();
  const [nowTickMs, setNowTickMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowTickMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const shieldEnabled = Boolean(userTimerEnabled);
  const phase = protectionStatus?.phase || 'ACTIVE';
  const isCountingToStart = phase === 'WEEKEND_SHIELD' || phase === 'MONDAY_COOLDOWN';
  const targetMs = isCountingToStart
    ? protectionStatus?.nextStartAtMs ?? null
    : protectionStatus?.nextStopAtMs ?? null;
  const remainingMs = targetMs !== null ? Math.max(0, targetMs - nowTickMs) : null;
  const countdownText = remainingMs !== null ? formatDigitalCountdown(remainingMs) : '--:--:--';
  const timerPhaseLabel = !shieldEnabled
    ? 'TIMER OFF'
    : isCountingToStart
    ? 'BOT START'
    : 'AUTO CLOSE';
  const timerTooltip = !shieldEnabled
    ? 'Auto-Close Timer is disabled for your account · Slide switch to enable'
    : isCountingToStart
    ? `Bot starts in ${countdownText} (${protectionStatus?.nextStartDubaiLabel || 'Mon 02:25 GST'}) · Click to view schedule`
    : `Auto-Close in ${countdownText} (${protectionStatus?.nextStopDubaiLabel || 'Sat 01:30 GST'}) · Bot Start: ${protectionStatus?.nextStartDubaiLabel || 'Mon 02:25 GST'} · Click to view schedule`;

  const rawBalance = portfolios.reduce((s, p) => s + (p.availableMargin || p.balance || p.equity || 0), 0);
  const animBalance = useAnimatedNumber(rawBalance);
  const onlyInrPortfolios =
    portfolios.length > 0 &&
    portfolios.every(p => p.brokerType === 'DHAN' || String(p.currency || '').toUpperCase() === 'INR');
  const balancePrefix = onlyInrPortfolios ? '₹' : '$';
  const hasCapConnected = portfolios.some(
    p => p.brokerType !== 'EXNESS' && p.brokerType !== 'DHAN' && p.connected
  );
  const hasExnConnected = portfolios.some(p => p.brokerType === 'EXNESS' && p.connected);
  const hasDhanConnected = portfolios.some(p => p.brokerType === 'DHAN' && p.connected);
  const connectedBrokerNames = [
    hasCapConnected ? 'Capital.com' : null,
    hasExnConnected ? 'Exness' : null,
    hasDhanConnected ? 'Dhan' : null,
  ].filter(Boolean) as string[];
  const connectedBrokerLabel =
    connectedBrokerNames.length === 0
      ? 'Connected Broker'
      : connectedBrokerNames.length === 1
      ? `${connectedBrokerNames[0]} LIVE`
      : `${connectedBrokerNames.join(' & ')} LIVE`;

  const [selectedBroker, setSelectedBroker] = useState<BrokerSearchFilter>(() => {
    try {
      const saved = window.localStorage.getItem('youtra_search_broker') as BrokerSearchFilter | null;
      if (saved === 'EXNESS' || saved === 'CAPITAL_COM' || saved === 'DHAN' || saved === 'ALL') return saved;
    } catch {
      // Ignore storage access errors
    }
    return 'ALL';
  });
  const userPickedBrokerRef = useRef<boolean>(false);

  // Auto-select connected broker on initial portfolio load unless user explicitly changed it
  useEffect(() => {
    if (userPickedBrokerRef.current) return;
    if (hasDhanConnected && !hasCapConnected && !hasExnConnected && selectedBroker !== 'DHAN') {
      setSelectedBroker('DHAN');
    } else if (hasExnConnected && !hasCapConnected && !hasDhanConnected && selectedBroker !== 'EXNESS') {
      setSelectedBroker('EXNESS');
    } else if (hasCapConnected && !hasExnConnected && !hasDhanConnected && selectedBroker !== 'CAPITAL_COM') {
      setSelectedBroker('CAPITAL_COM');
    }
  }, [hasExnConnected, hasCapConnected, hasDhanConnected, selectedBroker]);

  const handleSelectBroker = (next: BrokerSearchFilter) => {
    userPickedBrokerRef.current = true;
    setSelectedBroker(next);
    setActionNotice(null);
    try {
      window.localStorage.setItem('youtra_search_broker', next);
    } catch {
      // Ignore storage errors
    }
  };

  const activeSearchBrokerLabel =
    selectedBroker === 'DHAN'
      ? 'Dhan LIVE'
      : selectedBroker === 'EXNESS'
      ? 'Exness LIVE'
      : selectedBroker === 'CAPITAL_COM'
      ? 'Capital.com LIVE'
      : connectedBrokerLabel;
  const selectedBrokerConnected =
    selectedBroker === 'DHAN'
      ? hasDhanConnected
      : selectedBroker === 'EXNESS'
      ? hasExnConnected
      : selectedBroker === 'CAPITAL_COM'
      ? hasCapConnected
      : hasExnConnected || hasCapConnected || hasDhanConnected;

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [brokerMarkets, setBrokerMarkets] = useState<BrokerSearchMarket[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [brokerDisconnected, setBrokerDisconnected] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Local matches already in Watchlist & Chart
  const localMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return symbols.slice(0, 6);
    return symbols.filter(
      s =>
        s.epic.toLowerCase().includes(q) ||
        (s.name || '').toLowerCase().includes(q) ||
        (s.shortTag || '').toLowerCase().includes(q)
    );
  }, [symbols, searchQuery]);

  // Close dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        inputRef.current?.blur();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen]);

  // Debounced search against selected connected broker (/api/markets/search?q=...&broker=...)
  useEffect(() => {
    const trimmed = searchQuery.trim();
    if (!dropdownOpen || trimmed.length < 1) {
      setBrokerMarkets([]);
      setSearchError(null);
      setBrokerDisconnected(false);
      setSearching(false);
      return;
    }

    let cancelled = false;
    setSearching(true);
    setSearchError(null);
    setBrokerDisconnected(false);

    const timer = setTimeout(async () => {
      try {
        const brokerParam = selectedBroker === 'ALL' ? '' : `&broker=${encodeURIComponent(selectedBroker)}`;
        const res = await apiFetch(`/api/markets/search?q=${encodeURIComponent(trimmed)}${brokerParam}`, {
          headers: { Accept: 'application/json' },
        });
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok || !data.ok) {
          setBrokerMarkets([]);
          setBrokerDisconnected(Boolean(data.brokerDisconnected));
          setSearchError(data.error || `Could not search ${activeSearchBrokerLabel} scripts.`);
          return;
        }
        setBrokerMarkets(Array.isArray(data.markets) ? data.markets : []);
        setSearchError(null);
        setBrokerDisconnected(false);
      } catch {
        if (!cancelled) {
          setBrokerMarkets([]);
          setSearchError(`Network error searching ${activeSearchBrokerLabel}.`);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchQuery, dropdownOpen, selectedBroker, activeSearchBrokerLabel]);

  const handleAddBrokerScript = async (market: BrokerSearchMarket, openInChart: boolean) => {
    const busyId = `${market.brokerEpic}:${openInChart ? 'chart' : 'watchlist'}`;
    setAddingKey(busyId);
    setActionNotice(null);
    try {
      const res = await apiFetch('/api/instruments/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          brokerEpic: market.brokerEpic,
          broker: market.broker,
          dhanSecurityId: market.dhanSecurityId,
          dhanExchangeSegment: market.dhanExchangeSegment,
          dhanInstrumentType: market.dhanInstrumentType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        if (res.status === 409 && data.epic) {
          // Already added — jump straight to requested destination
          await onInstrumentAdded(data.epic, openInChart);
          setDropdownOpen(false);
          onSearchChange('');
          return;
        }
        setActionNotice({
          ok: false,
          text: data.error || `Could not add ${market.brokerEpic}.`,
        });
        return;
      }

      const addedEpic = String(data.epic || market.brokerEpic) as SymbolEpic;
      // Mark as added locally right away
      setBrokerMarkets(prev =>
        prev.map(m =>
          m.brokerEpic === market.brokerEpic
            ? { ...m, alreadyAdded: true, existingAppEpic: addedEpic }
            : m
        )
      );
      await onInstrumentAdded(addedEpic, openInChart);

      if (openInChart) {
        setDropdownOpen(false);
        onSearchChange('');
      } else {
        setActionNotice({
          ok: true,
          text: `${addedEpic} added to Watchlist & Chart (MANUAL mode).`,
        });
      }
    } catch {
      setActionNotice({ ok: false, text: 'Network error while adding script.' });
    } finally {
      setAddingKey(null);
    }
  };

  return (
    <header
      className={`shrink-0 sticky top-0 z-40 pt-[env(safe-area-inset-top)] border-b transition-colors ${
        isLight
          ? 'bg-white/95 backdrop-blur-md border-slate-200/90 text-slate-900'
          : 'bg-[#090c12]/95 backdrop-blur-md border-[#1f2937] text-white'
      }`}
    >
      <div className="max-w-5xl w-full mx-auto h-[54px] px-3.5 sm:px-5 flex items-center justify-between gap-2 sm:gap-2.5">
        {/* Left: Crisp Logo + YouTra Pro + Multi Portfolio Bot */}
        <button
          type="button"
          onClick={onLogoClick}
          className="flex items-center gap-2 shrink-0 text-left focus:outline-none cursor-pointer"
          aria-label="YouTra Pro Home"
        >
          <div className="w-9 h-9 rounded-lg bg-[#04101f] border border-slate-700/70 overflow-hidden flex items-center justify-center shrink-0 shadow-xs">
            <img
              src="/pwa-192x192.png?v=3"
              alt="YouTra Pro"
              referrerPolicy="no-referrer"
              className="w-9 h-9 object-cover"
            />
          </div>
          <span className="flex flex-col leading-none">
            <span className="text-[14.5px] font-bold tracking-tight whitespace-nowrap text-slate-900 dark:text-white">
              YouTra Pro
            </span>
            <span className="hidden sm:block text-[10px] font-medium tracking-tight whitespace-nowrap text-slate-500 dark:text-slate-400 mt-0.5">
              Multi Portfolio Bot
            </span>
          </span>
        </button>

        {/* Center: Search Bar + Professional Digital Bot Countdown Timer side-by-side */}
        <div className="flex-1 min-w-0 flex items-center justify-center gap-2 max-w-[575px]">
          <div ref={searchContainerRef} className="relative flex-1 max-w-[360px] min-w-[100px]">
          <div
            className={`relative flex items-center h-9 rounded-full pl-1.5 pr-2.5 transition-colors ${
              isLight
                ? 'bg-slate-100/95 border border-slate-200/80 focus-within:border-emerald-500/70 focus-within:bg-white'
                : 'bg-[#121824] border border-[#243043] focus-within:border-emerald-500/70'
            }`}
          >
            {/* Compact Broker Dropdown inside Search Control */}
            <div className="relative flex items-center shrink-0">
              <select
                value={selectedBroker}
                onChange={e => {
                  handleSelectBroker(e.target.value as BrokerSearchFilter);
                  setDropdownOpen(true);
                }}
                aria-label="Select broker for script search"
                title="Select broker to search live scripts"
                className={`appearance-none h-7 pl-2 pr-5 rounded-full text-[11px] font-bold tracking-tight cursor-pointer focus:outline-none transition-colors ${
                  isLight
                    ? 'bg-white border border-slate-200/90 text-slate-800 hover:border-slate-300'
                    : 'bg-[#1a2333] border border-[#2d3a50] text-slate-100 hover:border-slate-500'
                }`}
              >
                <option value="EXNESS">Exness</option>
                <option value="CAPITAL_COM">Capital</option>
                <option value="DHAN">Dhan</option>
                <option value="ALL">All</option>
              </select>
              <ChevronDown className="w-3 h-3 text-slate-400 pointer-events-none absolute right-1.5" />
            </div>

            <span className="h-4 w-px bg-slate-200 dark:bg-[#243043] mx-1.5 shrink-0" />

            <Search className="w-3.5 h-3.5 text-slate-400 shrink-0 mr-1.5 hidden xs:block sm:block" />
            <input
              ref={inputRef}
              type="text"
              value={searchQuery}
              onFocus={() => {
                setDropdownOpen(true);
                setActionNotice(null);
              }}
              onChange={e => {
                onSearchChange(e.target.value);
                setDropdownOpen(true);
                setActionNotice(null);
              }}
              placeholder={
                selectedBroker === 'DHAN'
                  ? 'Search Dhan NSE/BSE/MCX...'
                  : selectedBroker === 'EXNESS'
                  ? 'Search Exness scripts...'
                  : selectedBroker === 'CAPITAL_COM'
                  ? 'Search Capital.com scripts...'
                  : 'Search broker scripts...'
              }
              aria-label="Search connected broker scripts to add to Watchlist or Chart"
              className="w-full min-w-0 bg-transparent text-[13px] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none"
            />
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 text-emerald-500 animate-spin shrink-0 ml-1" />
            ) : searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setBrokerMarkets([]);
                  setSearchError(null);
                  setActionNotice(null);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}
          </div>

          {/* Mobile-First Connected Broker Search Dropdown */}
          {dropdownOpen && (
            <div
              className={`fixed inset-x-3 top-[calc(58px+env(safe-area-inset-top))] sm:absolute sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:top-[44px] sm:w-[490px] max-h-[74vh] overflow-y-auto rounded-2xl border shadow-2xl z-50 ${
                isLight
                  ? 'bg-white border-slate-200/95 text-slate-900'
                  : 'bg-[#0e131b] border-[#243043] text-white'
              }`}
            >
              {/* Header Bar inside Search Panel */}
              <div className="sticky top-0 z-10 px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-slate-100 dark:border-[#1c2432] bg-white/95 dark:bg-[#0e131b]/95 backdrop-blur-sm">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                      selectedBrokerConnected
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/35'
                        : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/35'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        selectedBrokerConnected ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    {selectedBrokerConnected ? `${activeSearchBrokerLabel}` : `${activeSearchBrokerLabel} Offline`}
                  </span>
                  <span className="text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 truncate">
                    {searchQuery.trim()
                      ? `Scripts matching "${searchQuery.trim()}"`
                      : 'Add scripts to Watchlist & Chart'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDropdownOpen(false)}
                  aria-label="Close search panel"
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Prompt to connect selected broker if not yet connected */}
              {!selectedBrokerConnected && !searchQuery.trim() && (
                <div className="mx-3 mt-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 px-3 py-2.5 text-[11.5px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>Connect {activeSearchBrokerLabel} first to search its live scripts.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenBrokerTab();
                    }}
                    className="h-7 px-2.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Building2 className="w-3 h-3" />
                    Connect
                  </button>
                </div>
              )}

              {/* Action Notice Banner */}
              {actionNotice && (
                <div
                  className={`mx-3 mt-2.5 rounded-xl px-3 py-2 text-[11.5px] font-medium flex items-center justify-between gap-2 border ${
                    actionNotice.ok
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-500/35 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300'
                  }`}
                >
                  <span>{actionNotice.text}</span>
                  <button
                    type="button"
                    onClick={() => setActionNotice(null)}
                    className="opacity-70 hover:opacity-100 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Section 1: Selected Broker Live Search Results */}
              {searchQuery.trim().length >= 1 && (
                <div className="p-2.5 border-b border-slate-100 dark:border-[#1c2432]">
                  <div className="px-1.5 pb-1.5 flex items-center justify-between">
                    <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      Live Broker Catalog ({activeSearchBrokerLabel})
                    </span>
                    {searching && (
                      <span className="text-[10.5px] text-emerald-600 dark:text-emerald-400 font-medium">
                        Searching…
                      </span>
                    )}
                  </div>

                  {searchError && (
                    <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-500/30 px-3 py-2.5 text-[11.5px] text-amber-800 dark:text-amber-200 space-y-2">
                      <div className="flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <span>{searchError}</span>
                      </div>
                      {brokerDisconnected && (
                        <button
                          type="button"
                          onClick={() => {
                            setDropdownOpen(false);
                            onOpenBrokerTab();
                          }}
                          className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Building2 className="w-3.5 h-3.5" />
                          Open Broker Setup
                        </button>
                      )}
                    </div>
                  )}

                  {!searching && !searchError && brokerMarkets.length === 0 && (
                    <div className="px-2 py-3 text-xs text-slate-500 dark:text-slate-400">
                      No {activeSearchBrokerLabel} scripts found for &ldquo;{searchQuery.trim()}&rdquo;.{' '}
                      {selectedBroker === 'DHAN'
                        ? 'Try NSE/BSE/MCX tickers like RELIANCE, TCS, HDFCBANK, NIFTY, BANKNIFTY.'
                        : 'Try tickers like XAUUSD, BTCUSD, EURUSD, US30, RELIANCE.'}
                    </div>
                  )}

                  {brokerMarkets.length > 0 && (
                    <div className="divide-y divide-slate-100 dark:divide-[#1a2230]">
                      {brokerMarkets.map(market => {
                        const isAddingWatch = addingKey === `${market.brokerEpic}:watchlist`;
                        const isAddingChart = addingKey === `${market.brokerEpic}:chart`;
                        const anyAdding = addingKey !== null;
                        const appEpic = (market.existingAppEpic || market.brokerEpic) as SymbolEpic;

                        return (
                          <div
                            key={`${market.broker || 'BRK'}-${market.brokerEpic}-${market.dhanSecurityId || ''}`}
                            className="py-2.5 px-1.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                                  {market.brokerEpic}
                                </span>
                                {market.broker && (
                                  <span className="text-[9.5px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#1a2333] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-[#2a364a]">
                                    {market.broker === 'DHAN'
                                      ? 'DHAN'
                                      : market.broker === 'EXNESS'
                                      ? 'EXNESS'
                                      : 'CAPITAL'}
                                  </span>
                                )}
                                <span className="text-[10.5px] font-medium text-slate-400 dark:text-slate-500">
                                  {market.category} · {market.currency}
                                </span>
                              </div>
                              <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {market.name}
                              </div>
                              {(market.bid !== null || market.offer !== null) && (
                                <div className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                                  {market.bid !== null && <span>Bid {market.bid}</span>}
                                  {market.offer !== null && <span>Ask {market.offer}</span>}
                                  {market.percentageChange !== null && (
                                    <span
                                      className={
                                        market.percentageChange >= 0
                                          ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                                          : 'text-rose-600 dark:text-rose-400 font-semibold'
                                      }
                                    >
                                      {market.percentageChange >= 0 ? '+' : ''}
                                      {market.percentageChange.toFixed(2)}%
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>

                            {market.alreadyAdded ? (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenWatchlistForEpic(appEpic);
                                    setDropdownOpen(false);
                                  }}
                                  className="h-8 px-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Check className="w-3 h-3" />
                                  Watchlist
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenChartForEpic(appEpic);
                                    setDropdownOpen(false);
                                    onSearchChange('');
                                  }}
                                  className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <BarChart2 className="w-3 h-3" />
                                  Chart
                                </button>
                              </div>
                            ) : (
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={anyAdding}
                                  onClick={() => void handleAddBrokerScript(market, false)}
                                  className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#161f2e] dark:hover:bg-[#1f2b3f] border border-slate-200 dark:border-[#2a364a] text-slate-800 dark:text-slate-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                >
                                  {isAddingWatch ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Plus className="w-3 h-3" />
                                  )}
                                  Watchlist
                                </button>
                                <button
                                  type="button"
                                  disabled={anyAdding}
                                  onClick={() => void handleAddBrokerScript(market, true)}
                                  className="h-8 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                                >
                                  {isAddingChart ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <BarChart2 className="w-3 h-3" />
                                  )}
                                  + Chart
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Section 2: Active Scripts Already in Watchlist & Chart */}
              <div className="p-2.5">
                <div className="px-1.5 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  In Your Watchlist &amp; Chart ({localMatches.length})
                </div>

                {localMatches.length === 0 ? (
                  <div className="px-2 py-2 text-xs text-slate-500 dark:text-slate-400">
                    Type any {activeSearchBrokerLabel} symbol above (e.g. XAUUSD, BTCUSD, EURUSD, US30) to search &amp; add it.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-[#1a2230]">
                    {localMatches.map(sym => (
                        <div
                          key={sym.epic}
                          className="py-2 px-1.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                                {sym.epic}
                              </span>
                              <span className="text-[11.5px] font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                                {sym.cmp > 0 ? sym.cmp.toFixed(sym.tick < 0.01 ? 4 : 2) : '--'}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {sym.name}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onOpenWatchlistForEpic(sym.epic);
                                setDropdownOpen(false);
                              }}
                              className="h-8 px-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#161f2e] dark:hover:bg-[#1f2b3f] text-slate-700 dark:text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <ListChecks className="w-3 h-3" />
                              <span className="hidden sm:inline">Watchlist</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onOpenChartForEpic(sym.epic);
                                setDropdownOpen(false);
                                onSearchChange('');
                              }}
                              className="h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <BarChart2 className="w-3 h-3" />
                              Chart
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}
          </div>

          {/* Institutional Digital Bot Countdown Timer with Per-User Enable/Disable Slider */}
          <div
            className={`h-9 pl-2.5 pr-2 rounded-xl border flex items-center gap-2 shrink-0 transition-all select-none ${
              !shieldEnabled
                ? isLight
                  ? 'bg-slate-100 border-slate-200/90 text-slate-500'
                  : 'bg-[#121824] border-[#243043] text-slate-400'
                : isLight
                ? 'bg-[#0b1220] border-slate-800/90 text-white shadow-[0_1px_3px_rgba(15,23,42,0.18)]'
                : 'bg-[#0f1726] border-[#29384f] text-white shadow-[0_1px_4px_rgba(0,0,0,0.35)]'
            }`}
          >
            <button
              type="button"
              onClick={() => onOpenProtectionModal?.()}
              title={timerTooltip}
              aria-label={timerTooltip}
              className="flex items-center gap-2 h-full focus:outline-none cursor-pointer"
            >
              <span className="flex items-center gap-1.5 shrink-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    !shieldEnabled
                      ? 'bg-slate-400'
                      : isCountingToStart
                      ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)] animate-pulse'
                      : phase === 'PRE_CLOSE_CUTOFF'
                      ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.85)] animate-pulse'
                      : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]'
                  }`}
                />
                <Timer
                  className={`w-3.5 h-3.5 shrink-0 md:hidden ${
                    !shieldEnabled
                      ? 'text-slate-400'
                      : isCountingToStart
                      ? 'text-emerald-400'
                      : 'text-amber-400'
                  }`}
                />
                <span
                  className={`hidden md:inline text-[10px] font-extrabold uppercase tracking-[0.08em] leading-none whitespace-nowrap ${
                    !shieldEnabled
                      ? 'text-slate-400'
                      : isCountingToStart
                      ? 'text-emerald-300'
                      : phase === 'PRE_CLOSE_CUTOFF'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                  }`}
                >
                  {timerPhaseLabel}
                </span>
              </span>

              {shieldEnabled && (
                <>
                  <span className="hidden md:block w-px h-4 bg-white/15 shrink-0" />
                  <span className="text-[12px] sm:text-[12.5px] font-bold tracking-[0.03em] tabular-nums leading-none whitespace-nowrap text-white">
                    {countdownText}
                  </span>
                </>
              )}
            </button>

            {onToggleUserTimer && (
              <>
                <span
                  className={`w-px h-4 shrink-0 ${
                    shieldEnabled ? 'bg-white/15' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                />
                <button
                  type="button"
                  role="switch"
                  aria-checked={shieldEnabled}
                  aria-label={shieldEnabled ? 'Disable auto-close timer for your account' : 'Enable auto-close timer for your account'}
                  title={shieldEnabled ? 'Timer Enabled · Slide to disable' : 'Timer Disabled · Slide to enable'}
                  onClick={e => {
                    e.stopPropagation();
                    void onToggleUserTimer(!shieldEnabled);
                  }}
                  className={`relative inline-flex h-[18px] w-8 shrink-0 rounded-full p-0.5 transition-colors duration-200 cursor-pointer focus:outline-none ${
                    shieldEnabled
                      ? 'bg-emerald-500 hover:bg-emerald-400'
                      : isLight
                      ? 'bg-slate-300 hover:bg-slate-400'
                      : 'bg-slate-700 hover:bg-slate-600'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`inline-block h-[14px] w-[14px] rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                      shieldEnabled ? 'translate-x-[14px]' : 'translate-x-0'
                    }`}
                  />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Right: Light/Dark Theme Switch + Balance Chip */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            role="switch"
            aria-checked={theme === 'dark'}
            aria-label={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            title={isLight ? 'Switch to Dark Mode' : 'Switch to Light Mode'}
            onClick={toggleTheme}
            className={`relative inline-flex items-center justify-between w-[54px] h-[30px] px-1.5 rounded-full border transition-colors cursor-pointer shrink-0 ${
              isLight
                ? 'bg-slate-100 border-slate-200 hover:border-slate-300'
                : 'bg-[#131924] border-[#263142] hover:border-slate-600'
            }`}
          >
            <span
              aria-hidden="true"
              className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full shadow-xs transition-transform duration-200 ease-out ${
                theme === 'dark'
                  ? 'translate-x-[24px] bg-slate-800 border border-slate-700'
                  : 'translate-x-0 bg-white border border-slate-200/80'
              }`}
            />
            <Sun
              className={`relative z-10 w-3.5 h-3.5 transition-colors ${
                isLight ? 'text-amber-500' : 'text-slate-500'
              }`}
            />
            <Moon
              className={`relative z-10 w-3.5 h-3.5 transition-colors ${
                theme === 'dark' ? 'text-emerald-400' : 'text-slate-400'
              }`}
            />
          </button>

          <div
            title="Available Broker Balance"
            className={`h-[30px] px-2.5 rounded-full flex items-center justify-center text-[12.5px] font-bold tabular-nums whitespace-nowrap border ${
              isLight
                ? 'bg-slate-100/95 border-slate-200/80 text-slate-900'
                : 'bg-[#131924] border-[#263142] text-white'
            } ${
              animBalance.flash === 'up'
                ? 'animate-flash-up'
                : animBalance.flash === 'down'
                ? 'animate-flash-down'
                : ''
            }`}
          >
            {balancePrefix}
            {animBalance.displayValue.toLocaleString(onlyInrPortfolios ? 'en-IN' : 'en-US', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            })}
          </div>
        </div>
      </div>
    </header>
  );
};
