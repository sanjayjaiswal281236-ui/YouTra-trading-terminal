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
  const [collapsedMobile, setCollapsedMobile] = useState(false);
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
        className="flex flex-col items-center py-1.5 px-1 bg-[#070b14] border-r border-slate-800/90 z-30 shrink-0"
      >
        <button
          type="button"
          onClick={() => setCollapsedMobile(false)}
          title="Expand Chart Toolbar"
          aria-label="Expand Chart Toolbar"
          className="w-10 h-10 rounded-lg flex items-center justify-center bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-slate-700/80 transition touch-manipulation"
        >
          <PanelLeftOpen className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <aside
      onMouseDown={stopGesturePropagation}
      onTouchStart={stopGesturePropagation}
      onPointerDown={stopGesturePropagation}
      aria-label="Chart tools toolbar"
      className="relative flex flex-col items-center justify-between py-1.5 px-1 bg-[#070b14]/98 border-r border-slate-800/90 z-35 shrink-0 select-none w-12 sm:w-11"
    >
      {/* Top Group: Drawing, Measurement & Navigation Tools */}
      <div className="flex flex-col items-center gap-1 w-full">
        {/* Collapse toggle on narrow viewports */}
        <button
          type="button"
          onClick={() => setCollapsedMobile(true)}
          title="Collapse Toolbar"
          aria-label="Collapse Chart Toolbar"
          className="sm:hidden w-10 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800/80 transition touch-manipulation"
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
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/60 shadow-sm'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/75 border border-transparent'
                }`}
              >
                {t.icon}
              </button>
              {/* Desktop hover tooltip */}
              <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
                <span>{t.label}</span>
                <span className="text-slate-400 text-[10px]">{t.shortcut}</span>
              </div>
            </div>
          );
        })}

        <div className="w-6 border-t border-slate-800 my-0.5" />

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
                ? 'bg-indigo-500/20 text-indigo-300 border border-indigo-400/60'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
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
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/60'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Tag className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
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
                ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/40'
                : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span className="text-[8px] font-mono font-extrabold leading-none mt-0.5 uppercase">
              {chartDimension}
            </span>
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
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
            className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 disabled:opacity-25 disabled:pointer-events-none transition touch-manipulation"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
            <span>{selectedDrawingId ? 'Delete Selected' : `Clear Drawings (${drawingsCount})`}</span>
          </div>
        </div>
      </div>

      {/* Bottom Group: Tuner, Scripts, Chart Settings Popover & Sync */}
      <div className="flex flex-col items-center gap-1 w-full pt-1 border-t border-slate-800/80">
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
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/60'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <Sliders className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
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
                ? 'bg-amber-500/20 text-amber-300 border border-amber-400/60'
                : 'text-slate-400 hover:text-white hover:bg-slate-800/75 border border-transparent'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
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
            className="w-10 h-10 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-cyan-300 hover:bg-slate-800/75 transition touch-manipulation"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
          <div className="hidden md:group-hover:flex items-center gap-2 absolute left-full ml-2 top-1/2 -translate-y-1/2 z-50 px-2.5 py-1 rounded-md bg-[#0b1220] border border-slate-700 text-[11px] font-mono text-slate-100 whitespace-nowrap shadow-xl pointer-events-none">
            <span>Sync Feed</span>
          </div>
        </div>
      </div>

      {/* Expandable Chart Overlays & Settings Flyout (Zero chart width loss when closed) */}
      {settingsOpen && (
        <div
          onMouseDown={stopGesturePropagation}
          onTouchStart={stopGesturePropagation}
          onPointerDown={stopGesturePropagation}
          className="absolute left-full bottom-1 ml-1.5 z-50 w-64 rounded-xl bg-[#070b14]/98 border border-slate-700/90 shadow-2xl p-3 font-mono text-xs space-y-2 backdrop-blur-md"
        >
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="font-extrabold text-white text-[11px] uppercase tracking-wider">
              Chart Settings &amp; Tools
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-white"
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
                  ? 'bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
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
                  ? 'bg-sky-500/20 text-sky-200 border-sky-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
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
                  ? 'bg-indigo-500/20 text-indigo-200 border-indigo-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
              }`}
            >
              <span>Strategy Entry/SL/TP Lines</span>
              <span className="font-bold">{showLevels ? 'ON' : 'OFF'}</span>
            </button>

            {showLevels && (
              <button
                type="button"
                onClick={onToggleLevelScope}
                className="w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between bg-indigo-950/50 border border-indigo-500/40 text-indigo-200 text-[11px]"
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
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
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
                  ? 'bg-blue-500/20 text-blue-200 border-blue-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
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
                  ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/60'
                  : 'bg-[#0b101b] text-slate-400 border-slate-800 hover:text-white'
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
                className="w-full px-2.5 py-2 rounded-lg flex items-center justify-between border border-rose-500/40 bg-rose-950/30 text-rose-300 hover:bg-rose-950/60 transition"
              >
                <span>Clear All Drawings</span>
                <span className="font-bold">{drawingsCount}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </aside>
  );
};
