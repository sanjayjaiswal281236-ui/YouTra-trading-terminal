import React, { useMemo } from 'react';
import { X, Settings2 } from 'lucide-react';
import { RenkoBrick } from '../../types/trading';
import { HilegaMilegaConfig, HilegaMilegaPoint } from '../../utils/chartIndicators';
import { useTheme } from '../../context/ThemeContext';

interface HilegaMilegaPaneProps {
  visibleBricks: RenkoBrick[];
  dataMap: Map<number, HilegaMilegaPoint>;
  config: HilegaMilegaConfig;
  brickIndexToPlotXPct: (brickIndex: number) => number;
  hoveredBrickIdx: number | null;
  crosshairXPct: number | null;
  onOpenSettings: () => void;
  onClose: () => void;
}

const Y_MIN = 0;
const Y_MAX = 100;
const MIDLINE = 50;

function valToY(val: number): number {
  const clamped = Math.max(Y_MIN, Math.min(Y_MAX, val));
  // 4% top/bottom padding inside the 1000-unit viewBox so extreme 0/100 values never clip
  return 40 + ((Y_MAX - clamped) / (Y_MAX - Y_MIN)) * 920;
}

interface FillBandPoly {
  kind: 'above' | 'below';
  points: string;
}

/**
 * Builds crisp red (RSI > 50) and aqua (RSI <= 50) fill polygons with exact linear
 * interpolation whenever RSI crosses the 50 midline between two adjacent bricks.
 */
function buildFillPolygons(pts: Array<{ x: number; rsi: number }>): FillBandPoly[] {
  if (pts.length < 2) return [];
  const yMid = valToY(MIDLINE);
  const polys: FillBandPoly[] = [];

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const da = a.rsi - MIDLINE;
    const db = b.rsi - MIDLINE;
    const xa = a.x * 10;
    const xb = b.x * 10;
    const ya = valToY(a.rsi);
    const yb = valToY(b.rsi);

    if ((da >= 0 && db >= 0) || (da <= 0 && db <= 0)) {
      const kind: 'above' | 'below' = da > 0 || db > 0 ? 'above' : 'below';
      polys.push({
        kind,
        points: `${xa.toFixed(2)},${yMid.toFixed(2)} ${xa.toFixed(2)},${ya.toFixed(2)} ${xb.toFixed(2)},${yb.toFixed(2)} ${xb.toFixed(2)},${yMid.toFixed(2)}`,
      });
    } else {
      // Exact crossing point on the 50 midline
      const t = (MIDLINE - a.rsi) / (b.rsi - a.rsi);
      const xc = xa + t * (xb - xa);
      const firstKind: 'above' | 'below' = da > 0 ? 'above' : 'below';
      const secondKind: 'above' | 'below' = db > 0 ? 'above' : 'below';
      polys.push({
        kind: firstKind,
        points: `${xa.toFixed(2)},${yMid.toFixed(2)} ${xa.toFixed(2)},${ya.toFixed(2)} ${xc.toFixed(2)},${yMid.toFixed(2)}`,
      });
      polys.push({
        kind: secondKind,
        points: `${xc.toFixed(2)},${yMid.toFixed(2)} ${xb.toFixed(2)},${yb.toFixed(2)} ${xb.toFixed(2)},${yMid.toFixed(2)}`,
      });
    }
  }
  return polys;
}

function buildLinePaths(pts: Array<{ x: number; val: number | null }>): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  for (const p of pts) {
    if (p.val === null || !Number.isFinite(p.val)) {
      if (current.length >= 2) segments.push(current.join(' '));
      current = [];
      continue;
    }
    current.push(`${(p.x * 10).toFixed(2)},${valToY(p.val).toFixed(2)}`);
  }
  if (current.length >= 2) segments.push(current.join(' '));
  return segments;
}

export const HilegaMilegaPane: React.FC<HilegaMilegaPaneProps> = ({
  visibleBricks,
  dataMap,
  config,
  brickIndexToPlotXPct,
  hoveredBrickIdx,
  crosshairXPct,
  onOpenSettings,
  onClose,
}) => {
  const { isLight } = useTheme();
  const { rsiPoints, fillPolys, rsiPaths, strengthPaths, pricePaths } = useMemo(() => {
    const rPts: Array<{ x: number; rsi: number }> = [];
    const rRaw: Array<{ x: number; val: number | null }> = [];
    const wRaw: Array<{ x: number; val: number | null }> = [];
    const eRaw: Array<{ x: number; val: number | null }> = [];

    for (const brick of visibleBricks) {
      const pt = dataMap.get(brick.index);
      const x = brickIndexToPlotXPct(brick.index);
      if (!Number.isFinite(x)) continue;
      const rsiVal = pt?.rsi ?? null;
      const wmaVal = pt?.strengthWma ?? null;
      const emaVal = pt?.priceEma ?? null;
      if (rsiVal !== null && Number.isFinite(rsiVal)) {
        rPts.push({ x, rsi: rsiVal });
      }
      rRaw.push({ x, val: rsiVal });
      wRaw.push({ x, val: wmaVal });
      eRaw.push({ x, val: emaVal });
    }

    return {
      rsiPoints: rPts,
      fillPolys: buildFillPolygons(rPts),
      rsiPaths: buildLinePaths(rRaw),
      strengthPaths: buildLinePaths(wRaw),
      pricePaths: buildLinePaths(eRaw),
    };
  }, [visibleBricks, dataMap, brickIndexToPlotXPct]);

  const activeBrickIdx =
    hoveredBrickIdx !== null
      ? hoveredBrickIdx
      : visibleBricks[visibleBricks.length - 1]?.index ?? null;
  const activePt = activeBrickIdx !== null ? dataMap.get(activeBrickIdx) || null : null;

  const y70 = valToY(70);
  const y50 = valToY(50);
  const y30 = valToY(30);

  return (
    <div
      aria-label="Hilega-Milega Oscillator Pane"
      className="h-32 sm:h-40 shrink-0 flex bg-white dark:bg-[#000000] border-t border-gray-200 dark:border-[#1f242d] select-none"
    >
      {/* Left Plot Area — Matches Renko chart width 1:1 */}
      <div className="flex-1 relative overflow-hidden">
        {/* Compact Indicator Legend Header (Clean unboxed metadata, tabular figures) */}
        <div className="absolute top-1 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] font-mono tabular-nums bg-white/90 dark:bg-black/85 px-1.5 py-0.5 rounded">
            <span className="font-bold text-gray-900 dark:text-slate-200 whitespace-nowrap">
              Hilega-Milega ({config.rsiLength}, {config.strengthWmaLength}, {config.priceEmaLength})
            </span>
            <span className="text-gray-600 dark:text-slate-300 whitespace-nowrap">
              RSI{' '}
              <span className="text-gray-900 dark:text-white font-semibold">
                {activePt?.rsi !== null && activePt?.rsi !== undefined ? activePt.rsi.toFixed(2) : '—'}
              </span>
            </span>
            <span className="text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              Price{' '}
              <span className="font-semibold">
                {activePt?.priceEma !== null && activePt?.priceEma !== undefined ? activePt.priceEma.toFixed(2) : '—'}
              </span>
            </span>
            <span className="text-rose-600 dark:text-rose-400 whitespace-nowrap">
              Strength{' '}
              <span className="font-semibold">
                {activePt?.strengthWma !== null && activePt?.strengthWma !== undefined
                  ? activePt.strengthWma.toFixed(2)
                  : '—'}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-1 pointer-events-auto shrink-0">
            <button
              type="button"
              onClick={onOpenSettings}
              title="Indicator settings"
              aria-label="Hilega-Milega settings"
              className="p-1 rounded text-gray-500 hover:text-black hover:bg-gray-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/90 transition"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Hide Hilega-Milega pane"
              aria-label="Hide Hilega-Milega pane"
              className="p-1 rounded text-gray-500 hover:text-rose-600 hover:bg-gray-100 dark:text-slate-400 dark:hover:text-rose-300 dark:hover:bg-slate-800/90 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Synchronized Crosshair Vertical Line */}
        {crosshairXPct !== null && (
          <div
            style={{ left: `${crosshairXPct}%` }}
            className="absolute inset-y-0 w-px border-l border-dashed border-gray-400/70 dark:border-slate-500/60 pointer-events-none z-15"
          />
        )}

        {/* Oscillator SVG Plot */}
        {rsiPoints.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-[11px] font-mono text-gray-500 dark:text-slate-500">
            Waiting for enough confirmed Renko bricks to compute Hilega-Milega ({config.rsiLength})...
          </div>
        ) : (
          <svg
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            shapeRendering="geometricPrecision"
            className="w-full h-full block"
          >
            {/* Subtle 70 & 30 Reference Guides */}
            <line
              x1="0"
              y1={y70}
              x2="1000"
              y2={y70}
              stroke={isLight ? 'rgba(100, 116, 139, 0.28)' : 'rgba(148, 163, 184, 0.2)'}
              strokeWidth="1"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1={y30}
              x2="1000"
              y2={y30}
              stroke={isLight ? 'rgba(100, 116, 139, 0.28)' : 'rgba(148, 163, 184, 0.2)'}
              strokeWidth="1"
              strokeDasharray="4 4"
              vectorEffect="non-scaling-stroke"
            />

            {/* Exact 50-Level Shaded Fills: Red above 50, Aqua at/below 50 */}
            {fillPolys.map((poly, idx) => (
              <polygon
                key={`hm-fill-${idx}`}
                points={poly.points}
                fill={poly.kind === 'above' ? 'rgba(239, 68, 68, 0.32)' : 'rgba(6, 182, 212, 0.28)'}
              />
            ))}

            {/* Green 50 Midline (ax.axhline(50, color="green", lw=1)) */}
            <line
              x1="0"
              y1={y50}
              x2="1000"
              y2={y50}
              stroke="#16a34a"
              strokeWidth="1.2"
              strokeOpacity="0.85"
              vectorEffect="non-scaling-stroke"
            />

            {/* RSI - Plot (High-contrast crisp line adapted for Light/Dark) */}
            {rsiPaths.map((pts, idx) => (
              <polyline
                key={`hm-rsi-${idx}`}
                fill="none"
                stroke={isLight ? '#111827' : '#e2e8f0'}
                strokeWidth="1.75"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={pts}
              />
            ))}

            {/* Strength — WMA(RSI, 21) in Red */}
            {strengthPaths.map((pts, idx) => (
              <polyline
                key={`hm-wma-${idx}`}
                fill="none"
                stroke="#ef4444"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={pts}
              />
            ))}

            {/* Price — EMA(RSI, 3) in Green */}
            {pricePaths.map((pts, idx) => (
              <polyline
                key={`hm-ema-${idx}`}
                fill="none"
                stroke="#16a34a"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={pts}
              />
            ))}
          </svg>
        )}
      </div>

      {/* Right Oscillator Scale Gutter — Matches Renko chart w-20 sm:w-24 axis width 1:1 */}
      <div className="w-20 sm:w-24 shrink-0 border-l border-gray-200 dark:border-[#1f242d] bg-gray-50 dark:bg-[#050608] relative font-mono text-[10px] tabular-nums text-gray-500 dark:text-slate-400 overflow-hidden">
        <span style={{ top: `${y70 / 10}%` }} className="absolute left-2 -translate-y-1/2">
          70.00
        </span>
        <span
          style={{ top: `${y50 / 10}%` }}
          className="absolute left-2 -translate-y-1/2 text-emerald-600 dark:text-emerald-400 font-semibold"
        >
          50.00
        </span>
        <span style={{ top: `${y30 / 10}%` }} className="absolute left-2 -translate-y-1/2">
          30.00
        </span>

        {/* Live current Price (EMA 3) marker on the oscillator scale */}
        {activePt?.priceEma !== null && activePt?.priceEma !== undefined && (
          <span
            style={{ top: `${valToY(activePt.priceEma) / 10}%` }}
            className="absolute right-1 -translate-y-1/2 px-1 py-0.25 rounded bg-emerald-600 text-white text-[9.5px] font-bold"
          >
            {activePt.priceEma.toFixed(1)}
          </span>
        )}
      </div>
    </div>
  );
};
