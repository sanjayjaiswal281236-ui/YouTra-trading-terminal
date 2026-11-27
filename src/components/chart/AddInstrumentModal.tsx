import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Trash2,
  X,
  ShieldCheck,
  Loader2,
  Check,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import {
  CORE_EPICS,
  PortfolioAccount,
  Position,
  SupportedBrokerType,
  SymbolEpic,
  SymbolMarket,
} from '../../types/trading';
import { apiFetch } from '../../utils/nativeBridge';
import {
  getBrokerDisplayLabel,
  getBrokerLiveLabel,
  getCleanTicker,
  getSymbolBroker,
} from '../../utils/brokerScope';

interface BrokerMarketSearchItem {
  broker?: SupportedBrokerType;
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
  lotSize?: number;
  minDealSize?: number;
  dhanSecurityId?: string;
  dhanExchangeSegment?: string;
  dhanInstrumentType?: string;
}

interface AddInstrumentModalProps {
  open: boolean;
  onClose: () => void;
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker?: (broker: SupportedBrokerType) => void;
  symbols: Record<string, SymbolMarket>;
  positions: Position[];
  portfolios?: PortfolioAccount[];
  onInstrumentAdded: (epic: SymbolEpic, broker?: SupportedBrokerType) => void;
  onInstrumentRemoved: (epic: SymbolEpic, nextSelectedEpic?: SymbolEpic) => void;
  onSelectEpic: (epic: SymbolEpic) => void;
}

const QUICK_SEARCH_SYMBOLS = [
  'US30',
  'SILVER',
  'US500',
  'EURUSD',
  'GBPUSD',
  'SOLUSD',
  'DE40',
  'NATURALGAS',
];

const DHAN_QUICK_SEARCH_SYMBOLS = [
  'RELIANCE',
  'TCS',
  'HDFCBANK',
  'INFY',
  'ICICIBANK',
  'SBIN',
  'NIFTY',
  'BANKNIFTY',
];

const CORE_SET = new Set<string>(CORE_EPICS);

function fmtQuote(v: number | null): string {
  if (v === null || !Number.isFinite(v) || v <= 0) return '—';
  if (v < 5) return v.toFixed(4);
  if (v < 100) return v.toFixed(3);
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const AddInstrumentModal: React.FC<AddInstrumentModalProps> = ({
  open,
  onClose,
  activeBroker,
  onChangeActiveBroker,
  symbols,
  positions,
  portfolios = [],
  onInstrumentAdded,
  onInstrumentRemoved,
  onSelectEpic,
}) => {
  const hasExnConnected = portfolios.some(p => p.brokerType === 'EXNESS' && p.connected);
  const hasDhanConnected = portfolios.some(p => p.brokerType === 'DHAN' && p.connected);
  const hasCapConnected = portfolios.some(
    p => p.brokerType !== 'EXNESS' && p.brokerType !== 'DHAN' && p.connected
  );

  const [selectedBroker, setSelectedBroker] = useState<SupportedBrokerType>(activeBroker);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [results, setResults] = useState<BrokerMarketSearchItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [brokerDisconnected, setBrokerDisconnected] = useState(false);
  const [addingEpic, setAddingEpic] = useState<string | null>(null);
  const [removingEpic, setRemovingEpic] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const selectedBrokerLabel = getBrokerLiveLabel(selectedBroker);

  useEffect(() => {
    if (open) {
      setSelectedBroker(activeBroker);
      setResults([]);
      setHasSearched(false);
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [open, activeBroker]);

  const brokerSymbols = Object.values(symbols).filter(s => s && getSymbolBroker(s) === selectedBroker);
  const activeCount = brokerSymbols.length;
  const maxInstruments = 15;
  const customSymbols = brokerSymbols
    .filter(s => !(selectedBroker === 'CAPITAL_COM' && CORE_SET.has(s.epic)))
    .sort((a, b) => getCleanTicker(a).localeCompare(getCleanTicker(b)));

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const t = setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const runSearch = async (termOverride?: string, brokerOverride?: SupportedBrokerType) => {
    const q = (termOverride ?? query).trim();
    const effBroker = brokerOverride ?? selectedBroker;
    if (termOverride !== undefined) setQuery(termOverride);
    if (!q) {
      setErrorMsg('Type a symbol or market name (for example US30, SILVER, or EURUSD).');
      return;
    }
    setSearching(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setBrokerDisconnected(false);
    try {
      const brokerParam = `&broker=${encodeURIComponent(effBroker)}`;
      const res = await apiFetch(`/api/markets/search?q=${encodeURIComponent(q)}${brokerParam}`);
      const data = await res.json();
      setHasSearched(true);
      if (!res.ok || !data.ok) {
        setResults([]);
        setBrokerDisconnected(Boolean(data.brokerDisconnected));
        setErrorMsg(data.error || `Could not search ${getBrokerLiveLabel(effBroker)} markets.`);
        return;
      }
      setResults(Array.isArray(data.markets) ? data.markets : []);
    } catch (err: any) {
      setHasSearched(true);
      setResults([]);
      setErrorMsg(err?.message || `Network error while searching ${getBrokerLiveLabel(effBroker)}.`);
    } finally {
      setSearching(false);
    }
  };

  const handleAdd = async (item: BrokerMarketSearchItem) => {
    const brokerEpic = item.brokerEpic;
    const targetBroker: SupportedBrokerType = item.broker || selectedBroker;
    setAddingEpic(brokerEpic);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/instruments/add', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brokerEpic,
          broker: targetBroker,
          dhanSecurityId: item.dhanSecurityId,
          dhanExchangeSegment: item.dhanExchangeSegment,
          dhanInstrumentType: item.dhanInstrumentType,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || `Failed to add ${brokerEpic}.`);
        return;
      }
      setResults(prev =>
        prev.map(entry =>
          entry.brokerEpic === brokerEpic
            ? { ...entry, alreadyAdded: true, existingAppEpic: data.epic }
            : entry
        )
      );
      setInfoMsg(
        `${brokerEpic} added to ${getBrokerDisplayLabel(targetBroker)} Watchlist & Chart (MANUAL mode) with live verified lot rules.`
      );
      onInstrumentAdded(data.epic, targetBroker);
    } catch (err: any) {
      setErrorMsg(err?.message || `Failed to add ${brokerEpic}.`);
    } finally {
      setAddingEpic(null);
    }
  };

  const handleRemove = async (epic: SymbolEpic) => {
    setRemovingEpic(epic);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/instruments/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epic }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || `Could not remove ${epic}.`);
        return;
      }
      setResults(prev =>
        prev.map(item =>
          item.existingAppEpic === epic || item.brokerEpic === epic
            ? { ...item, alreadyAdded: false, existingAppEpic: null }
            : item
        )
      );
      setInfoMsg(`Removed ${epic} from your terminal.`);
      onInstrumentRemoved(epic, data.selectedEpic);
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not remove ${epic}.`);
    } finally {
      setRemovingEpic(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 dark:bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#2a3140] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-gray-50 dark:bg-[#050608] border-b border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-gray-900 dark:text-white tracking-tight">
                Add Broker Instrument
              </h2>
              <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-gray-200 dark:bg-[#161b26] border border-gray-300 dark:border-[#2a3140] text-gray-700 dark:text-slate-300 tabular-nums">
                {activeCount}/{maxInstruments}
              </span>
            </div>
            <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">
              Select your connected broker and search live markets to add a Renko chart tab with verified broker lot rules.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Instrument modal"
            className="p-1.5 rounded-lg text-gray-500 hover:text-black hover:bg-gray-200 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Controls */}
        <div className="p-4 border-b border-gray-200 dark:border-[#1f242d] space-y-3 bg-white dark:bg-[#080a0e]">
          <form
            onSubmit={e => {
              e.preventDefault();
              void runSearch();
            }}
            className="flex items-center gap-2 flex-wrap sm:flex-nowrap"
          >
            <select
              value={selectedBroker}
              onChange={e => {
                const next = e.target.value as SupportedBrokerType;
                setSelectedBroker(next);
                onChangeActiveBroker?.(next);
                setResults([]);
                setHasSearched(false);
                if (query.trim()) {
                  void runSearch(query, next);
                }
              }}
              aria-label="Select Broker"
              className="h-9 px-2.5 rounded-lg bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs font-bold text-gray-900 dark:text-white focus:outline-none focus:border-emerald-500 shrink-0 cursor-pointer"
            >
              <option value="CAPITAL_COM">Capital.com {hasCapConnected ? '(Live)' : ''}</option>
              <option value="EXNESS">Exness {hasExnConnected ? '(Live)' : ''}</option>
              <option value="DHAN">Dhan India {hasDhanConnected ? '(Live)' : ''}</option>
            </select>
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-4 h-4 text-gray-400 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder={
                  selectedBroker === 'DHAN'
                    ? 'Search Dhan NSE/BSE/MCX (e.g. RELIANCE, TCS, NIFTY, BANKNIFTY)...'
                    : `Search ${selectedBrokerLabel} symbol (e.g. XAUUSD, BTCUSD, EURUSD)...`
                }
                maxLength={40}
                className="w-full h-9 pl-9 pr-8 rounded-lg bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white placeholder:text-gray-400 dark:placeholder:text-slate-500 font-mono focus:outline-none focus:border-emerald-500"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 dark:text-slate-500 dark:hover:text-slate-300"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={searching}
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-extrabold transition flex items-center gap-1.5 shrink-0"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              <span>Search</span>
            </button>
          </form>

          {/* Popular broker shortcuts */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-slate-500 font-semibold mr-1">
              Quick search:
            </span>
            {(selectedBroker === 'DHAN' ? DHAN_QUICK_SEARCH_SYMBOLS : QUICK_SEARCH_SYMBOLS).map(sym => (
              <button
                key={sym}
                type="button"
                onClick={() => void runSearch(sym)}
                disabled={searching}
                className="h-6 px-2 rounded bg-gray-100 hover:bg-gray-200 dark:bg-[#11151d] dark:hover:bg-[#1a202c] border border-gray-200 dark:border-[#1f242d] text-[11px] font-mono text-gray-800 dark:text-slate-300 hover:text-black dark:hover:text-white transition"
              >
                {sym}
              </button>
            ))}
          </div>

          {/* Safety reminder */}
          <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-200/90">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              New instruments always start safely in <strong className="text-emerald-700 dark:text-emerald-300">MANUAL</strong> mode with ATR 5 / Div 5 and real {selectedBrokerLabel} tick &amp; lot limits.
            </span>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/40 text-xs text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div>{errorMsg}</div>
                {brokerDisconnected && (
                  <div className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                    Connect {selectedBrokerLabel} on the Broker tab to search its live catalog.
                  </div>
                )}
              </div>
            </div>
          )}

          {infoMsg && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-500/40 text-xs text-emerald-800 dark:text-emerald-200">
              <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>{infoMsg}</span>
            </div>
          )}
        </div>

        {/* Scrollable Body: Search Results + Custom Instruments Manager */}
        <div className="flex-1 overflow-y-auto divide-y divide-gray-200 dark:divide-[#1f242d]">
          {/* Search Results */}
          <div className="p-4">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {selectedBrokerLabel} Market Results
              </h3>
              {hasSearched && !searching && (
                <span className="text-[11px] font-mono text-gray-500 dark:text-slate-500 tabular-nums">
                  {results.length} found
                </span>
              )}
            </div>

            {searching ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-slate-400">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-emerald-400" />
                <span>Searching {selectedBrokerLabel} catalog...</span>
              </div>
            ) : !hasSearched ? (
              <div className="py-6 text-center text-xs text-gray-500 dark:text-slate-500">
                Search any {selectedBrokerLabel} instrument above or click a quick-search shortcut like{' '}
                <span className="font-semibold text-gray-800 dark:text-slate-300">
                  {selectedBroker === 'DHAN' ? 'RELIANCE' : 'US30'}
                </span>{' '}
                or{' '}
                <span className="font-semibold text-gray-800 dark:text-slate-300">
                  {selectedBroker === 'DHAN' ? 'NIFTY' : 'EURUSD'}
                </span>
                .
              </div>
            ) : results.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-500 dark:text-slate-500">
                No matching {selectedBrokerLabel} markets found for <span className="font-semibold text-gray-800 dark:text-slate-300">"{query}"</span>.
              </div>
            ) : (
              <div className="border border-gray-200 dark:border-[#1f242d] rounded-lg overflow-hidden divide-y divide-gray-200 dark:divide-[#1f242d]">
                {results.map(item => {
                  const isAdding = addingEpic === item.brokerEpic;
                  const isTradeable = item.marketStatus.toUpperCase() === 'TRADEABLE';
                  return (
                    <div
                      key={item.brokerEpic}
                      className="px-3 py-2.5 bg-white hover:bg-gray-50 dark:bg-[#0b0d11] dark:hover:bg-[#11151d] transition flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-extrabold text-gray-900 dark:text-white">
                            {item.brokerEpic}
                          </span>
                          <span className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-gray-100 dark:bg-[#161b26] text-gray-700 dark:text-slate-300 border border-gray-200 dark:border-[#2a3140]">
                            {item.category}
                          </span>
                          <span
                            className={`text-[10.5px] font-bold ${
                              isTradeable ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400 dark:text-slate-500'
                            }`}
                          >
                            {item.marketStatus}
                          </span>
                        </div>
                        <div className="text-[11.5px] text-gray-500 dark:text-slate-400 truncate mt-0.5">
                          {item.name} · {item.currency}
                          {item.lotSize && item.lotSize > 0
                            ? ` · Lot ${item.lotSize}`
                            : item.minDealSize && item.minDealSize > 0
                            ? ` · Min ${item.minDealSize}`
                            : ''}
                        </div>
                      </div>

                      <div className="text-right font-mono tabular-nums shrink-0 hidden sm:block">
                        <div className="text-[11.5px] text-gray-900 dark:text-slate-200">
                          {fmtQuote(item.bid)} / {fmtQuote(item.offer)}
                        </div>
                        {item.percentageChange !== null && (
                          <div
                            className={`text-[10.5px] font-bold ${
                              item.percentageChange >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {item.percentageChange >= 0 ? '+' : ''}
                            {item.percentageChange.toFixed(2)}%
                          </div>
                        )}
                      </div>

                      <div className="shrink-0">
                        {item.alreadyAdded ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (item.existingAppEpic) {
                                onSelectEpic(item.existingAppEpic);
                                onClose();
                              }
                            }}
                            className="h-7 px-2.5 rounded-md bg-gray-100 hover:bg-gray-200 dark:bg-[#161b26] dark:hover:bg-[#1f2636] border border-gray-200 dark:border-[#2a3140] text-[11px] font-bold text-gray-700 dark:text-slate-300 flex items-center gap-1 transition"
                          >
                            <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            <span>Added</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(addingEpic) || activeCount >= maxInstruments}
                            onClick={() => void handleAdd(item)}
                            className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-extrabold flex items-center gap-1 transition"
                          >
                            {isAdding ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Plus className="w-3 h-3" />
                            )}
                            <span>{isAdding ? 'Adding...' : 'Add'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Custom Instruments List */}
          <div className="p-4 bg-gray-50 dark:bg-[#050608]">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-gray-500 dark:text-slate-400">
                {getBrokerDisplayLabel(selectedBroker)} Added Scripts ({customSymbols.length})
              </h3>
              {selectedBroker === 'CAPITAL_COM' && (
                <span className="text-[10px] text-gray-500 dark:text-slate-500">
                  Core 5 (XAUUSD, US100, ETHUSD, BTCUSD, USOIL) are permanently protected
                </span>
              )}
            </div>

            {customSymbols.length === 0 ? (
              <div className="text-xs text-gray-500 dark:text-slate-500 py-2">
                No {getBrokerDisplayLabel(selectedBroker)} custom scripts added yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {customSymbols.map(sym => {
                  const posCount = positions.filter(p => p.epic === sym.epic).length;
                  const isAuto = Boolean(sym.config?.autoMode);
                  const blockedReason = isAuto
                    ? 'Switch to MANUAL first'
                    : posCount > 0
                    ? `Has ${posCount} active position/order`
                    : null;
                  const isRemoving = removingEpic === sym.epic;
                  return (
                    <div
                      key={sym.epic}
                      className="px-3 py-2 rounded-lg bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-extrabold text-gray-900 dark:text-white">
                            {getCleanTicker(sym)}
                          </span>
                          <span
                            className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${
                              isAuto
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40'
                                : 'bg-gray-100 text-gray-700 border-gray-200 dark:bg-[#161b26] dark:text-slate-300 dark:border-[#2a3140]'
                            }`}
                          >
                            {isAuto ? 'AUTO' : 'MANUAL'}
                          </span>
                          <span className="text-[11px] text-gray-500 dark:text-slate-400 truncate">{sym.name}</span>
                        </div>
                        <div className="text-[10px] font-mono text-gray-500 dark:text-slate-500 mt-0.5 tabular-nums">
                          Min {sym.minDealSize} · Step {sym.dealSizeIncrement} · Tick {sym.tick}
                          {posCount > 0 ? ` · ${posCount} Active` : ''}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectEpic(sym.epic);
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded-md bg-gray-100 hover:bg-gray-200 dark:bg-[#161b26] dark:hover:bg-[#1f2636] text-gray-800 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Chart</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(blockedReason) || isRemoving}
                          title={blockedReason || `Remove ${sym.epic}`}
                          onClick={() => void handleRemove(sym.epic)}
                          className="h-7 px-2.5 rounded-md bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/60 dark:hover:bg-rose-900/70 disabled:opacity-40 border border-rose-300 dark:border-rose-500/40 text-rose-700 dark:text-rose-300 text-[11px] font-bold flex items-center gap-1 transition"
                        >
                          {isRemoving ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
