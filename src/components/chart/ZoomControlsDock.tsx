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
      className="bg-[#070b14]/98 border-t border-slate-800/90 px-2 sm:px-3 py-1.5 flex items-center justify-center shrink-0 select-none"
    >
      <div className="flex flex-wrap items-center justify-center gap-1 sm:gap-1.5 font-mono text-[11px]">
        {/* Pan Older / Newer */}
        <button
          type="button"
          onClick={onPanOlder}
          disabled={panOffsetFromRight >= maxPan}
          title="Pan Older History"
          aria-label="Pan Older History"
          className="h-9 sm:h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 flex items-center gap-0.5 transition touch-manipulation whitespace-nowrap"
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
          className="h-9 sm:h-7 px-2 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-30 flex items-center gap-0.5 transition touch-manipulation whitespace-nowrap"
        >
          <span className="hidden md:inline">Newer</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>

        {/* Bottom-Center Manual Zoom Controls */}
        <div className="flex items-center bg-[#0b101d] border border-slate-700/80 rounded-lg p-0.5 gap-0.5">
          <button
            type="button"
            onClick={onZoomOut}
            disabled={!canZoomOut}
            title="Zoom Out (Show More Historical Bricks)"
            aria-label="Zoom Out"
            className="h-8 w-9 sm:h-6 sm:w-7 rounded flex items-center justify-center hover:bg-slate-800 text-cyan-300 disabled:opacity-30 transition touch-manipulation"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>

          <span
            className="px-2 text-[10px] sm:text-[11px] font-bold text-slate-200 tabular-nums whitespace-nowrap"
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
            className="h-8 w-9 sm:h-6 sm:w-7 rounded flex items-center justify-center hover:bg-slate-800 text-cyan-300 disabled:opacity-30 transition touch-manipulation"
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
          className="h-9 sm:h-7 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-700/80 text-slate-200 flex items-center gap-1 transition touch-manipulation whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3 text-cyan-400" />
          <span>Reset</span>
        </button>

        {/* Fit Data (Show All Available History) */}
        <button
          type="button"
          onClick={onFitData}
          disabled={totalCount === 0}
          title="Fit All Available Historical Bricks Within Chart Width"
          aria-label="Fit Data"
          className="h-9 sm:h-7 px-2.5 rounded-md bg-cyan-950/60 hover:bg-cyan-900/60 border border-cyan-500/40 text-cyan-200 flex items-center gap-1 transition touch-manipulation whitespace-nowrap"
        >
          <Scan className="w-3 h-3 text-cyan-400" />
          <span>Fit Data</span>
        </button>

        {/* Jump to Latest when viewing history */}
        {panOffsetFromRight > 0 && (
          <button
            type="button"
            onClick={onJumpToLatest}
            title="Jump to Latest Brick"
            aria-label="Jump to Latest"
            className="h-9 sm:h-7 px-2.5 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/50 text-amber-200 flex items-center gap-1 transition touch-manipulation whitespace-nowrap"
          >
            <span>Latest &raquo;</span>
          </button>
        )}

        {/* Explicit Follow Latest Toggle (Disabled by default — keeps historical view stationary) */}
        <button
          type="button"
          onClick={onToggleFollowLatest}
          aria-pressed={followLatest}
          title={
            followLatest
              ? 'Follow Latest ON: Chart follows new confirmed bricks when at live edge'
              : 'Follow Latest OFF: Viewport stays stationary when new bricks arrive'
          }
          className={`h-9 sm:h-7 px-2.5 rounded-md border flex items-center gap-1 transition touch-manipulation whitespace-nowrap ${
            followLatest && panOffsetFromRight === 0
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60 font-bold'
              : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          <Radio className="w-3 h-3" />
          <span>{followLatest && panOffsetFromRight === 0 ? 'Following' : 'Follow'}</span>
        </button>
      </div>
    </div>
  );
};
