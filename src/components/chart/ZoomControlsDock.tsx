import React from 'react';
import { ZoomIn, ZoomOut, RotateCcw, Scan, Radio, ChevronLeft, ChevronRight } from 'lucide-react';

interface ZoomControlsDockProps {
  visibleCount: number;
  totalCount: number;
  panOffsetFromRight: number;
  maxPan: number;
  followLatest: boolean;
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onFitData: () => void;
  onToggleFollowLatest: () => void;
  onPanOlder: () => void;
  onPanNewer: () => void;
  onJumpToLatest: () => void;
}

const stopGesturePropagation = (e: React.SyntheticEvent) => {
  e.stopPropagation();
};

export const ZoomControlsDock: React.FC<ZoomControlsDockProps> = ({
  visibleCount,
  totalCount,
  panOffsetFromRight,
  maxPan,
  followLatest,
  canZoomIn,
  canZoomOut,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onFitData,
  onToggleFollowLatest,
  onPanOlder,
  onPanNewer,
  onJumpToLatest,
}) => {
  return (
    <div
      onMouseDown={stopGesturePropagation}
      onTouchStart={stopGesturePropagation}
      onPointerDown={stopGesturePropagation}
      className="bg-white dark:bg-[#050608] border-t border-gray-200 dark:border-[#1f242d] px-2 sm:px-3 py-1 flex items-center justify-start sm:justify-center shrink-0 select-none overflow-x-auto no-scrollbar"
    >
      <div className="flex flex-nowrap items-center justify-start sm:justify-center gap-1 sm:gap-1.5 font-sans text-[11px] sm:text-xs font-medium min-w-max mx-auto">
        {/* Pan Older / Newer */}
        <button
          type="button"
          onClick={onPanOlder}
          disabled={panOffsetFromRight >= maxPan}
          title="Pan Older History"
          aria-label="Pan Older History"
          className="h-7 px-2 rounded-md bg-gray-100 hover:bg-gray-200 dark:bg-[#11151d] dark:hover:bg-[#1a202c] border border-gray-200 dark:border-[#2a3140] text-gray-800 dark:text-slate-200 disabled:opacity-30 flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Older</span>
        </button>

        <button
          type="button"
          onClick={onPanNewer}
          disabled={panOffsetFromRight === 0}
          title="Pan Newer History"
          aria-label="Pan Newer History"
          className="h-7 px-2 rounded-md bg-gray-100 hover:bg-gray-200 dark:bg-[#11151d] dark:hover:bg-[#1a202c] border border-gray-200 dark:border-[#2a3140] text-gray-800 dark:text-slate-200 disabled:opacity-30 flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0"
        >
          <span className="hidden md:inline">Newer</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        {/* Bottom-Center Manual Zoom Controls */}
        <div className="flex items-center bg-gray-50 dark:bg-[#0d1017] border border-gray-200 dark:border-[#2a3140] rounded-lg p-0.5 gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onZoomOut}
            disabled={!canZoomOut}
            title="Zoom Out (Show More Historical Bricks)"
            aria-label="Zoom Out"
            className="h-6 w-6 sm:w-7 rounded flex items-center justify-center hover:bg-gray-200 dark:hover:bg-[#1a202c] text-blue-600 dark:text-cyan-300 disabled:opacity-30 transition touch-manipulation"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <span
            className="px-1.5 text-[11px] sm:text-xs font-bold text-gray-900 dark:text-white tabular-nums whitespace-nowrap"
            title="Visible Confirmed Bricks / Total Available"
          >
            {visibleCount}/{totalCount}
          </span>

          <button
            type="button"
            onClick={onZoomIn}
            disabled={!canZoomIn}
            title="Zoom In (Larger Bricks)"
            aria-label="Zoom In"
            className="h-6 w-6 sm:w-7 rounded flex items-center justify-center hover:bg-gray-200 dark:hover:bg-[#1a202c] text-blue-600 dark:text-cyan-300 disabled:opacity-30 transition touch-manipulation"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Reset Zoom */}
        <button
          type="button"
          onClick={onResetZoom}
          title="Reset Zoom to Default View"
          aria-label="Reset Zoom"
          className="h-7 px-2 rounded-md bg-gray-100 hover:bg-gray-200 dark:bg-[#11151d] dark:hover:bg-[#1a202c] border border-gray-200 dark:border-[#2a3140] text-gray-800 dark:text-slate-200 flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0"
        >
          <RotateCcw className="w-3 h-3 text-blue-600 dark:text-cyan-400" />
          <span>Reset</span>
        </button>

        {/* Fit Data (Show All Available History) */}
        <button
          type="button"
          onClick={onFitData}
          disabled={totalCount === 0}
          title="Fit All Available Historical Bricks Within Chart Width"
          aria-label="Fit Data"
          className="h-7 px-2 rounded-md bg-blue-50 hover:bg-blue-100 dark:bg-cyan-950/70 dark:hover:bg-cyan-900/70 border border-blue-200 dark:border-cyan-500/50 text-blue-700 dark:text-cyan-200 flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0"
        >
          <Scan className="w-3 h-3 text-blue-600 dark:text-cyan-400" />
          <span className="sm:hidden">Fit</span>
          <span className="hidden sm:inline">Fit Data</span>
        </button>

        {/* Always-Visible Go to Latest / Recenter Chart Control */}
        <button
          type="button"
          onClick={onJumpToLatest}
          title="Go to Latest Confirmed Renko Brick"
          aria-label="Go to Latest"
          className={`h-7 px-2 rounded-md border flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0 font-bold ${
            panOffsetFromRight > 0
              ? 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-800 dark:bg-amber-500/20 dark:hover:bg-amber-500/30 dark:border-amber-400/70 dark:text-amber-200 shadow-sm'
              : 'bg-gray-100 hover:bg-gray-200 border-gray-200 text-gray-800 dark:bg-[#11151d] dark:hover:bg-[#1a202c] dark:border-[#2a3140] dark:text-slate-200'
          }`}
        >
          <span className="sm:hidden">Latest &raquo;</span>
          <span className="hidden sm:inline">Go to Latest &raquo;</span>
        </button>

        {/* Explicit Follow Latest Toggle (ON by default for all charts) */}
        <button
          type="button"
          onClick={onToggleFollowLatest}
          aria-pressed={followLatest}
          title={
            followLatest
              ? 'Follow Latest ON: Chart tracks latest brick automatically (click to pause)'
              : 'Follow Latest OFF: Viewport stays stationary when new bricks arrive'
          }
          className={`h-7 px-2 rounded-md border flex items-center gap-1 transition touch-manipulation whitespace-nowrap shrink-0 ${
            followLatest
              ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-400/70 font-extrabold'
              : 'bg-gray-100 text-gray-700 border-gray-200 hover:text-black dark:bg-[#11151d] dark:text-slate-300 dark:border-[#2a3140] dark:hover:text-white'
          }`}
        >
          <Radio className="w-3 h-3" />
          <span className="sm:hidden">{followLatest ? 'Follow' : 'Paused'}</span>
          <span className="hidden sm:inline">{followLatest ? 'Follow Latest: ON' : 'Follow Latest: OFF'}</span>
        </button>
      </div>
    </div>
  );
};

