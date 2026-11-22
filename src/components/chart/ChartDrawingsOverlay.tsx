import React from 'react';
import { ChartAnchorPoint, ChartDrawing } from './types';

interface ChartDrawingsOverlayProps {
  drawings: ChartDrawing[];
  pendingAnchor: ChartAnchorPoint | null;
  pendingTool: 'trendline' | 'measure' | null;
  hoverAnchor: ChartAnchorPoint | null;
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string | null) => void;
  onDeleteDrawing: (id: string) => void;
  brickIndexToPlotXPct: (brickIndex: number) => number;
  priceToYPercent: (price: number) => number;
  fmtPrice: (val: number, tick: number) => string;
  tick: number;
  brickSize: number;
}

export const ChartDrawingsOverlay: React.FC<ChartDrawingsOverlayProps> = ({
  drawings,
  pendingAnchor,
  pendingTool,
  hoverAnchor,
  selectedDrawingId,
  onSelectDrawing,
  onDeleteDrawing,
  brickIndexToPlotXPct,
  priceToYPercent,
  fmtPrice,
  tick,
  brickSize,
}) => {
  const safeBrickSize = Math.max(tick, brickSize || 1);

  const renderMeasureBadge = (
    p1: ChartAnchorPoint,
    p2: ChartAnchorPoint,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    id: string,
    isSelected: boolean,
    isPreview: boolean
  ) => {
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const width = Math.max(0.8, Math.abs(x2 - x1));
    const height = Math.max(0.8, Math.abs(y2 - y1));
    const diff = p2.price - p1.price;
    const pct = p1.price > 0 ? (diff / p1.price) * 100 : 0;
    const brickDist = diff / safeBrickSize;
    const spanBricks = Math.abs(p2.brickIndex - p1.brickIndex);
    const isUp = diff >= 0;

    return (
      <div key={id} className="absolute inset-0 pointer-events-none">
        <div
          onClick={
            isPreview
              ? undefined
              : e => {
                  e.stopPropagation();
                  onSelectDrawing(isSelected ? null : id);
                }
          }
          style={{
            left: `${left}%`,
            top: `${top}%`,
            width: `${width}%`,
            height: `${height}%`,
          }}
          className={`absolute border ${
            isPreview ? 'pointer-events-none border-dashed' : 'pointer-events-auto cursor-pointer'
          } ${
            isUp
              ? 'bg-emerald-500/14 border-emerald-400/75'
              : 'bg-rose-500/14 border-rose-400/75'
          } ${isSelected ? 'ring-1 ring-white' : ''}`}
        />
        <div
          style={{
            left: `${Math.min(82, Math.max(8, (x1 + x2) / 2))}%`,
            top: `${Math.min(88, Math.max(8, Math.max(y1, y2) + 2))}%`,
          }}
          onMouseDown={e => e.stopPropagation()}
          onTouchStart={e => e.stopPropagation()}
          onPointerDown={e => e.stopPropagation()}
          className="absolute -translate-x-1/2 z-35 pointer-events-auto bg-white/95 dark:bg-[#0b0d11]/96 border border-gray-300 dark:border-slate-600 rounded-lg px-2.5 py-1 font-mono text-[11px] text-gray-900 dark:text-white shadow-xl whitespace-nowrap tabular-nums flex items-center gap-2"
        >
          <span className={isUp ? 'text-emerald-600 dark:text-emerald-400 font-extrabold' : 'text-rose-600 dark:text-rose-400 font-extrabold'}>
            {isUp ? '+' : ''}
            {fmtPrice(diff, tick)} ({isUp ? '+' : ''}
            {pct.toFixed(2)}%)
          </span>
          <span className="text-blue-700 dark:text-cyan-300 font-bold">
            {isUp ? '+' : ''}
            {brickDist.toFixed(1)}B
          </span>
          <span className="text-gray-600 dark:text-slate-300">{spanBricks} bricks</span>
          {!isPreview && (
            <button
              type="button"
              onClick={e => {
                e.stopPropagation();
                onDeleteDrawing(id);
              }}
              aria-label="Remove measurement"
              className="ml-1 px-1.5 py-0.5 rounded bg-gray-100 dark:bg-slate-800 hover:bg-rose-600 text-gray-600 dark:text-slate-200 hover:text-white text-[10px] font-bold"
            >
              ✕
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="absolute inset-y-0 left-0 right-20 sm:right-24 pointer-events-none z-25 overflow-hidden">
      {/* Vector Trendlines */}
      <svg
        shapeRendering="geometricPrecision"
        className="absolute inset-0 w-full h-full overflow-visible pointer-events-none"
      >
        {drawings
          .filter(d => d.type === 'trendline')
          .map(d => {
            const x1 = brickIndexToPlotXPct(d.p1.brickIndex);
            const y1 = priceToYPercent(d.p1.price);
            const x2 = brickIndexToPlotXPct(d.p2.brickIndex);
            const y2 = priceToYPercent(d.p2.price);
            const isSel = selectedDrawingId === d.id;
            return (
              <g key={d.id}>
                <line
                  x1={`${x1}%`}
                  y1={`${y1}%`}
                  x2={`${x2}%`}
                  y2={`${y2}%`}
                  stroke="transparent"
                  strokeWidth="16"
                  className="pointer-events-auto cursor-pointer"
                  onClick={e => {
                    e.stopPropagation();
                    onSelectDrawing(isSel ? null : d.id);
                  }}
                />
                <line
                  x1={`${x1}%`}
                  y1={`${y1}%`}
                  x2={`${x2}%`}
                  y2={`${y2}%`}
                  stroke={isSel ? '#ffffff' : '#38bdf8'}
                  strokeWidth={isSel ? '2.5' : '2'}
                  strokeLinecap="round"
                />
                <circle cx={`${x1}%`} cy={`${y1}%`} r="3.5" fill="#38bdf8" stroke="#050811" strokeWidth="1" />
                <circle cx={`${x2}%`} cy={`${y2}%`} r="3.5" fill="#38bdf8" stroke="#050811" strokeWidth="1" />
              </g>
            );
          })}

        {/* Active 2-Point Trendline Preview */}
        {pendingTool === 'trendline' && pendingAnchor && hoverAnchor && (
          <line
            x1={`${brickIndexToPlotXPct(pendingAnchor.brickIndex)}%`}
            y1={`${priceToYPercent(pendingAnchor.price)}%`}
            x2={`${brickIndexToPlotXPct(hoverAnchor.brickIndex)}%`}
            y2={`${priceToYPercent(hoverAnchor.price)}%`}
            stroke="#38bdf8"
            strokeWidth="1.75"
            strokeDasharray="4 3"
          />
        )}
      </svg>

      {/* Horizontal Lines, Vertical Lines & Text Notes */}
      {drawings.map(d => {
        const isSel = selectedDrawingId === d.id;
        if (d.type === 'hline') {
          const yPct = priceToYPercent(d.price);
          return (
            <div
              key={d.id}
              style={{ top: `${yPct}%` }}
              onMouseDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onSelectDrawing(isSel ? null : d.id);
              }}
              className="absolute left-0 right-0 h-6 -translate-y-1/2 flex items-center pointer-events-auto cursor-pointer group"
            >
              <div
                className={`w-full border-t-2 ${
                  isSel ? 'border-gray-900 dark:border-white' : 'border-blue-500 dark:border-cyan-400/90'
                }`}
              />
              <div className="absolute left-3 -translate-y-1/2 flex items-center gap-1.5 bg-white/95 dark:bg-[#0b0d11]/95 border border-blue-400 dark:border-cyan-500/60 px-2 py-0.5 rounded font-mono text-[11px] font-semibold text-blue-800 dark:text-cyan-200 tabular-nums shadow">
                <span>H: ${fmtPrice(d.price, tick)}</span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDeleteDrawing(d.id);
                  }}
                  aria-label="Delete horizontal line"
                  className="px-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-rose-600 text-gray-600 dark:text-slate-200 hover:text-white text-[10px] font-bold"
                >
                  ✕
                </button>
              </div>
            </div>
          );
        }

        if (d.type === 'vline') {
          const xPct = brickIndexToPlotXPct(d.brickIndex);
          return (
            <div
              key={d.id}
              style={{ left: `${xPct}%` }}
              onMouseDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onSelectDrawing(isSel ? null : d.id);
              }}
              className="absolute top-0 bottom-0 w-4 -translate-x-1/2 flex justify-center pointer-events-auto cursor-pointer"
            >
              <div
                className={`h-full border-l-2 border-dashed ${
                  isSel ? 'border-gray-900 dark:border-white' : 'border-amber-500 dark:border-amber-400/85'
                }`}
              />
              <div className="absolute top-2 left-2 bg-white/95 dark:bg-[#0b0d11]/95 border border-amber-400 dark:border-amber-400/60 px-2 py-0.5 rounded font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-200 whitespace-nowrap flex items-center gap-1.5 shadow tabular-nums">
                <span>
                  #{d.brickIndex} {d.time || ''}
                </span>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    onDeleteDrawing(d.id);
                  }}
                  aria-label="Delete vertical line"
                  className="px-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-rose-600 text-gray-600 dark:text-slate-200 hover:text-white text-[10px] font-bold"
                >
                  ✕
                </button>
              </div>
            </div>
          );
        }

        if (d.type === 'text') {
          const xPct = brickIndexToPlotXPct(d.brickIndex);
          const yPct = priceToYPercent(d.price);
          return (
            <div
              key={d.id}
              style={{ left: `${xPct}%`, top: `${yPct}%` }}
              onMouseDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onSelectDrawing(isSel ? null : d.id);
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 pointer-events-auto cursor-pointer bg-white/95 dark:bg-[#0b0d11]/95 border ${
                isSel ? 'border-gray-900 dark:border-white' : 'border-amber-400 dark:border-amber-400/60'
              } rounded-lg px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-100 shadow-lg flex items-center gap-1.5 max-w-[220px]`}
            >
              <span className="truncate">{d.text}</span>
              <button
                type="button"
                onClick={e => {
                  e.stopPropagation();
                  onDeleteDrawing(d.id);
                }}
                aria-label="Delete note"
                className="px-1 rounded bg-gray-100 dark:bg-slate-800 hover:bg-rose-600 text-gray-600 dark:text-slate-200 hover:text-white text-[10px] font-bold shrink-0"
              >
                ✕
              </button>
            </div>
          );
        }

        if (d.type === 'measure') {
          const x1 = brickIndexToPlotXPct(d.p1.brickIndex);
          const y1 = priceToYPercent(d.p1.price);
          const x2 = brickIndexToPlotXPct(d.p2.brickIndex);
          const y2 = priceToYPercent(d.p2.price);
          return renderMeasureBadge(d.p1, d.p2, x1, y1, x2, y2, d.id, isSel, false);
        }

        return null;
      })}

      {/* Delete badge for selected Trendline */}
      {selectedDrawingId &&
        (() => {
          const sel = drawings.find(d => d.id === selectedDrawingId && d.type === 'trendline');
          if (!sel || sel.type !== 'trendline') return null;
          const midX = (brickIndexToPlotXPct(sel.p1.brickIndex) + brickIndexToPlotXPct(sel.p2.brickIndex)) / 2;
          const midY = (priceToYPercent(sel.p1.price) + priceToYPercent(sel.p2.price)) / 2;
          return (
            <button
              type="button"
              style={{ left: `${midX}%`, top: `${Math.max(6, midY - 4)}%` }}
              onMouseDown={e => e.stopPropagation()}
              onTouchStart={e => e.stopPropagation()}
              onClick={e => {
                e.stopPropagation();
                onDeleteDrawing(sel.id);
              }}
              className="absolute -translate-x-1/2 -translate-y-1/2 z-40 pointer-events-auto px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-mono text-[10px] font-bold shadow-lg"
            >
              Delete Line ✕
            </button>
          );
        })()}

      {/* Active 2-Point Measure Ruler Preview */}
      {pendingTool === 'measure' &&
        pendingAnchor &&
        hoverAnchor &&
        renderMeasureBadge(
          pendingAnchor,
          hoverAnchor,
          brickIndexToPlotXPct(pendingAnchor.brickIndex),
          priceToYPercent(pendingAnchor.price),
          brickIndexToPlotXPct(hoverAnchor.brickIndex),
          priceToYPercent(hoverAnchor.price),
          'measure-preview',
          false,
          true
        )}
    </div>
  );
};
