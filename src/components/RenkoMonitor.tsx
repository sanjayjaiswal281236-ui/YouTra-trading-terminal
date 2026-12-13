import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  CORE_EPICS,
  SymbolMarket,
  PortfolioAccount,
  Position,
  LogEntry,
  SymbolEpic,
  SupportedBrokerType,
  SymbolStrategyConfig,
  RenkoBrick,
} from '../types/trading';
import { usePriceFlashes, useConfirmedBrickTracker } from '../hooks/usePriceFlash';
import { apiFetch } from '../utils/nativeBridge';
import { formatDubaiAuditDateTime } from '../utils/dubaiTime';
import {
  ALL_BROKERS,
  getBrokerCurrencySymbol,
  getBrokerDisplayLabel,
  getBrokerLiveLabel,
  getBrokerShortLabel,
  getCleanTicker,
  getSymbolBroker,
  resolvePortfolioBroker,
} from '../utils/brokerScope';
import {
  Shield,
  Zap,
  Sliders,
  Maximize2,
  Minimize2,
  Percent,
  Lock,
  CheckCircle2,
  ArrowUpRight,
  ArrowDownRight,
  X,
  ShieldAlert,
  FileCode,
  PanelRightClose,
  PanelRightOpen,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  Activity,
  Plus,
  Check,
  SlidersHorizontal,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import { LeftChartToolbar } from './chart/LeftChartToolbar';
import { ZoomControlsDock } from './chart/ZoomControlsDock';
import { ChartDrawingsOverlay } from './chart/ChartDrawingsOverlay';
import { ScriptsDrawer } from './chart/ScriptsDrawer';
import { IndicatorsPanel } from './chart/IndicatorsPanel';
import { SupertrendOverlay } from './chart/SupertrendOverlay';
import { HilegaMilegaPane } from './chart/HilegaMilegaPane';
import { AddInstrumentModal } from './chart/AddInstrumentModal';
import {
  ChartIndicatorsState,
  DEFAULT_CHART_INDICATORS_STATE,
  computeHilegaMilega,
  computeSupertrend,
} from '../utils/chartIndicators';
import {
  ChartAnchorPoint,
  ChartDrawing,
  ChartToolId,
  ChartViewportState,
} from './chart/types';

interface RenkoMonitorProps {
  activeBroker: SupportedBrokerType;
  onChangeActiveBroker: (broker: SupportedBrokerType) => void;
  symbols: Record<string, SymbolMarket>;
  portfolios?: PortfolioAccount[];
  positions: Position[];
  logs: LogEntry[];
  selectedEpic: SymbolEpic;
  globalPaused?: boolean;
  emergencyStop?: boolean;
  workerEnabled?: boolean;
  workerLeaseIsLeader?: boolean;
  workerLeaseDenialReason?: string | null;
  authStatus?: 'CONNECTED' | 'REFRESHING' | 'EXPIRED' | 'DISCONNECTED';
  onToggleGlobalPause?: (paused: boolean) => Promise<void>;
  onResumeEmergency?: () => Promise<void> | void;
  onSwitchExecutionMode?: (
    epic: SymbolEpic,
    targetAuto: boolean,
    brokerScope?: 'ALL' | 'CAPITAL_COM' | 'EXNESS' | 'DHAN'
  ) => Promise<void>;
  onAuthorizeRevision?: () => Promise<boolean> | void;
  onSelectEpic: (epic: SymbolEpic) => void;
  onRefresh: () => void;
  onUpdateSymbolConfig: (epic: SymbolEpic, config: Partial<SymbolStrategyConfig>) => Promise<void>;
  onDeployPackage: (
    epic: SymbolEpic,
    direction: 'BUY' | 'SELL',
    lot1MarginPct?: number,
    lot2MarginPct?: number,
    initiationMode?: 'MANUAL' | 'CHART'
  ) => Promise<any>;
  onClosePosition: (id: string, portfolioId?: string) => Promise<void>;
  onRemoveInstrument?: (
    epic: SymbolEpic
  ) => Promise<{ ok: boolean; error?: string; nextSelected?: SymbolEpic }>;
  embedded?: boolean;
  onExecutionConfirmed?: (epic: SymbolEpic, receipt: any[]) => void;
}

const INSTRUMENT_LABELS: Record<
  SymbolEpic,
  { display: string; tag: string; subtitle: string; tagClass: string }
> = {
  XAUUSD: {
    display: 'GOLD (XAUUSD)',
    tag: 'GOL',
    subtitle: 'Spot Gold · Commodities',
    tagClass: 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/60 dark:text-amber-400 dark:border-amber-500/40',
  },
  US100: {
    display: 'US100',
    tag: 'US1',
    subtitle: 'Nasdaq 100 · Indices',
    tagClass: 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/60 dark:text-blue-400 dark:border-blue-500/40',
  },
  ETHUSD: {
    display: 'ETHUSD',
    tag: 'ETH',
    subtitle: 'Ethereum / USD · Crypto',
    tagClass: 'bg-purple-50 text-purple-700 border-purple-300 dark:bg-purple-950/60 dark:text-purple-400 dark:border-purple-500/40',
  },
  BTCUSD: {
    display: 'BTCUSD',
    tag: 'BTC',
    subtitle: 'Bitcoin / USD · Crypto',
    tagClass: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-300 dark:bg-fuchsia-950/60 dark:text-fuchsia-400 dark:border-fuchsia-500/40',
  },
  USOIL: {
    display: 'OIL_CRUDE (USOIL)',
    tag: 'OIL',
    subtitle: 'WTI Crude Oil · Commodities',
    tagClass: 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-yellow-950/60 dark:text-yellow-400 dark:border-yellow-500/40',
  },
};

function displayChartShortName(sym: SymbolMarket): { primary: string; secondary: string } {
  const cleanTicker = getCleanTicker(sym);
  const map: Record<string, { primary: string; secondary: string }> = {
    XAUUSD: { primary: 'GOLD', secondary: 'XAUUSD' },
    US100: { primary: 'US100', secondary: 'NASDAQ 100' },
    USOIL: { primary: 'OIL_CRUDE', secondary: 'USOIL' },
    BTCUSD: { primary: 'BTCUSD', secondary: 'Bitcoin / US Dollar' },
    ETHUSD: { primary: 'ETHUSD', secondary: 'Ethereum / US Dollar' },
  };
  if (getSymbolBroker(sym) === 'CAPITAL_COM' && map[sym.epic]) {
    return map[sym.epic];
  }
  const exNames: Record<string, string> = {
    BTCUSD: 'Bitcoin / US Dollar',
    ETHUSD: 'Ethereum / US Dollar',
    XAUUSD: 'Gold / US Dollar',
    XAGUSD: 'Silver / US Dollar',
    USOIL: 'WTI Crude Oil',
    US100: 'Nasdaq 100 Index',
  };
  const baseKey = cleanTicker.replace(/[MCRZ]$/i, '').toUpperCase();
  const secondary = exNames[baseKey] || sym.name || cleanTicker;
  return { primary: cleanTicker, secondary };
}

function getInstrumentMonogram(sym: SymbolMarket): { glyph: string; bgClass: string } {
  const ticker = getCleanTicker(sym).toUpperCase();
  if (ticker.startsWith('BTC')) {
    return {
      glyph: '₿',
      bgClass: 'bg-amber-500/20 text-amber-600 border-amber-400/50 dark:bg-[#3A2B16] dark:text-[#F59E0B] dark:border-[#92400E]/60',
    };
  }
  if (ticker.startsWith('ETH')) {
    return {
      glyph: 'Ξ',
      bgClass: 'bg-indigo-500/15 text-indigo-600 border-indigo-400/50 dark:bg-[#1E2240] dark:text-[#818CF8] dark:border-[#4F46E5]/50',
    };
  }
  if (ticker.startsWith('XAU') || ticker === 'GOLD') {
    return {
      glyph: 'Au',
      bgClass: 'bg-amber-500/15 text-amber-700 border-amber-400/50 dark:bg-[#342815] dark:text-[#FBBF24] dark:border-[#B45309]/50',
    };
  }
  if (ticker.startsWith('XAG') || ticker === 'SILVER') {
    return {
      glyph: 'Ag',
      bgClass: 'bg-slate-200/80 text-slate-700 border-slate-300 dark:bg-[#1E2538] dark:text-slate-200 dark:border-[#3B4666]',
    };
  }
  if (ticker.includes('OIL') || ticker.startsWith('WTI')) {
    return {
      glyph: 'Oil',
      bgClass: 'bg-orange-500/15 text-orange-700 border-orange-400/50 dark:bg-[#322014] dark:text-orange-400 dark:border-orange-500/40',
    };
  }
  return {
    glyph: ticker.replace(/[^A-Z0-9]/g, '').slice(0, 2) || 'MK',
    bgClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-400/50 dark:bg-[#162C28] dark:text-emerald-300 dark:border-emerald-500/40',
  };
}

export const RenkoMonitor: React.FC<RenkoMonitorProps> = props => {
  const {
    activeBroker,
    onChangeActiveBroker,
    symbols,
    portfolios = [],
    positions,
    selectedEpic,
    onSelectEpic,
    onRefresh,
  } = props;
  const priceFlashes = usePriceFlashes(symbols);
  const confirmedBrickTracker = useConfirmedBrickTracker(symbols);
  const [emptyAddModalOpen, setEmptyAddModalOpen] = useState(false);

  const brokerSymbols = Object.values(symbols).filter(s => getSymbolBroker(s) === activeBroker);
  const selectedMatchesBroker =
    symbols[selectedEpic] && getSymbolBroker(symbols[selectedEpic]) === activeBroker
      ? symbols[selectedEpic]
      : undefined;
  const activeSymbol = selectedMatchesBroker || brokerSymbols[0];

  if (Object.keys(symbols).length === 0) {
    return (
      <div className="p-8 text-center text-gray-500 dark:text-slate-400 font-sans text-sm">
        Connecting to 24x7 live market feeds...
      </div>
    );
  }

  if (!activeSymbol) {
    const brokerName = getBrokerDisplayLabel(activeBroker);
    return (
      <div className="flex-1 min-h-0 w-full flex flex-col">
        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-lg shadow-sm flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="bg-gray-50 dark:bg-[#050608] border-b border-gray-200 dark:border-[#1f242d] px-3 py-2 flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex p-0.5 rounded-md bg-gray-200/80 dark:bg-[#111622] border border-gray-300/80 dark:border-[#1f2937]">
              {ALL_BROKERS.map(b => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onChangeActiveBroker(b)}
                  className={`h-6 px-2.5 rounded text-[11px] font-bold transition cursor-pointer ${
                    activeBroker === b
                      ? 'bg-white dark:bg-[#1e293b] text-gray-900 dark:text-white shadow-2xs'
                      : 'text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {getBrokerShortLabel(b)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setEmptyAddModalOpen(true)}
              className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add {brokerName} Script</span>
            </button>
          </div>
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
            <div className="text-sm font-extrabold text-gray-900 dark:text-white">
              No {brokerName} scripts in Chart yet
            </div>
            <p className="text-xs text-gray-500 dark:text-slate-400 max-w-md leading-relaxed">
              {activeBroker === 'DHAN'
                ? 'Add NSE, BSE, or MCX scripts (e.g. RELIANCE, TCS, HDFCBANK, NIFTY) to launch live Renko & Supertrend charts with verified Dhan INR lot sizing.'
                : activeBroker === 'EXNESS'
                ? 'Add Exness instruments (e.g. XAUUSD, BTCUSD, EURUSD, US30) to launch live Renko & Supertrend charts with verified Exness lot rules.'
                : 'Add Capital.com instruments to view live Renko & Supertrend charts.'}
            </p>
            <button
              type="button"
              onClick={() => setEmptyAddModalOpen(true)}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Search &amp; Add {brokerName} Script</span>
            </button>
          </div>
        </div>

        <AddInstrumentModal
          open={emptyAddModalOpen}
          onClose={() => setEmptyAddModalOpen(false)}
          activeBroker={activeBroker}
          onChangeActiveBroker={onChangeActiveBroker}
          symbols={symbols}
          positions={positions}
          portfolios={portfolios}
          onSelectEpic={onSelectEpic}
          onInstrumentAdded={(newEpic, addedBroker) => {
            if (addedBroker) onChangeActiveBroker(addedBroker);
            onRefresh();
            onSelectEpic(newEpic);
            setEmptyAddModalOpen(false);
          }}
          onInstrumentRemoved={(removedEpic, nextSelected) => {
            onRefresh();
            if (selectedEpic === removedEpic && nextSelected) {
              onSelectEpic(nextSelected);
            }
          }}
        />
      </div>
    );
  }

  return (
    <RenkoMonitorWorkspace
      {...props}
      selectedEpic={activeSymbol.epic}
      activeSymbol={activeSymbol}
      priceFlashes={priceFlashes}
      confirmedBrickTracker={confirmedBrickTracker}
    />
  );
};

interface RenkoMonitorWorkspaceProps extends RenkoMonitorProps {
  activeSymbol: SymbolMarket;
  priceFlashes: ReturnType<typeof usePriceFlashes>;
  confirmedBrickTracker: ReturnType<typeof useConfirmedBrickTracker>;
}

const RenkoMonitorWorkspace: React.FC<RenkoMonitorWorkspaceProps> = ({
  activeBroker,
  onChangeActiveBroker,
  symbols,
  portfolios = [],
  positions,
  selectedEpic,
  globalPaused = false,
  emergencyStop = false,
  workerEnabled = false,
  workerLeaseIsLeader = false,
  workerLeaseDenialReason = null,
  onToggleGlobalPause,
  onResumeEmergency,
  onSwitchExecutionMode,
  onAuthorizeRevision,
  onSelectEpic,
  onRefresh,
  onUpdateSymbolConfig,
  onDeployPackage,
  onClosePosition,
  onRemoveInstrument,
  embedded = false,
  onExecutionConfirmed,
  activeSymbol,
  priceFlashes,
  confirmedBrickTracker,
}) => {
  const [switchingMode, setSwitchingMode] = useState<boolean>(false);
  const [confirmAutoModalOpen, setConfirmAutoModalOpen] = useState<boolean>(false);
  const [autoActivatedBannerEpic, setAutoActivatedBannerEpic] = useState<SymbolEpic | null>(null);
  const [removeChipTarget, setRemoveChipTarget] = useState<SymbolMarket | null>(null);
  const [removingChipEpic, setRemovingChipEpic] = useState<string | null>(null);
  const [removeChipError, setRemoveChipError] = useState<string | null>(null);

  const executeModeSwitch = async (targetAuto: boolean) => {
    if (switchingMode) return;
    setSwitchingMode(true);
    const symBroker = getSymbolBroker(activeSymbol);
    try {
      if (onSwitchExecutionMode) {
        await onSwitchExecutionMode(activeSymbol.epic, targetAuto, symBroker);
      } else {
        await onUpdateSymbolConfig(activeSymbol.epic, { autoMode: targetAuto });
      }
      if (targetAuto) {
        setAutoActivatedBannerEpic(activeSymbol.epic);
      } else {
        setAutoActivatedBannerEpic(null);
      }
    } finally {
      setSwitchingMode(false);
    }
  };

  const handleSlideExecutionMode = async (targetAuto: boolean) => {
    if (switchingMode) return;
    if (targetAuto) {
      setConfirmAutoModalOpen(true);
      return;
    }
    await executeModeSwitch(false);
  };

  const [chartFullscreen, setChartFullscreen] = useState<boolean>(false);
  const [chartDimension, setChartDimension] = useState<'3d' | '2d'>(() => {
    if (typeof window !== 'undefined') {
      return (localStorage.getItem('renko_chart_dimension') as '3d' | '2d') || '3d';
    }
    return '3d';
  });

  // Overlay & utility toggles (clean unobstructed canvas by default)
  const [chartTimeframe, setChartTimeframe] = useState<'5m' | '15m'>('5m');
  const [useHighLow, setUseHighLow] = useState<boolean>(false);
  const [showLevels, setShowLevels] = useState<boolean>(false);
  const [levelScope, setLevelScope] = useState<'active' | 'all'>('active');
  const [showSignalLabels, setShowSignalLabels] = useState<boolean>(false);
  const [crosshairEnabled, setCrosshairEnabled] = useState<boolean>(false);
  const [showHud, setShowHud] = useState<boolean>(false);
  const [showTunerDrawer, setShowTunerDrawer] = useState<boolean>(false);
  const [showScriptsDrawer, setShowScriptsDrawer] = useState<boolean>(false);
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState<boolean>(false);
  const [instrumentMenuOpen, setInstrumentMenuOpen] = useState<boolean>(false);
  const [indicatorsState, setIndicatorsState] = useState<ChartIndicatorsState>(() => {
    if (typeof window !== 'undefined') {
      try {
        const rawV2 = localStorage.getItem('youtra_chart_indicators_v2');
        if (rawV2) {
          const parsed = JSON.parse(rawV2);
          return {
            hilegaMilega: {
              ...DEFAULT_CHART_INDICATORS_STATE.hilegaMilega,
              ...(parsed?.hilegaMilega || {}),
            },
            supertrend: {
              ...DEFAULT_CHART_INDICATORS_STATE.supertrend,
              ...(parsed?.supertrend || {}),
            },
          };
        }
        // Migrate v1 custom lengths while ensuring Hilega-Milega starts ON by default on charts
        const rawV1 = localStorage.getItem('youtra_chart_indicators_v1');
        if (rawV1) {
          const parsed = JSON.parse(rawV1);
          return {
            hilegaMilega: {
              ...DEFAULT_CHART_INDICATORS_STATE.hilegaMilega,
              ...(parsed?.hilegaMilega || {}),
              enabled: true,
            },
            supertrend: {
              ...DEFAULT_CHART_INDICATORS_STATE.supertrend,
              ...(parsed?.supertrend || {}),
            },
          };
        }
      } catch {
        // Ignore malformed saved indicator preferences
      }
    }
    return DEFAULT_CHART_INDICATORS_STATE;
  });
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('youtra_chart_indicators_v2', JSON.stringify(indicatorsState));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [indicatorsState]);
  const activeIndicatorsCount =
    (indicatorsState.hilegaMilega.enabled ? 1 : 0) + (indicatorsState.supertrend.enabled ? 1 : 0);
  const [showRightPanelDesktop, setShowRightPanelDesktop] = useState<boolean>(false);
  const [showMobileRightDrawer, setShowMobileRightDrawer] = useState<boolean>(false);
  const [stModalOpen, setStModalOpen] = useState<boolean>(false);
  const [stLenDraft, setStLenDraft] = useState<string>('1');
  const [stFactorDraft, setStFactorDraft] = useState<string>('2.1');
  const [hmModalOpen, setHmModalOpen] = useState<boolean>(false);
  const [hmRsiDraft, setHmRsiDraft] = useState<string>('9');
  const [hmWmaDraft, setHmWmaDraft] = useState<string>('21');
  const [hmEmaDraft, setHmEmaDraft] = useState<string>('3');

  const openChartSupertrendSettings = () => {
    setStLenDraft(String(activeSymbol.config?.stAtrLen ?? 1));
    setStFactorDraft(String(activeSymbol.config?.stFactor ?? 2.1));
    setStModalOpen(true);
  };

  const saveChartSupertrendSettings = async () => {
    const len = Math.max(1, Math.min(50, Math.round(Number(stLenDraft) || 1)));
    const factor = Math.max(0.2, Math.min(10, Number(stFactorDraft) || 2.1));
    await onUpdateSymbolConfig(activeSymbol.epic, { stAtrLen: len, stFactor: factor });
    setStModalOpen(false);
  };

  const openChartHmSettings = () => {
    setHmRsiDraft(String(activeSymbol.config?.hmRsiLen ?? 9));
    setHmWmaDraft(String(activeSymbol.config?.hmWmaLen ?? 21));
    setHmEmaDraft(String(activeSymbol.config?.hmEmaLen ?? 3));
    setHmModalOpen(true);
  };

  const saveChartHmSettings = async () => {
    const rsiLen = Math.max(2, Math.min(50, Math.round(Number(hmRsiDraft) || 9)));
    const wmaLen = Math.max(2, Math.min(100, Math.round(Number(hmWmaDraft) || 21)));
    const emaLen = Math.max(1, Math.min(50, Math.round(Number(hmEmaDraft) || 3)));
    setIndicatorsState(prev => ({
      ...prev,
      hilegaMilega: {
        ...prev.hilegaMilega,
        rsiLength: rsiLen,
        strengthWmaLength: wmaLen,
        priceEmaLength: emaLen,
      },
    }));
    await onUpdateSymbolConfig(activeSymbol.epic, {
      hmRsiLen: rsiLen,
      hmWmaLen: wmaLen,
      hmEmaLen: emaLen,
    });
    setHmModalOpen(false);
  };

  // Display-only Chart Renko ATR preview state (strictly visual — NEVER modifies live bot config or trading)
  const [renkoPreviewByEpic, setRenkoPreviewByEpic] = useState<
    Record<string, { enabled: boolean; atrLen: number; atrDiv: number }>
  >({});
  const [renkoPreviewData, setRenkoPreviewData] = useState<{
    epic: string;
    atrLen: number;
    atrDiv: number;
    atr23h: number;
    brickSize: number;
    bricks: RenkoBrick[];
  } | null>(null);
  const [renkoPreviewLoading, setRenkoPreviewLoading] = useState<boolean>(false);
  const [renkoModalOpen, setRenkoModalOpen] = useState<boolean>(false);
  const [renkoAtrLenDraft, setRenkoAtrLenDraft] = useState<string>('5');
  const [renkoAtrDivDraft, setRenkoAtrDivDraft] = useState<string>('5');
  const [renkoCardExpanded, setRenkoCardExpanded] = useState<boolean>(true);
  const [autoAtrModalOpen, setAutoAtrModalOpen] = useState<boolean>(false);
  const [autoAtrLenDraft, setAutoAtrLenDraft] = useState<string>('5');
  const [autoAtrDivDraft, setAutoAtrDivDraft] = useState<string>('15');

  const activeRenkoPreviewCfg = renkoPreviewByEpic[activeSymbol.epic] || {
    enabled: false,
    atrLen: activeSymbol.config?.atrLen ?? 5,
    atrDiv: activeSymbol.config?.atrDiv ?? 5,
  };

  const toggleChartRenkoPreview = () => {
    setRenkoPreviewByEpic(prev => {
      const cur = prev[activeSymbol.epic] || {
        enabled: false,
        atrLen: activeSymbol.config?.atrLen ?? 5,
        atrDiv: activeSymbol.config?.atrDiv ?? 5,
      };
      return {
        ...prev,
        [activeSymbol.epic]: { ...cur, enabled: !cur.enabled },
      };
    });
  };

  const openChartRenkoModal = () => {
    setRenkoAtrLenDraft(String(activeRenkoPreviewCfg.atrLen));
    setRenkoAtrDivDraft(String(activeRenkoPreviewCfg.atrDiv));
    setRenkoModalOpen(true);
  };

  const saveChartRenkoPreviewSettings = () => {
    const atrLen = Math.max(1, Math.min(50, Math.round(Number(renkoAtrLenDraft) || 5)));
    const atrDiv = Math.max(0.5, Math.min(50, Number(Number(renkoAtrDivDraft || 5).toFixed(2))));
    setRenkoPreviewByEpic(prev => ({
      ...prev,
      [activeSymbol.epic]: {
        enabled: true,
        atrLen,
        atrDiv,
      },
    }));
    setRenkoModalOpen(false);
  };

  const resetChartRenkoPreviewSettings = () => {
    const defLen = activeSymbol.config?.atrLen ?? 5;
    const defDiv = activeSymbol.config?.atrDiv ?? 15;
    setRenkoAtrLenDraft(String(defLen));
    setRenkoAtrDivDraft(String(defDiv));
    setRenkoPreviewByEpic(prev => ({
      ...prev,
      [activeSymbol.epic]: {
        enabled: false,
        atrLen: defLen,
        atrDiv: defDiv,
      },
    }));
  };

  const openAutoAtrSettings = () => {
    setAutoAtrLenDraft(String(activeSymbol.config?.customAtrLen ?? activeSymbol.config?.atrLen ?? 5));
    setAutoAtrDivDraft(String(activeSymbol.config?.customAtrDiv ?? activeSymbol.config?.atrDiv ?? 15));
    setAutoAtrModalOpen(true);
  };

  const saveAutoAtrSettings = async () => {
    const len = Math.max(1, Math.min(50, Math.round(Number(autoAtrLenDraft) || 5)));
    const div = Math.max(0.5, Math.min(50, Number(Number(autoAtrDivDraft || 15).toFixed(2))));
    await onUpdateSymbolConfig(activeSymbol.epic, {
      useCustomAtr: true,
      customAtrLen: len,
      customAtrDiv: div,
      atrLen: len,
      atrDiv: div,
    });
    setAutoAtrModalOpen(false);
  };

  useEffect(() => {
    setRenkoAtrLenDraft(String(activeRenkoPreviewCfg.atrLen));
    setRenkoAtrDivDraft(String(activeRenkoPreviewCfg.atrDiv));
  }, [activeSymbol.epic, activeRenkoPreviewCfg.atrLen, activeRenkoPreviewCfg.atrDiv]);

  useEffect(() => {
    if (!activeRenkoPreviewCfg.enabled) {
      setRenkoPreviewLoading(false);
      return;
    }
    let cancelled = false;
    setRenkoPreviewLoading(true);
    const qs = new URLSearchParams({
      epic: activeSymbol.epic,
      atrLen: String(activeRenkoPreviewCfg.atrLen),
      atrDiv: String(activeRenkoPreviewCfg.atrDiv),
    });
    apiFetch(`/api/chart/renko-preview?${qs.toString()}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (cancelled || !data || !data.ok) return;
        setRenkoPreviewData({
          epic: activeSymbol.epic,
          atrLen: data.atrLen,
          atrDiv: data.atrDiv,
          atr23h: Number(data.atr23h || 0),
          brickSize: Number(data.brickSize || 0),
          bricks: Array.isArray(data.bricks) ? data.bricks : [],
        });
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setRenkoPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    activeSymbol.epic,
    activeRenkoPreviewCfg.enabled,
    activeRenkoPreviewCfg.atrLen,
    activeRenkoPreviewCfg.atrDiv,
    activeSymbol.lastConfirmedCandleTs,
    activeSymbol.totalBricks,
  ]);

  // TradingView-style Left Toolbar active tool & persisted per-epic chart drawings
  const [activeTool, setActiveTool] = useState<ChartToolId>('pointer');
  const [drawingsByEpic, setDrawingsByEpic] = useState<Record<string, ChartDrawing[]>>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('renko_chart_drawings_v1');
        if (raw) return JSON.parse(raw) as Record<string, ChartDrawing[]>;
      } catch {
        // Ignore malformed local storage
      }
    }
    return {};
  });
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [pendingAnchor, setPendingAnchor] = useState<ChartAnchorPoint | null>(null);
  const [hoverAnchor, setHoverAnchor] = useState<ChartAnchorPoint | null>(null);
  const [textDraft, setTextDraft] = useState<{
    brickIndex: number;
    price: number;
    xPct: number;
    yPct: number;
    value: string;
  } | null>(null);

  // Dynamic owning broker label & currency strictly scoped to activeBroker (Option A)
  const activeBrokerLabel = getBrokerLiveLabel(activeBroker);
  const activeBrokerCurrencySym = getBrokerCurrencySymbol(activeBroker);
  const activeBrokerPortfolio =
    portfolios.find(p => resolvePortfolioBroker(p.brokerType) === activeBroker && p.connected && !p.manuallyDisconnected) ||
    portfolios.find(p => resolvePortfolioBroker(p.brokerType) === activeBroker);

  // Per-instrument Zoom, Horizontal Pan, Vertical Price Pan & Follow Latest state (ON by default for all charts)
  const DEFAULT_VISIBLE_BRICKS =
    typeof window !== 'undefined'
      ? window.innerWidth < 640
        ? 22
        : window.innerWidth < 1024
        ? 28
        : 34
      : 34;
  const [viewportByEpic, setViewportByEpic] = useState<Record<string, ChartViewportState>>({});
  const getDefaultViewportForEpic = (epic: SymbolEpic): ChartViewportState => {
    const epicTotal = symbols[epic]?.bricksHistory?.length || 0;
    return {
      visibleBrickCount: Math.min(DEFAULT_VISIBLE_BRICKS, Math.max(10, epicTotal || DEFAULT_VISIBLE_BRICKS)),
      panOffsetFromRight: 0,
      followLatest: true,
      pricePanOffset: 0,
      priceScaleFactor: 1.0,
    };
  };
  const currentViewport = viewportByEpic[selectedEpic] || getDefaultViewportForEpic(selectedEpic);
  const visibleBrickCount = currentViewport.visibleBrickCount;
  const panOffsetFromRight = currentViewport.panOffsetFromRight;
  const followLatest = currentViewport.followLatest;
  const pricePanOffset = currentViewport.pricePanOffset || 0;
  const priceScaleFactor = currentViewport.priceScaleFactor || 1.0;

  const updateActiveViewport = (updater: (cur: ChartViewportState) => ChartViewportState) => {
    setViewportByEpic(prev => {
      const base = prev[selectedEpic] || getDefaultViewportForEpic(selectedEpic);
      const next = updater(base);
      if (
        next.visibleBrickCount === base.visibleBrickCount &&
        next.panOffsetFromRight === base.panOffsetFromRight &&
        next.followLatest === base.followLatest &&
        (next.pricePanOffset || 0) === (base.pricePanOffset || 0) &&
        Math.abs((next.priceScaleFactor || 1.0) - (base.priceScaleFactor || 1.0)) < 0.001 &&
        prev[selectedEpic]
      ) {
        return prev;
      }
      return { ...prev, [selectedEpic]: next };
    });
  };
  const prevBrickLenByEpicRef = useRef<Record<string, number>>({});

  // Drag-to-pan mouse/touch & pinch-zoom state (both horizontal history and vertical price scale)
  const [isDraggingChart, setIsDraggingChart] = useState<boolean>(false);
  const dragStartXRef = useRef<number | null>(null);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartPanRef = useRef<number>(0);
  const dragStartPricePanRef = useRef<number>(0);
  const dragStartPriceScaleRef = useRef<number>(1.0);
  const isDraggingYAxisRef = useRef<boolean>(false);
  const lastYAxisTapRef = useRef<number>(0);
  const pinchStartRef = useRef<{ dist: number; visible: number } | null>(null);
  const plotAreaRef = useRef<HTMLDivElement | null>(null);
  const [plotWidthPx, setPlotWidthPx] = useState<number>(360);

  useEffect(() => {
    const el = plotAreaRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setPlotWidthPx(w);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  // Interactive Crosshair & Hover Brick state
  const [crosshairPos, setCrosshairPos] = useState<{ xPct: number; yPct: number; price: number } | null>(null);
  const [hoveredBrickIdx, setHoveredBrickIdx] = useState<number | null>(null);

  const [editingMarginEpic, setEditingMarginEpic] = useState<SymbolEpic | null>(null);
  const [tempMargin1, setTempMargin1] = useState<string>('0.5');
  const [tempMargin2, setTempMargin2] = useState<string>('0.5');
  const liveMaxCapFromProps =
    symbols[selectedEpic]?.diagnostics?.maxMarginAllocationUsd ??
    portfolios[0]?.maxMarginAllocationUsd ??
    100;
  const [maxCapInput, setMaxCapInput] = useState<string>(() => String(liveMaxCapFromProps));
  const isEditingCapRef = useRef<boolean>(false);
  useEffect(() => {
    if (!isEditingCapRef.current && liveMaxCapFromProps > 0) {
      setMaxCapInput(String(liveMaxCapFromProps));
    }
  }, [liveMaxCapFromProps]);

  const commitMaxMarginCapUsd = async (rawVal: string, currentTotalPct: number) => {
    const parsed = Math.max(1, Math.round(parseFloat(rawVal) || 100));
    setMaxCapInput(String(parsed));
    try {
      await apiFetch('/api/bot/sizing-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          maxMarginAllocationUsd: parsed,
          riskPercent: currentTotalPct > 0 ? currentTotalPct : 1.0,
        }),
      });
    } catch {
      // Handled by next state poll
    }
  };

  const [deployingEpic, setDeployingEpic] = useState<string | null>(null);
  const [orderLifecycleState, setOrderLifecycleState] = useState<{
    epic: SymbolEpic;
    direction: 'BUY' | 'SELL';
    stage: 'SUBMITTED' | 'ACCEPTED' | 'FILLED' | 'PARTIAL' | 'REJECTED';
    receipt?: any[];
  } | null>(null);

  // Right-click Trading Context Menu & Manual Order-Entry Panel State
  const [contextMenu, setContextMenu] = useState<{
    xPct: number;
    clickYPct: number;
    price: number;
    step: 'SELECT' | 'CONFIRM';
  } | null>(null);

  const [manualTicketOpen, setManualTicketOpen] = useState<boolean>(false);
  const [manualOrderDir, setManualOrderDir] = useState<'BUY' | 'SELL'>('BUY');
  const [manualOrderType, setManualOrderType] = useState<'MARKET' | 'LIMIT'>('LIMIT');
  const initialSym = symbols[selectedEpic] || symbols['XAUUSD'] || Object.values(symbols)[0];
  const computeDefaultAuthoritativeQty = (sym?: SymbolMarket): number => {
    if (!sym) return 0.01;
    if (sym.diagnostics?.proposedQtyLeg1 && sym.diagnostics.proposedQtyLeg1 > 0) {
      return sym.diagnostics.proposedQtyLeg1;
    }
    if (sym.config?.lot1Size && sym.config.lot1Size > 0) {
      return sym.config.lot1Size;
    }
    const avail = activeBrokerPortfolio?.availableMargin ?? portfolios[0]?.availableMargin ?? 0;
    const maxCapUsd =
      sym.diagnostics?.maxMarginAllocationUsd ??
      activeBrokerPortfolio?.maxMarginAllocationUsd ??
      portfolios[0]?.maxMarginAllocationUsd ??
      100;
    const specs = sym.brokerSpecs;
    const minLot = specs?.minDealSize || sym.minDealSize || 0.01;
    const step = specs?.minSizeIncrement || sym.dealSizeIncrement || minLot;
    if (avail > 0 && specs && specs.marginFactorPct > 0 && specs.lotSize > 0 && sym.cmp > 0) {
      const m1Pct = sym.config?.lot1MarginPct && sym.config.lot1MarginPct > 0 ? sym.config.lot1MarginPct : 0.5;
      const m2Pct = sym.config?.lot2MarginPct && sym.config.lot2MarginPct > 0 ? sym.config.lot2MarginPct : 0.5;
      const totalPct = m1Pct + m2Pct;
      const combinedBudget = Math.min(avail * (totalPct / 100), maxCapUsd);
      const legBudget = totalPct > 0 ? combinedBudget * (m1Pct / totalPct) : combinedBudget * 0.5;
      const marginPerUnit = sym.cmp * specs.lotSize * (specs.marginFactorPct / 100);
      if (marginPerUnit > 0) {
        const rawQty = legBudget / marginPerUnit;
        const decimals = step < 0.001 ? 4 : step < 0.01 ? 3 : step < 0.1 ? 2 : step < 1 ? 1 : 0;
        const steppedDown = Number((Math.floor((rawQty + 1e-9) / step) * step).toFixed(decimals));
        if (steppedDown >= minLot) {
          return steppedDown;
        }
      }
    }
    return minLot;
  };
  const [manualQuantity, setManualQuantity] = useState<string>(() =>
    String(computeDefaultAuthoritativeQty(initialSym))
  );
  const [manualLimitPrice, setManualLimitPrice] = useState<string>('');
  const [manualStopLoss, setManualStopLoss] = useState<string>('');
  const [manualTakeProfit, setManualTakeProfit] = useState<string>('');
  const [pickingChartLimitPrice, setPickingChartLimitPrice] = useState<boolean>(false);
  const [submittingManualOrder, setSubmittingManualOrder] = useState<boolean>(false);
  const [manualOrderFeedback, setManualOrderFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // On-Chart Close / Cancel Confirmation Modal for Manual & Open Positions
  const [confirmCloseTarget, setConfirmCloseTarget] = useState<Position | null>(null);

  const [stagedIdempotencyKey, setStagedIdempotencyKey] = useState<string>(() => `ord-${Date.now()}`);

  // Explicit Modification Confirmation & Rollback State for Existing Pending Orders / Open Positions
  interface PendingModificationState {
    dealId: string;
    position: Position;
    isWorking: boolean;
    previousEntryPrice: number;
    previousSl: number;
    previousTp: number | null;
    proposedEntryPrice: number;
    proposedSl: number | null;
    proposedTp: number | null;
    changeSummary: string;
    idempotencyKey: string;
  }
  const [pendingModification, setPendingModification] = useState<PendingModificationState | null>(null);

  // Double-Tap Chart Order-Entry Window & Touch Gesture State (Single tap NEVER opens order window)
  const [tapTradeBar, setTapTradeBar] = useState<{
    xPct: number;
    yPct: number;
    price: number;
  } | null>(null);
  const pointerDownInfoRef = useRef<{ x: number; y: number; ts: number; moved: boolean } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ ts: number; x: number; y: number } | null>(null);

  // Draggable Chart Levels & SL/TP Draft Attachment State (Manual Orders & Positions Only)
  interface DraggingLevelState {
    levelId: string;
    kind:
      | 'EXISTING_LMT'
      | 'EXISTING_SL'
      | 'EXISTING_TP'
      | 'DRAFT_SL'
      | 'DRAFT_TP'
      | 'STAGED_LMT'
      | 'STAGED_SL'
      | 'STAGED_TP';
    dealId?: string;
    position?: Position;
    direction: 'BUY' | 'SELL';
    orderStatus: 'WORKING' | 'FILLED';
    startPrice: number;
    currentPrice: number;
    yPct: number;
    yMinLocked: number;
    yMaxLocked: number;
    isValid: boolean;
    validationMsg?: string;
  }

  const [selectedManualDealId, setSelectedManualDealId] = useState<string | null>(null);
  const [draftSlTarget, setDraftSlTarget] = useState<{ dealId: string; price: number } | null>(null);
  const [draftTpTarget, setDraftTpTarget] = useState<{ dealId: string; price: number } | null>(null);
  const [draggingLevel, setDraggingLevel] = useState<DraggingLevelState | null>(null);
  const draggingLevelRef = useRef<DraggingLevelState | null>(null);
  const [modifyingDealKey, setModifyingDealKey] = useState<string | null>(null);
  const [chartToast, setChartToast] = useState<{ ok: boolean; message: string } | null>(null);
  const [lastRejectedMod, setLastRejectedMod] = useState<{ dealId: string; reason: string; ts: number } | null>(null);
  const [dismissedPreviewSl, setDismissedPreviewSl] = useState<Record<string, boolean>>({});
  const [dismissedPreviewTp, setDismissedPreviewTp] = useState<Record<string, boolean>>({});
  const unprotectedPreviewLevelsRef = useRef<Record<string, { sl: number; tp: number }>>({});
  const [show23hHigh, setShow23hHigh] = useState<boolean>(true);
  const [show23hLow, setShow23hLow] = useState<boolean>(true);

  const [showAddInstrumentModal, setShowAddInstrumentModal] = useState<boolean>(false);
  const chartCanvasRef = useRef<HTMLDivElement | null>(null);

  // Strict Option A: Chart symbol tabs belong exclusively to activeBroker
  const orderedEpics: SymbolEpic[] = useMemo(() => {
    const coreSet = new Set<string>(CORE_EPICS);
    const brokerKeys = Object.keys(symbols).filter(ep => getSymbolBroker(symbols[ep]) === activeBroker);
    if (activeBroker === 'CAPITAL_COM') {
      const corePresent = (CORE_EPICS as readonly string[]).filter(ep => brokerKeys.includes(ep));
      const customPresent = brokerKeys
        .filter(ep => !coreSet.has(ep))
        .sort((a, b) => getCleanTicker(symbols[a], a).localeCompare(getCleanTicker(symbols[b], b)));
      return [...corePresent, ...customPresent];
    }
    return brokerKeys.sort((a, b) =>
      getCleanTicker(symbols[a], a).localeCompare(getCleanTicker(symbols[b], b))
    );
  }, [symbols, activeBroker]);
  const currentIndex = Math.max(0, orderedEpics.indexOf(selectedEpic));

  // Persist chart drawings per instrument cleanly in localStorage
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('renko_chart_drawings_v1', JSON.stringify(drawingsByEpic));
      } catch {
        // Ignore quota errors
      }
    }
  }, [drawingsByEpic]);

  // Keep per-instrument viewport settings synced & prevent page scroll during fullscreen
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (chartFullscreen) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
    return undefined;
  }, [chartFullscreen]);

  // Keyboard Escape & single-key tool shortcuts (desktop)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
        if (e.key === 'Escape') {
          setTextDraft(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (confirmCloseTarget) {
          setConfirmCloseTarget(null);
          return;
        }
        if (textDraft) {
          setTextDraft(null);
          return;
        }
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (tapTradeBar) {
          setTapTradeBar(null);
          return;
        }
        if (pendingAnchor) {
          setPendingAnchor(null);
          setHoverAnchor(null);
          return;
        }
        if (activeTool !== 'pointer') {
          setActiveTool('pointer');
          return;
        }
        if (chartFullscreen) {
          setChartFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    chartFullscreen,
    activeTool,
    pendingAnchor,
    contextMenu,
    tapTradeBar,
    textDraft,
    confirmCloseTarget,
  ]);

  // Reset transient interaction overlays when switching instruments (never resets saved viewport)
  useEffect(() => {
    setPendingAnchor(null);
    setHoverAnchor(null);
    setSelectedDrawingId(null);
    setTextDraft(null);
    setContextMenu(null);
    setDraftSlTarget(null);
    setDraftTpTarget(null);
    setDraggingLevel(null);
    draggingLevelRef.current = null;
    setSelectedManualDealId(null);
    setPendingModification(null);
    setManualStopLoss('');
    setManualTakeProfit('');
    setTapTradeBar(null);
    lastTapRef.current = null;
    if (activeSymbol) {
      setManualQuantity(String(computeDefaultAuthoritativeQty(activeSymbol)));
    }
  }, [
    selectedEpic,
    activeSymbol?.diagnostics?.proposedQtyLeg1,
    activeSymbol?.config?.lot1Size,
    activeSymbol?.brokerSpecs?.marginFactorPct,
  ]);

  useEffect(() => {
    if (!chartToast) return;
    const t = setTimeout(() => setChartToast(null), 5000);
    return () => clearTimeout(t);
  }, [chartToast]);

  const fmtPrice = (val: number, tick: number) => {
    if (!val && val !== 0) return '0.00';
    const decimals = tick >= 1 ? 0 : tick < 0.01 ? 4 : tick < 0.1 ? 2 : 1;
    return val.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  };

  const primaryAccount = portfolios[0];

  // Confirmed bricks for chart rendering: uses read-only ATR preview bricks ONLY when Chart Renko Preview toggle is ON
  const isRenkoPreviewActive = Boolean(
    activeRenkoPreviewCfg.enabled &&
      renkoPreviewData &&
      renkoPreviewData.epic === activeSymbol.epic &&
      renkoPreviewData.bricks.length > 0
  );
  const allBricks = isRenkoPreviewActive
    ? renkoPreviewData!.bricks
    : activeSymbol.bricksHistory || [];
  const totalBricksCount = allBricks.length;

  const waveState = activeSymbol.waveState;
  const waveLifecycle = waveState?.state || 'WAITING_FOR_SIGNAL';
  const isWaveActive =
    waveLifecycle !== 'WAITING_FOR_SIGNAL' &&
    waveLifecycle !== 'WAITING_FOR_NEXT_SIGNAL' &&
    waveLifecycle !== 'WAVE_COMPLETED';

  // Pre-compute brick consecutive run counts and signal qualification markers across allBricks
  const brickRunMeta = React.useMemo(() => {
    const map: Record<
      number,
      {
        runCount: number;
        isReversal: boolean;
        signalType: 'BUY' | 'SELL' | null;
      }
    > = {};
    let gRun = 0;
    let rRun = 0;
    const gTarget = activeSymbol.config.greenBuy || 2;
    const rTarget = activeSymbol.config.redSell || 2;

    for (let i = 0; i < allBricks.length; i++) {
      const b = allBricks[i];
      const prev = i > 0 ? allBricks[i - 1] : null;
      const isReversal = prev !== null && prev.direction !== b.direction;

      if (b.direction === 1) {
        gRun = isReversal || i === 0 ? 1 : gRun + 1;
        rRun = 0;
      } else {
        rRun = isReversal || i === 0 ? 1 : rRun + 1;
        gRun = 0;
      }

      let signalType: 'BUY' | 'SELL' | null = null;
      if (b.direction === 1 && gRun === gTarget) {
        signalType = 'BUY';
      } else if (b.direction === -1 && rRun === rTarget) {
        signalType = 'SELL';
      }

      map[b.index] = {
        runCount: b.direction === 1 ? gRun : rRun,
        isReversal,
        signalType,
      };
    }
    return map;
  }, [allBricks, activeSymbol.config.greenBuy, activeSymbol.config.redSell]);

  // NO automatic sliding: when new confirmed bricks arrive on any instrument, keep user's viewport stationary
  // unless Follow Latest is explicitly enabled. Also initialize per-epic viewport state so polling never resets zoom/pan.
  useEffect(() => {
    const deltas: Array<{ epic: string; delta: number; total: number }> = [];
    const initialInits: Array<{ epic: string; total: number }> = [];
    for (const [ep, sym] of Object.entries(symbols)) {
      const total = sym.bricksHistory?.length || 0;
      const prevCount = prevBrickLenByEpicRef.current[ep];
      if (prevCount === undefined) {
        prevBrickLenByEpicRef.current[ep] = total;
        if (total > 0) {
          initialInits.push({ epic: ep, total });
        }
      } else if (total > prevCount) {
        prevBrickLenByEpicRef.current[ep] = total;
        deltas.push({ epic: ep, delta: total - prevCount, total });
      } else if (total !== prevCount) {
        prevBrickLenByEpicRef.current[ep] = total;
      }
    }
    if (deltas.length === 0 && initialInits.length === 0) return;

    setViewportByEpic(prev => {
      let changed = false;
      const nextMap = { ...prev };
      for (const { epic, total } of initialInits) {
        if (!nextMap[epic]) {
          nextMap[epic] = {
            visibleBrickCount: Math.min(DEFAULT_VISIBLE_BRICKS, Math.max(10, total || DEFAULT_VISIBLE_BRICKS)),
            panOffsetFromRight: 0,
            followLatest: true,
            pricePanOffset: 0,
            priceScaleFactor: 1.0,
          };
          changed = true;
        }
      }
      for (const { epic, delta, total } of deltas) {
        const cur = nextMap[epic] || getDefaultViewportForEpic(epic as SymbolEpic);
        const effVisible = Math.max(10, Math.min(Math.max(10, total), cur.visibleBrickCount));
        const maxPanAfter = Math.max(0, total - effVisible);
        if (!cur.followLatest) {
          const nextPan = Math.min(maxPanAfter, cur.panOffsetFromRight + delta);
          if (nextPan !== cur.panOffsetFromRight || !nextMap[epic]) {
            nextMap[epic] = { ...cur, panOffsetFromRight: nextPan };
            changed = true;
          }
        } else if (cur.panOffsetFromRight !== 0) {
          nextMap[epic] = { ...cur, panOffsetFromRight: 0 };
          changed = true;
        }
      }
      return changed ? nextMap : prev;
    });
  }, [symbols]);

  // Apply Zoom & Horizontal Pan slice (no artificial 25-brick or 38-brick cap!)
  const maxVisibleCap = Math.max(10, totalBricksCount);
  const clampedVisible = Math.max(10, Math.min(maxVisibleCap, visibleBrickCount));
  const maxPan = Math.max(0, totalBricksCount - clampedVisible);
  const activePan = Math.min(maxPan, Math.max(0, panOffsetFromRight));
  const sliceEnd = totalBricksCount - activePan;
  const sliceStart = Math.max(0, sliceEnd - clampedVisible);
  const visibleBricks = allBricks.slice(sliceStart, sliceEnd);

  // Purely visual chart indicators computed on full confirmed brick history before viewport slicing
  const hilegaMilegaMap = useMemo(() => {
    if (!indicatorsState.hilegaMilega.enabled) return new Map();
    return computeHilegaMilega(
      allBricks,
      indicatorsState.hilegaMilega.rsiLength,
      indicatorsState.hilegaMilega.strengthWmaLength,
      indicatorsState.hilegaMilega.priceEmaLength
    );
  }, [
    allBricks,
    indicatorsState.hilegaMilega.enabled,
    indicatorsState.hilegaMilega.rsiLength,
    indicatorsState.hilegaMilega.strengthWmaLength,
    indicatorsState.hilegaMilega.priceEmaLength,
  ]);

  const supertrendMap = useMemo(() => {
    if (!indicatorsState.supertrend.enabled) return new Map();
    return computeSupertrend(
      allBricks,
      indicatorsState.supertrend.atrLength,
      indicatorsState.supertrend.factor
    );
  }, [
    allBricks,
    indicatorsState.supertrend.enabled,
    indicatorsState.supertrend.atrLength,
    indicatorsState.supertrend.factor,
  ]);

  const isBullTrend = activeSymbol.trend === 1;
  const hasActivePos = activeSymbol.activeSide !== null || Boolean(activeSymbol.isFrozenSignal);
  const activeDirection: 'BUY' | 'SELL' =
    activeSymbol.activeSide === 'BUY'
      ? 'BUY'
      : activeSymbol.activeSide === 'SELL'
      ? 'SELL'
      : isBullTrend
      ? 'BUY'
      : 'SELL';

  const isAuto =
    activeSymbol.config.brokerAutoMode &&
    typeof activeSymbol.config.brokerAutoMode[activeBroker] === 'boolean'
      ? Boolean(activeSymbol.config.brokerAutoMode[activeBroker])
      : Boolean(activeSymbol.config.autoMode);
  const m1 = activeSymbol.config.lot1MarginPct ?? 0.5;
  const m2 = activeSymbol.config.lot2MarginPct ?? 0.5;
  const totalMarginPct = Number((m1 + m2).toFixed(2));
  const isFrozen = Boolean(activeSymbol.isFrozenSignal);
  const isQualified = Boolean(activeSymbol.isQualified);

  // Separate Autonomous vs Manual Open Positions and Working Orders for this instrument
  const symPositions = positions.filter(p => p.epic === activeSymbol.epic);
  const symOpenPos = symPositions.filter(
    p => p.orderStatus === 'FILLED' || (p.orderStatus !== 'WORKING' && p.lotType === 'EDGE_STOP')
  );
  const symPendingOrders = symPositions.filter(
    p => p.orderStatus === 'WORKING' || (p.orderStatus !== 'FILLED' && p.lotType === 'PULLBACK_50')
  );

  const autoOpenPos = symOpenPos.filter(p => p.origin === 'AUTO');
  const manualOpenPos = symOpenPos.filter(
    p => p.origin === 'MANUAL' || p.origin === 'CHART' || p.origin === 'UNKNOWN'
  );
  const autoPendingOrders = symPendingOrders.filter(p => p.origin === 'AUTO');
  const manualPendingOrders = symPendingOrders.filter(
    p => p.origin === 'MANUAL' || p.origin === 'CHART' || p.origin === 'UNKNOWN'
  );

  const symUnrealizedPnl = symOpenPos.reduce((acc, p) => acc + (p.unrealizedPnl || 0), 0);

  // Resolve BUY 1, BUY 2, SELL 1, SELL 2, TP and SL levels using engine data
  const bs = Math.max(activeSymbol.tick, activeSymbol.brickSize || activeSymbol.cmp * 0.002);
  const lc = activeSymbol.lastClose || activeSymbol.cmp;
  const hmActiveForAuto = Boolean(isAuto && activeSymbol.config.useHilegaMilega);
  const gBuy = hmActiveForAuto ? 1 : (activeSymbol.config.greenBuy || 2);
  const rSell = hmActiveForAuto ? 1 : (activeSymbol.config.redSell || 2);
  const rExit = activeSymbol.config.redExit || 1;
  const gCover = activeSymbol.config.greenCover || 1;

  const displayBuy1 =
    activeSymbol.buy1Stop > 0
      ? activeSymbol.buy1Stop
      : Number((lc + (gBuy + 1) * bs).toFixed(4));
  const displayBuy2 =
    activeSymbol.buy2Limit > 0
      ? activeSymbol.buy2Limit
      : Number((displayBuy1 - 0.5 * bs).toFixed(4));
  const displayLongTp: number =
    waveState?.direction === 'BUY' && (waveState.leg1TargetTp || waveState.leg2TargetTp)
      ? (waveState.leg1TargetTp || waveState.leg2TargetTp || 0)
      : activeSymbol.longTp > 0
      ? activeSymbol.longTp
      : Number((displayBuy1 + 5 * bs).toFixed(4));

  const displaySell1 =
    activeSymbol.sell1Stop > 0
      ? activeSymbol.sell1Stop
      : Number((lc - (rSell + 1) * bs).toFixed(4));
  const displaySell2 =
    activeSymbol.sell2Limit > 0
      ? activeSymbol.sell2Limit
      : Number((displaySell1 + 0.5 * bs).toFixed(4));
  const displayShortTp: number =
    waveState?.direction === 'SELL' && (waveState.leg1TargetTp || waveState.leg2TargetTp)
      ? (waveState.leg1TargetTp || waveState.leg2TargetTp || 0)
      : activeSymbol.shortTp > 0
      ? activeSymbol.shortTp
      : Number((displaySell1 - 5 * bs).toFixed(4));

  const activeRevStopLoss =
    activeDirection === 'BUY'
      ? activeSymbol.longRevExit || Number((lc - (rExit + 1) * bs).toFixed(4))
      : activeSymbol.shortRevExit || Number((lc + (gCover + 1) * bs).toFixed(4));

  const manualItemsOnSymbol = [...manualPendingOrders, ...manualOpenPos];
  const activeManualTarget =
    manualItemsOnSymbol.find(p => (p.dealId || p.id) === selectedManualDealId) ||
    manualItemsOnSymbol[0] ||
    null;

  const snapPriceToTick = (rawPrice: number) => {
    const step = activeSymbol.tick > 0 ? activeSymbol.tick : 0.01;
    const snapped = Math.round(rawPrice / step) * step;
    const decimals = step >= 1 ? 0 : step < 0.01 ? 4 : step < 0.1 ? 2 : 1;
    return Number(snapped.toFixed(decimals));
  };

  const priceDecimals = activeSymbol.tick >= 1 ? 0 : activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;

  const minBrokerDist = Math.max(
    activeSymbol.tick,
    activeSymbol.brokerSpecs?.minStopOrProfitDistancePts || 0,
    activeSymbol.brokerSpecs?.minStopOrProfitDistancePct
      ? activeSymbol.cmp * (activeSymbol.brokerSpecs.minStopOrProfitDistancePct / 100)
      : 0
  );

  // Compute exact price bounds anchored to visible Renko bricks + CMP so far-away SL/TP or historical highs/lows
  // never squash the bricks into flat lines. Offscreen SL/TP/order bars remain pinned cleanly at the chart edge.
  const corePrices: number[] = [];
  visibleBricks.forEach(b => {
    corePrices.push(b.open, b.close);
  });
  if (activeSymbol.formingBrick && activePan === 0) {
    corePrices.push(activeSymbol.formingBrick.open, activeSymbol.formingBrick.close);
  }
  if (activeSymbol.cmp > 0) corePrices.push(activeSymbol.cmp);
  if (corePrices.length === 0) {
    symPositions.forEach(p => {
      if (p.entryPrice > 0) corePrices.push(p.entryPrice);
    });
  }

  const coreMin = corePrices.length ? Math.min(...corePrices) : activeSymbol.cmp * 0.98;
  const coreMax = corePrices.length ? Math.max(...corePrices) : activeSymbol.cmp * 1.02;
  const coreSpan = Math.max(bs * 6, coreMax - coreMin);
  const outlierMargin = Math.max(bs * 10, coreSpan * 1.5);
  const isNearCoreBand = (px: number) =>
    px > 0 && px >= coreMin - outlierMargin && px <= coreMax + outlierMargin;

  const allPrices: number[] = [...corePrices];
  const pushIfNearCore = (px: number | null | undefined, forceInclude = false) => {
    if (!px || px <= 0 || !Number.isFinite(px)) return;
    if (forceInclude || isNearCoreBand(px)) {
      allPrices.push(px);
    }
  };

  // Helper to spawn / toggle SL & TP draggable lines on the chart from Toolbar or Order Forms
  const getDefaultSlTpPrice = (kind: 'SL' | 'TP', dir: 'BUY' | 'SELL', refEntry: number, isMarketLive: boolean) => {
    const bid = activeSymbol.bid || activeSymbol.cmp;
    const ask = activeSymbol.ask || activeSymbol.cmp;
    if (kind === 'SL') {
      const base = isMarketLive ? (dir === 'BUY' ? Math.min(refEntry, bid) : Math.max(refEntry, ask)) : refEntry;
      const offset = Math.max(bs * 2, minBrokerDist * 2);
      return snapPriceToTick(dir === 'BUY' ? base - offset : base + offset);
    } else {
      const base = isMarketLive ? (dir === 'BUY' ? Math.max(refEntry, ask) : Math.min(refEntry, bid)) : refEntry;
      const offset = Math.max(bs * 4, minBrokerDist * 2);
      return snapPriceToTick(dir === 'BUY' ? base + offset : base - offset);
    }
  };

  symPositions.forEach(p => {
    pushIfNearCore(p.entryPrice);
    if (p.origin === 'MANUAL' || p.origin === 'CHART') {
      const pDealId = p.dealId || p.id;
      pushIfNearCore(p.sl, draggingLevel?.dealId === pDealId && draggingLevel?.kind === 'EXISTING_SL');
      pushIfNearCore(p.tp, draggingLevel?.dealId === pDealId && draggingLevel?.kind === 'EXISTING_TP');
    }
  });
  if (draftSlTarget && draftSlTarget.price > 0) {
    pushIfNearCore(draftSlTarget.price, draggingLevel?.kind === 'DRAFT_SL');
  }
  if (draftTpTarget && draftTpTarget.price > 0) {
    pushIfNearCore(draftTpTarget.price, draggingLevel?.kind === 'DRAFT_TP');
  }
  if (pendingModification) {
    pushIfNearCore(pendingModification.proposedEntryPrice);
    pushIfNearCore(pendingModification.proposedSl);
    pushIfNearCore(pendingModification.proposedTp);
  }
  if (manualTicketOpen || contextMenu || tapTradeBar) {
    const lmtN = parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || 0;
    const slN = parseFloat(manualStopLoss);
    const tpN = parseFloat(manualTakeProfit);
    pushIfNearCore(lmtN, draggingLevel?.kind === 'STAGED_LMT');
    pushIfNearCore(slN, draggingLevel?.kind === 'STAGED_SL');
    pushIfNearCore(tpN, draggingLevel?.kind === 'STAGED_TP');
  }

  if (showLevels) {
    if (activeSymbol.buy1Stop > 0 || levelScope === 'all') {
      pushIfNearCore(displayBuy1);
      pushIfNearCore(displayBuy2);
      if (activePan === 0) pushIfNearCore(displayLongTp);
    }
    if (activeSymbol.sell1Stop > 0 || levelScope === 'all') {
      pushIfNearCore(displaySell1);
      pushIfNearCore(displaySell2);
      if (activePan === 0) pushIfNearCore(displayShortTp);
    }
    pushIfNearCore(activeRevStopLoss);
  }

  // Include PREV HIGH and PREV LOW only when within reasonable proximity of current brick price band
  const effectivePrevHigh =
    activeSymbol.prevDayHigh && activeSymbol.prevDayHigh > 0
      ? activeSymbol.prevDayHigh
      : activeSymbol.high23h;
  const effectivePrevLow =
    activeSymbol.prevDayLow && activeSymbol.prevDayLow > 0
      ? activeSymbol.prevDayLow
      : activeSymbol.low23h;

  if (show23hHigh && effectivePrevHigh > 0) {
    pushIfNearCore(effectivePrevHigh);
  }
  if (show23hLow && effectivePrevLow > 0) {
    pushIfNearCore(effectivePrevLow);
  }

  const minPrice = allPrices.length ? Math.min(...allPrices) : activeSymbol.cmp * 0.98;
  const maxPrice = allPrices.length ? Math.max(...allPrices) : activeSymbol.cmp * 1.02;
  const pad = Math.max(bs * 1.5, (maxPrice - minPrice) * 0.14, activeSymbol.tick * 5);
  const baseYMin = draggingLevel ? draggingLevel.yMinLocked : minPrice - pad;
  const baseYMax = draggingLevel ? draggingLevel.yMaxLocked : maxPrice + pad;
  const baseRange = Math.max(0.0001, baseYMax - baseYMin);
  const baseCenter = (baseYMin + baseYMax) / 2;

  // Combined Model:
  // - priceScaleFactor stretches/compresses the vertical price range (default 1.0).
  //   Dragging UP on right price scale increases scale (>1.0), zooming in & stretching bricks taller.
  // - pricePanOffset slides the visible price center up/down (dragging inside chart canvas).
  const effScale = Math.max(0.15, Math.min(25.0, priceScaleFactor));
  const scaledRange = baseRange / effScale;
  const centerPrice = baseCenter + pricePanOffset;
  const yMin = centerPrice - scaledRange / 2;
  const yMax = centerPrice + scaledRange / 2;
  const yRange = Math.max(0.0001, yMax - yMin);

  const priceToYPercent = (p: number) => {
    return 5 + ((yMax - p) / yRange) * 90;
  };

  const yPercentToPrice = (yPct: number) => {
    const normalized = (yPct - 5) / 90;
    return yMax - normalized * yRange;
  };

  const yGridTicks = Array.from({ length: 7 }, (_, i) => {
    const val = yMax - (i * yRange) / 6;
    return { val, yPct: 5 + (i / 6) * 90 };
  });

  const validateManualDragPrice = (
    kind: DraggingLevelState['kind'],
    candidatePrice: number,
    direction: 'BUY' | 'SELL',
    orderStatus: 'WORKING' | 'FILLED',
    position?: Position
  ): { isValid: boolean; validationMsg?: string } => {
    const bid = activeSymbol.bid || activeSymbol.cmp;
    const ask = activeSymbol.ask || activeSymbol.cmp;
    const dealId = position ? position.dealId || position.id : undefined;
    const isPendingModOnThis = Boolean(dealId && pendingModification?.dealId === dealId);
    const refEntry = isPendingModOnThis
      ? pendingModification!.proposedEntryPrice
      : position?.entryPrice ||
        (manualOrderType === 'LIMIT' ? parseFloat(manualLimitPrice) || activeSymbol.cmp : direction === 'BUY' ? ask : bid);

    if (kind === 'STAGED_LMT' && contextMenu?.step === 'SELECT') {
      if (candidatePrice < ask - minBrokerDist) {
        return { isValid: true, validationMsg: `Eligible BUY LIMIT (-${((ask - candidatePrice) / bs).toFixed(1)}B)` };
      }
      if (candidatePrice > bid + minBrokerDist) {
        return { isValid: true, validationMsg: `Eligible SELL LIMIT (+${((candidatePrice - bid) / bs).toFixed(1)}B)` };
      }
      return { isValid: false, validationMsg: `Inside Bid/Ask spread ($${fmtPrice(bid, activeSymbol.tick)}–$${fmtPrice(ask, activeSymbol.tick)})` };
    }

    if (kind === 'EXISTING_LMT' || kind === 'STAGED_LMT') {
      if (direction === 'BUY' && (candidatePrice >= ask || ask - candidatePrice < minBrokerDist)) {
        return { isValid: false, validationMsg: `BUY LIMIT must stay below Ask $${fmtPrice(ask, activeSymbol.tick)}` };
      }
      if (direction === 'SELL' && (candidatePrice <= bid || candidatePrice - bid < minBrokerDist)) {
        return { isValid: false, validationMsg: `SELL LIMIT must stay above Bid $${fmtPrice(bid, activeSymbol.tick)}` };
      }
      // Also verify Entry does not cross confirmed/proposed SL or TP on this order
      const activeSl =
        kind === 'STAGED_LMT'
          ? parseFloat(manualStopLoss) || 0
          : isPendingModOnThis
          ? pendingModification!.proposedSl || 0
          : position?.sl || 0;
      const activeTp =
        kind === 'STAGED_LMT'
          ? parseFloat(manualTakeProfit) || 0
          : isPendingModOnThis
          ? pendingModification!.proposedTp || 0
          : position?.tp || 0;
      if (direction === 'BUY') {
        if (activeSl > 0 && candidatePrice <= activeSl + minBrokerDist) {
          return { isValid: false, validationMsg: `BUY LIMIT Entry must stay above SL $${fmtPrice(activeSl, activeSymbol.tick)}` };
        }
        if (activeTp > 0 && candidatePrice >= activeTp - minBrokerDist) {
          return { isValid: false, validationMsg: `BUY LIMIT Entry must stay below TP $${fmtPrice(activeTp, activeSymbol.tick)}` };
        }
      } else {
        if (activeSl > 0 && candidatePrice >= activeSl - minBrokerDist) {
          return { isValid: false, validationMsg: `SELL LIMIT Entry must stay below SL $${fmtPrice(activeSl, activeSymbol.tick)}` };
        }
        if (activeTp > 0 && candidatePrice <= activeTp + minBrokerDist) {
          return { isValid: false, validationMsg: `SELL LIMIT Entry must stay above TP $${fmtPrice(activeTp, activeSymbol.tick)}` };
        }
      }
      return { isValid: true };
    }

    if (kind === 'EXISTING_SL' || kind === 'DRAFT_SL' || kind === 'STAGED_SL') {
      const boundRef =
        orderStatus === 'WORKING'
          ? refEntry
          : direction === 'BUY'
          ? Math.min(refEntry, bid)
          : Math.max(refEntry, ask);
      if (direction === 'BUY' && (candidatePrice >= boundRef || boundRef - candidatePrice < minBrokerDist)) {
        return {
          isValid: false,
          validationMsg: `BUY SL must be below ${orderStatus === 'WORKING' ? 'Entry' : 'Entry/Bid'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`,
        };
      }
      if (direction === 'SELL' && (candidatePrice <= boundRef || candidatePrice - boundRef < minBrokerDist)) {
        return {
          isValid: false,
          validationMsg: `SELL SL must be above ${orderStatus === 'WORKING' ? 'Entry' : 'Entry/Ask'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`,
        };
      }
      return { isValid: true };
    }

    if (kind === 'EXISTING_TP' || kind === 'DRAFT_TP' || kind === 'STAGED_TP') {
      const boundRef =
        orderStatus === 'WORKING'
          ? refEntry
          : direction === 'BUY'
          ? Math.max(refEntry, ask)
          : Math.min(refEntry, bid);
      if (direction === 'BUY' && (candidatePrice <= boundRef || candidatePrice - boundRef < minBrokerDist)) {
        return {
          isValid: false,
          validationMsg: `BUY TP must be above ${orderStatus === 'WORKING' ? 'Entry' : 'Entry/Ask'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`,
        };
      }
      if (direction === 'SELL' && (candidatePrice >= boundRef || boundRef - candidatePrice < minBrokerDist)) {
        return {
          isValid: false,
          validationMsg: `SELL TP must be below ${orderStatus === 'WORKING' ? 'Entry' : 'Entry/Bid'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`,
        };
      }
      return { isValid: true };
    }

    return { isValid: true };
  };

  const commitManualModify = async (
    dealId: string,
    patch: { limitPrice?: number; stopLoss?: number | null; takeProfit?: number | null; idempotencyKey?: string },
    successMessage: string
  ): Promise<boolean> => {
    setModifyingDealKey(dealId);
    try {
      const res = await apiFetch(`/api/bot/manual-order/${encodeURIComponent(dealId)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          ...patch,
          confirmed: true,
          idempotencyKey: patch.idempotencyKey || `mod-${dealId}-${Date.now()}`,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setLastRejectedMod(null);
        setChartToast({ ok: true, message: `BROKER CONFIRMED: ${successMessage}` });
        setPendingModification(null);
        onRefresh();
        return true;
      } else {
        const reason = data.error || 'Broker rejected order modification';
        setLastRejectedMod({ dealId, reason, ts: Date.now() });
        setChartToast({
          ok: false,
          message: `MODIFICATION REJECTED — ROLLED BACK TO BROKER PRICE: ${reason}`,
        });
        setPendingModification(null);
        onRefresh();
        return false;
      }
    } catch (err: any) {
      const reason = err?.message || 'Network error updating manual order';
      setLastRejectedMod({ dealId, reason, ts: Date.now() });
      setChartToast({
        ok: false,
        message: `MODIFICATION REJECTED — ROLLED BACK TO BROKER PRICE: ${reason}`,
      });
      setPendingModification(null);
      onRefresh();
      return false;
    } finally {
      setModifyingDealKey(null);
    }
  };

  // Stage an explicit Modification Proposal for an existing pending order or open position
  // NEVER auto-submits on drag release (§2 & §7)!
  const stageModifyProposal = (
    pos: Position,
    overrides: { entryPrice?: number; sl?: number | null; tp?: number | null },
    changeSummary: string
  ) => {
    const dealId = pos.dealId || pos.id;
    const isWorking =
      pos.orderStatus === 'WORKING' || (pos.orderStatus !== 'FILLED' && pos.lotType === 'MANUAL_LIMIT');
    const baseEntry = pendingModification?.dealId === dealId ? pendingModification.proposedEntryPrice : pos.entryPrice;
    const baseSl =
      pendingModification?.dealId === dealId
        ? pendingModification.proposedSl
        : pos.sl > 0
        ? pos.sl
        : null;
    const baseTp =
      pendingModification?.dealId === dealId
        ? pendingModification.proposedTp
        : pos.tp && pos.tp > 0
        ? pos.tp
        : null;

    setLastRejectedMod(null);
    setSelectedManualDealId(dealId);
    setPendingModification({
      dealId,
      position: pos,
      isWorking,
      previousEntryPrice: pos.entryPrice,
      previousSl: pos.sl,
      previousTp: pos.tp,
      proposedEntryPrice: overrides.entryPrice !== undefined ? overrides.entryPrice : baseEntry,
      proposedSl: overrides.sl !== undefined ? overrides.sl : baseSl,
      proposedTp: overrides.tp !== undefined ? overrides.tp : baseTp,
      changeSummary,
      idempotencyKey: `mod-${dealId}-${Date.now()}`,
    });
    setChartToast({
      ok: true,
      message: `MODIFICATION PENDING (${changeSummary}) — Confirm Live Modification to send to ${activeBrokerLabel} or Revert`,
    });
  };

  // Global mouse/touch/pointer listeners while dragging any manual chart level
  useEffect(() => {
    if (!draggingLevel) return;

    const handleWindowMove = (clientY: number) => {
      const current = draggingLevelRef.current;
      if (!current || !chartCanvasRef.current) return;
      const rect = chartCanvasRef.current.getBoundingClientRect();
      const rawYPct = Math.max(2.5, Math.min(97.5, ((clientY - rect.top) / rect.height) * 100));
      const normalized = (rawYPct - 5) / 90;
      const lockedRange = Math.max(0.0001, current.yMaxLocked - current.yMinLocked);
      const rawPrice = current.yMaxLocked - normalized * lockedRange;
      const snapped = snapPriceToTick(rawPrice);
      const check = validateManualDragPrice(
        current.kind,
        snapped,
        current.direction,
        current.orderStatus,
        current.position
      );

      const updated: DraggingLevelState = {
        ...current,
        currentPrice: snapped,
        yPct: rawYPct,
        isValid: check.isValid,
        validationMsg: check.validationMsg,
      };
      draggingLevelRef.current = updated;
      setDraggingLevel(updated);

      if (current.kind === 'STAGED_LMT') {
        setManualLimitPrice(snapped.toFixed(priceDecimals));
        setContextMenu(prev => (prev ? { ...prev, price: snapped } : null));
        setTapTradeBar(prev => (prev ? { ...prev, price: snapped } : null));
      } else if (current.kind === 'STAGED_SL') {
        setManualStopLoss(snapped.toFixed(priceDecimals));
      } else if (current.kind === 'STAGED_TP') {
        setManualTakeProfit(snapped.toFixed(priceDecimals));
      } else if (current.kind === 'DRAFT_SL' && current.dealId) {
        setDraftSlTarget({ dealId: current.dealId, price: snapped });
        if (unprotectedPreviewLevelsRef.current[current.dealId]) {
          unprotectedPreviewLevelsRef.current[current.dealId].sl = snapped;
        }
      } else if (current.kind === 'DRAFT_TP' && current.dealId) {
        setDraftTpTarget({ dealId: current.dealId, price: snapped });
        if (unprotectedPreviewLevelsRef.current[current.dealId]) {
          unprotectedPreviewLevelsRef.current[current.dealId].tp = snapped;
        }
      }
    };

    const handleWindowUp = () => {
      const finished = draggingLevelRef.current;
      draggingLevelRef.current = null;
      setDraggingLevel(null);
      if (!finished) return;

      const movedEnough = Math.abs(finished.currentPrice - finished.startPrice) >= activeSymbol.tick * 0.4;
      if (!movedEnough) return;

      if (finished.kind === 'STAGED_LMT' || finished.kind === 'STAGED_SL' || finished.kind === 'STAGED_TP') {
        if (!finished.isValid) {
          setChartToast({
            ok: false,
            message: `Invalid staged level (${finished.validationMsg || 'violates broker price/side rule'}) — reverted to $${fmtPrice(finished.startPrice, activeSymbol.tick)}`,
          });
          if (finished.kind === 'STAGED_LMT') {
            setManualLimitPrice(finished.startPrice.toFixed(priceDecimals));
            setContextMenu(prev => (prev ? { ...prev, price: finished.startPrice } : null));
            setTapTradeBar(prev => (prev ? { ...prev, price: finished.startPrice } : null));
          } else if (finished.kind === 'STAGED_SL') {
            setManualStopLoss(finished.startPrice.toFixed(priceDecimals));
          } else if (finished.kind === 'STAGED_TP') {
            setManualTakeProfit(finished.startPrice.toFixed(priceDecimals));
          }
        }
        return;
      }

      if (!finished.isValid) {
        setChartToast({
          ok: false,
          message: `Invalid level (${finished.validationMsg || 'violates broker price/side rule'}) — reverted to $${fmtPrice(finished.startPrice, activeSymbol.tick)}`,
        });
        if (finished.kind === 'DRAFT_SL' && finished.dealId) {
          setDraftSlTarget({ dealId: finished.dealId, price: finished.startPrice });
          if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
            unprotectedPreviewLevelsRef.current[finished.dealId].sl = finished.startPrice;
          }
        }
        if (finished.kind === 'DRAFT_TP' && finished.dealId) {
          setDraftTpTarget({ dealId: finished.dealId, price: finished.startPrice });
          if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
            unprotectedPreviewLevelsRef.current[finished.dealId].tp = finished.startPrice;
          }
        }
        return;
      }

      if (!finished.dealId || !finished.position) return;

      // Immediately commit modification to Capital.com on drag release (no confirmation popup after placing limit order)
      if (finished.kind === 'DRAFT_SL') {
        if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
          unprotectedPreviewLevelsRef.current[finished.dealId].sl = finished.currentPrice;
        }
        setDraftSlTarget(null);
        void commitManualModify(
          finished.dealId,
          { stopLoss: finished.currentPrice },
          `SL updated to $${fmtPrice(finished.currentPrice, activeSymbol.tick)}`
        );
        return;
      }

      if (finished.kind === 'DRAFT_TP') {
        if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
          unprotectedPreviewLevelsRef.current[finished.dealId].tp = finished.currentPrice;
        }
        setDraftTpTarget(null);
        void commitManualModify(
          finished.dealId,
          { takeProfit: finished.currentPrice },
          `TP updated to $${fmtPrice(finished.currentPrice, activeSymbol.tick)}`
        );
        return;
      }

      if (!movedEnough) return;

      if (finished.kind === 'EXISTING_LMT') {
        void commitManualModify(
          finished.dealId,
          { limitPrice: finished.currentPrice },
          `Limit price updated to $${fmtPrice(finished.currentPrice, activeSymbol.tick)}`
        );
      } else if (finished.kind === 'EXISTING_SL') {
        if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
          unprotectedPreviewLevelsRef.current[finished.dealId].sl = finished.currentPrice;
        }
        void commitManualModify(
          finished.dealId,
          { stopLoss: finished.currentPrice },
          `SL updated to $${fmtPrice(finished.currentPrice, activeSymbol.tick)}`
        );
      } else if (finished.kind === 'EXISTING_TP') {
        if (unprotectedPreviewLevelsRef.current[finished.dealId]) {
          unprotectedPreviewLevelsRef.current[finished.dealId].tp = finished.currentPrice;
        }
        void commitManualModify(
          finished.dealId,
          { takeProfit: finished.currentPrice },
          `TP updated to $${fmtPrice(finished.currentPrice, activeSymbol.tick)}`
        );
      }
    };

    const onMouseMove = (e: MouseEvent) => handleWindowMove(e.clientY);
    const onMouseUp = () => handleWindowUp();
    const onPointerMove = (e: PointerEvent) => handleWindowMove(e.clientY);
    const onPointerUp = () => handleWindowUp();
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        if (e.cancelable) e.preventDefault();
        handleWindowMove(e.touches[0].clientY);
      }
    };
    const onTouchEnd = () => handleWindowUp();

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [Boolean(draggingLevel), activeSymbol.epic, activeSymbol.tick, activeSymbol.bid, activeSymbol.ask, pendingModification]);

  const handleToggleChartSlButton = () => {
    const isStaging = manualTicketOpen || contextMenu !== null || tapTradeBar !== null;
    if (isStaging) {
      if (manualStopLoss.trim() && parseFloat(manualStopLoss) > 0) {
        setManualStopLoss('');
      } else {
        const ref =
          manualOrderType === 'LIMIT'
            ? parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || activeSymbol.cmp
            : manualOrderDir === 'BUY'
            ? activeSymbol.ask || activeSymbol.cmp
            : activeSymbol.bid || activeSymbol.cmp;
        const slPx = getDefaultSlTpPrice('SL', manualOrderDir, ref, manualOrderType === 'MARKET');
        setManualStopLoss(slPx.toFixed(priceDecimals));
        setChartToast({ ok: true, message: 'Drag the red SL line on the chart to select Stop-Loss price' });
      }
      return;
    }

    if (activeManualTarget) {
      const dealId = activeManualTarget.dealId || activeManualTarget.id;
      setSelectedManualDealId(dealId);
      setDismissedPreviewSl(prev => ({ ...prev, [dealId]: false }));
      if (activeManualTarget.sl > 0) {
        setChartToast({
          ok: true,
          message: `Drag the red SL ($${fmtPrice(activeManualTarget.sl, activeSymbol.tick)}) line on chart to move Stop-Loss`,
        });
        return;
      }
      const isFilled = activeManualTarget.orderStatus === 'FILLED';
      const slPx =
        unprotectedPreviewLevelsRef.current[dealId]?.sl ||
        getDefaultSlTpPrice('SL', activeManualTarget.direction, activeManualTarget.entryPrice, isFilled);
      setDraftSlTarget({ dealId, price: slPx });
      setChartToast({ ok: true, message: 'Drag the red SL control to desired price — release to preview & confirm' });
      return;
    }

    const dir = manualOrderDir;
    const defaultEntry = snapPriceToTick(
      dir === 'BUY' ? (activeSymbol.bid || activeSymbol.cmp) - bs : (activeSymbol.ask || activeSymbol.cmp) + bs
    );
    const slPx = getDefaultSlTpPrice('SL', dir, defaultEntry, false);
    setManualOrderType('LIMIT');
    if (!manualQuantity || parseFloat(manualQuantity) <= 0) {
      setManualQuantity(String(activeSymbol.config.lot1Size || 1));
    }
    setManualLimitPrice(defaultEntry.toFixed(priceDecimals));
    setManualStopLoss(slPx.toFixed(priceDecimals));
    setManualTicketOpen(true);
    setChartToast({ ok: true, message: 'Drag LIMIT & SL lines directly on chart, then Place Order' });
  };

  const handleToggleChartTpButton = () => {
    const isStaging = manualTicketOpen || contextMenu !== null || tapTradeBar !== null;
    if (isStaging) {
      if (manualTakeProfit.trim() && parseFloat(manualTakeProfit) > 0) {
        setManualTakeProfit('');
      } else {
        const ref =
          manualOrderType === 'LIMIT'
            ? parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || activeSymbol.cmp
            : manualOrderDir === 'BUY'
            ? activeSymbol.ask || activeSymbol.cmp
            : activeSymbol.bid || activeSymbol.cmp;
        const tpPx = getDefaultSlTpPrice('TP', manualOrderDir, ref, manualOrderType === 'MARKET');
        setManualTakeProfit(tpPx.toFixed(priceDecimals));
        setChartToast({ ok: true, message: 'Drag the green TP line on the chart to select Take-Profit price' });
      }
      return;
    }

    if (activeManualTarget) {
      const dealId = activeManualTarget.dealId || activeManualTarget.id;
      setSelectedManualDealId(dealId);
      setDismissedPreviewTp(prev => ({ ...prev, [dealId]: false }));
      if (activeManualTarget.tp && activeManualTarget.tp > 0) {
        setChartToast({
          ok: true,
          message: `Drag the green TP ($${fmtPrice(activeManualTarget.tp, activeSymbol.tick)}) line on chart to move Take-Profit`,
        });
        return;
      }
      const isFilled = activeManualTarget.orderStatus === 'FILLED';
      const tpPx =
        unprotectedPreviewLevelsRef.current[dealId]?.tp ||
        getDefaultSlTpPrice('TP', activeManualTarget.direction, activeManualTarget.entryPrice, isFilled);
      setDraftTpTarget({ dealId, price: tpPx });
      setChartToast({ ok: true, message: 'Drag the green TP control to desired price — release to preview & confirm' });
      return;
    }

    const dir = manualOrderDir;
    const defaultEntry = snapPriceToTick(
      dir === 'BUY' ? (activeSymbol.bid || activeSymbol.cmp) - bs : (activeSymbol.ask || activeSymbol.cmp) + bs
    );
    const tpPx = getDefaultSlTpPrice('TP', dir, defaultEntry, false);
    setManualOrderType('LIMIT');
    if (!manualQuantity || parseFloat(manualQuantity) <= 0) {
      setManualQuantity(String(activeSymbol.config.lot1Size || 1));
    }
    setManualLimitPrice(defaultEntry.toFixed(priceDecimals));
    setManualTakeProfit(tpPx.toFixed(priceDecimals));
    setManualTicketOpen(true);
    setChartToast({ ok: true, message: 'Drag LIMIT & TP lines directly on chart, then Place Order' });
  };

  // Build horizontal chart lines & single right-axis price tags + TradingView-style inline pills
  type ChartProtectionStatusText =
    | 'CHART PREVIEW'
    | 'MODIFICATION PENDING'
    | 'BROKER CONFIRMED'
    | 'BROKER REJECTED'
    | 'PROTECTION NOT ACTIVE';

  interface ChartLevelItem {
    id: string;
    label: string;
    shortRole?: 'ENTRY' | 'LIMIT' | 'SL' | 'TP';
    lotSizeBadge?: string;
    pillTitle?: string;
    pillMetricsText?: string;
    statusBadgeText?: ChartProtectionStatusText;
    statusBadgeClass?: string;
    pillClass?: string;
    price: number;
    trueYPct: number;
    badgeYPct: number;
    lineClass: string;
    badgeClass: string;
    isCmp?: boolean;
    priority: number;
    actionPosition?: Position;
    dragKind?: DraggingLevelState['kind'];
    dragDealId?: string;
    dragDirection?: 'BUY' | 'SELL';
    dragOrderStatus?: 'WORKING' | 'FILLED';
    onRemoveLevel?: () => void;
    onConfirmDraft?: () => void;
    onSpawnSl?: () => void;
    onSpawnTp?: () => void;
    onStartDragSlFromEntry?: (e: React.MouseEvent | React.TouchEvent | React.PointerEvent) => void;
    onStartDragTpFromEntry?: (e: React.MouseEvent | React.TouchEvent | React.PointerEvent) => void;
  }

  const getStatusBadgeStyle = (status: ChartProtectionStatusText) => {
    switch (status) {
      case 'BROKER CONFIRMED':
        return 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-300 border-l border-emerald-200 dark:border-emerald-400/60';
      case 'MODIFICATION PENDING':
        return 'bg-amber-400 text-slate-950 font-extrabold border-l border-amber-300 dark:border-amber-200';
      case 'BROKER REJECTED':
        return 'bg-rose-600 text-white font-extrabold border-l border-rose-400 dark:border-rose-300';
      case 'PROTECTION NOT ACTIVE':
        return 'bg-rose-50 dark:bg-rose-950/95 text-rose-700 dark:text-rose-200 font-extrabold border-l border-rose-200 dark:border-rose-400';
      case 'CHART PREVIEW':
      default:
        return 'bg-cyan-50 dark:bg-cyan-950/90 text-cyan-800 dark:text-cyan-200 border-l border-cyan-200 dark:border-cyan-400/60';
    }
  };

  const startLevelDrag = (
    lvl: ChartLevelItem,
    e: React.MouseEvent | React.TouchEvent | React.PointerEvent
  ) => {
    if (!lvl.dragKind) return;
    e.stopPropagation();
    if ('preventDefault' in e && e.cancelable && e.type !== 'touchstart') {
      e.preventDefault();
    }
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pointerDownInfoRef.current = null;
    setIsDraggingChart(false);
    dragStartXRef.current = null;

    const initial: DraggingLevelState = {
      levelId: lvl.id,
      kind: lvl.dragKind,
      dealId: lvl.dragDealId,
      position: lvl.actionPosition,
      direction: lvl.dragDirection || manualOrderDir,
      orderStatus: lvl.dragOrderStatus || 'WORKING',
      startPrice: lvl.price,
      currentPrice: lvl.price,
      yPct: priceToYPercent(lvl.price),
      yMinLocked: yMin,
      yMaxLocked: yMax,
      isValid: true,
    };
    draggingLevelRef.current = initial;
    setDraggingLevel(initial);
    if (lvl.dragDealId) setSelectedManualDealId(lvl.dragDealId);
  };

  const rawLevels: ChartLevelItem[] = [];
  const specLotSize = activeSymbol.brokerSpecs?.lotSize || 1;

  // 1. Live Current Market Price (Always visible)
  if (activeSymbol.cmp > 0) {
    rawLevels.push({
      id: 'cmp',
      label: `${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}`,
      price: activeSymbol.cmp,
      trueYPct: priceToYPercent(activeSymbol.cmp),
      badgeYPct: priceToYPercent(activeSymbol.cmp),
      lineClass: 'border-t border-dashed border-[#8B8DF8]/75',
      badgeClass: 'bg-[#8B8DF8] text-[#090B14] font-extrabold shadow-md rounded-md',
      isCmp: true,
      priority: 100,
    });
  }

  // 2. Real Open Positions & Working Orders on Broker (Always visible if present)
  autoOpenPos.forEach((pos, idx) => {
    rawLevels.push({
      id: `auto-open-${pos.id}-${idx}`,
      label: `${pos.leg || 'AUTO'} ${pos.direction} $${fmtPrice(pos.entryPrice, activeSymbol.tick)}`,
      price: pos.entryPrice,
      trueYPct: priceToYPercent(pos.entryPrice),
      badgeYPct: priceToYPercent(pos.entryPrice),
      lineClass: 'border-t-2 border-teal-400/90',
      badgeClass: 'bg-teal-500 text-slate-950 font-extrabold shadow-sm',
      priority: 92,
      actionPosition: pos,
    });
  });

  autoPendingOrders.forEach((ord, idx) => {
    rawLevels.push({
      id: `auto-pend-${ord.id}-${idx}`,
      label: `${ord.leg || 'LMT'} ${ord.direction} $${fmtPrice(ord.entryPrice, activeSymbol.tick)}`,
      price: ord.entryPrice,
      trueYPct: priceToYPercent(ord.entryPrice),
      badgeYPct: priceToYPercent(ord.entryPrice),
      lineClass: 'border-t border-dashed border-sky-400/90',
      badgeClass: 'bg-sky-500 text-slate-950 font-bold shadow-sm',
      priority: 90,
      actionPosition: ord,
    });
  });

  // Helper to push the clean TradingView-style dashed lines (Entry/Limit + SL + TP showing lot size) for any manual order or position
  const pushManualOrderOrPositionLevels = (item: Position, idx: number, isWorking: boolean) => {
    const dealId = item.dealId || item.id;
    const entryId = isWorking ? `manual-pend-${item.id}-${idx}` : `manual-open-${item.id}-${idx}`;
    const isDragEntry = draggingLevel?.levelId === entryId;
    const entryPx = isDragEntry ? draggingLevel.currentPrice : item.entryPrice;

    // Only show SL or TP lines when actually set on the order or actively being dragged (never prior-filled)
    const confirmedSl = item.sl > 0 ? item.sl : 0;
    const effectiveSl = draftSlTarget?.dealId === dealId ? draftSlTarget.price : confirmedSl;

    const confirmedTp = item.tp && item.tp > 0 ? item.tp : 0;
    const effectiveTp = draftTpTarget?.dealId === dealId ? draftTpTarget.price : confirmedTp;

    const slId = `manual-sl-${dealId}`;
    const tpId = `manual-tp-${dealId}`;

    const isPendingMod = modifyingDealKey === dealId || pendingModification?.dealId === dealId;
    const isRejectedMod = lastRejectedMod?.dealId === dealId;
    const entryStatusText: ChartProtectionStatusText = isDragEntry
      ? 'CHART PREVIEW'
      : isPendingMod
      ? 'MODIFICATION PENDING'
      : isRejectedMod
      ? 'BROKER REJECTED'
      : item.sl > 0 && item.brokerStopVerified === true
      ? 'BROKER CONFIRMED'
      : 'PROTECTION NOT ACTIVE';

    rawLevels.push({
      id: entryId,
      shortRole: isWorking ? 'LIMIT' : 'ENTRY',
      lotSizeBadge: `${item.size}`,
      pillTitle: isWorking ? `${item.direction} LIMIT` : `${item.direction}`,
      statusBadgeText: entryStatusText,
      statusBadgeClass: getStatusBadgeStyle(entryStatusText),
      pillClass:
        isDragEntry && !draggingLevel.isValid
          ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-500 dark:border-amber-400 text-amber-800 dark:text-amber-100'
          : 'bg-white/95 dark:bg-[#070b14]/95 border-blue-500/90 dark:border-blue-400/90 text-blue-700 dark:text-blue-100',
      label: `${fmtPrice(entryPx, activeSymbol.tick)}`,
      price: entryPx,
      trueYPct: isDragEntry ? draggingLevel.yPct : priceToYPercent(entryPx),
      badgeYPct: isDragEntry ? draggingLevel.yPct : priceToYPercent(entryPx),
      lineClass:
        isDragEntry && !draggingLevel.isValid
          ? 'border-t-2 border-dashed border-amber-400'
          : 'border-t-2 border-dashed border-blue-400',
      badgeClass:
        isDragEntry && !draggingLevel.isValid
          ? 'bg-amber-600 text-white font-extrabold shadow-sm'
          : 'bg-blue-600 text-white font-extrabold shadow-sm',
      priority: isWorking ? 93 : 95,
      actionPosition: item,
      dragKind: isWorking ? 'EXISTING_LMT' : undefined,
      dragDealId: isWorking ? dealId : undefined,
      dragDirection: item.direction,
      dragOrderStatus: isWorking ? 'WORKING' : 'FILLED',
      onSpawnSl: () => {
        setSelectedManualDealId(dealId);
      },
      onSpawnTp: () => {
        setSelectedManualDealId(dealId);
      },
      onStartDragSlFromEntry: e => {
        const startSl = confirmedSl > 0 ? confirmedSl : entryPx;
        startLevelDrag(
          {
            id: slId,
            label: `SL ${fmtPrice(startSl, activeSymbol.tick)}`,
            shortRole: 'SL',
            price: startSl,
            trueYPct: priceToYPercent(startSl),
            badgeYPct: priceToYPercent(startSl),
            lineClass: 'border-t-2 border-dashed border-rose-500',
            badgeClass: 'bg-rose-600 text-white font-extrabold shadow-sm',
            priority: 91,
            actionPosition: item,
            dragKind: 'EXISTING_SL',
            dragDealId: dealId,
            dragDirection: item.direction,
            dragOrderStatus: isWorking ? 'WORKING' : 'FILLED',
          },
          e
        );
      },
      onStartDragTpFromEntry: e => {
        const startTp = confirmedTp > 0 ? confirmedTp : entryPx;
        startLevelDrag(
          {
            id: tpId,
            label: `TP ${fmtPrice(startTp, activeSymbol.tick)}`,
            shortRole: 'TP',
            price: startTp,
            trueYPct: priceToYPercent(startTp),
            badgeYPct: priceToYPercent(startTp),
            lineClass: 'border-t-2 border-dashed border-emerald-400',
            badgeClass: 'bg-emerald-600 text-white font-extrabold shadow-sm',
            priority: 91,
            actionPosition: item,
            dragKind: 'EXISTING_TP',
            dragDealId: dealId,
            dragDirection: item.direction,
            dragOrderStatus: isWorking ? 'WORKING' : 'FILLED',
          },
          e
        );
      },
    });

    // Separate Draggable SL Button in Dashed Line Showing Lot Size
    const isDragSl = draggingLevel?.levelId === slId;
    const slPx = isDragSl ? draggingLevel.currentPrice : effectiveSl;
    if (slPx > 0) {
      const slDistPts = Math.abs(entryPx - slPx);
      const estRiskUsd = slDistPts * item.size * specLotSize;

      const slStatusText: ChartProtectionStatusText =
        isDragSl || draftSlTarget?.dealId === dealId
          ? 'CHART PREVIEW'
          : isPendingMod
          ? 'MODIFICATION PENDING'
          : isRejectedMod
          ? 'BROKER REJECTED'
          : confirmedSl > 0 && item.brokerStopVerified === true
          ? 'BROKER CONFIRMED'
          : 'PROTECTION NOT ACTIVE';

      rawLevels.push({
        id: slId,
        shortRole: 'SL',
        lotSizeBadge: `${item.size}`,
        pillTitle: 'SL',
        pillMetricsText: `- $${estRiskUsd.toFixed(2)} USD`,
        statusBadgeText: slStatusText,
        statusBadgeClass: getStatusBadgeStyle(slStatusText),
        pillClass:
          isDragSl && !draggingLevel.isValid
            ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-500 dark:border-amber-400 text-amber-800 dark:text-amber-100'
            : 'bg-white/95 dark:bg-[#070b14]/95 border-rose-500/90 text-rose-700 dark:text-rose-200',
        label: `SL ${fmtPrice(slPx, activeSymbol.tick)}`,
        price: slPx,
        trueYPct: isDragSl ? draggingLevel.yPct : priceToYPercent(slPx),
        badgeYPct: isDragSl ? draggingLevel.yPct : priceToYPercent(slPx),
        lineClass:
          isDragSl && !draggingLevel.isValid
            ? 'border-t-2 border-dashed border-amber-400'
            : 'border-t-2 border-dashed border-rose-500',
        badgeClass: 'bg-rose-600 text-white font-extrabold shadow-sm',
        priority: isWorking ? 91 : 94,
        actionPosition: item,
        dragKind: 'EXISTING_SL',
        dragDealId: dealId,
        dragDirection: item.direction,
        dragOrderStatus: isWorking ? 'WORKING' : 'FILLED',
        onRemoveLevel: () => {
          setDismissedPreviewSl(prev => ({ ...prev, [dealId]: true }));
          setDraftSlTarget(null);
          if (confirmedSl > 0) {
            void commitManualModify(dealId, { stopLoss: null }, 'Removed SL');
          }
        },
      });
    }

    // Separate Draggable TP Button in Dashed Line Showing Lot Size
    const isDragTp = draggingLevel?.levelId === tpId;
    const tpPx = isDragTp ? draggingLevel.currentPrice : effectiveTp;
    if (tpPx > 0) {
      const tpDistPts = Math.abs(tpPx - entryPx);
      const estRewardUsd = tpDistPts * item.size * specLotSize;
      const slPxForRr = isDragSl ? draggingLevel.currentPrice : effectiveSl;
      const slDistForRr = slPxForRr > 0 ? Math.abs(entryPx - slPxForRr) : 0;
      const estRiskForRr = slDistForRr * item.size * specLotSize;
      const rrTag = estRiskForRr > 0.0001 ? ` · 1:${(estRewardUsd / estRiskForRr).toFixed(2)}` : '';

      const tpStatusText: ChartProtectionStatusText =
        isDragTp || draftTpTarget?.dealId === dealId
          ? 'CHART PREVIEW'
          : isPendingMod
          ? 'MODIFICATION PENDING'
          : isRejectedMod
          ? 'BROKER REJECTED'
          : confirmedTp > 0 && item.brokerTpVerified === true
          ? 'BROKER CONFIRMED'
          : 'PROTECTION NOT ACTIVE';

      rawLevels.push({
        id: tpId,
        shortRole: 'TP',
        lotSizeBadge: `${item.size}`,
        pillTitle: 'TP',
        pillMetricsText: `+ $${estRewardUsd.toFixed(2)} USD${rrTag}`,
        statusBadgeText: tpStatusText,
        statusBadgeClass: getStatusBadgeStyle(tpStatusText),
        pillClass:
          isDragTp && !draggingLevel.isValid
            ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-500 dark:border-amber-400 text-amber-800 dark:text-amber-100'
            : 'bg-white/95 dark:bg-[#070b14]/95 border-emerald-500/90 text-emerald-700 dark:text-emerald-200',
        label: `TP ${fmtPrice(tpPx, activeSymbol.tick)}`,
        price: tpPx,
        trueYPct: isDragTp ? draggingLevel.yPct : priceToYPercent(tpPx),
        badgeYPct: isDragTp ? draggingLevel.yPct : priceToYPercent(tpPx),
        lineClass:
          isDragTp && !draggingLevel.isValid
            ? 'border-t-2 border-dashed border-amber-400'
            : 'border-t-2 border-dashed border-emerald-400',
        badgeClass: 'bg-emerald-600 text-white font-extrabold shadow-sm',
        priority: isWorking ? 91 : 94,
        actionPosition: item,
        dragKind: 'EXISTING_TP',
        dragDealId: dealId,
        dragDirection: item.direction,
        dragOrderStatus: isWorking ? 'WORKING' : 'FILLED',
        onRemoveLevel: () => {
          setDismissedPreviewTp(prev => ({ ...prev, [dealId]: true }));
          setDraftTpTarget(null);
          if (confirmedTp > 0) {
            void commitManualModify(dealId, { takeProfit: null }, 'Removed TP');
          }
        },
      });
    }
  };

  manualOpenPos.forEach((pos, idx) => pushManualOrderOrPositionLevels(pos, idx, false));
  manualPendingOrders.forEach((ord, idx) => pushManualOrderOrPositionLevels(ord, idx, true));

  // 2c. Staged Limit Line while right-click / tap menu is open (No pre-filled SL/TP lines while placing the order)
  if (manualTicketOpen || contextMenu || tapTradeBar) {
    const stagedEntryVal =
      manualOrderType === 'LIMIT'
        ? parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || activeSymbol.cmp
        : manualOrderDir === 'BUY'
        ? activeSymbol.ask || activeSymbol.cmp
        : activeSymbol.bid || activeSymbol.cmp;

    const stagedQtyVal = parseFloat(manualQuantity) || activeSymbol.minDealSize || 0.01;
    const isDragEntry = draggingLevel?.levelId === 'staged-lmt';
    const entryPx = isDragEntry ? draggingLevel.currentPrice : stagedEntryVal;

    if (entryPx > 0) {
      const id = 'staged-lmt';
      const isDraggableEntry = manualOrderType === 'LIMIT' || Boolean(contextMenu) || Boolean(tapTradeBar);
      rawLevels.push({
        id,
        shortRole: 'LIMIT',
        lotSizeBadge: `${stagedQtyVal}`,
        pillTitle: `${manualOrderDir} LIMIT`,
        statusBadgeText: 'CHART PREVIEW',
        statusBadgeClass: getStatusBadgeStyle('CHART PREVIEW'),
        pillClass:
          isDragEntry && !draggingLevel.isValid
            ? 'bg-amber-50/95 dark:bg-amber-950/95 border-amber-500 dark:border-amber-400 text-amber-800 dark:text-amber-100'
            : 'bg-white/95 dark:bg-[#070b14]/95 border-blue-500 dark:border-blue-400 text-blue-700 dark:text-blue-100',
        label: `${fmtPrice(entryPx, activeSymbol.tick)}`,
        price: entryPx,
        trueYPct: isDragEntry ? draggingLevel.yPct : priceToYPercent(entryPx),
        badgeYPct: isDragEntry ? draggingLevel.yPct : priceToYPercent(entryPx),
        lineClass: 'border-t-2 border-dashed border-blue-400',
        badgeClass: 'bg-blue-600 text-white font-extrabold border border-blue-300/70 shadow-lg',
        priority: 99,
        dragKind: isDraggableEntry ? 'STAGED_LMT' : undefined,
        dragDirection: manualOrderDir,
        dragOrderStatus: 'WORKING',
      });
    }
  }

  // 2d. Previous Day High & Low Dashed Reference Lines (Prior Session — Independently Toggled)
  if (show23hHigh && effectivePrevHigh > 0) {
    rawLevels.push({
      id: 'high23h',
      label: `PREV HIGH $${fmtPrice(effectivePrevHigh, activeSymbol.tick)}`,
      price: effectivePrevHigh,
      trueYPct: priceToYPercent(effectivePrevHigh),
      badgeYPct: priceToYPercent(effectivePrevHigh),
      lineClass: 'border-t-2 border-dashed border-fuchsia-400/90',
      badgeClass: 'bg-fuchsia-950/95 text-fuchsia-200 border border-fuchsia-400/75 font-extrabold shadow-md',
      priority: 88,
    });
  }

  if (show23hLow && effectivePrevLow > 0) {
    rawLevels.push({
      id: 'low23h',
      label: `PREV LOW $${fmtPrice(effectivePrevLow, activeSymbol.tick)}`,
      price: effectivePrevLow,
      trueYPct: priceToYPercent(effectivePrevLow),
      badgeYPct: priceToYPercent(effectivePrevLow),
      lineClass: 'border-t-2 border-dashed border-sky-400/90',
      badgeClass: 'bg-sky-950/95 text-sky-200 border border-sky-400/75 font-extrabold shadow-md',
      priority: 87,
    });
  }

  // 3. Strategy Levels (Shown ONLY when user clicks the `Levels` button ON)
  if (showLevels) {
    if (activeRevStopLoss > 0) {
      rawLevels.push({
        id: 'revSl',
        label: `REV SL $${fmtPrice(activeRevStopLoss, activeSymbol.tick)}`,
        price: activeRevStopLoss,
        trueYPct: priceToYPercent(activeRevStopLoss),
        badgeYPct: priceToYPercent(activeRevStopLoss),
        lineClass: 'border-t border-dashed border-rose-500/80',
        badgeClass: 'bg-rose-600 text-white font-bold',
        priority: 85,
      });
    }

    const showBuyLevels = activeSymbol.buy1Stop > 0 || levelScope === 'all';
    if (showBuyLevels) {
      const b1Active = activeSymbol.buy1Stop > 0;
      rawLevels.push({
        id: 'buy1',
        label: `BUY 1 $${fmtPrice(displayBuy1, activeSymbol.tick)}`,
        price: displayBuy1,
        trueYPct: priceToYPercent(displayBuy1),
        badgeYPct: priceToYPercent(displayBuy1),
        lineClass: b1Active
          ? 'border-t border-dashed border-emerald-400/85'
          : 'border-t border-dotted border-emerald-500/40',
        badgeClass: b1Active
          ? 'bg-emerald-500 text-slate-950 font-bold'
          : 'bg-emerald-950/90 text-emerald-300 border border-emerald-500/40',
        priority: b1Active ? 80 : 40,
      });

      rawLevels.push({
        id: 'buy2',
        label: `BUY 2 $${fmtPrice(displayBuy2, activeSymbol.tick)}`,
        price: displayBuy2,
        trueYPct: priceToYPercent(displayBuy2),
        badgeYPct: priceToYPercent(displayBuy2),
        lineClass: b1Active
          ? 'border-t border-dashed border-cyan-400/85'
          : 'border-t border-dotted border-cyan-500/40',
        badgeClass: b1Active
          ? 'bg-cyan-400 text-slate-950 font-bold'
          : 'bg-cyan-950/90 text-cyan-300 border border-cyan-500/40',
        priority: b1Active ? 75 : 35,
      });

      rawLevels.push({
        id: 'longTp',
        label: `BUY 1 TP $${fmtPrice(displayLongTp, activeSymbol.tick)}`,
        price: displayLongTp,
        trueYPct: priceToYPercent(displayLongTp),
        badgeYPct: priceToYPercent(displayLongTp),
        lineClass: b1Active
          ? 'border-t border-dotted border-lime-400/80'
          : 'border-t border-dotted border-lime-500/35',
        badgeClass: b1Active
          ? 'bg-lime-500 text-slate-950 font-bold'
          : 'bg-lime-950/90 text-lime-300 border border-lime-500/40',
        priority: b1Active ? 70 : 30,
      });
    }

    const showSellLevels = activeSymbol.sell1Stop > 0 || levelScope === 'all';
    if (showSellLevels) {
      const s1Active = activeSymbol.sell1Stop > 0;
      rawLevels.push({
        id: 'sell1',
        label: `SELL 1 $${fmtPrice(displaySell1, activeSymbol.tick)}`,
        price: displaySell1,
        trueYPct: priceToYPercent(displaySell1),
        badgeYPct: priceToYPercent(displaySell1),
        lineClass: s1Active
          ? 'border-t border-dashed border-rose-400/85'
          : 'border-t border-dotted border-rose-500/40',
        badgeClass: s1Active
          ? 'bg-rose-500 text-white font-bold'
          : 'bg-rose-950/90 text-rose-300 border border-rose-500/40',
        priority: s1Active ? 80 : 40,
      });

      rawLevels.push({
        id: 'sell2',
        label: `SELL 2 $${fmtPrice(displaySell2, activeSymbol.tick)}`,
        price: displaySell2,
        trueYPct: priceToYPercent(displaySell2),
        badgeYPct: priceToYPercent(displaySell2),
        lineClass: s1Active
          ? 'border-t border-dashed border-orange-400/85'
          : 'border-t border-dotted border-orange-500/40',
        badgeClass: s1Active
          ? 'bg-orange-400 text-slate-950 font-bold'
          : 'bg-orange-950/90 text-orange-300 border border-orange-500/40',
        priority: s1Active ? 75 : 35,
      });

      rawLevels.push({
        id: 'shortTp',
        label: `SELL 1 TP $${fmtPrice(displayShortTp, activeSymbol.tick)}`,
        price: displayShortTp,
        trueYPct: priceToYPercent(displayShortTp),
        badgeYPct: priceToYPercent(displayShortTp),
        lineClass: s1Active
          ? 'border-t border-dotted border-fuchsia-400/80'
          : 'border-t border-dotted border-fuchsia-500/35',
        badgeClass: s1Active
          ? 'bg-fuchsia-500 text-white font-bold'
          : 'bg-fuchsia-950/90 text-fuchsia-300 border border-fuchsia-500/40',
        priority: s1Active ? 70 : 30,
      });
    }
  }

  // Sort levels from top of chart to bottom.
  // Right-hand price scale ONLY renders the live CMP badge, so pin CMP strictly to its exact trueYPct
  // (clamped only to the visible vertical viewport) instead of offsetting it against non-CMP chart levels.
  const sortedLevels = [...rawLevels]
    .filter(l => l.price > 0)
    .sort((a, b) => a.trueYPct - b.trueYPct)
    .map(l => ({
      ...l,
      badgeYPct: l.isCmp ? Math.max(2.5, Math.min(97.5, l.trueYPct)) : l.trueYPct,
    }));

  const handleDeploy = async (sym: SymbolMarket, dir: 'BUY' | 'SELL') => {
    if (sym.activeSide !== null || sym.isFrozenSignal) return;
    setDeployingEpic(`${sym.epic}-${dir}`);
    setOrderLifecycleState({ epic: sym.epic, direction: dir, stage: 'SUBMITTED' });
    try {
      const confirms = await onDeployPackage(
        sym.epic,
        dir,
        sym.config.lot1MarginPct,
        sym.config.lot2MarginPct,
        'CHART'
      );
      if (Array.isArray(confirms) && confirms.length > 0) {
        const first = confirms[0];
        const l1Status = first?.lot1?.lifecycleState || first?.lot1?.status;
        const l2Status = first?.lot2?.lifecycleState || first?.lot2?.status;
        const l1Confirmed =
          l1Status === 'FILLED_CONFIRMED' ||
          l1Status === 'WORKING_CONFIRMED' ||
          l1Status === 'WORKING' ||
          l1Status === 'ACCEPTED';
        const l2Confirmed =
          l2Status === 'FILLED_CONFIRMED' ||
          l2Status === 'WORKING_CONFIRMED' ||
          l2Status === 'WORKING' ||
          l2Status === 'ACCEPTED';
        const resolvedStage =
          l1Status === 'FILLED_CONFIRMED'
            ? 'FILLED'
            : l1Status === 'PARTIALLY_FILLED_CONFIRMED'
            ? 'PARTIAL'
            : l1Confirmed || l2Confirmed
            ? 'ACCEPTED'
            : 'REJECTED';
        setOrderLifecycleState({
          epic: sym.epic,
          direction: dir,
          stage: resolvedStage,
          receipt: confirms,
        });
        if (l1Confirmed || l2Confirmed) {
          setChartToast({
            ok: true,
            message: `BROKER CONFIRMED: ${sym.epic} 2-Leg ${dir} placed on ${activeBrokerLabel} [ID: ${first?.lot1?.dealId || 'OK'}]`,
          });
          if (onExecutionConfirmed) {
            onExecutionConfirmed(sym.epic, confirms);
          }
        } else {
          const rejMsg = first?.lot1?.reason || `2-Leg ${dir} rejected by ${activeBrokerLabel} / risk validator`;
          setChartToast({ ok: false, message: rejMsg });
          setManualOrderFeedback({ ok: false, message: rejMsg });
        }
      } else {
        setOrderLifecycleState({ epic: sym.epic, direction: dir, stage: 'REJECTED' });
        setChartToast({ ok: false, message: `2-Leg ${dir} was not accepted. Check margin or live bid/ask.` });
      }
    } finally {
      setDeployingEpic(null);
    }
  };

  // Open Manual Order Ticket from Right-Click Menu, Single-Tap Bar, Long-Press, or Toolbar Button
  // Automatically spawns all 3 draggable chart lines: Blue ENTRY, Red STOP LOSS, and Green TAKE PROFIT!
  const openManualOrderTicket = (
    direction: 'BUY' | 'SELL',
    orderType: 'MARKET' | 'LIMIT',
    clickedPrice?: number,
    keepContextMenuStep?: 'CONFIRM'
  ) => {
    setManualOrderDir(direction);
    setManualOrderType(orderType);
    if (!manualQuantity || parseFloat(manualQuantity) <= 0) {
      setManualQuantity(String(computeDefaultAuthoritativeQty(activeSymbol)));
    }
    const decimals = activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;
    const bid = activeSymbol.bid || activeSymbol.cmp;
    const ask = activeSymbol.ask || activeSymbol.cmp;

    let resolvedEntry =
      orderType === 'MARKET'
        ? direction === 'BUY'
          ? ask
          : bid
        : clickedPrice !== undefined && clickedPrice > 0
        ? clickedPrice
        : parseFloat(manualLimitPrice) > 0
        ? parseFloat(manualLimitPrice)
        : direction === 'BUY'
        ? snapPriceToTick(bid - bs)
        : snapPriceToTick(ask + bs);

    // If user initiated a LIMIT order from a toolbar button without a valid side price, place default 1 brick on the valid limit side
    if (orderType === 'LIMIT' && clickedPrice === undefined) {
      if (direction === 'BUY' && resolvedEntry >= ask - minBrokerDist) {
        resolvedEntry = snapPriceToTick(bid - Math.max(bs, minBrokerDist * 2));
      } else if (direction === 'SELL' && resolvedEntry <= bid + minBrokerDist) {
        resolvedEntry = snapPriceToTick(ask + Math.max(bs, minBrokerDist * 2));
      }
    }

    setManualLimitPrice(resolvedEntry.toFixed(decimals));
    setManualStopLoss('');
    setManualTakeProfit('');
    setManualOrderFeedback(null);
    setStagedIdempotencyKey(`ord-${activeSymbol.epic}-${Date.now()}`);
    setTapTradeBar(null);

    if (keepContextMenuStep === 'CONFIRM' && contextMenu) {
      setContextMenu({
        ...contextMenu,
        price: resolvedEntry,
        clickYPct: priceToYPercent(resolvedEntry),
        step: 'CONFIRM',
      });
      setManualTicketOpen(true);
    } else {
      setContextMenu(null);
      setManualTicketOpen(true);
    }
  };

  // Direct Market/Limit Order execution on active broker from chart trading controls (no confirmation popup, no predefined SL/TP)
  const submitChartLimitOrderDirect = async (
    directionOverride?: 'BUY' | 'SELL',
    limitPriceOverride?: number,
    orderTypeOverride?: 'MARKET' | 'LIMIT',
    qtyOverride?: number
  ) => {
    if (submittingManualOrder) return;
    const dir = directionOverride || manualOrderDir;
    const effOrderType = orderTypeOverride || manualOrderType;
    setManualOrderDir(dir);
    setManualOrderType(effOrderType);

    const qty = qtyOverride && qtyOverride > 0 ? qtyOverride : parseFloat(manualQuantity);
    if (!qty || qty <= 0) {
      setManualOrderFeedback({ ok: false, message: 'Enter a valid quantity > 0' });
      setChartToast({ ok: false, message: 'Enter a valid quantity > 0' });
      return;
    }

    const ask = activeSymbol.ask || activeSymbol.cmp;
    const bid = activeSymbol.bid || activeSymbol.cmp;
    const lmtPrice =
      effOrderType === 'MARKET'
        ? dir === 'BUY'
          ? ask
          : bid
        : limitPriceOverride !== undefined && limitPriceOverride > 0
        ? limitPriceOverride
        : parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || 0;

    if (!lmtPrice || lmtPrice <= 0) {
      const msg = effOrderType === 'MARKET' ? 'Live market quote unavailable' : 'Enter a valid limit entry price > 0';
      setManualOrderFeedback({ ok: false, message: msg });
      setChartToast({ ok: false, message: msg });
      return;
    }

    // Optional SL/TP: never auto-attach predefined SL or TP; only send when explicitly added by user via + SL / + TP or input
    const slPrice: number | null =
      manualStopLoss.trim() && parseFloat(manualStopLoss) > 0 ? parseFloat(manualStopLoss) : null;
    const tpPrice: number | null =
      manualTakeProfit.trim() && parseFloat(manualTakeProfit) > 0 ? parseFloat(manualTakeProfit) : null;

    const isMkt = effOrderType === 'MARKET';
    if (slPrice !== null) {
      const slBoundRef = isMkt ? (dir === 'BUY' ? bid : ask) : lmtPrice;
      if (dir === 'BUY' && slPrice >= slBoundRef - minBrokerDist) {
        const msg = `BUY Stop Loss $${fmtPrice(slPrice, activeSymbol.tick)} must be below ${isMkt ? 'Bid' : 'Limit Entry'} $${fmtPrice(slBoundRef, activeSymbol.tick)}`;
        setManualOrderFeedback({ ok: false, message: msg });
        setChartToast({ ok: false, message: msg });
        return;
      }
      if (dir === 'SELL' && slPrice <= slBoundRef + minBrokerDist) {
        const msg = `SELL Stop Loss $${fmtPrice(slPrice, activeSymbol.tick)} must be above ${isMkt ? 'Ask' : 'Limit Entry'} $${fmtPrice(slBoundRef, activeSymbol.tick)}`;
        setManualOrderFeedback({ ok: false, message: msg });
        setChartToast({ ok: false, message: msg });
        return;
      }
    }

    if (tpPrice !== null) {
      const tpBoundRef = isMkt ? (dir === 'BUY' ? ask : bid) : lmtPrice;
      if (dir === 'BUY' && tpPrice <= tpBoundRef + minBrokerDist) {
        const msg = `BUY Take Profit $${fmtPrice(tpPrice, activeSymbol.tick)} must be above ${isMkt ? 'Ask' : 'Limit Entry'} $${fmtPrice(tpBoundRef, activeSymbol.tick)}`;
        setManualOrderFeedback({ ok: false, message: msg });
        setChartToast({ ok: false, message: msg });
        return;
      }
      if (dir === 'SELL' && tpPrice >= tpBoundRef - minBrokerDist) {
        const msg = `SELL Take Profit $${fmtPrice(tpPrice, activeSymbol.tick)} must be below ${isMkt ? 'Bid' : 'Limit Entry'} $${fmtPrice(tpBoundRef, activeSymbol.tick)}`;
        setManualOrderFeedback({ ok: false, message: msg });
        setChartToast({ ok: false, message: msg });
        return;
      }
    }

    const idempotencyKey = `ord-${activeSymbol.epic}-${Date.now()}`;
    setStagedIdempotencyKey(idempotencyKey);

    setSubmittingManualOrder(true);
    setManualOrderFeedback(null);
    try {
      const res = await apiFetch('/api/bot/manual-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          epic: activeSymbol.epic,
          direction: dir,
          orderType: effOrderType,
          size: qty,
          ...(effOrderType === 'LIMIT' ? { limitPrice: lmtPrice } : {}),
          stopLoss: slPrice,
          takeProfit: tpPrice,
          confirmed: true,
          idempotencyKey,
        }),
      });
      const data = await res.json();
      if (res.ok && (data.success || data.ok)) {
        const createdId = data.order?.dealId || data.receipt?.dealId || 'OK';
        const execPrice = Number(data.order?.entryPrice || lmtPrice);
        setSelectedManualDealId(createdId);
        setContextMenu(null);
        setTapTradeBar(null);
        setManualTicketOpen(false);
        setManualStopLoss('');
        setManualTakeProfit('');
        setManualOrderFeedback({
          ok: true,
          message: `LIVE ${dir} ${effOrderType} (${qty} Lots @ $${fmtPrice(execPrice, activeSymbol.tick)}) placed on ${activeBrokerLabel} [ID: ${createdId}]`,
        });
        setChartToast({
          ok: true,
          message: `BROKER CONFIRMED: ${dir} ${effOrderType} ${qty} Lots @ $${fmtPrice(execPrice, activeSymbol.tick)} — Use + SL / + TP to attach protection [ID: ${createdId}]`,
        });
        onRefresh();
      } else {
        const errMsg = data.error || `Broker rejected ${effOrderType.toLowerCase()} order`;
        setManualOrderFeedback({ ok: false, message: errMsg });
        setChartToast({ ok: false, message: errMsg });
      }
    } catch (err: any) {
      const errMsg = err?.message || `Network error submitting ${effOrderType.toLowerCase()} order`;
      setManualOrderFeedback({ ok: false, message: errMsg });
      setChartToast({ ok: false, message: errMsg });
    } finally {
      setSubmittingManualOrder(false);
    }
  };

  // Shared coordinate helpers between brick plot area, drawings, crosshair & zoom
  const reserveFormingSlot = activePan === 0 && Boolean(activeSymbol.formingBrick) ? 1.4 : 0;
  const plotSlotCount = Math.max(1, visibleBricks.length + reserveFormingSlot);
  const plotSlotWidthPct = 98 / plotSlotCount;
  const computedBrickWidthPct = Math.min(12, Math.max(0.22, plotSlotWidthPct * 0.84));
  const isDenseBricks = visibleBricks.length > 50;

  const brickIndexToPlotXPct = (brickIdx: number) => {
    if (visibleBricks.length === 0) return 50;
    const firstIdx = visibleBricks[0].index;
    const rel = brickIdx - firstIdx;
    return 1 + (rel + 0.5) * plotSlotWidthPct;
  };

  const clientToPlotAnchor = (clientX: number, clientY: number): ChartAnchorPoint | null => {
    const plotEl = plotAreaRef.current || chartCanvasRef.current;
    if (!plotEl) return null;
    const rect = plotEl.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.max(1, Math.min(99, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
    const price = snapPriceToTick(yPercentToPrice(yPct));
    if (visibleBricks.length === 0) {
      return { brickIndex: 1, price, time: '' };
    }
    const approxRel = Math.round((xPct - 1) / plotSlotWidthPct - 0.5);
    const clampedRel = Math.max(0, Math.min(visibleBricks.length - 1, approxRel));
    const b = visibleBricks[clampedRel];
    return {
      brickIndex: b ? b.index : visibleBricks[0].index + approxRel,
      price,
      time: b?.time || '',
    };
  };

  const activeDrawings = drawingsByEpic[activeSymbol.epic] || [];

  const appendDrawing = (drawing: ChartDrawing) => {
    setDrawingsByEpic(prev => ({
      ...prev,
      [activeSymbol.epic]: [...(prev[activeSymbol.epic] || []), drawing],
    }));
  };

  const deleteDrawingById = (id: string) => {
    setDrawingsByEpic(prev => ({
      ...prev,
      [activeSymbol.epic]: (prev[activeSymbol.epic] || []).filter(d => d.id !== id),
    }));
    if (selectedDrawingId === id) setSelectedDrawingId(null);
  };

  const handleDeleteSelectedOrClear = () => {
    if (selectedDrawingId) {
      deleteDrawingById(selectedDrawingId);
      return;
    }
    setDrawingsByEpic(prev => ({ ...prev, [activeSymbol.epic]: [] }));
    setSelectedDrawingId(null);
  };

  const handleClearAllDrawings = () => {
    setDrawingsByEpic(prev => ({ ...prev, [activeSymbol.epic]: [] }));
    setSelectedDrawingId(null);
    setPendingAnchor(null);
    setHoverAnchor(null);
  };

  // Manual Centered Zoom Controls (NEVER changes brickSize, ATR, or strategy math)
  const applyZoomCount = (nextCountRaw: number) => {
    const maxAllowed = Math.max(10, totalBricksCount);
    const nextVisible = Math.max(10, Math.min(maxAllowed, Math.round(nextCountRaw)));
    if (nextVisible === clampedVisible) return;
    const diff = clampedVisible - nextVisible; // positive when zooming in
    updateActiveViewport(cur => {
      const nextMaxPan = Math.max(0, totalBricksCount - nextVisible);
      const nextPan =
        cur.panOffsetFromRight > 0
          ? Math.max(0, Math.min(nextMaxPan, cur.panOffsetFromRight + Math.round(diff / 2)))
          : 0;
      return { ...cur, visibleBrickCount: nextVisible, panOffsetFromRight: nextPan };
    });
  };

  const handleZoomIn = () => {
    const step = Math.max(2, Math.round(clampedVisible * 0.2));
    applyZoomCount(clampedVisible - step);
  };

  const handleZoomOut = () => {
    const step = Math.max(3, Math.round(clampedVisible * 0.25));
    applyZoomCount(clampedVisible + step);
  };

  const handleResetZoom = () => {
    updateActiveViewport(cur => ({
      ...cur,
      visibleBrickCount: Math.min(DEFAULT_VISIBLE_BRICKS, Math.max(10, totalBricksCount || DEFAULT_VISIBLE_BRICKS)),
      panOffsetFromRight: 0,
      followLatest: true,
      pricePanOffset: 0,
      priceScaleFactor: 1.0,
    }));
  };

  const handleFitData = () => {
    if (totalBricksCount <= 0) return;
    updateActiveViewport(cur => ({
      ...cur,
      visibleBrickCount: Math.max(10, totalBricksCount),
      panOffsetFromRight: 0,
      followLatest: true,
      pricePanOffset: 0,
      priceScaleFactor: 1.0,
    }));
  };

  const handleToggleFollowLatest = () => {
    updateActiveViewport(cur => {
      const next = !cur.followLatest;
      return {
        ...cur,
        followLatest: next,
        panOffsetFromRight: next ? 0 : cur.panOffsetFromRight,
      };
    });
  };

  const panStep = Math.max(3, Math.round(clampedVisible * 0.15));
  const handlePanLeft = () => {
    updateActiveViewport(cur => {
      const nextPan = Math.min(maxPan, cur.panOffsetFromRight + panStep);
      return {
        ...cur,
        panOffsetFromRight: nextPan,
        followLatest: nextPan === 0 ? cur.followLatest : false,
      };
    });
  };

  const handlePanRight = () => {
    updateActiveViewport(cur => {
      const nextPan = Math.max(0, cur.panOffsetFromRight - panStep);
      return {
        ...cur,
        panOffsetFromRight: nextPan,
        followLatest: nextPan === 0 ? true : cur.followLatest,
      };
    });
  };

  const openContextMenuAtCoord = (clientX: number, clientY: number) => {
    if (!chartCanvasRef.current) return;
    const rect = chartCanvasRef.current.getBoundingClientRect();
    const rawXPct = Math.max(1, Math.min(99, ((clientX - rect.left) / rect.width) * 100));
    const rawYPct = Math.max(1, Math.min(99, ((clientY - rect.top) / rect.height) * 100));
    const decimals = activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;
    const exactClickedPrice = snapPriceToTick(yPercentToPrice(rawYPct));
    const safeXPct = Math.max(3, Math.min(58, rawXPct));

    const ask = activeSymbol.ask || activeSymbol.cmp;
    const inferredDir: 'BUY' | 'SELL' = exactClickedPrice < ask ? 'BUY' : 'SELL';

    setManualOrderDir(inferredDir);
    setManualOrderType('LIMIT');
    setManualLimitPrice(exactClickedPrice.toFixed(decimals));
    setManualStopLoss('');
    setManualTakeProfit('');
    setManualQuantity(String(computeDefaultAuthoritativeQty(activeSymbol)));
    setManualOrderFeedback(null);
    setTapTradeBar(null);
    setContextMenu({
      xPct: safeXPct,
      clickYPct: rawYPct,
      price: exactClickedPrice,
      step: 'SELECT',
    });
  };

  const handleToolPlacement = (clientX: number, clientY: number) => {
    const plotEl = plotAreaRef.current || chartCanvasRef.current;
    if (!plotEl) return;
    const rect = plotEl.getBoundingClientRect();
    if (clientX > rect.right) return;
    const anchor = clientToPlotAnchor(clientX, clientY);
    if (!anchor) return;
    const xPct = Math.max(5, Math.min(82, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.max(8, Math.min(85, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));

    if (activeTool === 'hline') {
      appendDrawing({ id: `hl-${Date.now()}`, type: 'hline', price: anchor.price });
      setActiveTool('pointer');
      setChartToast({ ok: true, message: `Horizontal line added @ $${fmtPrice(anchor.price, activeSymbol.tick)}` });
      return;
    }

    if (activeTool === 'vline') {
      appendDrawing({
        id: `vl-${Date.now()}`,
        type: 'vline',
        brickIndex: anchor.brickIndex,
        time: anchor.time,
      });
      setActiveTool('pointer');
      setChartToast({ ok: true, message: `Vertical marker added at Brick #${anchor.brickIndex}` });
      return;
    }

    if (activeTool === 'text') {
      setTextDraft({
        brickIndex: anchor.brickIndex,
        price: anchor.price,
        xPct,
        yPct,
        value: '',
      });
      return;
    }

    if (activeTool === 'trendline' || activeTool === 'measure') {
      if (!pendingAnchor) {
        setPendingAnchor(anchor);
        setHoverAnchor(anchor);
      } else {
        if (activeTool === 'trendline') {
          appendDrawing({
            id: `tl-${Date.now()}`,
            type: 'trendline',
            p1: pendingAnchor,
            p2: anchor,
          });
        } else {
          appendDrawing({
            id: `ms-${Date.now()}`,
            type: 'measure',
            p1: pendingAnchor,
            p2: anchor,
          });
        }
        setPendingAnchor(null);
        setHoverAnchor(null);
        setActiveTool('pointer');
      }
    }
  };

  // Unified Pointer/Touch/Mouse handlers:
  // - Single tap: selects brick / inspects price / updates crosshair ONLY (never opens order window or moves chart)
  // - Double tap: opens the floating Order-Entry Window at the tapped price (requires explicit confirmation modal before placement)
  // - Horizontal drag (>12px deadzone): pans chart history smoothly without triggering double-tap
  const handlePointerDown = (clientX: number, clientY: number, button: number) => {
    if (button === 2 || draggingLevelRef.current) return;
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }

    if (pickingChartLimitPrice && chartCanvasRef.current) {
      const rect = chartCanvasRef.current.getBoundingClientRect();
      const rawYPct = Math.max(1, Math.min(99, ((clientY - rect.top) / rect.height) * 100));
      const pickedPrice = snapPriceToTick(yPercentToPrice(rawYPct));
      const decimals = activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;
      setManualLimitPrice(pickedPrice.toFixed(decimals));
      setPickingChartLimitPrice(false);
      return;
    }

    // Active drawing or measurement tool takes precedence cleanly without panning or opening order bar
    if (activeTool === 'hline' || activeTool === 'vline' || activeTool === 'trendline' || activeTool === 'text' || activeTool === 'measure') {
      handleToolPlacement(clientX, clientY);
      return;
    }

    // Crosshair tool: allow 1-finger touch scrubbing across bricks without panning away
    if (activeTool === 'crosshair') {
      const plotEl = plotAreaRef.current || chartCanvasRef.current;
      if (plotEl) {
        const rect = plotEl.getBoundingClientRect();
        const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
        const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));
        setCrosshairPos({ xPct, yPct, price: yPercentToPrice(yPct) });
      }
      return;
    }

    pointerDownInfoRef.current = { x: clientX, y: clientY, ts: Date.now(), moved: false };
    setIsDraggingChart(false);
    dragStartXRef.current = clientX;
    dragStartYRef.current = clientY;
    dragStartPanRef.current = activePan;
    dragStartPricePanRef.current = pricePanOffset;
    isDraggingYAxisRef.current = false;
  };

  const handlePointerMove = (clientX: number, clientY: number) => {
    if (!chartCanvasRef.current || draggingLevelRef.current) return;
    const plotEl = plotAreaRef.current || chartCanvasRef.current;
    const rect = plotEl.getBoundingClientRect();
    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / Math.max(1, rect.height)) * 100));

    if (pointerDownInfoRef.current) {
      const dx = clientX - pointerDownInfoRef.current.x;
      const dy = clientY - pointerDownInfoRef.current.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 8) {
        pointerDownInfoRef.current.moved = true;
        lastTapRef.current = null;
        setIsDraggingChart(true);
      }
    }

    if (crosshairEnabled || activeTool === 'crosshair') {
      setCrosshairPos({ xPct, yPct, price: yPercentToPrice(yPct) });
    }

    if ((activeTool === 'trendline' || activeTool === 'measure') && pendingAnchor) {
      const anchor = clientToPlotAnchor(clientX, clientY);
      if (anchor) setHoverAnchor(anchor);
    }

    if (visibleBricks.length > 0 && clientX <= rect.right) {
      const approxIdx = Math.round((xPct - 1) / plotSlotWidthPct - 0.5);
      const clampedIdx = Math.max(0, Math.min(visibleBricks.length - 1, approxIdx));
      const targetBrick = visibleBricks[clampedIdx];
      if (targetBrick) {
        setHoveredBrickIdx(targetBrick.index);
      }
    }

    if (
      activeTool === 'pointer' &&
      dragStartXRef.current !== null &&
      dragStartYRef.current !== null &&
      pointerDownInfoRef.current?.moved &&
      !draggingLevelRef.current
    ) {
      const rawDeltaX = clientX - dragStartXRef.current;
      const rawDeltaY = clientY - dragStartYRef.current;

      let nextPan = dragStartPanRef.current;
      if (Math.abs(rawDeltaX) > 8 && !isDraggingYAxisRef.current) {
        const effectiveDeltaX = rawDeltaX > 0 ? rawDeltaX - 8 : rawDeltaX + 8;
        const pxPerBrick = Math.max(4, (rect.width * 0.96) / Math.max(8, visibleBricks.length));
        const brickDelta = Math.round(effectiveDeltaX / pxPerBrick);
        nextPan = Math.min(maxPan, Math.max(0, dragStartPanRef.current + brickDelta));
      }

      let nextPricePan = dragStartPricePanRef.current;
      if (Math.abs(rawDeltaY) > 3 && !isDraggingYAxisRef.current) {
        // Direct manipulation: dragging DOWN (rawDeltaY > 0) slides prices and bricks DOWN (pricePan increases)
        const priceDelta = (rawDeltaY / Math.max(50, rect.height * 0.9)) * yRange;
        nextPricePan = dragStartPricePanRef.current + priceDelta;
      }

      if (!isDraggingYAxisRef.current) {
        updateActiveViewport(cur => ({
          ...cur,
          panOffsetFromRight: nextPan,
          followLatest: nextPan > 0 ? false : cur.followLatest,
          pricePanOffset: nextPricePan,
        }));
      }
    }
  };

  const handlePointerUp = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    const downInfo = pointerDownInfoRef.current;
    pointerDownInfoRef.current = null;
    setIsDraggingChart(false);
    dragStartXRef.current = null;
    dragStartYRef.current = null;
    isDraggingYAxisRef.current = false;

    if (
      activeTool === 'pointer' &&
      downInfo &&
      !downInfo.moved &&
      Date.now() - downInfo.ts < 380 &&
      chartCanvasRef.current &&
      !draggingLevelRef.current
    ) {
      if (contextMenu) {
        setContextMenu(null);
        lastTapRef.current = null;
        return;
      }
      if (selectedDrawingId) {
        setSelectedDrawingId(null);
        lastTapRef.current = null;
        return;
      }

      const plotEl = plotAreaRef.current || chartCanvasRef.current;
      const rect = plotEl.getBoundingClientRect();
      if (downInfo.x <= rect.right) {
        const rawXPct = Math.max(4, Math.min(72, ((downInfo.x - rect.left) / Math.max(1, rect.width)) * 100));
        const rawYPct = Math.max(4, Math.min(96, ((downInfo.y - rect.top) / Math.max(1, rect.height)) * 100));
        const tappedPx = snapPriceToTick(yPercentToPrice(rawYPct));
        const now = Date.now();
        const prevTap = lastTapRef.current;
        const isDoubleTap =
          prevTap !== null &&
          now - prevTap.ts >= 40 &&
          now - prevTap.ts <= 380 &&
          Math.hypot(downInfo.x - prevTap.x, downInfo.y - prevTap.y) <= 36;

        if (isDoubleTap) {
          // DOUBLE-TAP: Open Order-Entry Window with selected instrument, direction, and price
          lastTapRef.current = null;
          const decimals = activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;
          const ask = activeSymbol.ask || activeSymbol.cmp;
          const inferredDir: 'BUY' | 'SELL' = tappedPx < ask ? 'BUY' : 'SELL';

          setManualOrderDir(inferredDir);
          setManualOrderType('LIMIT');
          setManualLimitPrice(tappedPx.toFixed(decimals));
          setManualStopLoss('');
          setManualTakeProfit('');
          setManualOrderFeedback(null);
          setTapTradeBar({
            xPct: Math.max(4, Math.min(54, rawXPct)),
            yPct: rawYPct,
            price: tappedPx,
          });
        } else {
          // SINGLE-TAP: Record tap for double-tap detection, inspect brick/crosshair ONLY, and close any open tap bar
          lastTapRef.current = { ts: now, x: downInfo.x, y: downInfo.y };
          if (tapTradeBar) {
            setTapTradeBar(null);
          }
          if (crosshairEnabled) {
            setCrosshairPos({ xPct: rawXPct, yPct: rawYPct, price: tappedPx });
          }
          if (visibleBricks.length > 0) {
            const approxIdx = Math.round((rawXPct - 1) / plotSlotWidthPct - 0.5);
            const clampedIdx = Math.max(0, Math.min(visibleBricks.length - 1, approxIdx));
            const targetBrick = visibleBricks[clampedIdx];
            if (targetBrick) {
              setHoveredBrickIdx(targetBrick.index);
            }
          }
        }
      }
    }
  };

  const handleChartContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (activeTool !== 'pointer') return;
    openContextMenuAtCoord(e.clientX, e.clientY);
  };

  // Dedicated Combined Model: Right-Axis Price Scale Vertical Stretch (TradingView-style Y-zoom)
  // Cross-device: desktop mouse, iPad touch/stylus, mobile phones, all monitor sizes.
  const handlePriceScalePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();

    // Double tap / double click detection to reset vertical scale & pan
    const now = Date.now();
    if (now - lastYAxisTapRef.current < 320) {
      updateActiveViewport(cur => ({
        ...cur,
        priceScaleFactor: 1.0,
        pricePanOffset: 0,
      }));
      lastYAxisTapRef.current = 0;
      isDraggingYAxisRef.current = false;
      return;
    }
    lastYAxisTapRef.current = now;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Browser fallback
    }

    isDraggingYAxisRef.current = true;
    dragStartYRef.current = e.clientY;
    dragStartPriceScaleRef.current = priceScaleFactor;
    setIsDraggingChart(true);
  };

  const handlePriceScalePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingYAxisRef.current || dragStartYRef.current === null) return;
    e.stopPropagation();

    // Dragging UP (e.clientY < dragStartY) stretches the price scale vertically (zoom in, taller bricks)
    // Dragging DOWN (e.clientY > dragStartY) compresses the price scale (zoom out, shorter bricks)
    const deltaY = dragStartYRef.current - e.clientY;
    const scaleMultiplier = Math.exp(deltaY * 0.006);
    const nextScale = Math.max(0.15, Math.min(25.0, dragStartPriceScaleRef.current * scaleMultiplier));

    updateActiveViewport(cur => ({
      ...cur,
      priceScaleFactor: nextScale,
    }));
  };

  const handlePriceScalePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingYAxisRef.current) return;
    e.stopPropagation();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    isDraggingYAxisRef.current = false;
    dragStartYRef.current = null;
    setIsDraggingChart(false);
  };

  const hoveredBrick =
    hoveredBrickIdx !== null
      ? visibleBricks.find(b => b.index === hoveredBrickIdx) || null
      : visibleBricks[visibleBricks.length - 1] || null;

  const flashDir = priceFlashes[activeSymbol.epic];
  const lastTick = priceFlashes.lastTickDir?.[activeSymbol.epic];
  const newlyConfirmedIdx = confirmedBrickTracker[activeSymbol.epic];
  const activeMeta = INSTRUMENT_LABELS[activeSymbol.epic] || {
    display: activeSymbol.epic,
    tag: activeSymbol.epic.slice(0, 3),
    subtitle: activeSymbol.name,
    tagClass: 'bg-slate-800 text-slate-300 border-slate-700',
  };

  // Live Risk, Reward, Spread Cost, Margin & Validation Preview using Authoritative Capital.com Contract Specs (§5, §6)
  // NEVER falls back to hardcoded margin percentages or fabricated leverage!
  const stagedRiskPreview = React.useMemo(() => {
    const specs = activeSymbol.brokerSpecs;
    const marginAvailable = Boolean(specs && specs.marginFactorPct > 0 && specs.lotSize > 0);
    const lotSize = marginAvailable ? specs!.lotSize : 0;
    const marginFactorPct = marginAvailable ? specs!.marginFactorPct : 0;
    const minLot = specs?.minDealSize || activeSymbol.minDealSize || 0.01;
    const maxLot = specs?.maxDealSize || activeSymbol.maxDealSize || 10000;
    const step = specs?.minSizeIncrement || activeSymbol.dealSizeIncrement || 0.01;
    const bid = activeSymbol.bid || activeSymbol.cmp;
    const ask = activeSymbol.ask || activeSymbol.cmp;
    const spreadPts = Math.max(0, ask - bid);

    const qty = parseFloat(manualQuantity) || 0;
    const entryPx =
      manualOrderType === 'LIMIT'
        ? parseFloat(manualLimitPrice) || contextMenu?.price || activeSymbol.cmp
        : manualOrderDir === 'BUY'
        ? ask
        : bid;
    const slPx = manualStopLoss.trim() && parseFloat(manualStopLoss) > 0 ? parseFloat(manualStopLoss) : null;
    const tpPx = manualTakeProfit.trim() && parseFloat(manualTakeProfit) > 0 ? parseFloat(manualTakeProfit) : null;

    const slDistPts = slPx ? Math.abs(entryPx - slPx) : 0;
    const slDistBricks = slPx && bs > 0 ? slDistPts / bs : 0;
    const estLossUsd = slPx && qty > 0 && lotSize > 0 ? Number((slDistPts * qty * lotSize).toFixed(2)) : null;

    const tpDistPts = tpPx ? Math.abs(tpPx - entryPx) : 0;
    const tpDistBricks = tpPx && bs > 0 ? tpDistPts / bs : 0;
    const estProfitUsd = tpPx && qty > 0 && lotSize > 0 ? Number((tpDistPts * qty * lotSize).toFixed(2)) : null;

    const rrRatio =
      estLossUsd && estLossUsd > 0 && estProfitUsd && estProfitUsd > 0
        ? Number((estProfitUsd / estLossUsd).toFixed(2))
        : null;

    const spreadCostUsd = qty > 0 && lotSize > 0 ? Number((spreadPts * qty * lotSize).toFixed(2)) : 0;
    const notionalValueUsd =
      marginAvailable && qty > 0 && entryPx > 0 ? Number((qty * entryPx * lotSize).toFixed(2)) : 0;
    const requiredMarginUsd = marginAvailable
      ? Number((notionalValueUsd * (marginFactorPct / 100)).toFixed(2))
      : 0;
    const availableMarginUsd = primaryAccount?.availableMargin ?? 0;

    // Validate client-side rules matching backend rules
    let validationError: string | null = null;
    if (!marginAvailable) {
      validationError = `Authoritative ${activeBrokerLabel} margin specification unavailable for ${activeSymbol.epic} — order blocked.`;
    } else if (!qty || qty <= 0) {
      validationError = `Enter a valid quantity between ${minLot} and ${maxLot}`;
    } else if (qty < minLot - 1e-7) {
      validationError = `Quantity ${qty} is below minimum deal size ${minLot} for ${activeSymbol.epic}`;
    } else if (qty > maxLot + 1e-7) {
      validationError = `Quantity ${qty} exceeds maximum deal size ${maxLot} for ${activeSymbol.epic}`;
    } else if (step > 0 && Math.abs(qty / step - Math.round(qty / step)) > 1e-4) {
      validationError = `Quantity ${qty} must align to step increment ${step}`;
    } else if (manualOrderType === 'LIMIT') {
      if (!entryPx || entryPx <= 0) {
        validationError = 'Enter a valid Limit Entry price';
      } else if (manualOrderDir === 'BUY' && (entryPx >= ask || ask - entryPx < minBrokerDist - 1e-7)) {
        validationError = `BUY LIMIT $${fmtPrice(entryPx, activeSymbol.tick)} must be below Ask $${fmtPrice(ask, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      } else if (manualOrderDir === 'SELL' && (entryPx <= bid || entryPx - bid < minBrokerDist - 1e-7)) {
        validationError = `SELL LIMIT $${fmtPrice(entryPx, activeSymbol.tick)} must be above Bid $${fmtPrice(bid, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      }
    }

    if (!validationError && slPx !== null) {
      const boundRef = manualOrderType === 'LIMIT' ? entryPx : manualOrderDir === 'BUY' ? bid : ask;
      if (manualOrderDir === 'BUY' && (slPx >= boundRef || boundRef - slPx < minBrokerDist - 1e-7)) {
        validationError = `BUY Stop Loss $${fmtPrice(slPx, activeSymbol.tick)} must be below ${manualOrderType === 'LIMIT' ? 'Limit Entry' : 'Bid'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      } else if (manualOrderDir === 'SELL' && (slPx <= boundRef || slPx - boundRef < minBrokerDist - 1e-7)) {
        validationError = `SELL Stop Loss $${fmtPrice(slPx, activeSymbol.tick)} must be above ${manualOrderType === 'LIMIT' ? 'Limit Entry' : 'Ask'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      }
    }

    if (!validationError && tpPx !== null) {
      const boundRef = manualOrderType === 'LIMIT' ? entryPx : manualOrderDir === 'BUY' ? ask : bid;
      if (manualOrderDir === 'BUY' && (tpPx <= boundRef || tpPx - boundRef < minBrokerDist - 1e-7)) {
        validationError = `BUY Take Profit $${fmtPrice(tpPx, activeSymbol.tick)} must be above ${manualOrderType === 'LIMIT' ? 'Limit Entry' : 'Ask'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      } else if (manualOrderDir === 'SELL' && (tpPx >= boundRef || boundRef - tpPx < minBrokerDist - 1e-7)) {
        validationError = `SELL Take Profit $${fmtPrice(tpPx, activeSymbol.tick)} must be below ${manualOrderType === 'LIMIT' ? 'Limit Entry' : 'Bid'} $${fmtPrice(boundRef, activeSymbol.tick)} (min dist $${fmtPrice(minBrokerDist, activeSymbol.tick)})`;
      }
    }

    if (!validationError && availableMarginUsd > 0 && requiredMarginUsd > availableMarginUsd) {
      validationError = `Required margin $${requiredMarginUsd.toFixed(2)} exceeds available margin $${availableMarginUsd.toFixed(2)}`;
    }

    return {
      qty,
      lotSize,
      marginFactorPct,
      marginAvailable,
      entryPx,
      slPx,
      tpPx,
      slDistPts,
      slDistBricks,
      estLossUsd,
      tpDistPts,
      tpDistBricks,
      estProfitUsd,
      rrRatio,
      spreadPts,
      spreadCostUsd,
      notionalValueUsd,
      requiredMarginUsd,
      availableMarginUsd,
      isValid: validationError === null,
      validationError,
    };
  }, [
    activeSymbol,
    manualQuantity,
    manualOrderType,
    manualOrderDir,
    manualLimitPrice,
    manualStopLoss,
    manualTakeProfit,
    contextMenu,
    bs,
    minBrokerDist,
    primaryAccount,
  ]);

  const estManualExecPrice = stagedRiskPreview.entryPx;
  const estManualOrderValue = stagedRiskPreview.notionalValueUsd;

  const toolBannerText =
    activeTool === 'hline'
      ? 'H-Line Tool: Tap or click anywhere on the chart to place a horizontal price line'
      : activeTool === 'vline'
      ? 'V-Line Tool: Tap or click any brick column to place a vertical marker'
      : activeTool === 'trendline'
      ? pendingAnchor
        ? `Trendline: First anchor @ Brick #${pendingAnchor.brickIndex} ($${fmtPrice(pendingAnchor.price, activeSymbol.tick)}) — Tap end point`
        : 'Trendline Tool: Tap or click start point on chart'
      : activeTool === 'measure'
      ? pendingAnchor
        ? `Measure: First anchor @ Brick #${pendingAnchor.brickIndex} ($${fmtPrice(pendingAnchor.price, activeSymbol.tick)}) — Tap target point`
        : 'Measure Tool: Tap start point to measure price, % and bricks'
      : activeTool === 'text'
      ? 'Text Tool: Tap or click chart to place a note'
      : activeTool === 'crosshair'
      ? 'Crosshair Mode: Drag or touch anywhere to inspect price levels'
      : null;

  const chartNames = displayChartShortName(activeSymbol);
  const chartMonogram = getInstrumentMonogram(activeSymbol);
  const heroChangePct = Number(activeSymbol.change24h || 0);
  const dockLot1 =
    activeSymbol.config?.lot1Size && activeSymbol.config.lot1Size > 0
      ? activeSymbol.config.lot1Size
      : activeSymbol.brokerSpecs?.minDealSize ?? activeSymbol.minDealSize ?? 0.01;
  const getBrokerTabLabel = (s: SymbolMarket) => {
    if (activeBroker === 'CAPITAL_COM') {
      if (s.epic === 'XAUUSD') return 'GOLD';
      if (s.epic === 'USOIL') return 'OIL_CRUDE';
    }
    return getCleanTicker(s);
  };

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden space-y-2.5">
      {/* =====================================================================
          WORKSPACE HEADER + BROKER-ISOLATED INSTRUMENT SWITCHER
         ===================================================================== */}
      {!chartFullscreen && !embedded && (
        <div className="shrink-0 space-y-2 pt-0.5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[10.5px] font-bold tracking-[0.14em] uppercase text-indigo-600 dark:text-[#818CF8]">
                {getBrokerDisplayLabel(activeBroker).toUpperCase()} WORKSPACE
              </div>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white leading-tight">
                  Trading chart
                </h1>
                <p className="text-xs text-slate-500 dark:text-[#8B93B2] hidden sm:inline">
                  Inspect the Renko chart and access your execution controls.
                </p>
              </div>
            </div>

            <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] shrink-0">
              {ALL_BROKERS.map(b => (
                <button
                  key={b}
                  type="button"
                  onClick={() => onChangeActiveBroker(b)}
                  className={`h-7 px-3 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    activeBroker === b
                      ? 'bg-white dark:bg-[#222842] text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {getBrokerShortLabel(b)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {orderedEpics.map(epic => {
              const s = symbols[epic];
              if (!s) return null;
              const isSelected = selectedEpic === epic;
              return (
                <div
                  key={epic}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                    isSelected
                      ? 'bg-indigo-600 text-white dark:bg-[#232946] dark:text-white dark:border dark:border-[#4F46E5]/55 shadow-xs'
                      : 'bg-white dark:bg-[#0D101B] text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-[#1D2336] hover:border-indigo-400/50'
                  }`}
                >
                  <button type="button" onClick={() => onSelectEpic(epic)} className="cursor-pointer">
                    {getBrokerTabLabel(s)}
                  </button>
                  {onRemoveInstrument && s.isCustom && (
                    <button
                      type="button"
                      onClick={e => {
                        e.stopPropagation();
                        setRemoveChipError(null);
                        setRemoveChipTarget(s);
                      }}
                      className="opacity-65 hover:opacity-100 hover:text-rose-400 cursor-pointer"
                      aria-label={`Remove ${getCleanTicker(s)}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              onClick={() => setShowAddInstrumentModal(true)}
              className="h-8 px-2.5 rounded-xl border border-dashed border-slate-300 dark:border-[#2A324D] bg-white dark:bg-[#0D101B] text-indigo-600 dark:text-[#818CF8] text-xs font-bold hover:border-indigo-500 flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          MAIN OBSIDIAN-INDIGO RENKO CHART CARD (Matches Reference Layout)
         ===================================================================== */}
      <div
        className={`${
          chartFullscreen
            ? 'fixed inset-0 z-50 bg-white dark:bg-[#0D101B] chart-fullscreen-safe flex flex-col overflow-hidden'
            : embedded
            ? 'bg-white dark:bg-[#131726] border border-slate-200/90 dark:border-[#242B42] rounded-2xl shadow-xs flex-1 min-h-[440px] sm:min-h-[500px] flex flex-col overflow-hidden'
            : 'bg-white dark:bg-[#0D101B] border border-slate-200 dark:border-[#1D2336] rounded-2xl shadow-sm dark:shadow-2xl flex-1 min-h-[540px] sm:min-h-[640px] lg:min-h-[720px] flex flex-col overflow-hidden'
        } transition-all duration-150`}
      >
        {/* CARD TOP HEADER: INSTRUMENT DROPDOWN, UTILITY CONTROLS, RENKO PILL, INDICATORS, FULLSCREEN */}
        <div className="bg-white dark:bg-[#0D101B] border-b border-slate-200/80 dark:border-[#1B2134] px-4 pt-3 pb-2.5 space-y-2 shrink-0 relative">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Left: Instrument Selector Dropdown (Strictly Scoped to activeBroker) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setInstrumentMenuOpen(prev => !prev)}
                className="flex items-center gap-2.5 text-left rounded-xl py-1 pr-2 hover:bg-slate-50 dark:hover:bg-[#141827] transition cursor-pointer"
              >
                <span
                  className={`w-9 h-9 rounded-full border flex items-center justify-center text-sm font-extrabold shrink-0 ${chartMonogram.bgClass}`}
                >
                  {chartMonogram.glyph}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm sm:text-[15px] font-extrabold tracking-tight text-slate-950 dark:text-white truncate">
                      {chartNames.primary}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                  <div className="text-[11px] font-medium text-slate-500 dark:text-[#8B93B2] truncate max-w-[180px] sm:max-w-[260px]">
                    {chartNames.secondary}
                  </div>
                </div>
              </button>

              {instrumentMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setInstrumentMenuOpen(false)}
                  />
                  <div className="absolute left-0 top-full mt-1.5 w-72 rounded-xl bg-white dark:bg-[#121626] border border-slate-200 dark:border-[#242B42] shadow-2xl p-1.5 z-50 space-y-0.5 max-h-80 overflow-y-auto">
                    <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      {getBrokerDisplayLabel(activeBroker)} Instruments
                    </div>
                    {orderedEpics.map(ep => {
                      const s = symbols[ep];
                      if (!s) return null;
                      const namesItem = displayChartShortName(s);
                      const mono = getInstrumentMonogram(s);
                      const isCur = s.epic === activeSymbol.epic;
                      return (
                        <div
                          key={ep}
                          className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg transition ${
                            isCur
                              ? 'bg-indigo-50 text-indigo-900 dark:bg-[#1E2440] dark:text-white'
                              : 'hover:bg-slate-50 dark:hover:bg-[#181D30] text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectEpic(ep);
                              setInstrumentMenuOpen(false);
                            }}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                          >
                            <span
                              className={`w-7 h-7 rounded-full border flex items-center justify-center text-[11px] font-extrabold shrink-0 ${mono.bgClass}`}
                            >
                              {mono.glyph}
                            </span>
                            <div className="min-w-0">
                              <div className="text-xs font-bold truncate">{namesItem.primary}</div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                {namesItem.secondary}
                              </div>
                            </div>
                          </button>
                          <span className="text-[11px] font-bold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                            {s.cmp > 0 ? `${activeBrokerCurrencySym}${fmtPrice(s.cmp, s.tick)}` : 'Syncing'}
                          </span>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        setInstrumentMenuOpen(false);
                        setShowAddInstrumentModal(true);
                      }}
                      className="w-full mt-1 px-2.5 py-2 rounded-lg border border-dashed border-slate-200 dark:border-[#2A324D] text-indigo-600 dark:text-[#818CF8] text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-slate-50 dark:hover:bg-[#181D30] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add {getBrokerShortLabel(activeBroker)} Instrument</span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* Right Utility Controls + RENKO Pill + Indicators Sliders + Fullscreen */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#131726] border border-slate-200/80 dark:border-[#232A40] text-[11px] font-bold">
                <button
                  type="button"
                  onClick={() => setChartTimeframe('5m')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    chartTimeframe === '5m'
                      ? 'bg-white dark:bg-[#232946] text-slate-950 dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  5m
                </button>
                <button
                  type="button"
                  onClick={() => setChartTimeframe('15m')}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    chartTimeframe === '15m'
                      ? 'bg-white dark:bg-[#232946] text-slate-950 dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  15m
                </button>
              </div>

              <button
                type="button"
                onClick={() => setUseHighLow(prev => !prev)}
                className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131726] dark:hover:bg-[#1B2136] border border-slate-200/80 dark:border-[#232A40] text-[11px] font-bold text-slate-700 dark:text-slate-300 transition cursor-pointer whitespace-nowrap hidden sm:inline-flex items-center"
              >
                H/L: {useHighLow ? 'YES' : 'Close'}
              </button>

              <button
                type="button"
                onClick={() => setShowLevels(prev => !prev)}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                  showLevels
                    ? 'bg-amber-500 hover:bg-amber-600 border-amber-500 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 dark:bg-[#131726] dark:hover:bg-[#1B2136] border-slate-200/80 dark:border-[#232A40] text-slate-700 dark:text-slate-300'
                }`}
              >
                {showLevels ? 'Levels ON' : 'Levels'}
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !crosshairEnabled;
                  setCrosshairEnabled(next);
                  if (!next) {
                    setCrosshairPos(null);
                    if (activeTool === 'crosshair') setActiveTool('pointer');
                  } else {
                    setActiveTool('crosshair');
                  }
                }}
                className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold transition cursor-pointer whitespace-nowrap hidden md:inline-flex items-center ${
                  crosshairEnabled
                    ? 'bg-indigo-50 dark:bg-[#232744] text-indigo-700 dark:text-[#A5B4FC] border-indigo-300 dark:border-[#4F46E5]/55'
                    : 'bg-slate-100 dark:bg-[#131726] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-[#232A40]'
                }`}
              >
                Crosshair
              </button>

              <div className="hidden sm:inline-flex rounded-lg border border-slate-200/80 dark:border-[#232A40] bg-slate-100 dark:bg-[#131726] p-0.5">
                <button
                  type="button"
                  onClick={handleZoomOut}
                  disabled={clampedVisible >= totalBricksCount}
                  className="h-7 w-7 rounded-md flex items-center justify-center font-bold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#232946] transition cursor-pointer disabled:opacity-40"
                  title="Zoom Out"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={handleZoomIn}
                  disabled={clampedVisible <= 10}
                  className="h-7 w-7 rounded-md flex items-center justify-center font-bold text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-[#232946] transition cursor-pointer disabled:opacity-40"
                  title="Zoom In"
                >
                  +
                </button>
              </div>

              <button
                type="button"
                onClick={openChartRenkoModal}
                title="Renko Brick Preview & ATR Settings"
                className="h-8 px-3 rounded-lg border border-indigo-300 dark:border-[#39416B] bg-indigo-50 hover:bg-indigo-100 dark:bg-[#191E36] dark:hover:bg-[#232A4A] text-indigo-700 dark:text-[#A5B4FC] text-[11px] font-extrabold tracking-wider uppercase cursor-pointer"
              >
                RENKO
              </button>

              <button
                type="button"
                onClick={() => setShowIndicatorsMenu(prev => !prev)}
                title={`Indicators (${activeIndicatorsCount} Active)`}
                aria-label="Chart Indicators"
                className="h-8 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131726] dark:hover:bg-[#1B2136] border border-slate-200/80 dark:border-[#232A40] text-slate-700 dark:text-slate-300 flex items-center gap-1.5 transition cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600 dark:text-[#818CF8]" />
                <span className="text-[11px] font-bold hidden sm:inline">({activeIndicatorsCount})</span>
              </button>

              <button
                type="button"
                onClick={() => setChartFullscreen(prev => !prev)}
                title={chartFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                aria-label={chartFullscreen ? 'Exit Full Screen' : 'Full Screen'}
                className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-[#131726] dark:hover:bg-[#1B2136] border border-slate-200/80 dark:border-[#232A40] text-slate-700 dark:text-slate-300 flex items-center justify-center transition cursor-pointer"
              >
                {chartFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          {/* Hero Price + % Change + Brick Size Row */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-2xl sm:text-[28px] font-extrabold tracking-tight tabular-nums text-slate-950 dark:text-white leading-none">
                {activeSymbol.cmp > 0
                  ? `${activeBrokerCurrencySym}${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}`
                  : `${activeBrokerCurrencySym}0.00`}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-xs font-bold tabular-nums ${
                  heroChangePct >= 0
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-[#132924] dark:text-[#34D399] dark:border-[#1E463B]'
                    : 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-[#311722] dark:text-[#FB7185] dark:border-[#532234]'
                }`}
              >
                {heroChangePct >= 0 ? '+' : ''}
                {heroChangePct.toFixed(2)}%
              </span>
              <span className="text-xs font-medium text-slate-500 dark:text-[#8B93B2] tabular-nums">
                Brick size {fmtPrice(activeSymbol.brickSize, activeSymbol.tick)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold tracking-wide ${
                  isAuto
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-400 dark:border-emerald-500/40'
                    : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-[#171C2E] dark:text-slate-300 dark:border-[#262E48]'
                }`}
              >
                {isAuto ? 'AUTO · 3B TP · TRAIL' : 'MANUAL'}
              </span>
            </div>
          </div>

          {/* Quiet Indicator Legend Sub-Row */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-[#818CF8] font-medium tabular-nums">
                <span className="w-3 h-[2px] bg-indigo-500 dark:bg-[#818CF8] inline-block rounded-full" />
                <span>
                  Supertrend ({activeSymbol.config.stAtrLen ?? 1}, {activeSymbol.config.stFactor ?? 2.1})
                </span>
              </span>
              {activeSymbol.config.useHilegaMilega && (
                <span className="text-slate-500 dark:text-[#8B93B2] tabular-nums hidden sm:inline">
                  HM({activeSymbol.config.hmRsiLen ?? 9}, {activeSymbol.config.hmWmaLen ?? 21}, {activeSymbol.config.hmEmaLen ?? 3})
                </span>
              )}
            </div>
            <span className="text-[11px] font-medium text-slate-400 dark:text-[#6E7796] tabular-nums">
              {hoveredBrick
                ? `#${hoveredBrick.index} · O ${fmtPrice(hoveredBrick.open, activeSymbol.tick)} · C ${fmtPrice(hoveredBrick.close, activeSymbol.tick)}`
                : `Bricks ${visibleBricks.length}/${totalBricksCount}`}
            </span>
          </div>

          <IndicatorsPanel
            open={showIndicatorsMenu}
            onClose={() => setShowIndicatorsMenu(false)}
            state={indicatorsState}
            onChange={setIndicatorsState}
          />
        </div>

        {/* CLEAN AUTO MODE CONFIRMATION BANNER (Replaces confusing yellow AUTO Status alarm bar) */}
        {!emergencyStop && isAuto && autoActivatedBannerEpic === activeSymbol.epic && (
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-300 dark:border-emerald-500/40 px-3 py-1 font-sans text-[11px] text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-1.5 truncate">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                <strong className="text-emerald-800 dark:text-emerald-300">AUTO Mode Confirmed ({activeSymbol.epic}):</strong>{' '}
                Auto mode is activated for {activeSymbol.epic}.
              </span>
            </span>
            <button
              type="button"
              onClick={() => setAutoActivatedBannerEpic(null)}
              className="px-2 py-0.5 rounded bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/30 text-emerald-800 dark:text-emerald-200 font-bold text-[10px] shrink-0 cursor-pointer"
            >
              OK ✓
            </button>
          </div>
        )}

        {emergencyStop && (
          <div className="bg-rose-50 dark:bg-rose-950/70 border-b border-rose-300 dark:border-rose-500/60 px-3 py-1.5 font-sans text-[11px] text-rose-900 dark:text-rose-100 flex items-center justify-between gap-2 shrink-0">
            <span className="flex items-center gap-2 truncate">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                <strong className="text-rose-700 dark:text-rose-300">EMERGENCY STOP ACTIVE:</strong> All manual and autonomous orders are halted.
              </span>
            </span>
            {onResumeEmergency && (
              <button
                type="button"
                onClick={onResumeEmergency}
                className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[10px] shrink-0 cursor-pointer"
              >
                Resume Trading
              </button>
            )}
          </div>
        )}

        {showLevels && (
          <div className="bg-indigo-50/70 dark:bg-[#050608] border-b border-indigo-200 dark:border-indigo-500/30 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 font-sans text-[11px] shrink-0">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
              <span className="text-[10px] uppercase tracking-wider text-indigo-700 dark:text-indigo-300 font-bold">
                Levels ({levelScope === 'active' ? 'Active' : 'All'}):
              </span>
              {(activeSymbol.buy1Stop > 0 || levelScope === 'all') && (
                <>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">BUY 1:</span>{' '}
                    <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                      ${fmtPrice(displayBuy1, activeSymbol.tick)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">BUY 2:</span>{' '}
                    <strong className="text-blue-700 dark:text-cyan-400 tabular-nums">
                      ${fmtPrice(displayBuy2, activeSymbol.tick)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">BUY TP (5B):</span>{' '}
                    <strong className="text-lime-700 dark:text-lime-400 tabular-nums">
                      ${fmtPrice(displayLongTp, activeSymbol.tick)}
                    </strong>
                  </span>
                </>
              )}
              {(activeSymbol.sell1Stop > 0 || levelScope === 'all') && (
                <>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">SELL 1:</span>{' '}
                    <strong className="text-rose-700 dark:text-rose-400 tabular-nums">
                      ${fmtPrice(displaySell1, activeSymbol.tick)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">SELL 2:</span>{' '}
                    <strong className="text-orange-700 dark:text-orange-400 tabular-nums">
                      ${fmtPrice(displaySell2, activeSymbol.tick)}
                    </strong>
                  </span>
                  <span>
                    <span className="text-gray-500 dark:text-slate-400">SELL TP (5B):</span>{' '}
                    <strong className="text-fuchsia-700 dark:text-fuchsia-400 tabular-nums">
                      ${fmtPrice(displayShortTp, activeSymbol.tick)}
                    </strong>
                  </span>
                </>
              )}
              <span>
                <span className="text-gray-500 dark:text-slate-400">1-Rev SL:</span>{' '}
                <strong className="text-rose-700 dark:text-rose-300 tabular-nums">
                  ${fmtPrice(activeRevStopLoss, activeSymbol.tick)}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowLevels(false)}
              className="text-[10px] text-gray-500 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white"
            >
              Hide ✕
            </button>
          </div>
        )}

        {symPositions.some(p => p.protectionStatus === 'ALERT_UNPROTECTED' || p.protectionAlert) && (
          <div className="border-b-2 border-rose-500 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 font-sans text-xs text-rose-900 dark:text-rose-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <div>
                <div className="font-extrabold text-rose-700 dark:text-rose-300">
                  HIGH-PRIORITY PROTECTION ALERT — UNPROTECTED LIVE POSITION
                </div>
                <div className="text-[11px]">
                  {symPositions.find(p => p.protectionAlert)?.protectionAlert ||
                    `A pending order filled but contingent Stop-Loss / Take-Profit could not be verified on ${activeBrokerLabel}.`}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleToggleChartSlButton}
              className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs"
            >
              Attach SL/TP on Chart Now
            </button>
          </div>
        )}

        {manualTicketOpen && (
          <div className="border-b border-blue-200 dark:border-blue-500/40 bg-gray-50 dark:bg-[#080d1a] px-3 py-2.5 font-sans text-xs space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 dark:border-[#1f242d] pb-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-500/20 border border-amber-300 dark:border-amber-400/50 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold">
                  LIVE ACCOUNT · {primaryAccount?.name || 'Sanjay Jaiswal (Live)'}
                </span>
                <span className="font-extrabold text-gray-900 dark:text-white">
                  Chart Order Ticket — {activeSymbol.name} ({activeSymbol.epic})
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setManualTicketOpen(false);
                  setPickingChartLimitPrice(false);
                }}
                className="text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white px-2 py-1 rounded bg-gray-200 dark:bg-slate-800 flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> Close
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
              <div>
                <label className="block text-[10px] text-gray-500 dark:text-slate-400 mb-0.5">1. Direction</label>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => openManualOrderTicket('BUY', manualOrderType)}
                    className={`py-1.5 rounded-lg font-extrabold border ${
                      manualOrderDir === 'BUY'
                        ? 'bg-emerald-600 dark:bg-emerald-500 text-white dark:text-slate-950 border-emerald-500 dark:border-emerald-300'
                        : 'bg-white dark:bg-[#0b0d11] text-gray-600 dark:text-slate-400 border-gray-200 dark:border-[#1f242d]'
                    }`}
                  >
                    BUY
                  </button>
                  <button
                    type="button"
                    onClick={() => openManualOrderTicket('SELL', manualOrderType)}
                    className={`py-1.5 rounded-lg font-extrabold border ${
                      manualOrderDir === 'SELL'
                        ? 'bg-rose-600 dark:bg-rose-500 text-white border-rose-500 dark:border-rose-300'
                        : 'bg-white dark:bg-[#0b0d11] text-gray-600 dark:text-slate-400 border-gray-200 dark:border-[#1f242d]'
                    }`}
                  >
                    SELL
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-gray-500 dark:text-slate-400 mb-0.5">2. Order Type</label>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() => openManualOrderTicket(manualOrderDir, 'LIMIT')}
                    className={`py-1.5 rounded-lg font-extrabold border ${
                      manualOrderType === 'LIMIT'
                        ? 'bg-blue-50 dark:bg-blue-500/25 text-blue-700 dark:text-blue-200 border-blue-400'
                        : 'bg-white dark:bg-[#0b0d11] text-gray-600 dark:text-slate-400 border-gray-200 dark:border-[#1f242d]'
                    }`}
                  >
                    LIMIT
                  </button>
                  <button
                    type="button"
                    onClick={() => openManualOrderTicket(manualOrderDir, 'MARKET')}
                    className={`py-1.5 rounded-lg font-extrabold border ${
                      manualOrderType === 'MARKET'
                        ? 'bg-indigo-50 dark:bg-indigo-500/30 text-indigo-700 dark:text-indigo-200 border-indigo-400'
                        : 'bg-white dark:bg-[#0b0d11] text-gray-600 dark:text-slate-400 border-gray-200 dark:border-[#1f242d]'
                    }`}
                  >
                    MARKET
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[10px] text-gray-500 dark:text-slate-400 mb-0.5">
                  3. Qty (Min {activeSymbol.minDealSize})
                </label>
                <input
                  type="number"
                  step={activeSymbol.dealSizeIncrement || 0.01}
                  min={activeSymbol.minDealSize || 0.0001}
                  max={activeSymbol.maxDealSize || 10000}
                  value={manualQuantity}
                  onChange={e => setManualQuantity(e.target.value)}
                  className="w-full bg-white dark:bg-[#050608] border border-gray-300 dark:border-slate-700 rounded-lg px-2 py-1.5 text-gray-900 dark:text-white font-extrabold focus:border-blue-500 dark:focus:border-blue-400 focus:outline-none tabular-nums"
                />
              </div>

              {manualOrderType === 'LIMIT' ? (
                <div>
                  <div className="flex items-center justify-between text-[10px] text-blue-700 dark:text-blue-300 mb-0.5">
                    <span>4. Limit Entry</span>
                    <button
                      type="button"
                      onClick={() => setPickingChartLimitPrice(!pickingChartLimitPrice)}
                      className={`text-[9px] px-1 rounded ${
                        pickingChartLimitPrice
                          ? 'bg-amber-400 text-slate-950 font-extrabold'
                          : 'bg-blue-100 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300'
                      }`}
                    >
                      {pickingChartLimitPrice ? 'Tap Chart...' : 'Tap ⊹'}
                    </button>
                  </div>
                  <input
                    type="number"
                    step={activeSymbol.tick}
                    value={manualLimitPrice}
                    onChange={e => setManualLimitPrice(e.target.value)}
                    className="w-full bg-white dark:bg-[#050608] border border-blue-400 dark:border-blue-500/70 rounded-lg px-2 py-1.5 text-blue-700 dark:text-blue-300 font-extrabold focus:border-blue-500 focus:outline-none tabular-nums"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-[10px] text-indigo-700 dark:text-indigo-300 mb-0.5">
                    4. Market Quote ({manualOrderDir === 'BUY' ? 'Ask' : 'Bid'})
                  </label>
                  <div className="w-full bg-white dark:bg-[#050608] border border-indigo-300 dark:border-indigo-500/50 rounded-lg px-2 py-1.5 text-indigo-700 dark:text-indigo-200 font-extrabold tabular-nums">
                    ${fmtPrice(
                      manualOrderDir === 'BUY' ? activeSymbol.ask || activeSymbol.cmp : activeSymbol.bid || activeSymbol.cmp,
                      activeSymbol.tick
                    )}
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between text-[10px] text-rose-700 dark:text-rose-300 mb-0.5">
                  <span>5. Stop Loss</span>
                  <button
                    type="button"
                    onClick={handleToggleChartSlButton}
                    className="text-[9px] px-1 rounded font-bold bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300"
                  >
                    {parseFloat(manualStopLoss) > 0 ? 'Remove' : '+ SL'}
                  </button>
                </div>
                <input
                  type="number"
                  step={activeSymbol.tick}
                  placeholder="None"
                  value={manualStopLoss}
                  onChange={e => setManualStopLoss(e.target.value)}
                  className="w-full bg-white dark:bg-[#050608] border border-rose-300 dark:border-rose-500/60 rounded-lg px-2 py-1.5 text-rose-700 dark:text-rose-300 font-bold focus:border-rose-500 focus:outline-none tabular-nums"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[10px] text-emerald-700 dark:text-emerald-300 mb-0.5">
                  <span>6. Take Profit</span>
                  <button
                    type="button"
                    onClick={handleToggleChartTpButton}
                    className="text-[9px] px-1 rounded font-bold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                  >
                    {parseFloat(manualTakeProfit) > 0 ? 'Remove' : '+ TP'}
                  </button>
                </div>
                <input
                  type="number"
                  step={activeSymbol.tick}
                  placeholder="None"
                  value={manualTakeProfit}
                  onChange={e => setManualTakeProfit(e.target.value)}
                  className="w-full bg-white dark:bg-[#050608] border border-emerald-300 dark:border-emerald-500/60 rounded-lg px-2 py-1.5 text-emerald-700 dark:text-emerald-300 font-bold focus:border-emerald-500 focus:outline-none tabular-nums"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-gray-200 dark:border-[#1f242d] text-[11px] tabular-nums">
              <div className="flex flex-wrap items-center gap-3 text-gray-700 dark:text-slate-300">
                <span>
                  Margin (Calc):{' '}
                  <strong className="text-amber-700 dark:text-amber-300">
                    {stagedRiskPreview.marginAvailable
                      ? `$${stagedRiskPreview.requiredMarginUsd.toFixed(2)} (${stagedRiskPreview.marginFactorPct}%)`
                      : 'UNAVAILABLE'}
                  </strong>{' '}
                  / ${stagedRiskPreview.availableMarginUsd.toFixed(2)}
                </span>
                <span>
                  SL Risk:{' '}
                  <strong className={stagedRiskPreview.slPx ? 'text-rose-600 dark:text-rose-400' : 'text-amber-700 dark:text-amber-300'}>
                    {stagedRiskPreview.slPx ? `-$${stagedRiskPreview.estLossUsd?.toFixed(2)}` : 'None'}
                  </strong>
                </span>
                <span>
                  TP Reward:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {stagedRiskPreview.tpPx ? `+$${stagedRiskPreview.estProfitUsd?.toFixed(2)}` : 'None'}
                  </strong>
                </span>
                {stagedRiskPreview.rrRatio && (
                  <span>
                    R:R <strong className="text-blue-700 dark:text-cyan-300">1:{stagedRiskPreview.rrRatio}</strong>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!stagedRiskPreview.isValid && stagedRiskPreview.validationError && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40">
                    {stagedRiskPreview.validationError}
                  </span>
                )}
                {manualOrderFeedback && (
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                      manualOrderFeedback.ok
                        ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/40'
                        : 'bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/40'
                    }`}
                  >
                    {manualOrderFeedback.message}
                  </span>
                )}
                <button
                  type="button"
                  disabled={submittingManualOrder || !stagedRiskPreview.isValid}
                  onClick={() => void submitChartLimitOrderDirect()}
                  className={`px-3.5 py-1.5 rounded-lg font-extrabold text-xs shadow transition disabled:opacity-40 ${
                    manualOrderDir === 'BUY'
                      ? 'bg-emerald-600 hover:bg-emerald-500 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950'
                      : 'bg-rose-600 hover:bg-rose-500 dark:bg-rose-500 dark:hover:bg-rose-400 text-white'
                  }`}
                >
                  {submittingManualOrder
                    ? `Placing ${manualOrderType === 'MARKET' ? 'Market' : 'Limit'} Order...`
                    : `Place ${manualOrderDir} ${manualOrderType} (${manualQuantity} Lots)`}
                </button>
              </div>
            </div>
          </div>
        )}

        {orderLifecycleState && orderLifecycleState.receipt && orderLifecycleState.receipt.length > 0 && (
          <div className="border-b border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-[#071512] px-3 py-2 font-sans text-xs space-y-1.5 shrink-0">
            <div className="flex items-center justify-between">
              <span className="font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                BROKER EXECUTION RECEIPT — {orderLifecycleState.epic} ({orderLifecycleState.direction}) ·{' '}
                {orderLifecycleState.stage}
              </span>
              <button
                type="button"
                onClick={() => setOrderLifecycleState(null)}
                className="text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white text-[11px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-gray-200 dark:border-transparent"
              >
                Dismiss ✕
              </button>
            </div>
            {orderLifecycleState.receipt.map((r, i) => (
              <div key={i} className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                <div
                  className={`px-2 py-1 rounded border ${
                    r.lot1.status === 'ACCEPTED' || r.lot1.status === 'WORKING'
                      ? 'bg-white dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                      : 'bg-white dark:bg-rose-950/30 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  Leg 1 ({r.direction} 1): {r.lot1.status} · {r.lot1.size} Lots @ ${r.lot1.entry} | TP: ${r.lot1.tp}
                  {r.lot1.sl > 0 ? ` | SL: $${r.lot1.sl}` : ''}
                </div>
                <div className="px-2 py-1 rounded border bg-white dark:bg-cyan-950/30 border-blue-200 dark:border-cyan-500/40 text-blue-800 dark:text-cyan-300">
                  Leg 2 ({r.direction} 2): Midpoint ${r.lot2.entry} |{' '}
                  {r.lot2.tp > 0
                    ? `TP: $${r.lot2.tp} (5B)${r.lot2.sl > 0 ? ` | SL: $${r.lot2.sl} (1B)` : ''}`
                    : 'TP: None (1-Rev Brick Exit)'}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ===================================================================
            MAXIMIZED CHART BODY: LEFT TOOLBAR + CANVAS + ZOOM DOCK + TUNER
           =================================================================== */}
        <div className="flex-1 flex flex-row min-h-0">
          <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-white dark:bg-[#0D101B]">
            {(toolBannerText || hoveredBrick || pickingChartLimitPrice || (crosshairEnabled && crosshairPos)) && (
              <div className="bg-slate-50/95 dark:bg-[#111524] border-b border-slate-200 dark:border-[#1B2134] px-3 py-1 flex flex-wrap items-center justify-between gap-2 font-sans text-xs shrink-0">
                {toolBannerText ? (
                  <div className="flex items-center gap-2 text-indigo-700 dark:text-[#A5B4FC] font-bold">
                    <span>{toolBannerText}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTool('pointer');
                        setPendingAnchor(null);
                        setHoverAnchor(null);
                        setTextDraft(null);
                      }}
                      className="px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 dark:bg-[#222842] dark:hover:bg-[#2D3556] text-slate-900 dark:text-slate-100 text-[11px]"
                    >
                      Done
                    </button>
                  </div>
                ) : hoveredBrick ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                    <span className="text-indigo-700 dark:text-[#A5B4FC] font-bold">
                      #{hoveredBrick.index} ({hoveredBrick.time})
                    </span>
                    <span className={`font-extrabold ${hoveredBrick.direction === 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {hoveredBrick.direction === 1
                        ? `▲ GREEN (#${brickRunMeta[hoveredBrick.index]?.runCount || 1})`
                        : `▼ RED (#${brickRunMeta[hoveredBrick.index]?.runCount || 1})`}
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      O: <strong className="text-slate-900 dark:text-white">${fmtPrice(hoveredBrick.open, activeSymbol.tick)}</strong>
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      C: <strong className="text-slate-900 dark:text-white">${fmtPrice(hoveredBrick.close, activeSymbol.tick)}</strong>
                    </span>
                  </div>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300 tabular-nums ml-auto">
                  {pickingChartLimitPrice && (
                    <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold text-[11px]">
                      Click chart price level to set Limit Price
                    </span>
                  )}
                  {(crosshairEnabled || activeTool === 'crosshair') && crosshairPos && (
                    <span className="text-indigo-700 dark:text-[#A5B4FC] font-bold">
                      Cursor: ${fmtPrice(crosshairPos.price, activeSymbol.tick)} (
                      {crosshairPos.price >= activeSymbol.cmp ? '+' : ''}
                      {((crosshairPos.price - activeSymbol.cmp) / bs).toFixed(1)}B)
                    </span>
                  )}
                </div>
              </div>
            )}

            {/* Middle Row: TradingView-Style Left Toolbar + Interactive Plot Canvas */}
            <div className="flex-1 flex min-h-[320px] sm:min-h-[410px] lg:min-h-[470px] relative">
              <LeftChartToolbar
                activeTool={activeTool}
                onSelectTool={tool => {
                  setActiveTool(tool);
                  setPendingAnchor(null);
                  setHoverAnchor(null);
                  setTextDraft(null);
                  setTapTradeBar(null);
                  setContextMenu(null);
                  if (tool === 'crosshair') {
                    setCrosshairEnabled(true);
                  }
                }}
                crosshairEnabled={crosshairEnabled}
                onToggleCrosshair={() => {
                  const next = !crosshairEnabled;
                  setCrosshairEnabled(next);
                  if (!next) {
                    setCrosshairPos(null);
                    if (activeTool === 'crosshair') setActiveTool('pointer');
                  }
                }}
                drawingsCount={activeDrawings.length}
                selectedDrawingId={selectedDrawingId}
                onDeleteSelectedOrClear={handleDeleteSelectedOrClear}
                onClearAllDrawings={handleClearAllDrawings}
                showLevels={showLevels}
                onToggleLevels={() => setShowLevels(prev => !prev)}
                levelScope={levelScope}
                onToggleLevelScope={() => setLevelScope(prev => (prev === 'active' ? 'all' : 'active'))}
                show23hHigh={show23hHigh}
                onToggle23hHigh={() => setShow23hHigh(prev => !prev)}
                show23hLow={show23hLow}
                onToggle23hLow={() => setShow23hLow(prev => !prev)}
                showSignalLabels={showSignalLabels}
                onToggleSignalLabels={() => setShowSignalLabels(prev => !prev)}
                chartDimension={chartDimension}
                onToggleDimension={() => {
                  const next = chartDimension === '3d' ? '2d' : '3d';
                  setChartDimension(next);
                  if (typeof window !== 'undefined') {
                    localStorage.setItem('renko_chart_dimension', next);
                  }
                }}
                showHud={showHud}
                onToggleHud={() => setShowHud(prev => !prev)}
                showTunerDrawer={showRightPanelDesktop || showMobileRightDrawer}
                onToggleTunerDrawer={() => {
                  if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                    setShowMobileRightDrawer(prev => !prev);
                  } else {
                    setShowRightPanelDesktop(prev => !prev);
                  }
                }}
                manualTicketOpen={manualTicketOpen}
                onToggleOrderTicket={() => {
                  if (manualTicketOpen) {
                    setManualTicketOpen(false);
                    setPickingChartLimitPrice(false);
                  } else {
                    openManualOrderTicket(isBullTrend ? 'BUY' : 'SELL', 'LIMIT');
                  }
                }}
                showScriptsDrawer={showScriptsDrawer}
                onToggleScriptsDrawer={() => {
                  if (chartFullscreen) setChartFullscreen(false);
                  setShowScriptsDrawer(prev => !prev);
                }}
                onRefresh={onRefresh}
              />

              {/* Interactive Renko Chart Canvas + Crisp Dedicated Bottom Time Ruler */}
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
              <div
                ref={chartCanvasRef}
                onContextMenu={handleChartContextMenu}
                onMouseDown={e => handlePointerDown(e.clientX, e.clientY, e.button)}
                onMouseMove={e => handlePointerMove(e.clientX, e.clientY)}
                onMouseUp={handlePointerUp}
                onMouseLeave={() => {
                  handlePointerUp();
                  setCrosshairPos(null);
                  setHoveredBrickIdx(null);
                }}
                onTouchStart={e => {
                  if (e.touches.length === 2) {
                    if (longPressTimerRef.current) {
                      clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = null;
                    }
                    pointerDownInfoRef.current = null;
                    lastTapRef.current = null;
                    setIsDraggingChart(false);
                    const dist = Math.hypot(
                      e.touches[0].clientX - e.touches[1].clientX,
                      e.touches[0].clientY - e.touches[1].clientY
                    );
                    pinchStartRef.current = { dist: Math.max(10, dist), visible: clampedVisible };
                    return;
                  }
                  if (e.touches.length === 1) {
                    handlePointerDown(e.touches[0].clientX, e.touches[0].clientY, 0);
                  }
                }}
                onTouchMove={e => {
                  if (e.touches.length === 2 && pinchStartRef.current) {
                    lastTapRef.current = null;
                    const dist = Math.hypot(
                      e.touches[0].clientX - e.touches[1].clientX,
                      e.touches[0].clientY - e.touches[1].clientY
                    );
                    const ratio = pinchStartRef.current.dist / Math.max(10, dist);
                    applyZoomCount(pinchStartRef.current.visible * ratio);
                    return;
                  }
                  if (e.touches.length === 1 && !pinchStartRef.current) {
                    handlePointerMove(e.touches[0].clientX, e.touches[0].clientY);
                  }
                }}
                onTouchEnd={e => {
                  if (pinchStartRef.current && e.touches.length < 2) {
                    pinchStartRef.current = null;
                    return;
                  }
                  handlePointerUp();
                }}
                onWheel={e => {
                  if (draggingLevelRef.current) return;
                  if (Math.abs(e.deltaY) > 8) {
                    if (e.deltaY < 0) handleZoomIn();
                    else handleZoomOut();
                  }
                }}
                style={{ touchAction: 'none' }}
                className={`relative flex-1 min-h-0 h-full select-none overflow-hidden ${
                  draggingLevel
                    ? 'cursor-ns-resize'
                    : activeTool !== 'pointer' || crosshairEnabled
                    ? 'cursor-crosshair'
                    : isDraggingChart
                    ? 'cursor-grabbing'
                    : 'cursor-grab'
                }`}
              >
                {/* Inline Chart Drag / Broker Feedback Toast */}
                {(chartToast || modifyingDealKey) && (
                  <div className="absolute top-2.5 left-1/2 -translate-x-1/2 z-45 pointer-events-none">
                    <div
                      className={`px-3 py-1 rounded-lg font-sans text-[11px] font-bold shadow-2xl border backdrop-blur-md whitespace-nowrap ${
                        modifyingDealKey
                          ? 'bg-cyan-950/95 text-cyan-200 border-cyan-400/60'
                          : chartToast?.ok
                          ? 'bg-emerald-950/95 text-emerald-200 border-emerald-400/60'
                          : 'bg-rose-950/95 text-rose-200 border-rose-400/70'
                      }`}
                    >
                      {modifyingDealKey
                        ? `MODIFICATION PENDING: Syncing level with ${activeBrokerLabel}...`
                        : chartToast?.message}
                    </div>
                  </div>
                )}

                {/* Inline Text Annotation Input Popover (Zero window.prompt) */}
                {textDraft && (
                  <div
                    style={{ left: `${textDraft.xPct}%`, top: `${textDraft.yPct}%` }}
                    onMouseDown={e => e.stopPropagation()}
                    onTouchStart={e => e.stopPropagation()}
                    onPointerDown={e => e.stopPropagation()}
                    className="absolute z-50 -translate-x-1/2 -translate-y-1/2 bg-white/95 dark:bg-[#0b0d11]/98 border border-amber-400 dark:border-amber-400/70 rounded-xl p-2 shadow-2xl font-sans text-xs flex items-center gap-1.5 backdrop-blur-md"
                  >
                    <input
                      type="text"
                      autoFocus
                      placeholder="Add chart note..."
                      value={textDraft.value}
                      onChange={e =>
                        setTextDraft(prev => (prev ? { ...prev, value: e.target.value } : null))
                      }
                      onKeyDown={e => {
                        if (e.key === 'Enter' && textDraft.value.trim()) {
                          appendDrawing({
                            id: `txt-${Date.now()}`,
                            type: 'text',
                            brickIndex: textDraft.brickIndex,
                            price: textDraft.price,
                            text: textDraft.value.trim(),
                          });
                          setTextDraft(null);
                          setActiveTool('pointer');
                        } else if (e.key === 'Escape') {
                          setTextDraft(null);
                        }
                      }}
                      className="w-40 bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-slate-700 rounded px-2 py-1 text-gray-900 dark:text-white text-xs focus:border-amber-500 dark:focus:border-amber-400 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (textDraft.value.trim()) {
                          appendDrawing({
                            id: `txt-${Date.now()}`,
                            type: 'text',
                            brickIndex: textDraft.brickIndex,
                            price: textDraft.price,
                            text: textDraft.value.trim(),
                          });
                          setTextDraft(null);
                          setActiveTool('pointer');
                        }
                      }}
                      className="px-2 py-1 rounded bg-amber-500 text-slate-950 font-extrabold text-[11px]"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextDraft(null)}
                      className="px-1.5 py-1 rounded bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 text-[11px]"
                    >
                      ✕
                    </button>
                  </div>
                )}

                {/* DOUBLE-TAP FLOATING ORDER-ENTRY WINDOW (Displays Selected Instrument, Order Direction, and Selected Price; Requires Confirmation Modal) */}
                {tapTradeBar && !contextMenu && (
                  <div
                    style={{
                      left: `${tapTradeBar.xPct}%`,
                      ...(tapTradeBar.yPct > 52
                        ? { bottom: `${Math.max(3, 100 - tapTradeBar.yPct)}%` }
                        : { top: `${Math.max(3, tapTradeBar.yPct)}%` }),
                    }}
                    onMouseDown={e => e.stopPropagation()}
                    onTouchStart={e => e.stopPropagation()}
                    onPointerDown={e => e.stopPropagation()}
                    className="absolute z-45 rounded-xl bg-white/95 dark:bg-[#0b0d11]/98 border border-blue-400 dark:border-blue-500/70 shadow-2xl p-3 font-sans text-xs space-y-2 backdrop-blur-md w-72 sm:w-80"
                  >
                    <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-1.5 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-gray-900 dark:text-white">{activeSymbol.epic}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                              manualOrderDir === 'BUY'
                                ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/40'
                                : 'bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40'
                            }`}
                          >
                            {manualOrderDir} LIMIT
                          </span>
                        </div>
                        <div className="text-[11px] text-blue-700 dark:text-blue-300 font-bold tabular-nums mt-0.5">
                          Selected Price: ${fmtPrice(tapTradeBar.price, activeSymbol.tick)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTapTradeBar(null)}
                        className="text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white px-2 py-0.5 rounded bg-gray-100 dark:bg-slate-800"
                      >
                        ✕
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-2 bg-gray-50 dark:bg-[#12161f] px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-[#1f242d]">
                      <span className="text-[11px] text-gray-600 dark:text-slate-300">Qty (Lots):</span>
                      <input
                        type="number"
                        step={activeSymbol.dealSizeIncrement || 0.01}
                        min={activeSymbol.minDealSize || 0.0001}
                        value={manualQuantity}
                        onChange={e => setManualQuantity(e.target.value)}
                        className="w-24 bg-white dark:bg-[#050608] border border-gray-300 dark:border-slate-700 rounded px-2 py-1 text-gray-900 dark:text-white font-extrabold text-xs text-right focus:border-blue-500 dark:focus:border-blue-400 focus:outline-none tabular-nums"
                      />
                    </div>
                    <div className="flex items-center justify-between px-2.5 py-1 rounded bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] text-[11px] text-gray-600 dark:text-slate-300 tabular-nums">
                      <span>
                        Est. Margin:{' '}
                        <strong className="text-gray-900 dark:text-white">${stagedRiskPreview.requiredMarginUsd.toFixed(2)}</strong>
                      </span>
                      <span>
                        Avail:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-300">${stagedRiskPreview.availableMarginUsd.toFixed(2)}</strong>
                      </span>
                    </div>
                    {emergencyStop && (
                      <div className="px-2.5 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/75 border border-rose-300 dark:border-rose-500/70 text-[11px] text-rose-800 dark:text-rose-100 space-y-1.5">
                        <div className="font-bold">Emergency stop is active. Trading halted.</div>
                        {onResumeEmergency && (
                          <button
                            type="button"
                            onClick={onResumeEmergency}
                            className="w-full py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] transition cursor-pointer"
                          >
                            Resume Trading
                          </button>
                        )}
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={submittingManualOrder || emergencyStop}
                        onClick={() => void submitChartLimitOrderDirect('BUY', tapTradeBar.price, 'LIMIT')}
                        className="px-2 py-2 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/20 dark:hover:bg-emerald-500/35 border border-emerald-400 dark:border-emerald-400/70 text-emerald-800 dark:text-emerald-200 font-extrabold text-[11px] text-center tabular-nums disabled:opacity-40"
                      >
                        BUY LIMIT @ ${fmtPrice(tapTradeBar.price, activeSymbol.tick)}
                      </button>
                      <button
                        type="button"
                        disabled={submittingManualOrder || emergencyStop}
                        onClick={() => void submitChartLimitOrderDirect('SELL', tapTradeBar.price, 'LIMIT')}
                        className="px-2 py-2 rounded-lg bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/20 dark:hover:bg-rose-500/35 border border-rose-400 dark:border-rose-400/70 text-rose-800 dark:text-rose-200 font-extrabold text-[11px] text-center tabular-nums disabled:opacity-40"
                      >
                        SELL LIMIT @ ${fmtPrice(tapTradeBar.price, activeSymbol.tick)}
                      </button>
                    </div>
                  </div>
                )}

                {/* RIGHT-CLICK CHART LIMIT ORDER MENU (Stages Order & Opens Confirmation Modal) */}
                {contextMenu && (
                  <div
                    style={{
                      left: `${contextMenu.xPct}%`,
                      ...(contextMenu.clickYPct > 48
                        ? { bottom: `${Math.max(2.5, 100 - contextMenu.clickYPct)}%` }
                        : { top: `${Math.max(2.5, contextMenu.clickYPct)}%` }),
                    }}
                    onMouseDown={e => e.stopPropagation()}
                    onTouchStart={e => e.stopPropagation()}
                    onPointerDown={e => e.stopPropagation()}
                    onContextMenu={e => e.stopPropagation()}
                    className="absolute z-50 w-72 sm:w-80 rounded-xl bg-white/95 dark:bg-[#0b0d11]/98 border border-blue-400 dark:border-blue-500/70 shadow-2xl p-3 font-sans text-xs space-y-2 backdrop-blur-md"
                  >
                    <div className="flex items-center justify-between px-1 pb-1.5 border-b border-gray-200 dark:border-[#1f242d] text-xs text-blue-700 dark:text-blue-300 font-extrabold">
                      <span>CHART LIMIT ORDER ({activeSymbol.epic})</span>
                      <button
                        type="button"
                        onClick={() => setContextMenu(null)}
                        className="text-gray-500 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white px-1.5 py-0.5 rounded hover:bg-gray-100 dark:hover:bg-slate-800"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-12 gap-2 bg-gray-50 dark:bg-[#12161f] p-2 rounded-lg border border-gray-200 dark:border-[#1f242d]">
                      <div className="col-span-7">
                        <label className="block text-[11px] text-gray-600 dark:text-slate-300 mb-1">Limit Price ($)</label>
                        <input
                          type="number"
                          step={activeSymbol.tick}
                          value={manualLimitPrice}
                          onChange={e => {
                            const val = e.target.value;
                            setManualLimitPrice(val);
                            const num = parseFloat(val);
                            if (num > 0) {
                              setContextMenu(prev =>
                                prev ? { ...prev, price: num, clickYPct: priceToYPercent(num) } : null
                              );
                            }
                          }}
                          className="w-full bg-white dark:bg-[#050608] border border-blue-400 dark:border-blue-400/60 rounded px-2 py-1 text-blue-700 dark:text-blue-300 font-extrabold text-xs focus:border-blue-500 focus:outline-none tabular-nums"
                        />
                      </div>
                      <div className="col-span-5">
                        <label className="block text-[11px] text-gray-600 dark:text-slate-300 mb-1">Quantity (Lots)</label>
                        <input
                          type="number"
                          step={activeSymbol.dealSizeIncrement || 0.01}
                          min={activeSymbol.minDealSize || 0.0001}
                          value={manualQuantity}
                          onChange={e => setManualQuantity(e.target.value)}
                          className="w-full bg-white dark:bg-[#050608] border border-gray-300 dark:border-slate-700 rounded px-2 py-1 text-gray-900 dark:text-white font-extrabold text-xs focus:border-blue-500 focus:outline-none tabular-nums"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between px-2.5 py-1.5 rounded bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] text-[11px] text-gray-600 dark:text-slate-300 tabular-nums">
                      <span>
                        Calc. Margin:{' '}
                        <strong className="text-gray-900 dark:text-white">
                          {stagedRiskPreview.marginAvailable
                            ? `$${stagedRiskPreview.requiredMarginUsd.toFixed(2)} (${stagedRiskPreview.marginFactorPct}%)`
                            : 'UNAVAILABLE'}
                        </strong>
                      </span>
                      <span>
                        Avail:{' '}
                        <strong className="text-emerald-700 dark:text-emerald-300">${stagedRiskPreview.availableMarginUsd.toFixed(2)}</strong>
                      </span>
                    </div>

                    {emergencyStop && (
                      <div className="px-2.5 py-2 rounded-lg bg-rose-50 dark:bg-rose-950/75 border border-rose-300 dark:border-rose-500/70 text-[11px] text-rose-800 dark:text-rose-100 space-y-1.5">
                        <div className="font-bold">Emergency stop is active. Trading halted.</div>
                        {onResumeEmergency && (
                          <button
                            type="button"
                            onClick={onResumeEmergency}
                            className="w-full py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] transition cursor-pointer"
                          >
                            Resume Trading
                          </button>
                        )}
                      </div>
                    )}

                    {manualOrderFeedback && !manualOrderFeedback.ok && (
                      <div className="px-2.5 py-1.5 rounded text-[11px] font-bold bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-200 border border-rose-200 dark:border-rose-500/40">
                        {manualOrderFeedback.message}
                      </div>
                    )}

                    <div className="space-y-1.5 pt-0.5">
                      {isQualified && !hasActivePos && !isFrozen && (
                        <button
                          type="button"
                          disabled={deployingEpic !== null || emergencyStop}
                          onClick={() => {
                            setContextMenu(null);
                            void handleDeploy(activeSymbol, isBullTrend ? 'BUY' : 'SELL');
                          }}
                          className={`w-full text-left px-3 py-2 rounded-lg font-extrabold flex items-center justify-between transition tabular-nums disabled:opacity-40 ${
                            isBullTrend
                              ? 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/25 dark:hover:bg-emerald-500/40 border border-emerald-400 dark:border-emerald-400/70 text-emerald-800 dark:text-emerald-200'
                              : 'bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/25 dark:hover:bg-rose-500/40 border border-rose-400 dark:border-rose-400/70 text-rose-800 dark:text-rose-200'
                          }`}
                        >
                          <span>
                            {isBullTrend
                              ? `DEPLOY SIGNAL LONG (${totalMarginPct}%)`
                              : `DEPLOY SIGNAL SHORT (${totalMarginPct}%)`}
                          </span>
                          <span className="text-[10px]">
                            {activeSymbol.diagnostics?.proposedQtyLeg1 || activeSymbol.config.lot1Size || 0} +{' '}
                            {activeSymbol.diagnostics?.proposedQtyLeg2 || activeSymbol.config.lot2Size || 0} Lots
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={submittingManualOrder || emergencyStop}
                        onClick={() =>
                          void submitChartLimitOrderDirect('BUY', parseFloat(manualLimitPrice) || contextMenu.price, 'LIMIT')
                        }
                        className="w-full text-left px-3 py-2 rounded-lg bg-blue-50 hover:bg-blue-100 dark:bg-blue-500/20 dark:hover:bg-blue-500/35 border border-blue-300 dark:border-blue-400/60 text-blue-800 dark:text-blue-200 font-extrabold flex items-center justify-between transition tabular-nums disabled:opacity-40"
                      >
                        <span>BUY LIMIT</span>
                        <span className="text-xs text-blue-700 dark:text-blue-300">
                          @ ${fmtPrice(parseFloat(manualLimitPrice) || contextMenu.price, activeSymbol.tick)}
                        </span>
                      </button>

                      <button
                        type="button"
                        disabled={submittingManualOrder || emergencyStop}
                        onClick={() =>
                          void submitChartLimitOrderDirect('SELL', parseFloat(manualLimitPrice) || contextMenu.price, 'LIMIT')
                        }
                        className="w-full text-left px-3 py-2 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-500/20 dark:hover:bg-indigo-500/35 border border-indigo-300 dark:border-indigo-400/60 text-indigo-800 dark:text-indigo-200 font-extrabold flex items-center justify-between transition tabular-nums disabled:opacity-40"
                      >
                        <span>SELL LIMIT</span>
                        <span className="text-xs text-indigo-700 dark:text-indigo-300">
                          @ ${fmtPrice(parseFloat(manualLimitPrice) || contextMenu.price, activeSymbol.tick)}
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Optional Floating Strategy HUD Overlay */}
                {showHud && (
                  <div
                    onMouseDown={e => e.stopPropagation()}
                    onTouchStart={e => e.stopPropagation()}
                    onPointerDown={e => e.stopPropagation()}
                    className="absolute top-3 left-3 z-35 bg-white/95 dark:bg-[#0b0d11]/95 border border-gray-200 dark:border-[#2a3140] rounded-xl p-3 font-sans text-xs backdrop-blur-md shadow-2xl max-w-xs space-y-1.5 pointer-events-auto"
                  >
                    <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-1.5">
                      <div className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-extrabold">
                        <Shield className="w-3.5 h-3.5" />
                        <span>Strategy HUD ({activeSymbol.epic})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowHud(false)}
                        className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 hover:text-gray-900 dark:hover:text-white"
                      >
                        ✕
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] tabular-nums">
                      <div>
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">Volatility:</span>{' '}
                        <strong className="text-amber-700 dark:text-amber-300">${fmtPrice(activeSymbol.atr23h, activeSymbol.tick)}</strong>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">Unit Size:</span>{' '}
                        <strong className="text-blue-700 dark:text-cyan-400 font-bold">
                          ${fmtPrice(activeSymbol.brickSize, activeSymbol.tick)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-fuchsia-700 dark:text-fuchsia-300 text-[10px]">PREV HIGH:</span>{' '}
                        <strong className="text-fuchsia-800 dark:text-fuchsia-200 font-bold">
                          ${fmtPrice(activeSymbol.prevDayHigh || activeSymbol.high23h || 0, activeSymbol.tick)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-sky-700 dark:text-sky-300 text-[10px]">PREV LOW:</span>{' '}
                        <strong className="text-sky-800 dark:text-sky-200 font-bold">
                          ${fmtPrice(activeSymbol.prevDayLow || activeSymbol.low23h || 0, activeSymbol.tick)}
                        </strong>
                      </div>
                      <div className="col-span-2 border-t border-gray-200 dark:border-[#1f242d] pt-1">
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">BUY 1 / BUY 2:</span>{' '}
                        <strong className="text-emerald-700 dark:text-emerald-400">${fmtPrice(displayBuy1, activeSymbol.tick)}</strong> /{' '}
                        <strong className="text-blue-700 dark:text-cyan-400">${fmtPrice(displayBuy2, activeSymbol.tick)}</strong>
                      </div>
                      <div className="col-span-2">
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">SELL 1 / SELL 2:</span>{' '}
                        <strong className="text-rose-700 dark:text-rose-400">${fmtPrice(displaySell1, activeSymbol.tick)}</strong> /{' '}
                        <strong className="text-orange-700 dark:text-orange-400">${fmtPrice(displaySell2, activeSymbol.tick)}</strong>
                      </div>
                      <div className="col-span-2 border-t border-gray-200 dark:border-[#1f242d] pt-1 flex items-center justify-between">
                        <span className="text-rose-600 dark:text-rose-400 font-bold text-[10px]">1-REV EXIT (SL):</span>
                        <strong className="text-rose-700 dark:text-rose-300 font-extrabold">
                          ${fmtPrice(activeRevStopLoss, activeSymbol.tick)}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}

                {/* Unobstructed canvas surface (No cluttering top-left overlay unless hovered/crosshair) */}
                {/* PLOT AREA + GRID + OVERLAP-FREE RENKO BRICKS */}
                <div
                  ref={plotAreaRef}
                  className="absolute inset-y-0 left-0 right-20 sm:right-24 pointer-events-none border-r border-slate-200 dark:border-[#1B2134] overflow-hidden"
                >
                  {/* Crisp 1px Horizontal Price Grid Lines */}
                  {yGridTicks.map((t, idx) => (
                    <div
                      key={idx}
                      style={{ top: `${t.yPct}%` }}
                      className="absolute left-0 right-0 border-b border-slate-200/80 dark:border-[#181E30]"
                    />
                  ))}

                  {/* Vertical Brick Grid Columns (Pixel-distance aligned with bottom X-axis ruler) */}
                  {(() => {
                    const minGapPx = plotWidthPx < 480 ? 88 : 96;
                    let lastPx = -Infinity;
                    return visibleBricks.map(b => {
                      const cx = brickIndexToPlotXPct(b.index);
                      if (cx < 3 || cx > 97) return null;
                      const xPx = (cx / 100) * plotWidthPx;
                      if (xPx - lastPx < minGapPx) return null;
                      lastPx = xPx;
                      return (
                        <div
                          key={`vgrid-${b.index}`}
                          style={{ left: `${cx}%` }}
                          className="absolute top-0 bottom-0 border-l border-slate-200/70 dark:border-[#181E30]"
                        />
                      );
                    });
                  })()}

                  {/* Crisp Precision Step Connector Line */}
                  {visibleBricks.length > 1 && (
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      shapeRendering="geometricPrecision"
                      className="absolute inset-0 w-full h-full pointer-events-none z-5 overflow-visible"
                    >
                      <polyline
                        fill="none"
                        stroke="rgba(148, 163, 184, 0.22)"
                        strokeWidth="1.25"
                        vectorEffect="non-scaling-stroke"
                        strokeDasharray="2 2"
                        points={visibleBricks
                          .map(b => `${brickIndexToPlotXPct(b.index).toFixed(2)},${priceToYPercent(b.close).toFixed(2)}`)
                          .join(' ')}
                      />
                    </svg>
                  )}

                  {visibleBricks.length === 0 && (
                    <div className="absolute inset-0 flex items-center justify-center z-20 pointer-events-none px-4">
                      <div className="bg-white/90 dark:bg-[#131726]/90 border border-slate-200 dark:border-[#242B42] rounded-xl px-4 py-3 text-center max-w-sm">
                        <div className="text-xs font-bold text-slate-900 dark:text-[#F1F5FF]">
                          {activeSymbol.cmp > 0
                            ? `${activeSymbol.name} · $${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}`
                            : `Syncing ${activeSymbol.name}...`}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-[#7E88A8] mt-1">
                          {activeSymbol.cmp > 0
                            ? `Waiting for confirmed Renko bricks (Brick $${fmtPrice(bs, activeSymbol.tick)})`
                            : 'Fetching live broker candles and market feed'}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Overlap-Free Renko Bricks (Supports 10 to 500+ Bricks Simultaneously) */}
                  {visibleBricks.map((brick, i) => {
                    const slotCenterPct = 1 + (i + 0.5) * plotSlotWidthPct;
                    const slotLeftPct = slotCenterPct - computedBrickWidthPct / 2;
                    const topVal = Math.max(brick.open, brick.close);
                    const botVal = Math.min(brick.open, brick.close);
                    const topPct = priceToYPercent(topVal);
                    const botPct = priceToYPercent(botVal);
                    const heightPct = Math.max(1.2, botPct - topPct);
                    const isGreen = brick.direction === 1;
                    const isHovered = hoveredBrickIdx === brick.index;
                    const isLatestBrick = i === visibleBricks.length - 1 && activePan === 0;

                    const meta = brickRunMeta[brick.index] || {
                      runCount: 1,
                      isReversal: false,
                      signalType: null,
                    };

                    const showBrickSignal =
                      showSignalLabels && meta.signalType && (!isWaveActive || isLatestBrick);

                    const isNewlyConfirmed =
                      newlyConfirmedIdx !== null &&
                      newlyConfirmedIdx !== undefined &&
                      brick.index === newlyConfirmedIdx;

                    const hmPoint = indicatorsState.hilegaMilega.enabled
                      ? hilegaMilegaMap.get(brick.index)
                      : undefined;
                    const hmCrossover = hmPoint?.crossover ?? null;
                    const isHmCrossover = hmCrossover !== null;

                    const is3D = chartDimension === '3d';
                    const brickThemeClass = is3D
                      ? isHmCrossover
                        ? 'renko-brick-3d renko-brick-3d-crossover'
                        : isGreen
                        ? 'renko-brick-3d renko-brick-3d-bull'
                        : 'renko-brick-3d renko-brick-3d-bear'
                      : isHmCrossover
                      ? 'renko-brick-2d renko-brick-2d-crossover'
                      : isGreen
                      ? 'renko-brick-2d renko-brick-2d-bull'
                      : 'renko-brick-2d renko-brick-2d-bear';

                    return (
                      <div
                        key={brick.index}
                        onMouseEnter={() => setHoveredBrickIdx(brick.index)}
                        title={
                          isHmCrossover
                            ? `HM ${hmCrossover === 'BULL' ? 'Bullish' : 'Bearish'} Crossover · #${brick.index} (${brick.time})`
                            : undefined
                        }
                        style={{
                          left: `${slotLeftPct}%`,
                          top: `${topPct}%`,
                          height: `${heightPct}%`,
                          width: `${computedBrickWidthPct}%`,
                          zIndex: isHovered ? 45 : 12 + (i % 10),
                        }}
                        className={`${brickThemeClass} ${isDenseBricks ? 'renko-brick-dense' : ''} group ${
                          meta.isReversal && !isDenseBricks ? 'renko-brick-reversal' : ''
                        } ${isNewlyConfirmed ? 'animate-brick-confirmed' : ''} ${
                          isLatestBrick ? 'ring-1 ring-amber-400/90' : ''
                        } ${isHovered ? 'ring-2 ring-white brightness-125' : ''}`}
                      >
                        {showBrickSignal && (
                          <div
                            className={`absolute left-1/2 -translate-x-1/2 ${
                              meta.signalType === 'BUY' ? '-top-6' : '-bottom-6'
                            } z-30 pointer-events-none flex flex-col items-center`}
                          >
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-sans font-extrabold whitespace-nowrap shadow border ${
                                meta.signalType === 'BUY'
                                  ? 'bg-emerald-500 text-slate-950 border-emerald-200'
                                  : 'bg-rose-500 text-white border-rose-200'
                              }`}
                            >
                              {meta.signalType === 'BUY' ? '▲ BUY 1' : '▼ SELL 1'}
                            </span>
                          </div>
                        )}

                        {showSignalLabels && meta.isReversal && !showBrickSignal && !isDenseBricks && (
                          <span
                            className={`absolute left-1/2 -translate-x-1/2 ${
                              isGreen ? '-bottom-4 text-emerald-700 dark:text-emerald-300' : '-top-4 text-rose-700 dark:text-rose-300'
                            } text-[10px] font-sans font-extrabold pointer-events-none`}
                          >
                            {isGreen ? '▲REV' : '▼REV'}
                          </span>
                        )}
                      </div>
                    );
                  })}

                  {/* Forming Renko Brick */}
                  {activePan === 0 && activeSymbol.formingBrick && visibleBricks.length > 0 && (
                    (() => {
                      const fb = activeSymbol.formingBrick;
                      const slotCenterPct = 1 + (visibleBricks.length + 0.5) * plotSlotWidthPct;
                      const slotLeftPct = slotCenterPct - computedBrickWidthPct / 2;
                      const topVal = Math.max(fb.open, fb.close);
                      const botVal = Math.min(fb.open, fb.close);
                      const topPct = priceToYPercent(topVal);
                      const botPct = priceToYPercent(botVal);
                      const heightPct = Math.max(1.5, botPct - topPct);
                      const isFormingGreen = fb.direction === 1;

                      return (
                        <div
                          style={{
                            left: `${Math.min(97.5, slotLeftPct)}%`,
                            top: `${topPct}%`,
                            height: `${heightPct}%`,
                            width: `${computedBrickWidthPct}%`,
                            zIndex: 35,
                          }}
                          className={`absolute rounded-sm border border-dashed transition-all ${
                            isFormingGreen
                              ? 'bg-emerald-500/20 dark:bg-emerald-500/25 border-emerald-600 dark:border-emerald-300/90'
                              : 'bg-rose-500/20 dark:bg-rose-500/25 border-rose-600 dark:border-rose-300/90'
                          }`}
                        >
                          {!isDenseBricks && (
                            <span className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 rounded bg-amber-100 dark:bg-amber-500/25 border border-amber-400 dark:border-amber-400/60 text-amber-800 dark:text-amber-200 font-sans text-[10px] font-bold whitespace-nowrap tabular-nums">
                              {fb.progressPct}%
                            </span>
                          )}
                        </div>
                      );
                    })()
                  )}
                </div>

                {/* Supertrend Visual Chart Overlay (when toggled ON in Indicators menu) */}
                {indicatorsState.supertrend.enabled && (
                  <SupertrendOverlay
                    visibleBricks={visibleBricks}
                    supertrendMap={supertrendMap}
                    brickIndexToPlotXPct={brickIndexToPlotXPct}
                    priceToYPercent={priceToYPercent}
                    atrLength={indicatorsState.supertrend.atrLength}
                    factor={indicatorsState.supertrend.factor}
                    fmtPrice={fmtPrice}
                    tick={activeSymbol.tick}
                    hoveredBrickIdx={hoveredBrickIdx}
                  />
                )}

                {/* User Drawings & Measurement Layer */}
                <ChartDrawingsOverlay
                  drawings={activeDrawings}
                  pendingAnchor={pendingAnchor}
                  pendingTool={
                    activeTool === 'trendline' || activeTool === 'measure' ? activeTool : null
                  }
                  hoverAnchor={hoverAnchor}
                  selectedDrawingId={selectedDrawingId}
                  onSelectDrawing={setSelectedDrawingId}
                  onDeleteDrawing={deleteDrawingById}
                  brickIndexToPlotXPct={brickIndexToPlotXPct}
                  priceToYPercent={priceToYPercent}
                  fmtPrice={fmtPrice}
                  tick={activeSymbol.tick}
                  brickSize={bs}
                />

                {/* Right-Side TradingView-Style Price Scale Axis Gutter (Narrow w-20 sm:w-24, Vertically Stretchable & Zoomable) */}
                <div
                  onPointerDown={handlePriceScalePointerDown}
                  onPointerMove={handlePriceScalePointerMove}
                  onPointerUp={handlePriceScalePointerUp}
                  onPointerCancel={handlePriceScalePointerUp}
                  onDoubleClick={e => {
                    e.stopPropagation();
                    updateActiveViewport(cur => ({ ...cur, priceScaleFactor: 1.0, pricePanOffset: 0 }));
                  }}
                  style={{ touchAction: 'none' }}
                  title="Drag up to stretch price scale (zoom in) · Drag down to compress · Double-tap to reset"
                  className="absolute inset-y-0 right-0 w-20 sm:w-24 bg-white/95 dark:bg-[#0D101B]/95 z-10 border-l border-slate-200 dark:border-[#1B2134] cursor-ns-resize select-none overflow-hidden touch-none"
                >
                  {yGridTicks.map((t, idx) => {
                    const clampedCmpYPct = Math.max(2.5, Math.min(97.5, priceToYPercent(activeSymbol.cmp)));
                    const collidesWithCMP = activeSymbol.cmp > 0 && Math.abs(clampedCmpYPct - t.yPct) < 4.0;
                    const collidesWithCrosshair =
                      (crosshairEnabled || activeTool === 'crosshair') &&
                      crosshairPos !== null &&
                      Math.abs(crosshairPos.yPct - t.yPct) < 3.5;
                    if (collidesWithCMP || collidesWithCrosshair) return null;
                    return (
                      <span
                        key={idx}
                        style={{ top: `${t.yPct}%` }}
                        className="absolute left-2 -translate-y-1/2 text-[10px] sm:text-[10.5px] font-sans font-medium text-slate-500 dark:text-[#6B7494] tabular-nums whitespace-nowrap pointer-events-none"
                      >
                        {fmtPrice(t.val, activeSymbol.tick)}
                      </span>
                    );
                  })}
                </div>

                {/* Interactive Crosshair Lines & Right-Axis Callout */}
                {(crosshairEnabled || activeTool === 'crosshair') && crosshairPos && (
                  <div className="absolute inset-0 pointer-events-none z-25 overflow-hidden">
                    <div
                      style={{ top: `${crosshairPos.yPct}%` }}
                      className="absolute left-0 right-20 sm:right-24 border-t border-dotted border-blue-600/80 dark:border-cyan-400/80"
                    />
                    <div
                      style={{ top: `${crosshairPos.yPct}%` }}
                      className="absolute right-1 -translate-y-1/2 z-30 flex justify-end"
                    >
                      <span className="font-sans text-[10px] sm:text-[10.5px] px-1.5 py-0.5 rounded bg-blue-700 dark:bg-cyan-950/95 text-white dark:text-cyan-200 border border-blue-600 dark:border-cyan-400/75 font-extrabold shadow-lg tabular-nums whitespace-nowrap">
                        ${fmtPrice(crosshairPos.price, activeSymbol.tick)}
                      </span>
                    </div>
                    <div className="absolute inset-y-0 left-0 right-20 sm:right-24 overflow-hidden">
                      <div
                        style={{ left: `${crosshairPos.xPct}%` }}
                        className="absolute top-0 bottom-0 border-l border-dotted border-blue-600/80 dark:border-cyan-400/80"
                      />
                    </div>
                  </div>
                )}

                {/* Horizontal Level Ray Lines + Draggable SL/TP Pills + Right-Axis Price Tags */}
                {sortedLevels.map(lvl => {
                  const isDraggable = Boolean(lvl.dragKind);
                  const isActiveDraggingThis = draggingLevel?.levelId === lvl.id;
                  const isEntryRow =
                    lvl.dragKind === 'EXISTING_LMT' ||
                    lvl.dragKind === 'STAGED_LMT' ||
                    (!lvl.dragKind && Boolean(lvl.actionPosition));

                  const isOffscreenHigh = lvl.trueYPct < 2.5;
                  const isOffscreenLow = lvl.trueYPct > 97.5;
                  const pinnedYPct = Math.max(4, Math.min(95, lvl.trueYPct));

                  return (
                    <React.Fragment key={lvl.id}>
                      {isDraggable || lvl.shortRole ? (
                        <div
                          style={{
                            top: `${pinnedYPct}%`,
                            touchAction: isDraggable ? 'none' : undefined,
                          }}
                          onMouseDown={isDraggable ? e => startLevelDrag(lvl, e) : undefined}
                          onTouchStart={isDraggable ? e => startLevelDrag(lvl, e) : undefined}
                          onPointerDown={isDraggable ? e => startLevelDrag(lvl, e) : undefined}
                          className={`group/dragline absolute left-2 right-20 sm:right-24 h-11 -translate-y-1/2 flex items-center select-none ${
                            isDraggable ? 'cursor-ns-resize' : ''
                          } ${isActiveDraggingThis ? 'z-40' : 'z-25'}`}
                          title={isDraggable ? `Drag ${lvl.shortRole || 'level'} vertically` : undefined}
                        >
                          <div className={`w-full ${lvl.lineClass}`} />

                          <div
                            className={`absolute left-1/3 -translate-x-1/2 inline-flex items-center rounded border text-[11px] font-sans font-extrabold whitespace-nowrap shadow-lg tabular-nums overflow-hidden ${
                              isActiveDraggingThis
                                ? 'bg-gray-900 dark:bg-[#0b1324] text-white border-gray-900 dark:border-white ring-1 ring-gray-900 dark:ring-white'
                                : lvl.pillClass || 'bg-white/95 dark:bg-[#070b14]/95 text-gray-900 dark:text-slate-100 border-gray-300 dark:border-slate-600'
                            }`}
                          >
                            {lvl.lotSizeBadge && (
                              <span
                                className={`px-2 py-0.5 font-extrabold border-r ${
                                  lvl.shortRole === 'SL'
                                    ? 'bg-rose-50 dark:bg-rose-950/90 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-500/60'
                                    : lvl.shortRole === 'TP'
                                    ? 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-200 border-emerald-200 dark:border-emerald-500/60'
                                    : 'bg-blue-600 text-white border-blue-400/60'
                                }`}
                              >
                                {lvl.lotSizeBadge}
                              </span>
                            )}

                            <span
                              className={`px-2 py-0.5 font-extrabold ${
                                lvl.shortRole === 'SL'
                                  ? 'bg-rose-600 text-white'
                                  : lvl.shortRole === 'TP'
                                  ? 'bg-emerald-600 text-white'
                                  : isActiveDraggingThis
                                  ? 'text-blue-200'
                                  : 'text-blue-700 dark:text-blue-200'
                              }`}
                            >
                              {isOffscreenHigh ? '↑ ' : isOffscreenLow ? '↓ ' : ''}
                              {lvl.pillTitle || lvl.shortRole || lvl.label.split(' ')[0]}
                              {isOffscreenHigh || isOffscreenLow ? ` @ $${fmtPrice(lvl.price, activeSymbol.tick)}` : ''}
                            </span>

                            {lvl.pillMetricsText && (
                              <span className="px-2 py-0.5 border-l border-gray-200 dark:border-slate-700/80">
                                {lvl.pillMetricsText}
                              </span>
                            )}

                            {lvl.statusBadgeText && (
                              <span
                                className={`px-2 py-0.5 text-[10px] tracking-wide font-extrabold ${
                                  lvl.statusBadgeClass ||
                                  'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-200 border-l border-gray-200 dark:border-slate-700/80'
                                }`}
                              >
                                {lvl.statusBadgeText}
                              </span>
                            )}

                            {isEntryRow && lvl.onSpawnSl && (
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onMouseDown={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragSlFromEntry) lvl.onStartDragSlFromEntry(e);
                                }}
                                onTouchStart={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragSlFromEntry) lvl.onStartDragSlFromEntry(e);
                                }}
                                onPointerDown={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragSlFromEntry) lvl.onStartDragSlFromEntry(e);
                                }}
                                onClick={e => {
                                  e.stopPropagation();
                                  lvl.onSpawnSl!();
                                }}
                                className="px-2 py-0.5 bg-rose-600 hover:bg-rose-500 text-white font-extrabold border-l border-gray-200 dark:border-slate-700/80 cursor-ns-resize"
                                title="Drag or click SL"
                              >
                                SL
                              </button>
                            )}

                            {isEntryRow && lvl.onSpawnTp && (
                              <button
                                type="button"
                                style={{ touchAction: 'none' }}
                                onMouseDown={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragTpFromEntry) lvl.onStartDragTpFromEntry(e);
                                }}
                                onTouchStart={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragTpFromEntry) lvl.onStartDragTpFromEntry(e);
                                }}
                                onPointerDown={e => {
                                  e.stopPropagation();
                                  if (lvl.onStartDragTpFromEntry) lvl.onStartDragTpFromEntry(e);
                                }}
                                onClick={e => {
                                  e.stopPropagation();
                                  lvl.onSpawnTp!();
                                }}
                                className="px-2 py-0.5 bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold border-l border-gray-200 dark:border-slate-700/80 cursor-ns-resize"
                                title="Drag or click TP"
                              >
                                TP
                              </button>
                            )}

                            {lvl.onRemoveLevel && (
                              <button
                                type="button"
                                onMouseDown={e => e.stopPropagation()}
                                onTouchStart={e => e.stopPropagation()}
                                onPointerDown={e => e.stopPropagation()}
                                onClick={e => {
                                  e.stopPropagation();
                                  lvl.onRemoveLevel!();
                                }}
                                className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-900/90 hover:bg-rose-600 text-gray-700 dark:text-slate-200 hover:text-white font-extrabold border-l border-gray-200 dark:border-slate-700/80"
                                title={`Remove ${lvl.shortRole || 'level'}`}
                              >
                                ✕
                              </button>
                            )}

                            {isEntryRow && lvl.actionPosition && !lvl.onRemoveLevel && (
                              <button
                                type="button"
                                onMouseDown={e => e.stopPropagation()}
                                onTouchStart={e => e.stopPropagation()}
                                onPointerDown={e => e.stopPropagation()}
                                onClick={e => {
                                  e.stopPropagation();
                                  void onClosePosition(lvl.actionPosition!.id);
                                }}
                                className="px-1.5 py-0.5 bg-gray-100 dark:bg-slate-900/90 hover:bg-rose-600 text-gray-700 dark:text-slate-200 hover:text-white font-extrabold border-l border-gray-200 dark:border-slate-700/80"
                                title={
                                  lvl.actionPosition.orderStatus === 'WORKING'
                                    ? 'Cancel Working Order'
                                    : 'Close Open Position'
                                }
                              >
                                ✕
                              </button>
                            )}
                          </div>
                        </div>
                      ) : (
                        lvl.trueYPct >= 1 && lvl.trueYPct <= 99 && (
                          <div
                            style={{ top: `${lvl.trueYPct}%` }}
                            className={`absolute left-2 right-20 sm:right-24 ${lvl.lineClass} ${
                              lvl.isCmp ? 'z-20' : 'z-15'
                            } pointer-events-none flex items-center`}
                          >
                            {!lvl.isCmp && (
                              <span
                                className={`ml-2 -translate-y-1/2 px-2 py-0.5 rounded text-[10px] sm:text-[10.5px] font-sans font-extrabold whitespace-nowrap tabular-nums shadow ${
                                  lvl.id === 'high23h'
                                    ? 'bg-fuchsia-50/95 dark:bg-fuchsia-950/95 text-fuchsia-700 dark:text-fuchsia-100 border border-fuchsia-300 dark:border-fuchsia-400/75'
                                    : lvl.id === 'low23h'
                                    ? 'bg-sky-50/95 dark:bg-sky-950/95 text-sky-700 dark:text-sky-100 border border-sky-300 dark:border-sky-400/75'
                                    : lvl.badgeClass || 'bg-white/95 dark:bg-slate-900/90 text-gray-900 dark:text-white border border-gray-300 dark:border-slate-600'
                                }`}
                              >
                                {lvl.label}
                              </span>
                            )}
                          </div>
                        )
                      )}

                      {/* Right-Hand Price Scale Badge — ONLY CMP is rendered on the right price scale */}
                      {lvl.isCmp && (
                        <div
                          style={{
                            top: `${lvl.badgeYPct}%`,
                          }}
                          className="absolute right-1 -translate-y-1/2 flex items-center justify-end z-20 pointer-events-none"
                        >
                          <span
                            className={`font-sans text-[10px] sm:text-[10.5px] px-1.5 py-0.5 rounded text-right tabular-nums whitespace-nowrap inline-flex items-center gap-0.5 ${
                              lvl.badgeClass
                            }`}
                          >
                            <span>{lvl.label}</span>
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>

              {/* Hilega-Milega Synchronized Bottom Oscillator Pane (1:1 brick-aligned) */}
              {indicatorsState.hilegaMilega.enabled && (
                <HilegaMilegaPane
                  visibleBricks={visibleBricks}
                  dataMap={hilegaMilegaMap}
                  config={indicatorsState.hilegaMilega}
                  brickIndexToPlotXPct={brickIndexToPlotXPct}
                  hoveredBrickIdx={hoveredBrickIdx}
                  crosshairXPct={crosshairPos ? crosshairPos.xPct : null}
                  onOpenSettings={() => setShowIndicatorsMenu(true)}
                  onClose={() =>
                    setIndicatorsState(prev => ({
                      ...prev,
                      hilegaMilega: { ...prev.hilegaMilega, enabled: false },
                    }))
                  }
                />
              )}

              {/* Dedicated Crisp Bottom X-Axis Brick & Timestamp Ruler (Pixel-guarded Zero Overlap) */}
              <div className="h-6 shrink-0 flex bg-white/98 dark:bg-[#0D101B] border-t border-slate-200 dark:border-[#1B2134] select-none pointer-events-none">
                <div className="flex-1 relative overflow-hidden">
                  {(() => {
                    const minGapPx = plotWidthPx < 480 ? 88 : 96;
                    let lastPx = -Infinity;
                    return visibleBricks.map(b => {
                      const cx = brickIndexToPlotXPct(b.index);
                      if (cx < 3 || cx > 97) return null;
                      const xPx = (cx / 100) * plotWidthPx;
                      if (xPx - lastPx < minGapPx) return null;
                      lastPx = xPx;
                      const alignClass =
                        cx < 12 ? 'translate-x-0' : cx > 88 ? '-translate-x-full' : '-translate-x-1/2';
                      return (
                        <span
                          key={`xaxis-${b.index}`}
                          style={{ left: `${cx}%` }}
                          className={`absolute top-1/2 -translate-y-1/2 ${alignClass} text-[10px] sm:text-[10.5px] font-sans font-medium text-slate-500 dark:text-[#6B7494] whitespace-nowrap tabular-nums`}
                        >
                          {b.time}
                        </span>
                      );
                    });
                  })()}
                </div>
                <div className="w-20 sm:w-24 shrink-0 border-l border-slate-200 dark:border-[#1B2134] px-1 flex items-center justify-center">
                  <span className="text-[9px] font-sans font-semibold text-slate-400 dark:text-[#6B7494] uppercase tracking-tight whitespace-nowrap">
                    <span className="sm:hidden">{activeBroker === 'DHAN' ? 'INR' : 'USD'}</span>
                    <span className="hidden sm:inline">Price ({activeBroker === 'DHAN' ? 'INR' : 'USD'})</span>
                  </span>
                </div>
              </div>
              </div>
            </div>

            {/* BOTTOM-CENTER MANUAL ZOOM CONTROLS & PAN / FOLLOW TOGGLE */}
            <ZoomControlsDock
              visibleCount={visibleBricks.length}
              totalCount={totalBricksCount}
              panOffsetFromRight={activePan}
              maxPan={maxPan}
              followLatest={followLatest}
              canZoomIn={clampedVisible > 10}
              canZoomOut={clampedVisible < totalBricksCount}
              onZoomIn={handleZoomIn}
              onZoomOut={handleZoomOut}
              onResetZoom={handleResetZoom}
              onFitData={handleFitData}
              onToggleFollowLatest={handleToggleFollowLatest}
              onPanOlder={handlePanLeft}
              onPanNewer={handlePanRight}
              onJumpToLatest={() => updateActiveViewport(cur => ({ ...cur, panOffsetFromRight: 0, followLatest: true }))}
            />

            {/* BOTTOM STATUS FOOTER STRIP (Matches image_5d0bb999.png) */}
            {(() => {
              const footBrick = hoveredBrick || visibleBricks[visibleBricks.length - 1] || null;
              const footHm = footBrick ? hilegaMilegaMap.get(footBrick.index) : undefined;
              const fRsi = footHm?.rsi ?? activeSymbol.diagnostics?.hilegaMilegaRsi ?? null;
              const fEma = footHm?.priceEma ?? activeSymbol.diagnostics?.hilegaMilegaEma ?? null;
              const fWma = footHm?.strengthWma ?? activeSymbol.diagnostics?.hilegaMilegaWma ?? null;
              const hmDirVal = activeSymbol.diagnostics?.hilegaMilegaDirection ?? null;
              const hmDirStr = hmDirVal === 1 ? 'BULLISH' : hmDirVal === -1 ? 'BEARISH' : 'NEUTRAL';
              const fTs = footBrick?.timestamp
                ? formatDubaiAuditDateTime(footBrick.timestamp)
                : footBrick?.time || '—';
              const lev = Math.round(activeSymbol.brokerSpecs?.effectiveLeverage || 100);
              return (
                <div className="hidden sm:flex items-center justify-between gap-3 px-4 py-1.5 bg-slate-50/70 dark:bg-[#0B0E18] border-t border-slate-200 dark:border-[#1B2134] text-[11px] font-sans text-slate-600 dark:text-[#8B93B2] tabular-nums shrink-0">
                  <div className="flex items-center gap-2.5 truncate">
                    {footBrick && (
                      <>
                        <span className="font-bold text-slate-900 dark:text-slate-200">
                          Brick #{footBrick.index} ({footBrick.direction === 1 ? 'UP' : 'DOWN'})
                        </span>
                        <span>
                          O: {fmtPrice(footBrick.open, activeSymbol.tick)} &nbsp; C: {fmtPrice(footBrick.close, activeSymbol.tick)}
                        </span>
                      </>
                    )}
                    <span className="text-slate-500 dark:text-[#7E87A8]">
                      HM RSI {fRsi != null ? fRsi.toFixed(1) : '—'} / EMA {fEma != null ? fEma.toFixed(1) : '—'} / WMA {fWma != null ? fWma.toFixed(1) : '—'} ({hmDirStr})
                    </span>
                    <span className="text-slate-400 dark:text-[#5F6785]">
                      {fTs}
                    </span>
                  </div>
                  <div className="shrink-0 font-semibold text-slate-500 dark:text-[#8B93B2]">
                    Margin {totalMarginPct}% ({lev}x)
                  </div>
                </div>
              );
            })()}
          </div>

          {/* WATCHLIST-STYLE INSTRUMENT PANEL (Desktop Permanent/Collapsible Dock + iPad/iPhone Slide-Over Sheet) */}
          {(() => {
            const names = displayChartShortName(activeSymbol);
            const spread = Math.max(
              activeSymbol.tick,
              (activeSymbol.ask || activeSymbol.cmp) - (activeSymbol.bid || activeSymbol.cmp)
            );
            const leverage = Math.round(activeSymbol.brokerSpecs?.effectiveLeverage || 100);
            const allocMode = activeSymbol.config?.allocationMode === 'margin' ? 'margin' : 'lot';
            const minLot = Math.max(
              0.0001,
              activeSymbol.brokerSpecs?.minDealSize ?? activeSymbol.minDealSize ?? 0.01
            );
            const stepLot = Math.max(
              0.0001,
              activeSymbol.brokerSpecs?.minSizeIncrement ?? activeSymbol.dealSizeIncrement ?? minLot
            );
            const maxLot =
              activeSymbol.brokerSpecs?.maxDealSize ?? activeSymbol.maxDealSize ?? 10000;
            const lotDecimals =
              stepLot < 0.001 ? 4 : stepLot < 0.01 ? 3 : stepLot < 0.1 ? 2 : stepLot < 1 ? 1 : 0;
            const snapLot = (raw: number) => {
              const clamped = Math.min(maxLot, Math.max(minLot, raw));
              const steps = Math.max(0, Math.round((clamped - minLot) / stepLot));
              return Number(Math.min(maxLot, minLot + steps * stepLot).toFixed(lotDecimals));
            };

            const lot1 = activeSymbol.config?.lot1Size > 0 ? activeSymbol.config.lot1Size : minLot;
            const lot2 = activeSymbol.config?.lot2Size > 0 ? activeSymbol.config.lot2Size : lot1;
            const stEnabled = Boolean(activeSymbol.config?.useSupertrend);
            const stDir = activeSymbol.diagnostics?.supertrendDirection ?? activeSymbol.trend;
            const stBull = stDir !== -1;
            const hmEnabled = Boolean(activeSymbol.config?.useHilegaMilega);
            const hmDir = activeSymbol.diagnostics?.hilegaMilegaDirection ?? null;
            const hmBadgeLabel = hmDir === 1 ? 'BULLISH' : hmDir === -1 ? 'BEARISH' : 'NEUTRAL';
            const hmBadgeTone =
              hmDir === 1
                ? 'text-emerald-600 dark:text-emerald-400'
                : hmDir === -1
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-500 dark:text-slate-400';
            const greenRun = activeSymbol.greenRun || 0;
            const redRun = activeSymbol.redRun || 0;
            const reqGreen = isAuto && hmEnabled ? 1 : (activeSymbol.config?.greenBuy || 2);
            const reqRed = isAuto && hmEnabled ? 1 : (activeSymbol.config?.redSell || 2);
            const qualifiedBuy = activeSymbol.trend === 1 && greenRun >= reqGreen;
            const qualifiedSell = activeSymbol.trend === -1 && redRun >= reqRed;
            const qualifiedDir: 'BUY' | 'SELL' | null = qualifiedBuy
              ? 'BUY'
              : qualifiedSell
              ? 'SELL'
              : null;

            const change24h = Number(activeSymbol.change24h || 0);
            const pctSign = change24h >= 0 ? '+' : '';
            const deltaApprox = Number(((activeSymbol.cmp * change24h) / 100).toFixed(2));
            const deltaSign = deltaApprox >= 0 ? '+' : '';

            const riskRefBricks = 2;

            const lotMult =
              activeSymbol.brokerSpecs?.lotSize && activeSymbol.brokerSpecs.lotSize > 0
                ? activeSymbol.brokerSpecs.lotSize
                : 1;
            const symAvail =
              activeSymbol.diagnostics?.availableMargin && activeSymbol.diagnostics.availableMargin > 0
                ? activeSymbol.diagnostics.availableMargin
                : primaryAccount?.availableMargin ?? 0;
            const riskPerLotUnitUsd =
              activeSymbol.brickSize > 0 ? activeSymbol.brickSize * riskRefBricks * lotMult : 0;
            const activeTotalLots =
              allocMode === 'lot'
                ? lot1 + lot2
                : (activeSymbol.diagnostics?.proposedQtyLeg1 || lot1) +
                  (activeSymbol.diagnostics?.proposedQtyLeg2 || lot2);
            const estRiskUsd = riskPerLotUnitUsd > 0 ? activeTotalLots * riskPerLotUnitUsd : 0;
            const estRiskPct = symAvail > 0 ? (estRiskUsd / symAvail) * 100 : 0;

            const applyRiskQuickSize = (targetPct: number) => {
              if (symAvail <= 0 || riskPerLotUnitUsd <= 0) return;
              const targetUsd = symAvail * (targetPct / 100);
              const perLegRaw = targetUsd / (2 * riskPerLotUnitUsd);
              const steps = Math.max(0, Math.floor((perLegRaw - minLot) / stepLot));
              const snapped = Number(Math.min(maxLot, minLot + steps * stepLot).toFixed(lotDecimals));
              setManualQuantity(String(snapped));
              onUpdateSymbolConfig(activeSymbol.epic, {
                allocationMode: 'lot',
                lot1Size: snapped,
                lot2Size: snapped,
              });
            };

            const renderCompactRightPanelContent = (isMobileSheet: boolean) => {
              const useCustomAtr = Boolean(activeSymbol.config?.useCustomAtr);
              const autoAtrLen = activeSymbol.config?.customAtrLen ?? activeSymbol.config?.atrLen ?? 5;
              const autoAtrDiv = activeSymbol.config?.customAtrDiv ?? activeSymbol.config?.atrDiv ?? 15;
              const useHlCfg = Boolean(activeSymbol.config?.useHighLow);
              const previewAtrLen = activeRenkoPreviewCfg.atrLen;
              const previewAtrDiv = activeRenkoPreviewCfg.atrDiv;
              const previewAtr23h = isRenkoPreviewActive
                ? renkoPreviewData!.atr23h
                : activeSymbol.atr23h;
              const previewBrickSize = isRenkoPreviewActive
                ? renkoPreviewData!.brickSize
                : activeSymbol.brickSize;

              const sigDir: 'BUY' | 'SELL' = qualifiedDir || activeDirection;
              const sigL1 = sigDir === 'BUY' ? displayBuy1 : displaySell1;
              const sigL2 = sigDir === 'BUY' ? displayBuy2 : displaySell2;
              const sigTp3B =
                sigDir === 'BUY'
                  ? sigL1 + 3 * bs
                  : sigL1 - 3 * bs;
              const stVal = activeSymbol.diagnostics?.supertrendValue ?? null;
              const stValTxt = stVal != null && stVal > 0 ? fmtPrice(stVal, activeSymbol.tick) : '—';

              return (
                <div className="space-y-3 font-sans">
                  {/* Mobile Sheet Header */}
                  {isMobileSheet && (
                    <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-[#1f2937]">
                      <span className="text-[13px] font-bold text-slate-900 dark:text-white tracking-tight">
                        {names.primary} · Strategy Panel
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowMobileRightDrawer(false)}
                        className="h-7 px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  )}

                  {/* CARD 1: INSTRUMENT CONTROL & AUTO SIGNAL PANEL (Matches image_5d0bb999.png) */}
                  <div
                    className={`rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3 transition-colors ${
                      flashDir === 'up'
                        ? 'animate-flash-up'
                        : flashDir === 'down'
                        ? 'animate-flash-down'
                        : ''
                    }`}
                  >
                    {/* Top Row: Symbol + Alias & S/B on Left, MANUAL / AUTO Switch on Right */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <span className="text-[15px] font-black tracking-tight text-slate-950 dark:text-white truncate">
                            {names.primary}
                          </span>
                          <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 truncate">
                            {names.secondary}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 text-[11px] font-bold tabular-nums">
                          <button
                            type="button"
                            disabled={submittingManualOrder || emergencyStop}
                            onClick={() =>
                              void submitChartLimitOrderDirect('SELL', undefined, 'MARKET', lot1)
                            }
                            title={`Instant SELL MARKET (${lot1} Lots)`}
                            className="text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            S {fmtPrice(activeSymbol.bid || activeSymbol.cmp, activeSymbol.tick)}
                          </button>
                          <span className="text-slate-300 dark:text-slate-700">|</span>
                          <button
                            type="button"
                            disabled={submittingManualOrder || emergencyStop}
                            onClick={() =>
                              void submitChartLimitOrderDirect('BUY', undefined, 'MARKET', lot1)
                            }
                            title={`Instant BUY MARKET (${lot1} Lots)`}
                            className="text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer disabled:opacity-50"
                          >
                            B {fmtPrice(activeSymbol.ask || activeSymbol.cmp, activeSymbol.tick)}
                          </button>
                        </div>
                      </div>

                      <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] shrink-0">
                        <button
                          type="button"
                          disabled={switchingMode}
                          onClick={() => {
                            if (isAuto) void handleSlideExecutionMode(false);
                          }}
                          className={`px-2.5 h-7 rounded-md text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                            !isAuto
                              ? 'bg-slate-950 dark:bg-[#1a2232] text-white shadow-2xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          MANUAL
                        </button>
                        <button
                          type="button"
                          disabled={switchingMode}
                          onClick={() => {
                            if (!isAuto) void handleSlideExecutionMode(true);
                          }}
                          className={`px-2.5 h-7 rounded-md text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-60 ${
                            isAuto
                              ? 'bg-emerald-600 text-white shadow-2xs'
                              : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          AUTO
                        </button>
                      </div>
                    </div>

                    {/* 3 Strategy Filter Rows */}
                    <div className="space-y-2 pt-2.5 border-t border-slate-100 dark:border-[#1c2432]">
                      {/* Row 1: Supertrend (AUTO) */}
                      <div className="h-9 px-2.5 rounded-xl bg-slate-50/80 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            Supertrend (AUTO)
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={stEnabled}
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, { useSupertrend: !stEnabled })
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                              stEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                                stEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                          <span
                            className={`text-[10px] font-extrabold tracking-wide truncate ${
                              stBull
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {stBull ? 'BULLISH' : 'BEARISH'}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={openChartSupertrendSettings}
                          className="h-6 px-2 rounded-md border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer shrink-0 hover:border-emerald-400 transition-colors"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          ({activeSymbol.config.stAtrLen ?? 1}, {activeSymbol.config.stFactor ?? 2.1})
                        </button>
                      </div>

                      {/* Row 2: Hilega-Milega (AUTO) */}
                      <div className="h-9 px-2.5 rounded-xl bg-slate-50/80 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            Hilega-Milega (AUTO)
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={hmEnabled}
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, { useHilegaMilega: !hmEnabled })
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                              hmEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                                hmEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                          <span className={`text-[10px] font-extrabold tracking-wide truncate ${hmBadgeTone}`}>
                            {hmBadgeLabel}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={openChartHmSettings}
                          className="h-6 px-2 rounded-md border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer shrink-0 hover:border-emerald-400 transition-colors"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          ({activeSymbol.config.hmRsiLen ?? 9}, {activeSymbol.config.hmWmaLen ?? 21}, {activeSymbol.config.hmEmaLen ?? 3})
                        </button>
                      </div>

                      {/* Row 3: Renko ATR (AUTO) */}
                      <div className="h-9 px-2.5 rounded-xl bg-slate-50/80 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                            Renko ATR (AUTO)
                          </span>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={useCustomAtr}
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, { useCustomAtr: !useCustomAtr })
                            }
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                              useCustomAtr ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                                useCustomAtr ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                          <span className="text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums truncate">
                            {autoAtrLen}÷{autoAtrDiv}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={openAutoAtrSettings}
                          className="h-6 px-2 rounded-md border border-slate-200 dark:border-[#243043] bg-white dark:bg-[#111722] text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 tabular-nums cursor-pointer shrink-0 hover:border-emerald-400 transition-colors"
                        >
                          <SlidersHorizontal className="w-2.5 h-2.5" />
                          ({autoAtrLen}, {autoAtrDiv})
                        </button>
                      </div>
                    </div>

                    {/* Confirmation Toggles: Close Confirm (5m / 15m) & Use H/L (False = Close) */}
                    <div className="space-y-2 pt-2.5 border-t border-slate-100 dark:border-[#1c2432]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-700 dark:text-slate-300">
                          Close Confirm
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937]">
                          <button
                            type="button"
                            onClick={() => setChartTimeframe('5m')}
                            className={`px-2.5 h-6 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                              chartTimeframe === '5m'
                                ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950 shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            5m
                          </button>
                          <button
                            type="button"
                            onClick={() => setChartTimeframe('15m')}
                            className={`px-2.5 h-6 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                              chartTimeframe === '15m'
                                ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950 shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                            }`}
                          >
                            15m
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-700 dark:text-slate-300">
                          Use H/L (False = Close)
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={useHlCfg}
                            onClick={() => {
                              const next = !useHlCfg;
                              setUseHighLow(next);
                              void onUpdateSymbolConfig(activeSymbol.epic, { useHighLow: next });
                            }}
                            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                              useHlCfg ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                                useHlCfg ? 'translate-x-[18px]' : 'translate-x-0.5'
                              }`}
                            />
                          </button>
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            {useHlCfg ? 'YES (H/L)' : 'NO (Close)'}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Sizing Toggle & Lot 1 / Lot 2 Inputs */}
                    <div className="space-y-2 pt-2.5 border-t border-slate-100 dark:border-[#1c2432]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-slate-500 dark:text-slate-400">
                          Sizing
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937]">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, { allocationMode: 'margin' })
                            }
                            className={`px-2.5 h-6 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                              allocMode === 'margin'
                                ? 'bg-white dark:bg-[#1a2232] text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Margin
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, { allocationMode: 'lot' })
                            }
                            className={`px-2.5 h-6 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                              allocMode === 'lot'
                                ? 'bg-white dark:bg-[#1a2232] text-slate-900 dark:text-white shadow-2xs'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Lot Size
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {allocMode === 'lot' ? 'Lot 1' : 'Margin 1 %'}
                          </span>
                          <input
                            type="number"
                            step={allocMode === 'lot' ? stepLot : 0.1}
                            min={allocMode === 'lot' ? minLot : 0.1}
                            max={allocMode === 'lot' ? maxLot : 100}
                            value={allocMode === 'lot' ? lot1 : activeSymbol.config.lot1MarginPct}
                            onChange={e => {
                              const val = parseFloat(e.target.value);
                              if (!Number.isFinite(val) || val <= 0) return;
                              if (allocMode === 'lot') {
                                const snapped = snapLot(val);
                                setManualQuantity(String(snapped));
                                onUpdateSymbolConfig(activeSymbol.epic, {
                                  allocationMode: 'lot',
                                  lot1Size: snapped,
                                });
                              } else {
                                onUpdateSymbolConfig(activeSymbol.epic, {
                                  allocationMode: 'margin',
                                  lot1MarginPct: val,
                                });
                              }
                            }}
                            className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>

                        <label className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1.5">
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {allocMode === 'lot' ? 'Lot 2' : 'Margin 2 %'}
                          </span>
                          <input
                            type="number"
                            step={allocMode === 'lot' ? stepLot : 0.1}
                            min={allocMode === 'lot' ? minLot : 0.1}
                            max={allocMode === 'lot' ? maxLot : 100}
                            value={allocMode === 'lot' ? lot2 : activeSymbol.config.lot2MarginPct}
                            onChange={e => {
                              const val = parseFloat(e.target.value);
                              if (!Number.isFinite(val) || val <= 0) return;
                              if (allocMode === 'lot') {
                                const snapped = snapLot(val);
                                onUpdateSymbolConfig(activeSymbol.epic, {
                                  allocationMode: 'lot',
                                  lot2Size: snapped,
                                });
                              } else {
                                onUpdateSymbolConfig(activeSymbol.epic, {
                                  allocationMode: 'margin',
                                  lot2MarginPct: val,
                                });
                              }
                            }}
                            className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                          />
                        </label>
                      </div>

                      {allocMode === 'margin' && (
                        <div className="grid grid-cols-2 gap-2">
                          <label className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              SL %
                            </span>
                            <input
                              type="number"
                              step={0.1}
                              min={0.1}
                              max={50}
                              value={activeSymbol.config.marginSlPct ?? 1.0}
                              onChange={e => {
                                const val = parseFloat(e.target.value);
                                if (!Number.isFinite(val) || val <= 0) return;
                                onUpdateSymbolConfig(activeSymbol.epic, { marginSlPct: val });
                              }}
                              className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                            />
                          </label>
                          <label className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1.5">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              Reward %
                            </span>
                            <input
                              type="number"
                              step={0.1}
                              min={0.1}
                              max={100}
                              value={activeSymbol.config.marginRewardPct ?? 1.0}
                              onChange={e => {
                                const val = parseFloat(e.target.value);
                                if (!Number.isFinite(val) || val <= 0) return;
                                onUpdateSymbolConfig(activeSymbol.epic, { marginRewardPct: val });
                              }}
                              className="w-16 text-right bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none"
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    {/* AUTO Signal Summary Card */}
                    <div className="rounded-xl bg-slate-50/90 dark:bg-[#090d14] border border-slate-200/80 dark:border-[#1f2937] p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-bold text-slate-700 dark:text-slate-200">
                          {isAuto ? 'AUTO Signal' : 'MANUAL Signal'}
                        </span>
                        <span
                          className={`text-[11.5px] font-extrabold tracking-wide ${
                            sigDir === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {qualifiedDir || (isAuto ? sigDir : 'WAIT')}
                        </span>
                      </div>

                      <div className="space-y-0.5 text-[11px] leading-snug">
                        <div className="text-slate-700 dark:text-slate-300 font-medium truncate">
                          HM {hmBadgeLabel} + Close {stBull ? '>' : '<'} ST {stValTxt} · {isAuto ? 'AUTO' : 'MANUAL'} {sigDir}
                        </div>
                        <div className="text-slate-400 dark:text-slate-500">
                          3B TP · BE &amp; 2-Stage Trail
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2 pt-1.5 border-t border-slate-200/70 dark:border-[#1c2432] tabular-nums">
                        <div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">L1 Close</div>
                          <div className="text-[11.5px] font-bold text-slate-900 dark:text-white mt-0.5">
                            {fmtPrice(sigL1, activeSymbol.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">L2 0.5B</div>
                          <div className="text-[11.5px] font-bold text-slate-900 dark:text-white mt-0.5">
                            {fmtPrice(sigL2, activeSymbol.tick)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 dark:text-slate-500">L1 TP (3B)</div>
                          <div className="text-[11.5px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            {fmtPrice(sigTp3B, activeSymbol.tick)}
                          </div>
                        </div>
                      </div>
                    </div>

                    {emergencyStop ? (
                      <button
                        type="button"
                        onClick={onResumeEmergency}
                        className="w-full h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[12px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ShieldAlert className="w-4 h-4 shrink-0" />
                        <span>Emergency Stop Active · Click to Resume</span>
                      </button>
                    ) : !isAuto ? (
                      <button
                        type="button"
                        disabled={
                          !qualifiedDir ||
                          deployingEpic !== null ||
                          Boolean(activeSymbol.activeSide) ||
                          hasActivePos ||
                          isFrozen
                        }
                        onClick={() => qualifiedDir && handleDeploy(activeSymbol, qualifiedDir)}
                        className={`w-full h-9 px-3.5 rounded-xl text-[12px] font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          qualifiedDir === 'SELL'
                            ? 'bg-rose-600 hover:bg-rose-700 text-white'
                            : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                        }`}
                      >
                        {deployingEpic === `${activeSymbol.epic}-${qualifiedDir}`
                          ? 'Placing…'
                          : activeSymbol.activeSide || hasActivePos || isFrozen
                          ? `${activeSymbol.activeSide || 'Position'} Active`
                          : qualifiedDir
                          ? `Deploy Qualified Signal (${qualifiedDir})`
                          : 'Waiting Signal'}
                      </button>
                    ) : null}
                  </div>

                  {/* CARD 2: RENKO CHART DISPLAY (DISPLAY ONLY) */}
                  <div className="rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200/90 dark:border-[#1f2937] p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3">
                    <button
                      type="button"
                      onClick={() => setRenkoCardExpanded(prev => !prev)}
                      className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[12.5px] font-extrabold text-slate-900 dark:text-white">
                            Renko Chart Display
                          </span>
                          <span className="text-[9.5px] font-extrabold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-500/40">
                            DISPLAY ONLY
                          </span>
                        </div>
                        <div className="text-[11px] font-medium text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
                          {chartTimeframe} · {useHighLow ? 'H/L' : 'Close'} · ATR({previewAtrLen}) ÷ {previewAtrDiv} · {fmtPrice(previewBrickSize, activeSymbol.tick)}
                        </div>
                      </div>
                      {renkoCardExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                    </button>

                    {renkoCardExpanded && (
                      <div className="space-y-2.5 pt-2.5 border-t border-slate-100 dark:border-[#1c2432]">
                        <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                          Chart display only — stays applied on this chart until you change or reset it. Never affects AUTO/MANUAL mode or open positions.
                        </p>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Close
                            </span>
                            <div className="inline-flex p-0.5 rounded-md bg-slate-200/70 dark:bg-[#141b26]">
                              <button
                                type="button"
                                onClick={() => setChartTimeframe('5m')}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  chartTimeframe === '5m'
                                    ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                5m
                              </button>
                              <button
                                type="button"
                                onClick={() => setChartTimeframe('15m')}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  chartTimeframe === '15m'
                                    ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                15m
                              </button>
                            </div>
                          </div>

                          <div className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] flex items-center justify-between gap-1">
                            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                              Use H/L
                            </span>
                            <div className="inline-flex p-0.5 rounded-md bg-slate-200/70 dark:bg-[#141b26]">
                              <button
                                type="button"
                                onClick={() => setUseHighLow(false)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  !useHighLow
                                    ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                No
                              </button>
                              <button
                                type="button"
                                onClick={() => setUseHighLow(true)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer ${
                                  useHighLow
                                    ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                Yes
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] block">
                            <span className="block text-[10px] font-medium text-slate-400 dark:text-slate-500">
                              ATR (23h)
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={50}
                              step={1}
                              value={renkoAtrLenDraft}
                              onChange={e => setRenkoAtrLenDraft(e.target.value)}
                              className="w-full bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none mt-0.5"
                            />
                          </label>
                          <label className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-[#243043] bg-slate-50/70 dark:bg-[#090d14] block">
                            <span className="block text-[10px] font-medium text-slate-400 dark:text-slate-500">
                              ATR Divisor
                            </span>
                            <input
                              type="number"
                              min={0.5}
                              max={50}
                              step={0.5}
                              value={renkoAtrDivDraft}
                              onChange={e => setRenkoAtrDivDraft(e.target.value)}
                              className="w-full bg-transparent text-[13px] font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none mt-0.5"
                            />
                          </label>
                        </div>

                        <div className="h-8 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200/70 dark:border-[#1c2432] flex items-center justify-between text-[11px] tabular-nums">
                          <span className="text-slate-500 dark:text-slate-400">
                            23h ATR: <strong className="text-slate-900 dark:text-white">{fmtPrice(previewAtr23h, activeSymbol.tick)}</strong>
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                            Brick: {fmtPrice(previewBrickSize, activeSymbol.tick)}
                          </span>
                        </div>

                        <div className="flex items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={saveChartRenkoPreviewSettings}
                            disabled={renkoPreviewLoading}
                            className="flex-1 h-9 rounded-xl bg-slate-500 hover:bg-slate-600 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50"
                          >
                            {renkoPreviewLoading ? 'Applying…' : 'Apply'}
                          </button>
                          <button
                            type="button"
                            onClick={resetChartRenkoPreviewSettings}
                            className="h-9 px-4 rounded-xl border border-slate-200 dark:border-[#243043] bg-white hover:bg-slate-50 dark:bg-[#111722] dark:hover:bg-[#1a2333] text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
                          >
                            Reset
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            };

            return (
              <>
                {/* Desktop Compact Right Panel (lg+) */}
                {showRightPanelDesktop && (
                  <div className="hidden lg:flex w-[348px] xl:w-[388px] shrink-0 bg-slate-50/70 dark:bg-[#090C16] border-l border-slate-200 dark:border-[#1D2336] p-3 flex-col gap-2 overflow-y-auto">
                    {renderCompactRightPanelContent(false)}
                  </div>
                )}

                {/* iPad & iPhone Slide-Over Sheet (< lg) */}
                {showMobileRightDrawer && (
                  <div
                    className="fixed inset-0 z-50 lg:hidden flex justify-end bg-black/50 dark:bg-black/75 backdrop-blur-xs"
                    onClick={() => setShowMobileRightDrawer(false)}
                  >
                    <div
                      className="w-[360px] max-w-[94vw] h-full bg-slate-50 dark:bg-[#090C16] border-l border-slate-200 dark:border-[#1D2336] p-3 overflow-y-auto shadow-2xl"
                      onClick={e => e.stopPropagation()}
                    >
                      {renderCompactRightPanelContent(true)}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
        </div>
      </div>

      {/* BOTTOM 3-PART EXECUTION DOCK (Matches Reference: Sell market | Panel | Buy market) */}
      {!chartFullscreen && !embedded && (
        <div className="shrink-0 flex items-stretch gap-2.5 pt-0.5">
          <button
            type="button"
            disabled={submittingManualOrder || emergencyStop}
            onClick={() => void submitChartLimitOrderDirect('SELL', undefined, 'MARKET', dockLot1)}
            title={`Instant SELL MARKET (${dockLot1} Lots)`}
            className="flex-1 py-2 px-3 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 dark:border-[#6B2639] dark:bg-[#22121B] dark:hover:bg-[#2D1723] text-center transition cursor-pointer disabled:opacity-50"
          >
            <div className="text-[11.5px] font-bold text-rose-700 dark:text-[#FB7185]">
              Sell market
            </div>
            <div className="text-xs font-extrabold tabular-nums text-rose-800 dark:text-[#FDA4AF] mt-0.5">
              {fmtPrice(activeSymbol.bid || activeSymbol.cmp, activeSymbol.tick)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setShowMobileRightDrawer(prev => !prev);
              } else {
                setShowRightPanelDesktop(prev => !prev);
              }
            }}
            className={`shrink-0 px-4 sm:px-5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
              showRightPanelDesktop || showMobileRightDrawer
                ? 'border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-[#4F46E5]/60 dark:bg-[#1E2340] dark:text-[#A5B4FC]'
                : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700 dark:border-[#242B42] dark:bg-[#131726] dark:hover:bg-[#1A2036] dark:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-indigo-600 dark:text-[#818CF8]" />
            <span>Panel</span>
          </button>

          <button
            type="button"
            disabled={submittingManualOrder || emergencyStop}
            onClick={() => void submitChartLimitOrderDirect('BUY', undefined, 'MARKET', dockLot1)}
            title={`Instant BUY MARKET (${dockLot1} Lots)`}
            className="flex-1 py-2 px-3 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:border-[#1E5643] dark:bg-[#10241F] dark:hover:bg-[#153029] text-center transition cursor-pointer disabled:opacity-50"
          >
            <div className="text-[11.5px] font-bold text-emerald-700 dark:text-[#34D399]">
              Buy market
            </div>
            <div className="text-xs font-extrabold tabular-nums text-emerald-800 dark:text-[#6EE7B7] mt-0.5">
              {fmtPrice(activeSymbol.ask || activeSymbol.cmp, activeSymbol.tick)}
            </div>
          </button>
        </div>
      )}

      {/* SEPARATED SCRIPTS & PYTHON EXPORTER SECTION BELOW MAIN CHART WORKSPACE */}
      {!chartFullscreen && (
        <ScriptsDrawer
          open={showScriptsDrawer}
          onClose={() => setShowScriptsDrawer(false)}
          activeSymbol={activeSymbol}
          onOpenTuner={() => {
            setShowRightPanelDesktop(true);
            setShowMobileRightDrawer(true);
          }}
          onUpdateSymbolConfig={onUpdateSymbolConfig}
        />
      )}

      {/* ON-CHART ORDER CANCELLATION / POSITION CLOSURE CONFIRMATION MODAL */}
      {confirmCloseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#0b0d11] border border-purple-300 dark:border-purple-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-sans text-xs">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-2.5">
              <span className="font-extrabold text-gray-900 dark:text-white text-sm">
                {confirmCloseTarget.orderStatus === 'WORKING'
                  ? 'Confirm Working Order Cancellation'
                  : 'Confirm Open Position Closure'}
              </span>
              <button
                type="button"
                onClick={() => setConfirmCloseTarget(null)}
                className="text-gray-500 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="space-y-1.5 text-gray-700 dark:text-slate-300 tabular-nums">
              <div>
                Account: <strong className="text-amber-700 dark:text-amber-300">{primaryAccount?.name || 'Sanjay Jaiswal (Live)'} · LIVE</strong>
              </div>
              <div>
                Instrument: <strong className="text-gray-900 dark:text-white">{confirmCloseTarget.epic}</strong>
              </div>
              <div>
                Origin / Type:{' '}
                <strong className="text-purple-700 dark:text-purple-300">
                  {confirmCloseTarget.origin || 'AUTO'} · {confirmCloseTarget.direction} ({confirmCloseTarget.size} Lots)
                </strong>
              </div>
              <div>
                Entry Price:{' '}
                <strong className="text-amber-700 dark:text-amber-300">
                  ${fmtPrice(confirmCloseTarget.entryPrice, activeSymbol.tick)}
                </strong>
              </div>
              <div>
                Deal / Working Order ID:{' '}
                <strong className="text-blue-700 dark:text-cyan-300">{confirmCloseTarget.dealId || confirmCloseTarget.id}</strong>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-gray-200 dark:border-[#1f242d]">
              <button
                type="button"
                onClick={() => setConfirmCloseTarget(null)}
                className="px-3.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-300 font-bold"
              >
                Keep Active
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = confirmCloseTarget.id;
                  setConfirmCloseTarget(null);
                  await onClosePosition(targetId);
                }}
                className="px-4 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-extrabold shadow-lg"
              >
                {confirmCloseTarget.orderStatus === 'WORKING' ? 'Confirm Cancel Order' : 'Confirm Close Position'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CLEAN AUTO MODE ACTIVATION CONFIRMATION MODAL */}
      {confirmAutoModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#0b0d11] border border-emerald-400 dark:border-emerald-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-sans text-xs">
            <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-2.5">
              <span className="font-extrabold text-gray-900 dark:text-white text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>Activate AUTO Mode ({activeSymbol.epic})</span>
              </span>
              <button
                type="button"
                onClick={() => setConfirmAutoModalOpen(false)}
                className="text-gray-500 hover:text-gray-900 dark:text-slate-400 dark:hover:text-white"
              >
                ✕
              </button>
            </div>
            <div className="space-y-2 text-gray-700 dark:text-slate-300 leading-relaxed">
              <p>
                Auto mode is being activated for <strong className="text-emerald-600 dark:text-emerald-400">{activeSymbol.epic}</strong>. Please confirm.
              </p>
              {activeSymbol.brokerSpecs && activeSymbol.brokerSpecs.marginFactorPct > 0 && (
                <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] text-[11px] tabular-nums">
                  {activeBrokerLabel} Margin Requirement:{' '}
                  <strong className="text-gray-900 dark:text-white">
                    {activeSymbol.brokerSpecs.marginFactorPct}% ({activeSymbol.brokerSpecs.effectiveLeverage}x)
                  </strong>{' '}
                  · Allocation:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {(activeSymbol.config.lot1MarginPct ?? 0.5) + (activeSymbol.config.lot2MarginPct ?? 0.5)}% (Cap ${maxCapInput})
                  </strong>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-gray-200 dark:border-[#1f242d]">
              <button
                type="button"
                onClick={() => setConfirmAutoModalOpen(false)}
                className="px-3.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={switchingMode}
                onClick={async () => {
                  setConfirmAutoModalOpen(false);
                  await executeModeSwitch(true);
                }}
                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold shadow-lg cursor-pointer"
              >
                Confirm AUTO Mode
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supertrend Settings Modal */}
      {stModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 font-sans">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Supertrend Settings ({activeSymbol.epic})
              </h3>
              <button
                type="button"
                onClick={() => setStModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Length
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={stLenDraft}
                  onChange={e => setStLenDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  Factor
                </label>
                <input
                  type="number"
                  step={0.1}
                  min={0.2}
                  max={10}
                  value={stFactorDraft}
                  onChange={e => setStFactorDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setStModalOpen(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveChartSupertrendSettings()}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hilega-Milega Settings Modal */}
      {hmModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 font-sans">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Hilega-Milega Settings ({activeSymbol.epic})
              </h3>
              <button
                type="button"
                onClick={() => setHmModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  RSI Len
                </label>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={hmRsiDraft}
                  onChange={e => setHmRsiDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  WMA Len
                </label>
                <input
                  type="number"
                  min={2}
                  max={100}
                  value={hmWmaDraft}
                  onChange={e => setHmWmaDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  EMA Len
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  value={hmEmaDraft}
                  onChange={e => setHmEmaDraft(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setHmModalOpen(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveChartHmSettings()}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Display-Only Renko ATR (23h) Chart Preview Modal */}
      {renkoModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 font-sans">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Renko ATR Preview ({activeSymbol.epic})
              </h3>
              <button
                type="button"
                onClick={() => setRenkoModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Length (23h)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={renkoAtrLenDraft}
                  onChange={e => setRenkoAtrLenDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Divisor
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.5}
                  value={renkoAtrDivDraft}
                  onChange={e => setRenkoAtrDivDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <p className="text-[11px] leading-snug text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-500/30 rounded-xl px-3 py-2">
              Chart display preview only — does not change live bot ATR settings, AUTO/MANUAL signals, or orders.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRenkoModalOpen(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveChartRenkoPreviewSettings}
                className="h-9 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold cursor-pointer"
              >
                Preview
              </button>
            </div>
          </div>
        </div>
      )}

      {/* AUTO Mode Renko ATR Settings Modal */}
      {autoAtrModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 font-sans">
          <div className="w-full max-w-xs rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Renko ATR (AUTO · {activeSymbol.epic})
              </h3>
              <button
                type="button"
                onClick={() => setAutoAtrModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Length (23h)
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  value={autoAtrLenDraft}
                  onChange={e => setAutoAtrLenDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1">
                  ATR Divisor
                </label>
                <input
                  type="number"
                  min={0.5}
                  max={50}
                  step={0.5}
                  value={autoAtrDivDraft}
                  onChange={e => setAutoAtrDivDraft(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#090d14] border border-slate-200 dark:border-[#243043] text-sm font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAutoAtrModalOpen(false)}
                className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void saveAutoAtrSettings()}
                className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      )}

      <AddInstrumentModal
        open={showAddInstrumentModal}
        onClose={() => setShowAddInstrumentModal(false)}
        activeBroker={activeBroker}
        onChangeActiveBroker={onChangeActiveBroker}
        symbols={symbols}
        positions={positions}
        portfolios={portfolios}
        onSelectEpic={onSelectEpic}
        onInstrumentAdded={(newEpic, addedBroker) => {
          if (addedBroker) onChangeActiveBroker(addedBroker);
          onRefresh();
          onSelectEpic(newEpic);
        }}
        onInstrumentRemoved={(removedEpic, nextSelected) => {
          onRefresh();
          if (selectedEpic === removedEpic) {
            onSelectEpic(nextSelected || orderedEpics.find(e => e !== removedEpic) || 'XAUUSD');
          }
        }}
      />
      {removeChipTarget && onRemoveInstrument && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-950 dark:text-white">
                  Remove {getCleanTicker(removeChipTarget)}?
                </h3>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                  {getBrokerDisplayLabel(getSymbolBroker(removeChipTarget))} Chart &amp; Watchlist
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(removingChipEpic)}
                onClick={() => {
                  setRemoveChipTarget(null);
                  setRemoveChipError(null);
                }}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              This removes <span className="font-semibold text-slate-900 dark:text-white">{getCleanTicker(removeChipTarget)}</span> from your Chart and Watchlist. Removal is safely blocked if the instrument is in AUTO mode or has an open position or working order—no positions or credentials will be affected.
            </p>
            {removeChipError && (
              <div className="rounded-xl px-3 py-2 text-xs font-medium bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-500/35 text-rose-700 dark:text-rose-300">
                {removeChipError}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={Boolean(removingChipEpic)}
                onClick={() => {
                  setRemoveChipTarget(null);
                  setRemoveChipError(null);
                }}
                className="h-9 px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-[#141b26] dark:hover:bg-[#1c2536] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(removingChipEpic)}
                onClick={async () => {
                  if (!removeChipTarget || removingChipEpic) return;
                  setRemovingChipEpic(removeChipTarget.epic);
                  setRemoveChipError(null);
                  try {
                    const res = await onRemoveInstrument(removeChipTarget.epic);
                    if (res.ok) {
                      const removedEpic = removeChipTarget.epic;
                      setRemoveChipTarget(null);
                      if (selectedEpic === removedEpic) {
                        const fallback =
                          res.nextSelected || orderedEpics.find(e => e !== removedEpic);
                        if (fallback) onSelectEpic(fallback);
                      }
                    } else {
                      setRemoveChipError(res.error || `Could not remove ${getCleanTicker(removeChipTarget)}.`);
                    }
                  } finally {
                    setRemovingChipEpic(null);
                  }
                }}
                className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {removingChipEpic ? 'Removing…' : 'Remove'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
