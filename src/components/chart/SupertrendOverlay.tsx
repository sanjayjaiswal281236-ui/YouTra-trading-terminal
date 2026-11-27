import React from 'react';
import { RenkoBrick } from '../../types/trading';
import { SupertrendPoint } from '../../utils/chartIndicators';

interface SupertrendOverlayProps {
  visibleBricks: RenkoBrick[];
  supertrendMap: Map<number, SupertrendPoint>;
  brickIndexToPlotXPct: (brickIndex: number) => number;
  priceToYPercent: (price: number) => number;
  atrLength: number;
  factor: number;
  fmtPrice: (val: number, tick: number) => string;
  tick: number;
  hoveredBrickIdx: number | null;
}

export const SupertrendOverlay: React.FC<SupertrendOverlayProps> = ({
  visibleBricks,
  supertrendMap,
  brickIndexToPlotXPct,
  priceToYPercent,
  atrLength,
  factor,
  fmtPrice,
  tick,
  hoveredBrickIdx,
}) => {
  if (!visibleBricks || visibleBricks.length === 0 || supertrendMap.size === 0) {
    return null;
  }

  // Group contiguous same-direction segments so trend flips break cleanly
  const segments: Array<{ dir: 1 | -1; points: Array<{ x: number; y: number }> }> = [];
  let currentSeg: { dir: 1 | -1; points: Array<{ x: number; y: number }> } | null = null;

  for (const brick of visibleBricks) {
    const pt = supertrendMap.get(brick.index);
    if (!pt || pt.value === null || pt.direction === 0) {
      currentSeg = null;
      continue;
    }
    const x = brickIndexToPlotXPct(brick.index);
    const y = priceToYPercent(pt.value);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

    if (!currentSeg || currentSeg.dir !== pt.direction) {
      currentSeg = { dir: pt.direction, points: [{ x, y }] };
      segments.push(currentSeg);
    } else {
      currentSeg.points.push({ x, y });
    }
  }

  const refBrickIdx =
    hoveredBrickIdx !== null
      ? hoveredBrickIdx
      : visibleBricks[visibleBricks.length - 1]?.index ?? null;
  const activePt = refBrickIdx !== null ? supertrendMap.get(refBrickIdx) || null : null;

  return (
    <div className="absolute inset-y-0 left-0 right-20 sm:right-24 pointer-events-none z-18 overflow-hidden">
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        shapeRendering="geometricPrecision"
        className="w-full h-full overflow-visible"
      >
        {segments.map((seg, sIdx) => {
          if (seg.points.length === 0) return null;
          const color = seg.dir === 1 ? '#10b981' : '#f43f5e';
          if (seg.points.length === 1) {
            const p = seg.points[0];
            return (
              <circle
                key={`st-dot-${sIdx}`}
                cx={p.x * 10}
                cy={p.y * 10}
                r="3.2"
                fill={color}
                vectorEffect="non-scaling-stroke"
              />
            );
          }
          const polyPoints = seg.points.map(p => `${(p.x * 10).toFixed(2)},${(p.y * 10).toFixed(2)}`).join(' ');
          return (
            <polyline
              key={`st-seg-${sIdx}`}
              fill="none"
              stroke={color}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              points={polyPoints}
            />
          );
        })}
      </svg>

      {/* Quiet inline chart-corner readout (Zero-pill discipline) */}
      {activePt && activePt.value !== null && (
        <div className="absolute top-2 left-2.5 flex items-center gap-2 text-[10.5px] font-sans tabular-nums text-gray-700 dark:text-slate-300 bg-white/90 dark:bg-[#050608]/80 border border-gray-200 dark:border-transparent px-2 py-0.5 rounded shadow-sm dark:shadow-none">
          <span className="text-gray-500 dark:text-slate-400">
            Supertrend ({atrLength}, {factor})
          </span>
          <span aria-hidden="true" className="text-gray-300 dark:text-slate-600">
            ·
          </span>
          <span className={activePt.direction === 1 ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-rose-600 dark:text-rose-400 font-semibold'}>
            {activePt.direction === 1 ? 'Bull' : 'Bear'} ${fmtPrice(activePt.value, tick)}
          </span>
        </div>
      )}
    </div>
  );
};
