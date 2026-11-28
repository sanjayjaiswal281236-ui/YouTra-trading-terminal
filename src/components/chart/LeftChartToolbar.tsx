import React, { useState } from 'react';
import {
  MousePointer,
  Crosshair,
  Minus,
  TrendingUp,
  Type,
  Ruler,
  Trash2,
  Sliders,
  SlidersHorizontal,
  Layers,
  Box,
  Tag,
  Shield,
  RefreshCw,
  FileCode,
  PanelLeftClose,
  PanelLeftOpen,
  X,
} from 'lucide-react';
import { ChartToolId } from './types';

interface LeftChartToolbarProps {
  activeTool: ChartToolId;
  onSelectTool: (tool: ChartToolId) => void;
  crosshairEnabled: boolean;
  onToggleCrosshair: () => void;
  drawingsCount: number;
  selectedDrawingId: string | null;
  onDeleteSelectedOrClear: () => void;
  onClearAllDrawings: () => void;
  // Overlay & chart setting toggles (wired to existing working features)
  showLevels: boolean;
  onToggleLevels: () => void;
  levelScope: 'active' | 'all';
  onToggleLevelScope: () => void;
  show23hHigh: boolean;
  onToggle23hHigh: () => void;
  show23hLow: boolean;
  onToggle23hLow: () => void;
  showSignalLabels: boolean;
  onToggleSignalLabels: () => void;
  chartDimension: '3d' | '2d';
  onToggleDimension: () => void;
  showHud: boolean;
  onToggleHud: () => void;
  showTunerDrawer: boolean;
  onToggleTunerDrawer: () => void;
  manualTicketOpen: boolean;
  onToggleOrderTicket: () => void;
  showScriptsDrawer: boolean;
  onToggleScriptsDrawer: () => void;
  onRefresh: () => void;
}

const stopGesturePropagation = (e: React.SyntheticEvent) => {
  e.stopPropagation();
};

export const LeftChartToolbar: React.FC<LeftChartToolbarProps> = ({
  activeTool,
  onSelectTool,
  crosshairEnabled,
  onToggleCrosshair,
  drawingsCount,
  selectedDrawingId,
  onDeleteSelectedOrClear,
  onClearAllDrawings,
  showLevels,
  onToggleLevels,
  levelScope,
  onToggleLevelScope,
  show23hHigh,
  onToggle23hHigh,
  show23hLow,
  onToggle23hLow,
  showSignalLabels,
  onToggleSignalLabels,
  chartDimension,
  onToggleDimension,
  showHud,
  onToggleHud,
  showTunerDrawer,
  onToggleTunerDrawer,
  manualTicketOpen,
  onToggleOrderTicket,
  showScriptsDrawer,
  onToggleScriptsDrawer,
  onRefresh,
}) => {
  const [collapsedMobile, setCollapsedMobile] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth < 640
  );
  const [settingsOpen, setSettingsOpen] = useState(false);

  const tools: Array<{
    id: ChartToolId;
    label: string;
    shortcut: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'pointer',
      label: 'Pointer & Pan',
      shortcut: 'V',
      icon: <MousePointer className="w-4 h-4" />,
    },
    {
      id: 'crosshair',
      label: 'Crosshair Cursor',
      shortcut: 'C',
      icon: <Crosshair className="w-4 h-4" />,
    },
    {
      id: 'hline',
      label: 'Horizontal Price Line',
      shortcut: 'H',
      icon: <Minus className="w-4 h-4" />,
    },
    {
      id: 'vline',
      label: 'Vertical Brick Line',
      shortcut: 'L',
      icon: (
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="3" x2="12" y2="21" />
          <circle cx="12" cy="12" r="2.2" fill="currentColor" />
        </svg>
      ),
    },
    {
      id: 'trendline',
      label: 'Trendline (2-Point)',
      shortcut: 'T',
      icon: <TrendingUp className="w-4 h-4" />,
    },
    {
      id: 'text',
      label: 'Chart Annotation Note',
      shortcut: 'N',
      icon: <Type className="w-4 h-4" />,
    },
    {
      id: 'measure',
      label: 'Measure Price & Bricks',
      shortcut: 'M',
      icon: <Ruler className="w-4 h-4" />,
    },
  ];

  if (collapsedMobile) {
    return (
      <div
        onMouseDown={stopGesturePropagation}
        onTouchStart={stopGesturePropagation}
        onPointerDown={stopGesturePropagation}
        className="absolute top-1.5 left-1.5 z-35 sm:static sm:flex sm:flex-col sm:items-center sm:py-1.5 sm:px-1 sm:bg-white sm:dark:bg-[#050608] sm:border-r sm:border-gray-200 sm:dark:border-[#1f242d] shrink-0"
      >
        <button
          type="button"
          onClick={() => setCollapsedMobile(false)}
          title="Expand Chart Toolbar"
          aria-label="Expand Chart Toolbar"
          className="w-9 h-9 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center bg-white/95 hover:bg-gray-100 dark:bg-[#11151d]/95 dark:hover:bg-[#1a202c] backdrop-blur-sm text-blue-600 dark:text-cyan-300 border border-gray-200 dark:border-[#2a3140] shadow-sm transition touch-manipulation"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div
      onMouseDown={stopGesturePropagation}
      onTouchStart={stopGesturePropagation}
      onPointerDown={stopGesturePropagation}
      className="relative h-full shrink-0 flex z-35 select-none"
    >
      <aside
        aria-label="Chart tools toolbar"
        className="h-full max-h-full overflow-y-auto overflow-x-hidden lg:overflow-visible no-scrollbar flex flex-col items-center justify-between py-1.5 px-1 bg-white dark:bg-[#050608] border-r border-gray-200 dark:border-[#1f242d] w-11"
      >
        {/* Top Group: Drawing, Measurement & Navigation Tools */}
        <div className="flex flex-col items-center gap-1 w-full">
          {/* Collapse toggle on narrow viewports */}
          <button
            type="button"
            onClick={() => {
              setCollapsedMobile(true);
              setSettingsOpen(false);
            }}
            title="Collapse Toolbar"
            aria-label="Collapse Chart Toolbar"
            className="sm:hidden w-9 h-9 rounded-lg flex items-center justify-center text-gray-500 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/80 transition touch-manipulation"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>

        {tools.map(t => {
          const isActive =
            t.id === 'crosshair'
              ? activeTool === 'crosshair' || (crosshairEnabled && activeTool === 'pointer')
              : activeTool === t.id;
          return (
            <div key={t.id} className="relative group flex items-center justify-center w-full">
              <button
                type="button"
                onClick={() => {
                  if (t.id === 'crosshair') {
                    if (activeTool === 'crosshair') {
                      onSelectTool('pointer');
                      if (crosshairEnabled) onToggleCrosshair();
                    } else {
                      onSelectTool('crosshair');
                      if (!crosshairEnabled) onToggleCrosshair();
                    }
                  } else {
                    onSelectTool(t.id);
                  }
                }}
                aria-label={t.label}
                aria-pressed={isActive}
                title={`${t.label} (${t.shortcut})`}
                className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition touch-manipulation ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 border border-blue-300 dark:bg-cyan-500/20 dark:text-cyan-300 dark:border-cyan-400/60 shadow-sm'
                    : 'text-gray-600 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/75 border border-transparent'
                }`}
              >
                {t.icon}
              </button>
              {/* Desktop hover tooltip */}
              <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
                <span>{t.label}</span>
                <span className="text-gray-400 dark:text-slate-400 text-[10px]">{t.shortcut}</span>
              </div>
            </div>
          );
        })}

        <div className="w-6 border-t border-gray-200 dark:border-[#1f242d] my-0.5" />

        {/* Quick Strategy Levels Toggle */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={onToggleLevels}
            aria-label="Toggle Strategy Levels"
            aria-pressed={showLevels}
            title="Strategy Levels (BUY 1/2, SELL 1/2, TP, SL)"
            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition touch-manipulation ${
              showLevels
                ? 'bg-indigo-50 text-indigo-700 border border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-400/60'
                : 'text-gray-600 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Levels {showLevels ? 'ON' : 'OFF'}</span>
          </div>
        </div>

        {/* Quick Signal Markers Toggle */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={onToggleSignalLabels}
            aria-label="Toggle Signal Markers"
            aria-pressed={showSignalLabels}
            title="Toggle BUY 1 / SELL 1 & Reversal Signals"
            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition touch-manipulation ${
              showSignalLabels
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/60'
                : 'text-gray-600 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Tag className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Signals {showSignalLabels ? 'ON' : 'OFF'}</span>
          </div>
        </div>

        {/* 3D / 2D Brick Style Toggle */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={onToggleDimension}
            aria-label="Toggle 3D or 2D Renko Bricks"
            title={`Switch to ${chartDimension === '3d' ? '2D Flat' : '3D Dimensional'} Bricks`}
            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex flex-col items-center justify-center transition touch-manipulation ${
              chartDimension === '3d'
                ? 'bg-blue-50 text-blue-700 border border-blue-300 dark:bg-cyan-500/15 dark:text-cyan-300 dark:border-cyan-500/40'
                : 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/40'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span className="text-[8px] font-sans font-extrabold leading-none mt-0.5 uppercase">
              {chartDimension}
            </span>
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Brick Style: {chartDimension.toUpperCase()}</span>
          </div>
        </div>

        {/* Delete Selected Drawing / Clear Drawings */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            disabled={drawingsCount === 0}
            onClick={onDeleteSelectedOrClear}
            aria-label={selectedDrawingId ? 'Delete Selected Drawing' : 'Clear Drawings'}
            title={
              selectedDrawingId
                ? 'Delete Selected Drawing'
                : drawingsCount > 0
                ? `Clear ${drawingsCount} Drawing(s)`
                : 'No Drawings on Chart'
            }
            className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-gray-500 hover:text-rose-600 hover:bg-rose-50 dark:text-slate-400 dark:hover:text-rose-400 dark:hover:bg-rose-500/15 disabled:opacity-25 disabled:pointer-events-none transition touch-manipulation"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>{selectedDrawingId ? 'Delete Selected' : `Clear Drawings (${drawingsCount})`}</span>
          </div>
        </div>
      </div>

      {/* Bottom Group: Tuner, Scripts, Chart Settings Popover & Sync */}
      <div className="flex flex-col items-center gap-1 w-full pt-1 border-t border-gray-200 dark:border-[#1f242d]">
        {/* Strategy Tuner Drawer Toggle */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={onToggleTunerDrawer}
            aria-label="Toggle Renko Strategy Tuner"
            aria-pressed={showTunerDrawer}
            title="Renko Strategy Tuner"
            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition touch-manipulation ${
              showTunerDrawer
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/60'
                : 'text-gray-600 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Sliders className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Strategy Tuner</span>
          </div>
        </div>

        {/* Expandable Chart Display & Overlays Group */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={() => setSettingsOpen(prev => !prev)}
            aria-label="Chart Settings & Overlays"
            aria-expanded={settingsOpen}
            title="Chart Settings, Overlays & Scripts"
            className={`w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center transition touch-manipulation ${
              settingsOpen || showHud || manualTicketOpen || showScriptsDrawer
                ? 'bg-amber-50 text-amber-700 border border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-400/60'
                : 'text-gray-600 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Chart Settings &amp; Overlays</span>
          </div>
        </div>

        {/* Engine Sync */}
        <div className="relative group flex items-center justify-center w-full">
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Sync Live Engine Data"
            title="Sync with Backend Engine"
            className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-gray-600 hover:text-blue-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-cyan-300 dark:hover:bg-slate-800/75 transition touch-manipulation"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <div className="hidden lg:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-white dark:bg-[#0e121a] border border-gray-200 dark:border-[#2a3140] text-[11px] font-sans text-gray-900 dark:text-slate-100 whitespace-nowrap shadow-lg pointer-events-none">
            <span>Sync Feed</span>
          </div>
        </div>
      </div>
      </aside>

      {/* Expandable Chart Overlays & Settings Flyout (Zero chart width loss when closed) */}
      {settingsOpen && (
        <div
          onMouseDown={stopGesturePropagation}
          onTouchStart={stopGesturePropagation}
          onPointerDown={stopGesturePropagation}
          className="fixed inset-x-3 bottom-16 sm:inset-x-auto sm:absolute sm:left-full sm:bottom-1 sm:ml-1.5 z-50 sm:w-64 max-h-[65vh] overflow-y-auto rounded-xl bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#2a3140] shadow-2xl p-3 font-sans text-xs space-y-2 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] pb-1.5">
            <span className="font-extrabold text-gray-900 dark:text-white text-[11px] uppercase tracking-wider">
              Chart Settings &amp; Tools
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-1 rounded hover:bg-gray-100 dark:hover:bg-slate-800 text-gray-500 hover:text-black dark:text-slate-400 dark:hover:text-white"
              aria-label="Close chart settings"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={onToggle23hHigh}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                show23hHigh
                  ? 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-300 dark:bg-fuchsia-500/20 dark:text-fuchsia-200 dark:border-fuchsia-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span>PREV HIGH Dashed Line</span>
              <span className="font-bold">{show23hHigh ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggle23hLow}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                show23hLow
                  ? 'bg-sky-50 text-sky-700 border-sky-300 dark:bg-sky-500/20 dark:text-sky-200 dark:border-sky-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span>PREV LOW Dashed Line</span>
              <span className="font-bold">{show23hLow ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleLevels}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                showLevels
                  ? 'bg-indigo-50 text-indigo-700 border-indigo-300 dark:bg-indigo-500/20 dark:text-indigo-200 dark:border-indigo-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span>Strategy Entry/SL/TP Lines</span>
              <span className="font-bold">{showLevels ? 'ON' : 'OFF'}</span>
            </button>

            {showLevels && (
              <button
                type="button"
                onClick={onToggleLevelScope}
                className="w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between bg-indigo-50 border border-indigo-200 text-indigo-700 dark:bg-indigo-950/50 dark:border-indigo-500/40 dark:text-indigo-200 text-[11px]"
              >
                <span>Level Scope</span>
                <span className="font-bold">{levelScope === 'active' ? 'Active Side' : 'All Sides'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleHud}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                showHud
                  ? 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <Shield className="w-3.5 h-3.5" /> Strategy HUD
              </span>
              <span className="font-bold">{showHud ? 'ON' : 'OFF'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleOrderTicket}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                manualTicketOpen
                  ? 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-500/20 dark:text-blue-200 dark:border-blue-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span>Chart Limit Ticket</span>
              <span className="font-bold">{manualTicketOpen ? 'OPEN' : 'CLOSED'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onToggleScriptsDrawer();
                setSettingsOpen(false);
              }}
              className={`w-full px-2.5 py-2 rounded-lg flex items-center justify-between border text-left transition ${
                showScriptsDrawer
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/60'
                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:text-black dark:bg-[#0f131b] dark:text-slate-400 dark:border-[#1f242d] dark:hover:text-white'
              }`}
            >
              <span className="flex items-center gap-1.5">
                <FileCode className="w-3.5 h-3.5" /> Scripts &amp; Exporter
              </span>
              <span className="font-bold">{showScriptsDrawer ? 'OPEN' : 'VIEW'}</span>
            </button>

            {drawingsCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onClearAllDrawings();
                  setSettingsOpen(false);
                }}
                className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between border border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300 dark:hover:bg-rose-950/60 transition"
              >
                <span>Clear All Drawings</span>
                <span className="font-bold">{drawingsCount}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
