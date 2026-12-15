import React, { useEffect, useMemo, useRef } from 'react';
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

function valToNormY(val: number): number {
  const clamped = Math.max(Y_MIN, Math.min(Y_MAX, val));
  // 6% top/bottom padding so extreme 0/100 values remain crisp and unclipped
  return 0.06 + ((Y_MAX - clamped) / (Y_MAX - Y_MIN)) * 0.88;
}

function snapHalf(v: number, dpr: number): number {
  return (Math.round(v * dpr) + 0.5) / dpr;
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
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const renderRef = useRef<() => void>(() => {});

  const series = useMemo(() => {
    const rPts: Array<{ xPct: number; rsi: number }> = [];
    const rRaw: Array<{ xPct: number; val: number | null }> = [];
    const wRaw: Array<{ xPct: number; val: number | null }> = [];
    const eRaw: Array<{ xPct: number; val: number | null }> = [];

    for (const brick of visibleBricks) {
      const pt = dataMap.get(brick.index);
      const xPct = brickIndexToPlotXPct(brick.index);
      if (!Number.isFinite(xPct)) continue;
      const rsiVal = pt?.rsi ?? null;
      const wmaVal = pt?.strengthWma ?? null;
      const emaVal = pt?.priceEma ?? null;
      if (rsiVal !== null && Number.isFinite(rsiVal)) {
        rPts.push({ xPct, rsi: rsiVal });
      }
      rRaw.push({ xPct, val: rsiVal });
      wRaw.push({ xPct, val: wmaVal });
      eRaw.push({ xPct, val: emaVal });
    }

    return { rPts, rRaw, wRaw, eRaw };
  }, [visibleBricks, dataMap, brickIndexToPlotXPct]);

  renderRef.current = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = sizeRef.current.width || canvas.clientWidth;
    const height = sizeRef.current.height || canvas.clientHeight;
    if (width <= 1 || height <= 1) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const targetW = Math.max(1, Math.round(width * dpr));
    const targetH = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const y70Px = snapHalf(valToNormY(70) * height, dpr);
    const y50Px = snapHalf(valToNormY(50) * height, dpr);
    const y30Px = snapHalf(valToNormY(30) * height, dpr);

    // Subtle 70 & 30 dashed reference guides
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.26)' : 'rgba(148, 163, 184, 0.18)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    for (const gy of [y70Px, y30Px]) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(width, gy);
      ctx.stroke();
    }
    ctx.restore();

    if (series.rPts.length >= 2) {
      // Exact 50-Level Shaded Fills: Red above 50, Aqua at/below 50
      const yMid = valToNormY(MIDLINE) * height;
      for (let i = 0; i < series.rPts.length - 1; i++) {
        const a = series.rPts[i];
        const b = series.rPts[i + 1];
        const da = a.rsi - MIDLINE;
        const db = b.rsi - MIDLINE;
        const xa = (a.xPct / 100) * width;
        const xb = (b.xPct / 100) * width;
        const ya = valToNormY(a.rsi) * height;
        const yb = valToNormY(b.rsi) * height;

        if ((da >= 0 && db >= 0) || (da <= 0 && db <= 0)) {
          const isAbove = da > 0 || db > 0;
          ctx.fillStyle = isAbove ? 'rgba(242, 54, 69, 0.24)' : 'rgba(6, 182, 212, 0.22)';
          ctx.beginPath();
          ctx.moveTo(xa, yMid);
          ctx.lineTo(xa, ya);
          ctx.lineTo(xb, yb);
          ctx.lineTo(xb, yMid);
          ctx.closePath();
          ctx.fill();
        } else {
          const t = (MIDLINE - a.rsi) / (b.rsi - a.rsi);
          const xc = xa + t * (xb - xa);
          ctx.fillStyle = da > 0 ? 'rgba(242, 54, 69, 0.24)' : 'rgba(6, 182, 212, 0.22)';
          ctx.beginPath();
          ctx.moveTo(xa, yMid);
          ctx.lineTo(xa, ya);
          ctx.lineTo(xc, yMid);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = db > 0 ? 'rgba(242, 54, 69, 0.24)' : 'rgba(6, 182, 212, 0.22)';
          ctx.beginPath();
          ctx.moveTo(xc, yMid);
          ctx.lineTo(xb, yb);
          ctx.lineTo(xb, yMid);
          ctx.closePath();
          ctx.fill();
        }
      }
    }

    // Green 50 Midline
    ctx.save();
    ctx.strokeStyle = isLight ? 'rgba(22, 163, 74, 0.78)' : 'rgba(34, 197, 94, 0.72)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y50Px);
    ctx.lineTo(width, y50Px);
    ctx.stroke();
    ctx.restore();

    const drawSeriesLine = (
      pts: Array<{ xPct: number; val: number | null }>,
      color: string,
      lineWidth: number
    ) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      let drawing = false;
      ctx.beginPath();
      let lastPt: { x: number; y: number } | null = null;
      for (const p of pts) {
        if (p.val === null || !Number.isFinite(p.val)) {
          if (drawing) {
            ctx.stroke();
            ctx.beginPath();
            drawing = false;
          }
          continue;
        }
        const x = (p.xPct / 100) * width;
        const y = valToNormY(p.val) * height;
        if (!drawing) {
          ctx.moveTo(x, y);
          drawing = true;
        } else {
          ctx.lineTo(x, y);
        }
        lastPt = { x, y };
      }
      if (drawing) ctx.stroke();
      if (lastPt) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(lastPt.x, lastPt.y, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    };

    // Crisp HiDPI Lines: RSI, Strength WMA(21), Price EMA(3)
    drawSeriesLine(series.rRaw, isLight ? '#0f172a' : '#e2e8f0', 1.6);
    drawSeriesLine(series.wRaw, '#F23645', 1.85);
    drawSeriesLine(series.eRaw, '#089981', 1.85);

    ctx.restore();
  };

  useEffect(() => {
    const id = requestAnimationFrame(() => renderRef.current());
    return () => cancelAnimationFrame(id);
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      sizeRef.current = { width: canvas.clientWidth, height: canvas.clientHeight };
      renderRef.current();
    };
    syncSize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(syncSize);
      ro.observe(canvas);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', syncSize);
    return () => window.removeEventListener('resize', syncSize);
  }, []);

  const activeBrickIdx =
    hoveredBrickIdx !== null
      ? hoveredBrickIdx
      : visibleBricks[visibleBricks.length - 1]?.index ?? null;
  const activePt = activeBrickIdx !== null ? dataMap.get(activeBrickIdx) || null : null;

  return (
    <div
      aria-label="Hilega-Milega Oscillator Pane"
      className="h-24 sm:h-[104px] shrink-0 flex bg-white dark:bg-[#0D101B] border-t border-slate-200 dark:border-[#1B2134] select-none"
    >
      {/* Left Plot Area — Matches Renko chart width 1:1 */}
      <div className="flex-1 relative overflow-hidden">
        {/* Compact Indicator Legend Header */}
        <div className="absolute top-1 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10px] sm:text-[10.5px] font-sans tabular-nums bg-white/90 dark:bg-[#0D101B]/85 px-1.5 py-0.5 rounded">
            <span className="font-bold text-slate-900 dark:text-slate-200 whitespace-nowrap">
              Hilega-Milega ({config.rsiLength}, {config.strengthWmaLength}, {config.priceEmaLength})
            </span>
            <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
              RSI{' '}
              <span className="text-slate-900 dark:text-white font-semibold">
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
              className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800/90 transition cursor-pointer"
            >
              <Settings2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={onClose}
              title="Hide Hilega-Milega pane"
              aria-label="Hide Hilega-Milega pane"
              className="p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-rose-300 dark:hover:bg-slate-800/90 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Synchronized Crosshair Vertical Line */}
        {crosshairXPct !== null && (
          <div
            style={{ left: `${crosshairXPct}%` }}
            className="absolute inset-y-0 w-px border-l border-dashed border-slate-400/70 dark:border-slate-500/60 pointer-events-none z-15"
          />
        )}

        {series.rPts.length === 0 ? (
          <div className="w-full h-full flex items-center justify-center text-[11px] font-sans text-slate-500 dark:text-slate-500">
            Waiting for enough confirmed Renko bricks to compute Hilega-Milega ({config.rsiLength})...
          </div>
        ) : (
          <canvas
            ref={canvasRef}
            aria-label="Hilega-Milega HiDPI Canvas"
            className="w-full h-full block"
          />
        )}
      </div>

      {/* Right Oscillator Scale Gutter — Matches Renko chart w-20 sm:w-24 axis width 1:1 */}
      <div className="w-20 sm:w-24 shrink-0 border-l border-slate-200 dark:border-[#1B2134] bg-slate-50/70 dark:bg-[#0D101B] relative font-sans text-[10px] tabular-nums text-slate-500 dark:text-[#6B7494] overflow-hidden">
        <span style={{ top: `${valToNormY(70) * 100}%` }} className="absolute left-2 -translate-y-1/2">
          70.00
        </span>
        <span
          style={{ top: `${valToNormY(50) * 100}%` }}
          className="absolute left-2 -translate-y-1/2 text-emerald-600 dark:text-emerald-400 font-semibold"
        >
          50.00
        </span>
        <span style={{ top: `${valToNormY(30) * 100}%` }} className="absolute left-2 -translate-y-1/2">
          30.00
        </span>

        {activePt?.priceEma !== null && activePt?.priceEma !== undefined && (
          <span
            style={{ top: `${valToNormY(activePt.priceEma) * 100}%` }}
            className="absolute right-1 -translate-y-1/2 px-1.5 py-0.25 rounded bg-[#089981] text-white text-[9.5px] font-bold shadow-xs"
          >
            {activePt.priceEma.toFixed(1)}
          </span>
        )}
      </div>
    </div>
  );
};
