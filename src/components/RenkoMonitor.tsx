import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  CORE_EPICS,
  SymbolMarket,
  PortfolioAccount,
  Position,
  LogEntry,
  SymbolEpic,
  SymbolStrategyConfig,
} from '../types/trading';
import { usePriceFlashes, useConfirmedBrickTracker } from '../hooks/usePriceFlash';
import { apiFetch } from '../utils/nativeBridge';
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
  onSwitchExecutionMode?: (epic: SymbolEpic, targetAuto: boolean) => Promise<void>;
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
  onClosePosition: (id: string) => Promise<void>;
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

export const RenkoMonitor: React.FC<RenkoMonitorProps> = props => {
  const { symbols, selectedEpic } = props;
  const priceFlashes = usePriceFlashes(symbols);
  const confirmedBrickTracker = useConfirmedBrickTracker(symbols);
  const activeSymbol = symbols[selectedEpic] || symbols['XAUUSD'] || Object.values(symbols)[0];

  if (!activeSymbol) {
    return (
      <div className="p-8 text-center text-gray-500 dark:text-slate-400 font-mono text-sm">
        Connecting to 24x7 live market feeds...
      </div>
    );
  }

  return (
    <RenkoMonitorWorkspace
      {...props}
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
  onExecutionConfirmed,
  activeSymbol,
  priceFlashes,
  confirmedBrickTracker,
}) => {
  const [switchingMode, setSwitchingMode] = useState<boolean>(false);
  const [confirmAutoModalOpen, setConfirmAutoModalOpen] = useState<boolean>(false);
  const [autoActivatedBannerEpic, setAutoActivatedBannerEpic] = useState<SymbolEpic | null>(null);

  const executeModeSwitch = async (targetAuto: boolean) => {
    if (switchingMode) return;
    setSwitchingMode(true);
    try {
      if (onSwitchExecutionMode) {
        await onSwitchExecutionMode(activeSymbol.epic, targetAuto);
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
  const [showLevels, setShowLevels] = useState<boolean>(false);
  const [levelScope, setLevelScope] = useState<'active' | 'all'>('active');
  const [showSignalLabels, setShowSignalLabels] = useState<boolean>(false);
  const [crosshairEnabled, setCrosshairEnabled] = useState<boolean>(false);
  const [showHud, setShowHud] = useState<boolean>(false);
  const [showTunerDrawer, setShowTunerDrawer] = useState<boolean>(false);
  const [showScriptsDrawer, setShowScriptsDrawer] = useState<boolean>(false);
  const [showIndicatorsMenu, setShowIndicatorsMenu] = useState<boolean>(false);
  const [indicatorsState, setIndicatorsState] = useState<ChartIndicatorsState>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem('youtra_chart_indicators_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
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
      } catch {
        // Ignore malformed saved indicator preferences
      }
    }
    return DEFAULT_CHART_INDICATORS_STATE;
  });
  useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem('youtra_chart_indicators_v1', JSON.stringify(indicatorsState));
      } catch {
        // Ignore storage quota errors
      }
    }
  }, [indicatorsState]);
  const activeIndicatorsCount =
    (indicatorsState.hilegaMilega.enabled ? 1 : 0) + (indicatorsState.supertrend.enabled ? 1 : 0);
  const [showRightPanelDesktop, setShowRightPanelDesktop] = useState<boolean>(true);
  const [showMobileRightDrawer, setShowMobileRightDrawer] = useState<boolean>(false);
  const [showStrategyTunerSection, setShowStrategyTunerSection] = useState<boolean>(true);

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

  // Per-instrument Zoom, Horizontal Pan, Vertical Price Pan & explicit Follow Latest state (NO auto-sliding by default)
  const DEFAULT_VISIBLE_BRICKS = 50;
  const [viewportByEpic, setViewportByEpic] = useState<Record<string, ChartViewportState>>({});
  const getDefaultViewportForEpic = (epic: SymbolEpic): ChartViewportState => {
    const epicTotal = symbols[epic]?.bricksHistory?.length || 0;
    return {
      visibleBrickCount: Math.min(DEFAULT_VISIBLE_BRICKS, Math.max(10, epicTotal || DEFAULT_VISIBLE_BRICKS)),
      panOffsetFromRight: 0,
      followLatest: false,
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
    const avail = portfolios[0]?.availableMargin ?? 0;
    const maxCapUsd =
      sym.diagnostics?.maxMarginAllocationUsd ?? portfolios[0]?.maxMarginAllocationUsd ?? 100;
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

  const orderedEpics: SymbolEpic[] = useMemo(() => {
    const coreSet = new Set<string>(CORE_EPICS);
    const corePresent = (CORE_EPICS as readonly string[]).filter(ep => Boolean(symbols[ep]));
    const customPresent = Object.keys(symbols)
      .filter(ep => !coreSet.has(ep))
      .sort((a, b) => a.localeCompare(b));
    return [...corePresent, ...customPresent];
  }, [symbols]);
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
    const decimals = tick < 0.01 ? 4 : tick < 0.1 ? 2 : 1;
    return val.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  };

  const primaryAccount = portfolios[0];

  // All confirmed bricks from the backend engine
  const allBricks = activeSymbol.bricksHistory || [];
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
            followLatest: false,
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

  const isAuto = activeSymbol.config.autoMode;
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
  const gBuy = activeSymbol.config.greenBuy || 2;
  const rSell = activeSymbol.config.redSell || 2;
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
    const decimals = step < 0.01 ? 4 : step < 0.1 ? 2 : 1;
    return Number(snapped.toFixed(decimals));
  };

  const priceDecimals = activeSymbol.tick < 0.01 ? 4 : activeSymbol.tick < 0.1 ? 2 : 1;

  const minBrokerDist = Math.max(
    activeSymbol.tick,
    activeSymbol.brokerSpecs?.minStopOrProfitDistancePts || 0,
    activeSymbol.brokerSpecs?.minStopOrProfitDistancePct
      ? activeSymbol.cmp * (activeSymbol.brokerSpecs.minStopOrProfitDistancePct / 100)
      : 0
  );

  // Compute exact price bounds: when `showLevels` is OFF (default), scale tightly to the visible bricks + CMP
  // plus active manual SL/TP/staged handles so dragged levels remain visible on-chart.
  // Lock yMin/yMax while actively dragging so the coordinate axis never shifts under the cursor.
  const allPrices: number[] = [];
  visibleBricks.forEach(b => {
    allPrices.push(b.open, b.close);
  });
  if (activeSymbol.formingBrick && activePan === 0) {
    allPrices.push(activeSymbol.formingBrick.open, activeSymbol.formingBrick.close);
  }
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

  if (activeSymbol.cmp > 0) allPrices.push(activeSymbol.cmp);
  symPositions.forEach(p => {
    if (p.entryPrice > 0) allPrices.push(p.entryPrice);
    if (p.origin === 'MANUAL' || p.origin === 'CHART') {
      if (p.sl > 0) {
        allPrices.push(p.sl);
      }
      if (p.tp && p.tp > 0) {
        allPrices.push(p.tp);
      }
    }
  });
  if (draftSlTarget && draftSlTarget.price > 0) allPrices.push(draftSlTarget.price);
  if (draftTpTarget && draftTpTarget.price > 0) allPrices.push(draftTpTarget.price);
  if (pendingModification) {
    if (pendingModification.proposedEntryPrice > 0) allPrices.push(pendingModification.proposedEntryPrice);
    if (pendingModification.proposedSl && pendingModification.proposedSl > 0) allPrices.push(pendingModification.proposedSl);
    if (pendingModification.proposedTp && pendingModification.proposedTp > 0) allPrices.push(pendingModification.proposedTp);
  }
  if (manualTicketOpen || contextMenu || tapTradeBar) {
    const lmtN = parseFloat(manualLimitPrice) || contextMenu?.price || tapTradeBar?.price || 0;
    const slN = parseFloat(manualStopLoss);
    const tpN = parseFloat(manualTakeProfit);
    if (lmtN > 0) allPrices.push(lmtN);
    if (slN > 0) allPrices.push(slN);
    if (tpN > 0) allPrices.push(tpN);
  }

  if (showLevels) {
    if (activeSymbol.buy1Stop > 0 || levelScope === 'all') {
      allPrices.push(displayBuy1, displayBuy2);
      if (activePan === 0) allPrices.push(displayLongTp);
    }
    if (activeSymbol.sell1Stop > 0 || levelScope === 'all') {
      allPrices.push(displaySell1, displaySell2);
      if (activePan === 0) allPrices.push(displayShortTp);
    }
    if (activeRevStopLoss > 0) allPrices.push(activeRevStopLoss);
  }

  // Always include PREV HIGH and PREV LOW in Y-axis range when toggled visible so the dashed lines remain on-chart
  const effectivePrevHigh =
    activeSymbol.prevDayHigh && activeSymbol.prevDayHigh > 0
      ? activeSymbol.prevDayHigh
      : activeSymbol.high23h;
  const effectivePrevLow =
    activeSymbol.prevDayLow && activeSymbol.prevDayLow > 0
      ? activeSymbol.prevDayLow
      : activeSymbol.low23h;

  if (show23hHigh && effectivePrevHigh > 0) {
    allPrices.push(effectivePrevHigh);
  }
  if (show23hLow && effectivePrevLow > 0) {
    allPrices.push(effectivePrevLow);
  }

  const minPrice = allPrices.length ? Math.min(...allPrices) : activeSymbol.cmp * 0.98;
  const maxPrice = allPrices.length ? Math.max(...allPrices) : activeSymbol.cmp * 1.02;
  const pad = Math.max(bs * 1.2, (maxPrice - minPrice) * 0.1, activeSymbol.tick * 5);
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
    const isWorking = pos.orderStatus === 'WORKING' || pos.lotType === 'MANUAL_LIMIT';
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
      message: `MODIFICATION PENDING (${changeSummary}) — Confirm Live Modification to send to Capital.com or Revert`,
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
      label: `CMP $${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}`,
      price: activeSymbol.cmp,
      trueYPct: priceToYPercent(activeSymbol.cmp),
      badgeYPct: priceToYPercent(activeSymbol.cmp),
      lineClass: 'border-t border-amber-400/90',
      badgeClass: 'bg-amber-400 text-slate-950 font-extrabold shadow-sm',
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

  // Sort levels from top of chart to bottom and de-overlap right-axis badges cleanly
  const sortedLevels = [...rawLevels]
    .filter(l => l.price > 0)
    .sort((a, b) => a.trueYPct - b.trueYPct);

  const MIN_BADGE_GAP = 6.0;
  for (let i = 1; i < sortedLevels.length; i++) {
    if (sortedLevels[i].badgeYPct - sortedLevels[i - 1].badgeYPct < MIN_BADGE_GAP) {
      sortedLevels[i].badgeYPct = sortedLevels[i - 1].badgeYPct + MIN_BADGE_GAP;
    }
  }
  if (sortedLevels.length > 0 && sortedLevels[sortedLevels.length - 1].badgeYPct > 93.5) {
    sortedLevels[sortedLevels.length - 1].badgeYPct = 93.5;
    for (let i = sortedLevels.length - 2; i >= 0; i--) {
      if (sortedLevels[i + 1].badgeYPct - sortedLevels[i].badgeYPct < MIN_BADGE_GAP) {
        sortedLevels[i].badgeYPct = Math.max(4.5, sortedLevels[i + 1].badgeYPct - MIN_BADGE_GAP);
      }
    }
  }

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
            message: `BROKER CONFIRMED: ${sym.epic} 2-Leg ${dir} placed on Capital.com [ID: ${first?.lot1?.dealId || 'OK'}]`,
          });
          if (onExecutionConfirmed) {
            onExecutionConfirmed(sym.epic, confirms);
          }
        } else {
          const rejMsg = first?.lot1?.reason || `2-Leg ${dir} rejected by Capital.com / risk validator`;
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

  // Direct Market/Limit Order execution on Capital.com from chart trading controls (no confirmation popup, no predefined SL/TP)
  const submitChartLimitOrderDirect = async (
    directionOverride?: 'BUY' | 'SELL',
    limitPriceOverride?: number,
    orderTypeOverride?: 'MARKET' | 'LIMIT'
  ) => {
    if (submittingManualOrder) return;
    const dir = directionOverride || manualOrderDir;
    const effOrderType = orderTypeOverride || manualOrderType;
    setManualOrderDir(dir);
    setManualOrderType(effOrderType);

    const qty = parseFloat(manualQuantity);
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
          message: `LIVE ${dir} ${effOrderType} (${qty} Lots @ $${fmtPrice(execPrice, activeSymbol.tick)}) placed on Capital.com [ID: ${createdId}]`,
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
  const computedBrickWidthPct = Math.max(0.22, plotSlotWidthPct * 0.84);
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
    updateActiveViewport(cur => ({
      ...cur,
      panOffsetFromRight: Math.min(maxPan, cur.panOffsetFromRight + panStep),
    }));
  };

  const handlePanRight = () => {
    updateActiveViewport(cur => ({
      ...cur,
      panOffsetFromRight: Math.max(0, cur.panOffsetFromRight - panStep),
    }));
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
      validationError = `Authoritative Capital.com margin specification unavailable for ${activeSymbol.epic} — order blocked.`;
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

  return (
    <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
      {/* =====================================================================
          TRADINGVIEW-STYLE MAXIMIZED FULL-SCREEN RENKO CHART WORKSPACE
         ===================================================================== */}
      <div
        className={`${
          chartFullscreen
            ? 'fixed inset-0 z-50 bg-white dark:bg-[#000000] chart-fullscreen-safe flex flex-col overflow-hidden'
            : 'bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-lg shadow-sm dark:shadow-2xl flex-1 min-h-0 flex flex-col overflow-hidden'
        } transition-all duration-150`}
      >
        {/* CHART TOOLBAR: Instrument Selector · Data-Source · CMP · Renko Direction · Brick Size · ATR Config · Wave/Signal Status · Chart & Panel Controls */}
        <div className="relative bg-gray-50 dark:bg-[#050608] border-b border-gray-200 dark:border-[#1f242d] px-2 py-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 shrink-0">
          {/* Left: 5 Instrument Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-full">
            {orderedEpics.map(epic => {
              const s = symbols[epic];
              if (!s) return null;
              const isSelected = selectedEpic === epic;
              const isGreen = s.trend === 1;
              const hasSymDeal = positions.some(p => p.epic === epic);
              return (
                <button
                  key={epic}
                  type="button"
                  onClick={() => onSelectEpic(epic)}
                  className={`h-7 px-2 rounded-md font-mono text-[11px] transition flex items-center gap-1 shrink-0 border whitespace-nowrap ${
                    isSelected
                      ? 'bg-emerald-50 dark:bg-emerald-500/15 text-gray-900 dark:text-white border-emerald-500 dark:border-emerald-400/70 font-extrabold shadow-sm'
                      : 'bg-white dark:bg-[#0b0d11] text-gray-600 dark:text-slate-400 border-gray-200 dark:border-[#1f242d] hover:text-gray-900 dark:hover:text-slate-200 hover:border-gray-300 dark:hover:border-slate-700'
                  }`}
                >
                  <span className="font-bold tracking-tight">{epic}</span>
                  <span className={`text-[10px] font-extrabold ${isGreen ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {isGreen ? `▲${s.greenRun}G` : `▼${s.redRun}R`}
                  </span>
                  {hasSymDeal && <span className="text-[9px] text-amber-600 dark:text-amber-300 font-bold">*</span>}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowAddInstrumentModal(true)}
              title="Search and add Capital.com instruments (e.g. US30, SILVER, EURUSD)"
              className="h-7 px-2 rounded-md font-mono text-[11px] font-bold transition flex items-center gap-1 shrink-0 border border-dashed border-gray-300 dark:border-slate-700 bg-white dark:bg-[#0b0d11] text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 hover:border-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 whitespace-nowrap"
            >
              <Plus className="w-3 h-3" />
              <span>Add</span>
            </button>
          </div>

          {/* Right: Indicators, Go to Latest, Scripts, Panel Toggle & Fullscreen */}
          <div className="flex flex-wrap items-center gap-1 ml-auto">
            <button
              type="button"
              onClick={() => setShowIndicatorsMenu(prev => !prev)}
              title="Toggle chart indicators (Hilega-Milega, Supertrend)"
              className={`h-7 px-2 rounded-md font-mono text-[10.5px] font-bold flex items-center gap-1 border transition whitespace-nowrap shrink-0 ${
                showIndicatorsMenu || activeIndicatorsCount > 0
                  ? 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/50'
                  : 'bg-white dark:bg-[#0b0d11] hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Indicators{activeIndicatorsCount > 0 ? ` (${activeIndicatorsCount})` : ''}</span>
            </button>

            <button
              type="button"
              onClick={() => updateActiveViewport(cur => ({ ...cur, panOffsetFromRight: 0 }))}
              title="Recenter Chart to Latest Confirmed Brick"
              className={`h-7 px-2 rounded-md font-mono text-[10px] font-extrabold flex items-center gap-1 border transition whitespace-nowrap shrink-0 ${
                activePan > 0
                  ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-400/70'
                  : 'bg-white dark:bg-[#0b0d11] hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-700 dark:text-slate-300 border-gray-200 dark:border-[#1f242d]'
              }`}
            >
              <RotateCcw className="w-3 h-3 text-amber-600 dark:text-amber-400" />
              <span className="hidden sm:inline">Go to Latest</span>
            </button>

            {!chartFullscreen && (
              <button
                type="button"
                onClick={() => setShowScriptsDrawer(prev => !prev)}
                className={`h-7 px-2 rounded-md text-[11px] font-mono font-bold hidden md:flex items-center gap-1 border transition whitespace-nowrap shrink-0 ${
                  showScriptsDrawer
                    ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/50'
                    : 'bg-white dark:bg-[#0b0d11] text-gray-700 dark:text-slate-300 border-gray-200 dark:border-[#1f242d] hover:bg-gray-100 dark:hover:bg-slate-800'
                }`}
                title="Show or collapse Strategy Scripts & Exporter"
              >
                <FileCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden xl:inline">Scripts</span>
              </button>
            )}

            {/* Desktop Right Panel Collapse/Expand Button */}
            <button
              type="button"
              onClick={() => setShowRightPanelDesktop(prev => !prev)}
              className={`h-7 px-2 rounded-md font-mono text-[11px] font-bold hidden lg:flex items-center gap-1 border transition whitespace-nowrap shrink-0 ${
                showRightPanelDesktop
                  ? 'bg-blue-50 dark:bg-cyan-500/15 text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-500/40'
                  : 'bg-white dark:bg-[#0b0d11] text-gray-700 dark:text-slate-300 border-gray-200 dark:border-[#1f242d] hover:bg-gray-100 dark:hover:bg-slate-800'
              }`}
              title={showRightPanelDesktop ? 'Collapse Right Panel for Maximum Chart Width' : 'Expand Right Strategy Panel'}
            >
              {showRightPanelDesktop ? (
                <PanelRightClose className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
              )}
              <span className="hidden xl:inline">{showRightPanelDesktop ? 'Panel' : 'Show Panel'}</span>
            </button>

            {/* iPad / iPhone Slide-Over Right Panel Button */}
            <button
              type="button"
              onClick={() => setShowMobileRightDrawer(prev => !prev)}
              className={`h-7 px-2 rounded-md font-mono text-[11px] font-bold flex lg:hidden items-center gap-1 border transition whitespace-nowrap shrink-0 ${
                showMobileRightDrawer
                  ? 'bg-blue-50 dark:bg-cyan-500/20 text-blue-700 dark:text-cyan-300 border-blue-300 dark:border-cyan-400/60'
                  : 'bg-white dark:bg-[#0b0d11] text-blue-700 dark:text-cyan-300 border-gray-200 dark:border-[#1f242d] hover:bg-gray-100 dark:hover:bg-slate-800'
              }`}
              title="Open Instrument & Strategy Panel"
            >
              <Sliders className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
              <span>Panel</span>
            </button>

            {/* TOP-RIGHT INSIDE-CHART FULLSCREEN / EXIT FULLSCREEN CONTROL */}
            <button
              type="button"
              onClick={() => setChartFullscreen(prev => !prev)}
              aria-label={chartFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              title={chartFullscreen ? 'Exit Fullscreen (Esc)' : 'Expand Chart to Fullscreen'}
              className={`h-7 px-2 rounded-md font-mono text-[11px] font-extrabold flex items-center gap-1 border transition whitespace-nowrap shrink-0 touch-manipulation ${
                chartFullscreen
                  ? 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 text-amber-800 dark:text-amber-200 border-amber-300 dark:border-amber-400/70'
                  : 'bg-gray-100 hover:bg-gray-200 dark:bg-slate-800/90 dark:hover:bg-slate-700 text-gray-900 dark:text-slate-100 border-gray-300 dark:border-slate-700'
              }`}
            >
              {chartFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5 text-amber-700 dark:text-amber-300" />
                  <span>Exit</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">Fullscreen</span>
                </>
              )}
            </button>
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
          <div className="bg-emerald-50 dark:bg-emerald-950/40 border-b border-emerald-300 dark:border-emerald-500/40 px-3 py-1 font-mono text-[11px] text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2 shrink-0">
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
          <div className="bg-rose-50 dark:bg-rose-950/70 border-b border-rose-300 dark:border-rose-500/60 px-3 py-1.5 font-mono text-[11px] text-rose-900 dark:text-rose-100 flex items-center justify-between gap-2 shrink-0">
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
          <div className="bg-indigo-50/70 dark:bg-[#050608] border-b border-indigo-200 dark:border-indigo-500/30 px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] shrink-0">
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
          <div className="border-b-2 border-rose-500 bg-rose-50 dark:bg-rose-950/60 px-3 py-2 font-mono text-xs text-rose-900 dark:text-rose-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <div>
                <div className="font-extrabold text-rose-700 dark:text-rose-300">
                  HIGH-PRIORITY PROTECTION ALERT — UNPROTECTED LIVE POSITION
                </div>
                <div className="text-[11px]">
                  {symPositions.find(p => p.protectionAlert)?.protectionAlert ||
                    'A pending order filled but contingent Stop-Loss / Take-Profit could not be verified on Capital.com.'}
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
          <div className="border-b border-blue-200 dark:border-blue-500/40 bg-gray-50 dark:bg-[#080d1a] px-3 py-2.5 font-mono text-xs space-y-2.5 shrink-0">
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
          <div className="border-b border-emerald-300 dark:border-emerald-500/45 bg-emerald-50 dark:bg-[#071512] px-3 py-2 font-mono text-xs space-y-1.5 shrink-0">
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
                    r.lot1.status === 'ACCEPTED'
                      ? 'bg-white dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                      : 'bg-white dark:bg-rose-950/30 border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  Leg 1 ({r.direction} 1): {r.lot1.status} · {r.lot1.size} Lots @ ${r.lot1.entry} | TP: ${r.lot1.tp}
                </div>
                <div className="px-2 py-1 rounded border bg-white dark:bg-cyan-950/30 border-blue-200 dark:border-cyan-500/40 text-blue-800 dark:text-cyan-300">
                  Leg 2 ({r.direction} 2): Midpoint ${r.lot2.entry} | TP: None (1-Rev Brick Exit)
                </div>
              </div>
            ))}
          </div>
        )}

        {/* ===================================================================
            MAXIMIZED CHART BODY: LEFT TOOLBAR + CANVAS + ZOOM DOCK + TUNER
           =================================================================== */}
        <div className="flex-1 flex flex-row min-h-0">
          <div className="flex-1 flex flex-col min-w-0 min-h-0 renko-chart-surface">
            {/* Compact Top Brick Inspector + Active Drawing Status Strip */}
            <div className="bg-gray-50/95 dark:bg-[#050608]/95 border-b border-gray-200 dark:border-[#1f242d] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-xs shrink-0">
              {toolBannerText ? (
                <div className="flex items-center gap-2 text-blue-700 dark:text-cyan-200 font-bold">
                  <span>{toolBannerText}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTool('pointer');
                      setPendingAnchor(null);
                      setHoverAnchor(null);
                      setTextDraft(null);
                    }}
                    className="px-2 py-0.5 rounded bg-gray-200 hover:bg-gray-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-900 dark:text-slate-100 text-[11px]"
                  >
                    Done
                  </button>
                </div>
              ) : hoveredBrick ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                  <span className="text-blue-700 dark:text-cyan-300 font-bold">
                    #{hoveredBrick.index} ({hoveredBrick.time})
                  </span>
                  <span className={`font-extrabold ${hoveredBrick.direction === 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {hoveredBrick.direction === 1
                      ? `▲ GREEN (#${brickRunMeta[hoveredBrick.index]?.runCount || 1})`
                      : `▼ RED (#${brickRunMeta[hoveredBrick.index]?.runCount || 1})`}
                  </span>
                  <span className="text-gray-600 dark:text-slate-300">
                    O: <strong className="text-gray-900 dark:text-white">${fmtPrice(hoveredBrick.open, activeSymbol.tick)}</strong>
                  </span>
                  <span className="text-gray-600 dark:text-slate-300">
                    C: <strong className="text-gray-900 dark:text-white">${fmtPrice(hoveredBrick.close, activeSymbol.tick)}</strong>
                  </span>
                  {activeSymbol.formingBrick && (
                    <span className="text-amber-700 dark:text-amber-300">
                      · Forming: <strong>{activeSymbol.formingBrick.progressPct}%</strong> ($
                      {fmtPrice(activeSymbol.formingBrick.close, activeSymbol.tick)})
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-gray-500 dark:text-slate-300">
                  Drag to pan · Pinch or bottom buttons to zoom · Double-tap or right-click for limit order ticket
                </span>
              )}

              <div className="flex items-center gap-3 text-gray-600 dark:text-slate-300 tabular-nums ml-auto">
                {pickingChartLimitPrice && (
                  <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 font-extrabold text-[11px]">
                    Click chart price level to set Limit Price
                  </span>
                )}
                {(crosshairEnabled || activeTool === 'crosshair') && crosshairPos && (
                  <span className="text-blue-700 dark:text-cyan-300 font-bold">
                    Cursor: ${fmtPrice(crosshairPos.price, activeSymbol.tick)} (
                    {crosshairPos.price >= activeSymbol.cmp ? '+' : ''}
                    {((crosshairPos.price - activeSymbol.cmp) / bs).toFixed(1)}B)
                  </span>
                )}
                <span className="text-[11px] font-semibold text-gray-600 dark:text-slate-300">
                  Bricks #{visibleBricks[0]?.index || 1}–#{visibleBricks[visibleBricks.length - 1]?.index || 1} ({visibleBricks.length}/{totalBricksCount})
                </span>
              </div>
            </div>

            {/* Middle Row: TradingView-Style Left Toolbar + Interactive Plot Canvas */}
            <div className="flex-1 flex min-h-0 relative">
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
                      className={`px-3 py-1 rounded-lg font-mono text-[11px] font-bold shadow-2xl border backdrop-blur-md whitespace-nowrap ${
                        modifyingDealKey
                          ? 'bg-cyan-950/95 text-cyan-200 border-cyan-400/60'
                          : chartToast?.ok
                          ? 'bg-emerald-950/95 text-emerald-200 border-emerald-400/60'
                          : 'bg-rose-950/95 text-rose-200 border-rose-400/70'
                      }`}
                    >
                      {modifyingDealKey
                        ? 'MODIFICATION PENDING: Syncing level with Capital.com...'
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
                    className="absolute z-50 -translate-x-1/2 -translate-y-1/2 bg-white/95 dark:bg-[#0b0d11]/98 border border-amber-400 dark:border-amber-400/70 rounded-xl p-2 shadow-2xl font-mono text-xs flex items-center gap-1.5 backdrop-blur-md"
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
                    className="absolute z-45 rounded-xl bg-white/95 dark:bg-[#0b0d11]/98 border border-blue-400 dark:border-blue-500/70 shadow-2xl p-3 font-mono text-xs space-y-2 backdrop-blur-md w-72 sm:w-80"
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
                    className="absolute z-50 w-72 sm:w-80 rounded-xl bg-white/95 dark:bg-[#0b0d11]/98 border border-blue-400 dark:border-blue-500/70 shadow-2xl p-3 font-mono text-xs space-y-2 backdrop-blur-md"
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
                              ? `DEPLOY 2-LEG LONG (${totalMarginPct}%)`
                              : `DEPLOY 2-LEG SHORT (${totalMarginPct}%)`}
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
                    className="absolute top-3 left-3 z-35 bg-white/95 dark:bg-[#0b0d11]/95 border border-gray-200 dark:border-[#2a3140] rounded-xl p-3 font-mono text-xs backdrop-blur-md shadow-2xl max-w-xs space-y-1.5 pointer-events-auto"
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
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">ATR(5) 23h:</span>{' '}
                        <strong className="text-amber-700 dark:text-amber-300">${fmtPrice(activeSymbol.atr23h, activeSymbol.tick)}</strong>
                      </div>
                      <div>
                        <span className="text-gray-500 dark:text-slate-400 text-[10px]">Brick (ATR/5):</span>{' '}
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

                {/* PLOT AREA + GRID + OVERLAP-FREE RENKO BRICKS (Shares exact left-0 right-20 sm:right-24 with Drawings & Crosshair) */}
                <div
                  ref={plotAreaRef}
                  className="absolute inset-y-0 left-0 right-20 sm:right-24 pointer-events-none border-r border-gray-200 dark:border-[#1f242d] overflow-hidden"
                >
                  {/* Crisp 1px Horizontal Price Grid Lines */}
                  {yGridTicks.map((t, idx) => (
                    <div
                      key={idx}
                      style={{ top: `${t.yPct}%` }}
                      className="absolute left-0 right-0 border-b border-gray-200/80 dark:border-slate-800/45"
                    />
                  ))}

                  {/* Vertical Brick Grid Columns (Time stamps rendered cleanly in dedicated bottom X-axis ruler) */}
                  {visibleBricks.map((b, idx) => {
                    const stride = Math.max(4, Math.ceil(visibleBricks.length / 7));
                    if (idx % stride !== 0) return null;
                    const cx = brickIndexToPlotXPct(b.index);
                    return (
                      <div
                        key={`vgrid-${b.index}`}
                        style={{ left: `${cx}%` }}
                        className="absolute top-0 bottom-0 border-l border-gray-200/70 dark:border-slate-800/35"
                      />
                    );
                  })}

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

                  {/* Overlap-Free Renko Bricks (Supports 10 to 500+ Bricks Simultaneously) */}
                  {visibleBricks.map((brick, i) => {
                    const slotLeftPct = 1 + i * plotSlotWidthPct + plotSlotWidthPct * 0.08;
                    const topVal = Math.max(brick.open, brick.close);
                    const botVal = Math.min(brick.open, brick.close);
                    const topPct = priceToYPercent(topVal);
                    const botPct = priceToYPercent(botVal);
                    const heightPct = Math.max(1.8, botPct - topPct);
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

                    const is3D = chartDimension === '3d';
                    const brickThemeClass = is3D
                      ? isGreen
                        ? 'renko-brick-3d renko-brick-3d-bull'
                        : 'renko-brick-3d renko-brick-3d-bear'
                      : isGreen
                      ? 'renko-brick-2d renko-brick-2d-bull'
                      : 'renko-brick-2d renko-brick-2d-bear';

                    return (
                      <div
                        key={brick.index}
                        onMouseEnter={() => setHoveredBrickIdx(brick.index)}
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
                              className={`px-2 py-0.5 rounded text-[10px] font-mono font-extrabold whitespace-nowrap shadow border ${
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
                            } text-[10px] font-mono font-extrabold pointer-events-none`}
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
                      const slotLeftPct =
                        1 + visibleBricks.length * plotSlotWidthPct + plotSlotWidthPct * 0.08;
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
                            <span className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 rounded bg-amber-100 dark:bg-amber-500/25 border border-amber-400 dark:border-amber-400/60 text-amber-800 dark:text-amber-200 font-mono text-[10px] font-bold whitespace-nowrap tabular-nums">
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
                  className="absolute inset-y-0 right-0 w-20 sm:w-24 bg-white/95 dark:bg-[#050608]/95 z-10 border-l border-gray-200 dark:border-[#1f242d] cursor-ns-resize select-none overflow-hidden touch-none"
                >
                  {yGridTicks.map((t, idx) => {
                    const collidesWithCMP = Math.abs(priceToYPercent(activeSymbol.cmp) - t.yPct) < 3.5;
                    const collidesWithCrosshair =
                      (crosshairEnabled || activeTool === 'crosshair') &&
                      crosshairPos !== null &&
                      Math.abs(crosshairPos.yPct - t.yPct) < 3.5;
                    if (collidesWithCMP || collidesWithCrosshair) return null;
                    return (
                      <span
                        key={idx}
                        style={{ top: `${t.yPct}%` }}
                        className="absolute left-2 -translate-y-1/2 text-[10px] sm:text-[10.5px] font-mono font-medium text-gray-600 dark:text-slate-400 tabular-nums whitespace-nowrap pointer-events-none"
                      >
                        ${fmtPrice(t.val, activeSymbol.tick)}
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
                      <span className="font-mono text-[10px] sm:text-[10.5px] px-1.5 py-0.5 rounded bg-blue-700 dark:bg-cyan-950/95 text-white dark:text-cyan-200 border border-blue-600 dark:border-cyan-400/75 font-extrabold shadow-lg tabular-nums whitespace-nowrap">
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

                  return (
                    <React.Fragment key={lvl.id}>
                      {isDraggable || lvl.shortRole ? (
                        <div
                          style={{
                            top: `${lvl.trueYPct}%`,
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
                            className={`absolute left-1/3 -translate-x-1/2 inline-flex items-center rounded border text-[11px] font-mono font-extrabold whitespace-nowrap shadow-lg tabular-nums overflow-hidden ${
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
                              {lvl.pillTitle || lvl.shortRole || lvl.label.split(' ')[0]}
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
                        <div
                          style={{ top: `${lvl.trueYPct}%` }}
                          className={`absolute left-2 right-20 sm:right-24 ${lvl.lineClass} z-15 pointer-events-none flex items-center`}
                        >
                          {!lvl.isCmp && (
                            <span
                              className={`ml-2 -translate-y-1/2 px-2 py-0.5 rounded text-[10px] sm:text-[10.5px] font-mono font-extrabold whitespace-nowrap tabular-nums shadow ${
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
                            className={`font-mono text-[10px] sm:text-[10.5px] px-1.5 py-0.5 rounded text-right tabular-nums whitespace-nowrap inline-flex items-center gap-0.5 ${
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

              {/* Dedicated Crisp Bottom X-Axis Brick & Timestamp Ruler (Zero Edge Clipping) */}
              <div className="h-6 shrink-0 flex bg-white/98 dark:bg-[#050608]/98 border-t border-gray-200 dark:border-[#1f242d] select-none pointer-events-none">
                <div className="flex-1 relative overflow-hidden">
                  {visibleBricks.map((b, idx) => {
                    const stride = Math.max(4, Math.ceil(visibleBricks.length / 7));
                    if (idx % stride !== 0) return null;
                    const cx = brickIndexToPlotXPct(b.index);
                    if (cx < 2 || cx > 98) return null;
                    const alignClass =
                      cx < 8 ? 'translate-x-0' : cx > 92 ? '-translate-x-full' : '-translate-x-1/2';
                    return (
                      <span
                        key={`xaxis-${b.index}`}
                        style={{ left: `${cx}%` }}
                        className={`absolute top-1/2 -translate-y-1/2 ${alignClass} text-[11px] font-mono font-medium text-gray-600 dark:text-slate-300 whitespace-nowrap tabular-nums`}
                      >
                        #{b.index} ({b.time})
                      </span>
                    );
                  })}
                </div>
                <div className="w-20 sm:w-24 shrink-0 border-l border-gray-200 dark:border-[#1f242d] px-1 flex items-center justify-center">
                  <span className="text-[9px] font-mono font-semibold text-gray-500 dark:text-slate-400 uppercase tracking-tight truncate">
                    Price (USD)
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
              onJumpToLatest={() => updateActiveViewport(cur => ({ ...cur, panOffsetFromRight: 0 }))}
            />

            {/* COMPACT MOBILE / IPAD QUICK STATUS BAR (< lg) — Keeps Chart 100% Width While Exposing Key Strategy Levels & Drawer Trigger */}
            <div className="flex lg:hidden items-center justify-between gap-2 px-2.5 py-1 bg-gray-50 dark:bg-[#050608] border-t border-gray-200 dark:border-[#1f242d] font-mono text-[10px] shrink-0 overflow-x-auto no-scrollbar">
              <div className="flex items-center gap-2 whitespace-nowrap tabular-nums">
                <span className="font-extrabold text-gray-900 dark:text-white">{activeSymbol.epic}</span>
                <span className="text-amber-700 dark:text-amber-300 font-bold">${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}</span>
                <span className="text-blue-700 dark:text-cyan-400">Brick ${fmtPrice(activeSymbol.brickSize, activeSymbol.tick)}</span>
                <span className="text-gray-600 dark:text-slate-400">
                  {isBullTrend ? `BUY1 $${fmtPrice(displayBuy1, activeSymbol.tick)}` : `SELL1 $${fmtPrice(displaySell1, activeSymbol.tick)}`}
                </span>
                <span className="text-rose-600 dark:text-rose-400">SL ${fmtPrice(activeRevStopLoss, activeSymbol.tick)}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowMobileRightDrawer(true)}
                className="px-2 py-0.5 rounded bg-blue-50 dark:bg-cyan-500/15 border border-blue-300 dark:border-cyan-500/40 text-blue-700 dark:text-cyan-300 font-bold whitespace-nowrap shrink-0 flex items-center gap-1"
              >
                <Sliders className="w-3 h-3" />
                <span>Strategy &amp; Levels</span>
              </button>
            </div>
          </div>

          {/* COMPACT 10-SECTION RIGHT-SIDE PANEL (Desktop Permanent/Collapsible Dock + iPad/iPhone Slide-Over Sheet) */}
          {(() => {
            const renderCompactRightPanelContent = (isMobileSheet: boolean) => (
              <div className="space-y-2 font-mono text-xs">
                {/* Mobile Sheet Header */}
                {isMobileSheet && (
                  <div className="flex items-center justify-between pb-1.5 border-b border-gray-200 dark:border-[#1f242d]">
                    <span className="text-xs font-extrabold text-blue-700 dark:text-cyan-300 uppercase tracking-wider">
                      Instrument &amp; Renko Strategy Panel
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMobileRightDrawer(false)}
                      className="px-2 py-0.5 rounded bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-800 dark:text-slate-200 text-xs font-bold"
                    >
                      Close ✕
                    </button>
                  </div>
                )}

                {/* CARD A: SECTIONS 1–9 (Instrument, CMP, Bid/Ask, ATR/Brick, Signal, Levels, SL/TP, Positions, Margin, Mode) */}
                <div className="rounded-xl p-2.5 bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] space-y-2 shadow-xs dark:shadow-none">
                  {/* Section 1 & 9: Selected Instrument, Data Source & MANUAL/AUTO Execution Mode */}
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-7 h-7 rounded-lg flex items-center justify-center font-mono font-bold text-[10px] tracking-wider shrink-0 border ${activeMeta.tagClass}`}
                      >
                        {activeMeta.tag}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-extrabold text-gray-900 dark:text-white tracking-tight leading-none">
                            {activeSymbol.epic}
                          </span>
                          {activeSymbol.dataSource === 'CAPITAL' ? (
                            <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30">
                              LIVE
                            </span>
                          ) : activeSymbol.dataSource === 'YAHOO' ? (
                            <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-amber-50 dark:bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-500/40">
                              FALLBACK
                            </span>
                          ) : (
                            <span className="text-[8px] font-bold px-1 py-0.5 rounded bg-blue-50 dark:bg-cyan-500/15 text-blue-700 dark:text-cyan-300 border border-blue-200 dark:border-cyan-500/40">
                              CACHED SEED
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-gray-500 dark:text-slate-400 font-sans truncate">
                          {activeMeta.subtitle}
                        </div>
                      </div>
                    </div>

                    {/* Exact Capital.com-style Oval Sliding Toggle Switch for MANUAL / AUTO (matches Dark/Light theme switch) */}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={isAuto}
                      aria-label={isAuto ? `Switch ${activeSymbol.epic} to MANUAL mode` : `Switch ${activeSymbol.epic} to AUTO mode`}
                      title={
                        isAuto
                          ? `${activeSymbol.epic} is in AUTO mode — slide left for MANUAL`
                          : `${activeSymbol.epic} is in MANUAL mode — slide right to activate AUTO`
                      }
                      disabled={switchingMode}
                      onClick={() => void handleSlideExecutionMode(!isAuto)}
                      className={`relative inline-flex items-center w-[128px] h-[30px] p-[3px] rounded-full border transition-colors cursor-pointer shrink-0 select-none disabled:opacity-60 ${
                        'bg-[#fafafa] border-[#d8cfc8] hover:border-[#b07d56] dark:bg-[#12151c] dark:border-[#2d3440] dark:hover:border-[#b07d56]'
                      }`}
                    >
                      {/* Sliding Pill Knob (Warm Bronze on MANUAL, Emerald on AUTO) */}
                      <span
                        aria-hidden="true"
                        className={`absolute top-[3px] left-[3px] w-[60px] h-[22px] rounded-full shadow-xs transition-transform duration-200 ease-out ${
                          isAuto
                            ? 'translate-x-[60px] bg-emerald-600'
                            : 'translate-x-0 bg-[#b07d56]'
                        }`}
                      />
                      <span className="relative z-10 grid grid-cols-2 w-full text-[10px] font-bold tracking-wide leading-none text-center">
                        <span
                          className={`transition-colors duration-200 ${
                            !isAuto ? 'text-white' : 'text-gray-500 dark:text-slate-400'
                          }`}
                        >
                          MANUAL
                        </span>
                        <span
                          className={`transition-colors duration-200 ${
                            isAuto ? 'text-white' : 'text-gray-500 dark:text-slate-400'
                          }`}
                        >
                          AUTO
                        </span>
                      </span>
                    </button>
                  </div>

                  {/* Section 1, 2 & 3: Current Market Price, Bid/Ask, ATR(23h) & Renko Brick Size */}
                  <div
                    className={`rounded-lg bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] p-2.5 transition-colors ${
                      flashDir === 'up' ? 'animate-flash-up' : flashDir === 'down' ? 'animate-flash-down' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <div>
                        <div className="text-[10.5px] uppercase tracking-wider text-gray-500 dark:text-slate-300 font-semibold">
                          CURRENT MARKET PRICE
                        </div>
                        <div className="flex items-baseline gap-1.5 mt-0.5">
                          <span className="text-lg font-extrabold text-gray-900 dark:text-white tracking-tight tabular-nums leading-none">
                            ${fmtPrice(activeSymbol.cmp, activeSymbol.tick)}
                          </span>
                          <span
                            className={`text-xs font-bold tabular-nums ${
                              (activeSymbol.change24h || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {(activeSymbol.change24h || 0) >= 0 ? '+' : ''}
                            {(activeSymbol.change24h || 0).toFixed(2)}%
                          </span>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-bold border shrink-0 ${
                          isBullTrend
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-500/45'
                            : 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-300 dark:border-rose-500/45'
                        }`}
                      >
                        {isBullTrend
                          ? `↗ BULL (${activeSymbol.greenRun || 1}G)`
                          : `↘ BEAR (${activeSymbol.redRun || 1}R)`}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 mt-2 pt-2 border-t border-gray-200 dark:border-[#1f242d] text-[11px] text-gray-600 dark:text-slate-300 tabular-nums">
                      <div>
                        Bid: <span className="text-gray-900 dark:text-white font-semibold">${fmtPrice(activeSymbol.bid || activeSymbol.cmp, activeSymbol.tick)}</span>
                      </div>
                      <div className="text-right">
                        Ask: <span className="text-gray-900 dark:text-white font-semibold">${fmtPrice(activeSymbol.ask || activeSymbol.cmp, activeSymbol.tick)}</span>
                      </div>
                      <div>
                        ATR({activeSymbol.config.atrLen}):{' '}
                        <strong className="text-gray-900 dark:text-white">${fmtPrice(activeSymbol.atr23h, activeSymbol.tick)}</strong>
                      </div>
                      <div className="text-right">
                        Brick (/{activeSymbol.config.atrDiv}):{' '}
                        <strong className="text-blue-700 dark:text-cyan-300">${fmtPrice(activeSymbol.brickSize, activeSymbol.tick)}</strong>
                      </div>
                    </div>
                  </div>

                  {/* Section 4, 5 & 6: Signal Status, Qualification Progress, Buy 1/2 or Sell 1/2, Reversal SL & Target TP */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] px-0.5">
                      <span className="text-gray-600 dark:text-slate-300">Signal Qualification:</span>
                      {hasActivePos || isFrozen ? (
                        <span className="text-amber-700 dark:text-amber-300 font-extrabold flex items-center gap-1">
                          <Lock className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                          <span>FROZEN ({activeSymbol.activeSide || (isBullTrend ? 'BUY' : 'SELL')})</span>
                        </span>
                      ) : isQualified ? (
                        <span className={`font-extrabold ${isBullTrend ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          ✓ QUALIFIED {isBullTrend ? 'LONG (2/2)' : 'SHORT (2/2)'}
                        </span>
                      ) : (
                        <span className="text-gray-900 dark:text-white font-bold">
                          WAITING BRICK ({isBullTrend ? activeSymbol.greenRun % 2 || 1 : activeSymbol.redRun % 2 || 1}/2)
                        </span>
                      )}
                    </div>

                    <div className="rounded-lg bg-gray-50 dark:bg-[#12161f] border border-gray-200 dark:border-[#1f242d] p-1.5 grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                      {isBullTrend ? (
                        <>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">BUY 1 (5B TP):</span>
                            <strong className="text-emerald-600 dark:text-emerald-400 whitespace-nowrap">${fmtPrice(displayBuy1, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              {isAuto ? 'BUY 2 (NO TP):' : 'BUY 2 (5B TP):'}
                            </span>
                            <strong className="text-blue-700 dark:text-cyan-300 whitespace-nowrap">${fmtPrice(displayBuy2, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-rose-700 dark:text-rose-300 whitespace-nowrap">
                              {isAuto ? `1R EXIT${activeSymbol.config.useSupertrend ? '+ST' : ''}:` : 'REV SL (1R):'}
                            </span>
                            <strong className="text-rose-600 dark:text-rose-400 whitespace-nowrap">${fmtPrice(activeRevStopLoss, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              {isAuto ? 'BUY 1 TP (5B):' : 'L1/L2 TP (5B):'}
                            </span>
                            <strong className="text-amber-700 dark:text-amber-300 whitespace-nowrap">${fmtPrice(displayLongTp, activeSymbol.tick)}</strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">SELL 1 (5B TP):</span>
                            <strong className="text-rose-600 dark:text-rose-400 whitespace-nowrap">${fmtPrice(displaySell1, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              {isAuto ? 'SELL 2 (NO TP):' : 'SELL 2 (5B TP):'}
                            </span>
                            <strong className="text-blue-700 dark:text-cyan-300 whitespace-nowrap">${fmtPrice(displaySell2, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-rose-700 dark:text-rose-300 whitespace-nowrap">
                              {isAuto ? `1G EXIT${activeSymbol.config.useSupertrend ? '+ST' : ''}:` : 'REV SL (1G):'}
                            </span>
                            <strong className="text-rose-600 dark:text-rose-400 whitespace-nowrap">${fmtPrice(activeRevStopLoss, activeSymbol.tick)}</strong>
                          </div>
                          <div className="bg-white dark:bg-[#050608] px-2 py-1.5 rounded border border-gray-200 dark:border-[#1f242d] flex items-center justify-between gap-1">
                            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">
                              {isAuto ? 'SELL 1 TP (5B):' : 'L1/L2 TP (5B):'}
                            </span>
                            <strong className="text-amber-700 dark:text-amber-300 whitespace-nowrap">${fmtPrice(displayShortTp, activeSymbol.tick)}</strong>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Section 7 & 8: Margin Allocation <-> Lot Size Slide Switch Card */}
                  {(() => {
                    const isLotSizeMode = activeSymbol.config.allocationMode === 'lot';
                    const minLot =
                      activeSymbol.brokerSpecs?.minDealSize || activeSymbol.minDealSize || 0.01;
                    const stepLot =
                      activeSymbol.brokerSpecs?.minSizeIncrement ||
                      activeSymbol.dealSizeIncrement ||
                      minLot;
                    const maxLot =
                      activeSymbol.brokerSpecs?.maxDealSize || activeSymbol.maxDealSize || 10000;
                    const lotDecimals =
                      stepLot < 0.001 ? 4 : stepLot < 0.01 ? 3 : stepLot < 0.1 ? 2 : stepLot < 1 ? 1 : 0;
                    const snapLotVal = (raw: number) => {
                      const clamped = Math.min(maxLot, Math.max(minLot, raw));
                      return Number((Math.round(clamped / stepLot) * stepLot).toFixed(lotDecimals));
                    };

                    const fallbackLot = computeDefaultAuthoritativeQty(activeSymbol);
                    const currentLot1 =
                      activeSymbol.config.lot1Size > 0
                        ? activeSymbol.config.lot1Size
                        : activeSymbol.diagnostics?.proposedQtyLeg1 || fallbackLot;
                    const currentLot2 =
                      activeSymbol.config.lot2Size > 0
                        ? activeSymbol.config.lot2Size
                        : activeSymbol.diagnostics?.proposedQtyLeg2 || currentLot1;

                    const lotMultipliers = [1, 2, 5, 10, 25];
                    const lotPresets = lotMultipliers.map(mult => snapLotVal(minLot * mult));

                    const specs = activeSymbol.brokerSpecs;
                    const marginFactorPct =
                      specs?.marginFactorPct && specs.marginFactorPct > 0 ? specs.marginFactorPct : 0;
                    const lotSizeMult = specs?.lotSize && specs.lotSize > 0 ? specs.lotSize : 0;
                    const refPx = activeSymbol.ask || activeSymbol.cmp || 0;
                    const marginPerLotUnitUsd =
                      marginFactorPct > 0 && lotSizeMult > 0 && refPx > 0
                        ? refPx * lotSizeMult * (marginFactorPct / 100)
                        : 0;
                    const estTwoLegLotMarginUsd = Number(
                      ((currentLot1 + currentLot2) * marginPerLotUnitUsd).toFixed(2)
                    );
                    const availMarginUsd =
                      activeSymbol.diagnostics?.availableMargin ??
                      portfolios[0]?.availableMargin ??
                      0;

                    return (
                      <div className="rounded-xl border border-indigo-200/90 dark:border-indigo-500/30 bg-indigo-50/35 dark:bg-[#0f131d] p-2.5 space-y-2">
                        {/* Header with Title & Oval Slide Switch (MARGIN <-> LOT SIZE) */}
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5 text-indigo-950 dark:text-indigo-200 font-extrabold text-xs min-w-0">
                            <Sliders className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            <span className="truncate">
                              {isLotSizeMode ? 'Lot Size Allocation' : 'Margin Allocation'}
                            </span>
                          </div>

                          {/* Oval Sliding Switch: MARGIN | LOT SIZE */}
                          <button
                            type="button"
                            role="switch"
                            aria-checked={isLotSizeMode}
                            title={
                              isLotSizeMode
                                ? 'Currently in LOT SIZE mode — slide left for Margin Allocation (%)'
                                : 'Currently in MARGIN Allocation (%) mode — slide right to set Order Lot 1 & Lot 2 Sizes'
                            }
                            onClick={() => {
                              const nextMode = isLotSizeMode ? 'margin' : 'lot';
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                allocationMode: nextMode,
                                lot1Size: currentLot1,
                                lot2Size: currentLot2,
                              });
                            }}
                            className="relative inline-flex items-center w-[134px] h-[26px] p-[2px] rounded-full border transition-colors cursor-pointer shrink-0 select-none bg-[#fafafa] border-[#d8cfc8] hover:border-indigo-400 dark:bg-[#12151c] dark:border-[#2d3440] dark:hover:border-indigo-400"
                          >
                            <span
                              aria-hidden="true"
                              className={`absolute top-[2px] left-[2px] w-[64px] h-[20px] rounded-full shadow-2xs transition-transform duration-200 ease-out ${
                                isLotSizeMode
                                  ? 'translate-x-[64px] bg-indigo-600'
                                  : 'translate-x-0 bg-[#b07d56]'
                              }`}
                            />
                            <span className="relative z-10 grid grid-cols-2 w-full text-[9.5px] font-extrabold tracking-wide leading-none text-center">
                              <span
                                className={`transition-colors duration-200 ${
                                  !isLotSizeMode ? 'text-white' : 'text-gray-500 dark:text-slate-400'
                                }`}
                              >
                                MARGIN
                              </span>
                              <span
                                className={`transition-colors duration-200 ${
                                  isLotSizeMode ? 'text-white' : 'text-gray-500 dark:text-slate-400'
                                }`}
                              >
                                LOT SIZE
                              </span>
                            </span>
                          </button>
                        </div>

                        {!isLotSizeMode ? (
                          <>
                            {/* MARGIN ALLOCATION MODE: 1%, 2%, 5%, 10%, 25% Presets */}
                            <div className="grid grid-cols-5 gap-1.5 text-[11px] tabular-nums">
                              {[1, 2, 5, 10, 25].map(preset => {
                                const isSelected = Math.abs(totalMarginPct - preset) < 0.01;
                                return (
                                  <button
                                    key={preset}
                                    type="button"
                                    onClick={() => {
                                      const half = Number((preset / 2).toFixed(2));
                                      setTempMargin1(String(half));
                                      setTempMargin2(String(half));
                                      onUpdateSymbolConfig(activeSymbol.epic, {
                                        allocationMode: 'margin',
                                        lot1MarginPct: half,
                                        lot2MarginPct: half,
                                      });
                                      void commitMaxMarginCapUsd(maxCapInput, preset);
                                    }}
                                    className={`py-1.5 rounded-lg text-center transition cursor-pointer ${
                                      isSelected
                                        ? 'bg-amber-100/90 dark:bg-amber-500/20 border-2 border-amber-400 dark:border-amber-400 text-amber-900 dark:text-amber-300 font-extrabold shadow-2xs'
                                        : 'bg-white hover:bg-gray-50 dark:bg-[#151a26] dark:hover:bg-[#1b2232] border border-gray-200 dark:border-[#262e3f] text-gray-800 dark:text-slate-200 font-bold'
                                    }`}
                                  >
                                    {preset}%
                                  </button>
                                );
                              })}
                            </div>

                            {/* Maximum Margin Cap (USD) & Order Allocation Row */}
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <div>
                                <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 font-medium mb-1">
                                  Maximum Margin Cap (USD)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  step={1}
                                  value={maxCapInput}
                                  onFocus={() => {
                                    isEditingCapRef.current = true;
                                  }}
                                  onChange={e => setMaxCapInput(e.target.value)}
                                  onBlur={e => {
                                    isEditingCapRef.current = false;
                                    void commitMaxMarginCapUsd(e.target.value, totalMarginPct);
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      isEditingCapRef.current = false;
                                      void commitMaxMarginCapUsd(
                                        (e.target as HTMLInputElement).value,
                                        totalMarginPct
                                      );
                                      (e.target as HTMLInputElement).blur();
                                    }
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0b0e14] border border-gray-300 dark:border-[#283042] text-gray-900 dark:text-white font-extrabold text-xs tabular-nums focus:outline-none focus:border-indigo-500"
                                />
                              </div>

                              <div>
                                <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 font-medium mb-1">
                                  Order Allocation
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMarginEpic(
                                      editingMarginEpic === activeSymbol.epic ? null : activeSymbol.epic
                                    );
                                    setTempMargin1(String(m1));
                                    setTempMargin2(String(m2));
                                  }}
                                  title="Click to edit custom Leg 1 + Leg 2 margin percentage"
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-indigo-100/70 hover:bg-indigo-100 dark:bg-indigo-950/45 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-500/35 text-indigo-950 dark:text-indigo-200 font-extrabold text-xs text-left tabular-nums transition cursor-pointer"
                                >
                                  {totalMarginPct > 0
                                    ? `${Math.round((m1 / totalMarginPct) * 100)}% + ${Math.round(
                                        (m2 / totalMarginPct) * 100
                                      )}%`
                                    : '50% + 50%'}
                                </button>
                              </div>
                            </div>

                            {/* Optional Custom Leg 1 + Leg 2 % Editor */}
                            {editingMarginEpic === activeSymbol.epic && (
                              <div className="flex items-center justify-between gap-1.5 bg-white dark:bg-[#080a0f] border border-indigo-300 dark:border-indigo-500/50 rounded-lg px-2 py-1.5 text-[11px] font-mono">
                                <span className="text-gray-700 dark:text-slate-300">Leg1 + Leg2 %:</span>
                                <div className="flex items-center gap-1">
                                  <input
                                    type="number"
                                    step="0.1"
                                    min="0.1"
                                    max="50"
                                    value={tempMargin1}
                                    onChange={e => setTempMargin1(e.target.value)}
                                    className="w-12 bg-gray-50 dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] rounded px-1 py-0.5 text-emerald-700 dark:text-emerald-400 font-bold text-center"
                                  />
                                  <span className="text-gray-500 dark:text-slate-400">+</span>
                                  <input
                                    type="number"
                                    step="0.1"
                                    min="0.1"
                                    max="50"
                                    value={tempMargin2}
                                    onChange={e => setTempMargin2(e.target.value)}
                                    className="w-12 bg-gray-50 dark:bg-[#12161f] border border-gray-300 dark:border-[#2a3140] rounded px-1 py-0.5 text-blue-700 dark:text-cyan-400 font-bold text-center"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const nextM1 = Math.max(0.1, parseFloat(tempMargin1) || 0.5);
                                      const nextM2 = Math.max(0.1, parseFloat(tempMargin2) || 0.5);
                                      onUpdateSymbolConfig(activeSymbol.epic, {
                                        lot1MarginPct: nextM1,
                                        lot2MarginPct: nextM2,
                                      });
                                      void commitMaxMarginCapUsd(
                                        maxCapInput,
                                        Number((nextM1 + nextM2).toFixed(2))
                                      );
                                      setEditingMarginEpic(null);
                                    }}
                                    className="px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Summary Pill: Margin: 0.5% + 0.5% (1% · Cap $100) | Lots: 0.0001 + 0.0001 */}
                            {(() => {
                              const l1Qty =
                                activeSymbol.diagnostics?.proposedQtyLeg1 ||
                                activeSymbol.config.lot1Size ||
                                fallbackLot;
                              const l2Qty =
                                activeSymbol.diagnostics?.proposedQtyLeg2 ||
                                activeSymbol.config.lot2Size ||
                                fallbackLot;
                              const displayCap =
                                Number(maxCapInput) > 0
                                  ? Number(maxCapInput)
                                  : activeSymbol.diagnostics?.maxMarginAllocationUsd ??
                                    portfolios[0]?.maxMarginAllocationUsd ??
                                    100;
                              return (
                                <div className="rounded-lg bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/35 px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                                  <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-extrabold truncate">
                                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span className="truncate">
                                      Margin: {m1}% + {m2}% ({totalMarginPct}% · Cap ${displayCap})
                                    </span>
                                  </div>
                                  <div className="text-gray-700 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0">
                                    <span className="text-gray-300 dark:text-slate-600 mr-1.5">|</span>
                                    Lots: <strong className="text-gray-900 dark:text-white">{l1Qty} + {l2Qty}</strong>
                                  </div>
                                </div>
                              );
                            })()}
                          </>
                        ) : (
                          <>
                            {/* LOT SIZE MODE: 5 Quick-Select Lot Presets based on Capital.com minDealSize */}
                            <div className="grid grid-cols-5 gap-1.5 text-[11px] tabular-nums">
                              {lotPresets.map(presetLot => {
                                const isSelected =
                                  Math.abs(currentLot1 - presetLot) < stepLot * 0.25 &&
                                  Math.abs(currentLot2 - presetLot) < stepLot * 0.25;
                                return (
                                  <button
                                    key={presetLot}
                                    type="button"
                                    onClick={() => {
                                      setManualQuantity(String(presetLot));
                                      onUpdateSymbolConfig(activeSymbol.epic, {
                                        allocationMode: 'lot',
                                        lot1Size: presetLot,
                                        lot2Size: presetLot,
                                      });
                                    }}
                                    className={`py-1.5 rounded-lg text-center transition cursor-pointer ${
                                      isSelected
                                        ? 'bg-amber-100/90 dark:bg-amber-500/20 border-2 border-amber-400 dark:border-amber-400 text-amber-900 dark:text-amber-300 font-extrabold shadow-2xs'
                                        : 'bg-white hover:bg-gray-50 dark:bg-[#151a26] dark:hover:bg-[#1b2232] border border-gray-200 dark:border-[#262e3f] text-gray-800 dark:text-slate-200 font-bold'
                                    }`}
                                  >
                                    {presetLot}
                                  </button>
                                );
                              })}
                            </div>

                            {/* Editable Order Lot 1 Size & Order Lot 2 Size Inputs */}
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <div>
                                <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 font-medium mb-1">
                                  Order Lot 1 Size (Min {minLot})
                                </label>
                                <input
                                  type="number"
                                  min={minLot}
                                  max={maxLot}
                                  step={stepLot}
                                  value={currentLot1}
                                  onChange={e => {
                                    const raw = parseFloat(e.target.value);
                                    if (!Number.isFinite(raw) || raw <= 0) return;
                                    const snapped = snapLotVal(raw);
                                    setManualQuantity(String(snapped));
                                    onUpdateSymbolConfig(activeSymbol.epic, {
                                      allocationMode: 'lot',
                                      lot1Size: snapped,
                                      lot2Size: currentLot2,
                                    });
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0b0e14] border border-gray-300 dark:border-[#283042] text-gray-900 dark:text-white font-extrabold text-xs tabular-nums focus:outline-none focus:border-indigo-500"
                                />
                              </div>

                              <div>
                                <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 font-medium mb-1">
                                  Order Lot 2 Size (50% Lmt)
                                </label>
                                <input
                                  type="number"
                                  min={minLot}
                                  max={maxLot}
                                  step={stepLot}
                                  value={currentLot2}
                                  onChange={e => {
                                    const raw = parseFloat(e.target.value);
                                    if (!Number.isFinite(raw) || raw <= 0) return;
                                    const snapped = snapLotVal(raw);
                                    onUpdateSymbolConfig(activeSymbol.epic, {
                                      allocationMode: 'lot',
                                      lot1Size: currentLot1,
                                      lot2Size: snapped,
                                    });
                                  }}
                                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0b0e14] border border-gray-300 dark:border-[#283042] text-gray-900 dark:text-white font-extrabold text-xs tabular-nums focus:outline-none focus:border-indigo-500"
                                />
                              </div>
                            </div>

                            {/* Summary Pill: Lots: 0.0001 + 0.0001 | Margin: $6.90 (50%) / Avail $... */}
                            <div className="rounded-lg bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/35 px-2.5 py-1.5 flex items-center justify-between gap-1.5 text-[11px] tabular-nums">
                              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-extrabold truncate">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span className="truncate">
                                  Lots: {currentLot1} + {currentLot2}
                                </span>
                              </div>
                              <div
                                className="text-gray-700 dark:text-slate-200 font-semibold whitespace-nowrap shrink-0"
                                title={
                                  availMarginUsd > 0
                                    ? `Broker Available Margin: $${availMarginUsd.toFixed(2)}`
                                    : undefined
                                }
                              >
                                <span className="text-gray-300 dark:text-slate-600 mr-1.5">|</span>
                                Margin:{' '}
                                <strong className="text-gray-900 dark:text-white">
                                  {marginPerLotUnitUsd > 0
                                    ? `$${estTwoLegLotMarginUsd.toFixed(2)} (${marginFactorPct}%)`
                                    : 'Syncing...'}
                                </strong>
                              </div>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Section 9 Action Banner (Shown only when an explicit action/unlock/deploy button is needed) */}
                  {(emergencyStop ||
                    hasActivePos ||
                    isFrozen ||
                    (isQualified && !isAuto) ||
                    (isAuto && workerEnabled && !workerLeaseIsLeader && onAuthorizeRevision) ||
                    (isAuto && globalPaused && onToggleGlobalPause)) && (
                    <div>
                      {emergencyStop ? (
                        <button
                          type="button"
                          onClick={onResumeEmergency}
                          className="w-full py-2 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow transition cursor-pointer"
                        >
                          <ShieldAlert className="w-4 h-4 shrink-0" />
                          <span>Emergency Stop Active · Click to Resume</span>
                        </button>
                      ) : hasActivePos || isFrozen ? (
                        <div className="w-full py-1.5 px-2.5 rounded-lg border border-amber-300 dark:border-amber-500/45 bg-amber-50 dark:bg-amber-950/20 text-amber-800 dark:text-amber-300 text-[11px] font-bold flex items-center justify-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span className="truncate">{activeSymbol.activeSide || 'WAVE'} Package Active · Locked</span>
                        </div>
                      ) : isQualified && !isAuto ? (
                        <button
                          type="button"
                          disabled={deployingEpic !== null}
                          onClick={() => handleDeploy(activeSymbol, isBullTrend ? 'BUY' : 'SELL')}
                          className={`w-full py-2 px-2.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 shadow transition cursor-pointer ${
                            isBullTrend
                              ? 'bg-[#00b894] hover:bg-[#00a884] text-white'
                              : 'bg-[#f43f5e] hover:bg-[#e11d48] text-white'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            {deployingEpic === `${activeSymbol.epic}-${isBullTrend ? 'BUY' : 'SELL'}`
                              ? 'Submitting...'
                              : isBullTrend
                              ? `Deploy Qualified Long (${
                                  activeSymbol.config.allocationMode === 'lot'
                                    ? `${activeSymbol.config.lot1Size || computeDefaultAuthoritativeQty(activeSymbol)} + ${
                                        activeSymbol.config.lot2Size ||
                                        activeSymbol.config.lot1Size ||
                                        computeDefaultAuthoritativeQty(activeSymbol)
                                      } Lots`
                                    : `${totalMarginPct}%`
                                })`
                              : `Deploy Qualified Short (${
                                  activeSymbol.config.allocationMode === 'lot'
                                    ? `${activeSymbol.config.lot1Size || computeDefaultAuthoritativeQty(activeSymbol)} + ${
                                        activeSymbol.config.lot2Size ||
                                        activeSymbol.config.lot1Size ||
                                        computeDefaultAuthoritativeQty(activeSymbol)
                                      } Lots`
                                    : `${totalMarginPct}%`
                                })`}
                          </span>
                        </button>
                      ) : isAuto && workerEnabled && !workerLeaseIsLeader && onAuthorizeRevision ? (
                        <button
                          type="button"
                          onClick={() => void onAuthorizeRevision()}
                          title={workerLeaseDenialReason || 'Click to hydrate state, authorize revision, and acquire worker lease'}
                          className="w-full py-2 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow transition cursor-pointer"
                        >
                          <Zap className="w-4 h-4 shrink-0" />
                          <span>Activate Worker Lease for AUTO</span>
                        </button>
                      ) : isAuto && globalPaused && onToggleGlobalPause ? (
                        <button
                          type="button"
                          onClick={() => onToggleGlobalPause(false)}
                          className="w-full py-2 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow transition cursor-pointer"
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Activate AUTO Engine</span>
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>

                {/* CARD B: SECTION 10 — COLLAPSIBLE RENKO STRATEGY SETTINGS */}
                <div className="rounded-xl p-2.5 bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] space-y-2 shadow-xs dark:shadow-none">
                  <button
                    type="button"
                    onClick={() => setShowStrategyTunerSection(prev => !prev)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <div className="flex items-center gap-1.5 text-blue-700 dark:text-cyan-400 font-extrabold text-xs">
                      <Sliders className="w-3.5 h-3.5" />
                      <span className="text-gray-900 dark:text-white">Renko Strategy Settings</span>
                    </div>
                    {showStrategyTunerSection ? (
                      <ChevronUp className="w-4 h-4 text-gray-500 dark:text-slate-300" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-gray-500 dark:text-slate-300" />
                    )}
                  </button>

                  {showStrategyTunerSection && (
                    <div className="space-y-2 pt-2 border-t border-gray-200 dark:border-[#1f242d]">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 mb-1">ATR Length (23h)</label>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={activeSymbol.config.atrLen}
                            onChange={e =>
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                atrLen: Math.max(1, parseInt(e.target.value, 10) || 5),
                              })
                            }
                            className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2.5 py-1 text-gray-900 dark:text-white font-bold text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 mb-1">ATR Divisor</label>
                          <input
                            type="number"
                            step="0.5"
                            min={0.5}
                            max={50}
                            value={activeSymbol.config.atrDiv}
                            onChange={e =>
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                atrDiv: Math.max(0.5, parseFloat(e.target.value) || 5),
                              })
                            }
                            className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2.5 py-1 text-gray-900 dark:text-white font-bold text-xs"
                          />
                        </div>

                        <div>
                          <label className="block text-[10.5px] text-emerald-700 dark:text-emerald-400 mb-1">Green = BUY</label>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={activeSymbol.config.greenBuy}
                            onChange={e =>
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                greenBuy: Math.max(1, parseInt(e.target.value, 10) || 2),
                              })
                            }
                            className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2.5 py-1 text-gray-900 dark:text-white font-bold text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-rose-700 dark:text-rose-400 mb-1">Red = EXIT (Locked 1)</label>
                          <input
                            type="number"
                            disabled
                            value={1}
                            className="w-full bg-gray-100 dark:bg-[#050608]/60 border border-gray-200 dark:border-[#1f242d] rounded px-2.5 py-1 text-gray-500 dark:text-slate-300 font-bold text-xs cursor-not-allowed"
                          />
                        </div>

                        <div>
                          <label className="block text-[10.5px] text-rose-700 dark:text-rose-400 mb-1">Red = SELL</label>
                          <input
                            type="number"
                            min={1}
                            max={10}
                            value={activeSymbol.config.redSell}
                            onChange={e =>
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                redSell: Math.max(1, parseInt(e.target.value, 10) || 2),
                              })
                            }
                            className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2.5 py-1 text-gray-900 dark:text-white font-bold text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[10.5px] text-emerald-700 dark:text-emerald-400 mb-1">Green = COVER (Locked 1)</label>
                          <input
                            type="number"
                            disabled
                            value={1}
                            className="w-full bg-gray-100 dark:bg-[#050608]/60 border border-gray-200 dark:border-[#1f242d] rounded px-2.5 py-1 text-gray-500 dark:text-slate-300 font-bold text-xs cursor-not-allowed"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10.5px] text-gray-600 dark:text-slate-300 mb-1">
                          Entry Model (Backend-Authoritative)
                        </label>
                        <select
                          value={activeSymbol.config.entryMode}
                          onChange={e =>
                            onUpdateSymbolConfig(activeSymbol.epic, {
                              entryMode: e.target.value as 'while_holds' | 'first_crossover',
                            })
                          }
                          className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2.5 py-1.5 text-gray-900 dark:text-white font-bold text-[11px]"
                        >
                          <option value="while_holds">
                            While condition holds (Execute on BUY 1 / SELL 1)
                          </option>
                          <option value="first_crossover">
                            First crossover only (Wait fresh reversal)
                          </option>
                        </select>
                      </div>

                      {/* AUTO Supertrend Filter Controls (ATR Length 1, Factor 2.1 default) */}
                      <div className="pt-2 border-t border-gray-200 dark:border-[#1f242d] space-y-2">
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-[10.5px] font-bold text-gray-900 dark:text-white">
                              AUTO Supertrend Filter
                            </div>
                            <div className="text-[9.5px] text-gray-500 dark:text-slate-400">
                              Applies to AUTO mode only (ignored in MANUAL)
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateSymbolConfig(activeSymbol.epic, {
                                useSupertrend: !activeSymbol.config.useSupertrend,
                                stAtrLen: activeSymbol.config.stAtrLen || 1,
                                stFactor: activeSymbol.config.stFactor || 2.1,
                              })
                            }
                            className={`px-2.5 py-1 rounded-lg text-[10.5px] font-mono font-bold border transition ${
                              activeSymbol.config.useSupertrend
                                ? 'bg-cyan-50 dark:bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-500/50'
                                : 'bg-gray-100 dark:bg-[#12161f] text-gray-600 dark:text-slate-400 border-gray-300 dark:border-[#2a3140]'
                            }`}
                          >
                            {activeSymbol.config.useSupertrend ? 'ENABLED' : 'DISABLED'}
                          </button>
                        </div>

                        {activeSymbol.config.useSupertrend && (
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-gray-600 dark:text-slate-300 mb-0.5">
                                ST ATR Length
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={activeSymbol.config.stAtrLen ?? 1}
                                onChange={e =>
                                  onUpdateSymbolConfig(activeSymbol.epic, {
                                    stAtrLen: Math.max(1, parseInt(e.target.value, 10) || 1),
                                  })
                                }
                                className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2 py-1 text-gray-900 dark:text-white font-bold text-xs"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-gray-600 dark:text-slate-300 mb-0.5">
                                ST Factor
                              </label>
                              <input
                                type="number"
                                step="0.1"
                                min={0.1}
                                max={20}
                                value={activeSymbol.config.stFactor ?? 2.1}
                                onChange={e =>
                                  onUpdateSymbolConfig(activeSymbol.epic, {
                                    stFactor: Math.max(0.1, parseFloat(e.target.value) || 2.1),
                                  })
                                }
                                className="w-full bg-gray-50 dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] rounded px-2 py-1 text-gray-900 dark:text-white font-bold text-xs"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );

            return (
              <>
                {/* Desktop Compact Right Panel (lg+) */}
                {showRightPanelDesktop && (
                  <div className="hidden lg:flex w-80 xl:w-[344px] shrink-0 bg-gray-50 dark:bg-[#050608] border-l border-gray-200 dark:border-[#1f242d] p-2.5 flex-col gap-2 overflow-y-auto">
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
                      className="w-84 max-w-[92vw] h-full bg-gray-50 dark:bg-[#050608] border-l border-gray-200 dark:border-[#1f242d] p-3 overflow-y-auto shadow-2xl"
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

      {/* SEPARATED SCRIPTS & PYTHON EXPORTER SECTION BELOW MAIN CHART WORKSPACE */}
      {!chartFullscreen && (
        <ScriptsDrawer
          open={showScriptsDrawer}
          onClose={() => setShowScriptsDrawer(false)}
          activeSymbol={activeSymbol}
          onOpenTuner={() => setShowTunerDrawer(true)}
          onUpdateSymbolConfig={onUpdateSymbolConfig}
        />
      )}

      {/* ON-CHART ORDER CANCELLATION / POSITION CLOSURE CONFIRMATION MODAL */}
      {confirmCloseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 dark:bg-black/80 backdrop-blur-sm">
          <div className="bg-white dark:bg-[#0b0d11] border border-purple-300 dark:border-purple-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-mono text-xs">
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
          <div className="bg-white dark:bg-[#0b0d11] border border-emerald-400 dark:border-emerald-500/50 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 font-mono text-xs">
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
                  Capital.com Margin Requirement:{' '}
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

      <AddInstrumentModal
        open={showAddInstrumentModal}
        onClose={() => setShowAddInstrumentModal(false)}
        symbols={symbols}
        positions={positions}
        onSelectEpic={onSelectEpic}
        onInstrumentAdded={newEpic => {
          onRefresh();
          onSelectEpic(newEpic);
        }}
        onInstrumentRemoved={(removedEpic, nextSelected) => {
          onRefresh();
          if (selectedEpic === removedEpic) {
            onSelectEpic(nextSelected || 'XAUUSD');
          }
        }}
      />
    </div>
  );
};
