import React, { useEffect, useRef } from 'react';
import { RenkoBrick } from '../../types/trading';
import { HilegaMilegaPoint, SupertrendPoint } from '../../utils/chartIndicators';
import { useTheme } from '../../context/ThemeContext';

export interface BrickRunMetaEntry {
  runCount: number;
  isReversal: boolean;
  signalType: 'BUY' | 'SELL' | null;
}

export interface FormingBrickPreview {
  open: number;
  close: number;
  direction: 1 | -1;
  progressPct: number;
}

interface RenkoCanvasChartProps {
  visibleBricks: RenkoBrick[];
  formingBrick: FormingBrickPreview | null;
  showFormingBrick: boolean;
  brickRunMeta: Record<number, BrickRunMetaEntry>;
  hilegaMilegaMap: Map<number, HilegaMilegaPoint>;
  hilegaMilegaEnabled: boolean;
  supertrendMap: Map<number, SupertrendPoint>;
  supertrendEnabled: boolean;
  yGridTicks: Array<{ val: number; yPct: number }>;
  plotSlotWidthPct: number;
  computedBrickWidthPct: number;
  isDenseBricks: boolean;
  chartDimension: '2d' | '3d';
  showSignalLabels: boolean;
  isWaveActive: boolean;
  activePan: number;
  hoveredBrickIdx: number | null;
  newlyConfirmedIdx: number | null;
  cmp: number;
  brickIndexToPlotXPct: (brickIndex: number) => number;
  priceToYPercent: (price: number) => number;
  plotWidthPx: number;
}

function snapHalf(v: number, dpr: number): number {
  return (Math.round(v * dpr) + 0.5) / dpr;
}

function snapPx(v: number, dpr: number): number {
  return Math.round(v * dpr) / dpr;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  if (radius <= 0.25) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export const RenkoCanvasChart: React.FC<RenkoCanvasChartProps> = ({
  visibleBricks,
  formingBrick,
  showFormingBrick,
  brickRunMeta,
  hilegaMilegaMap,
  hilegaMilegaEnabled,
  supertrendMap,
  supertrendEnabled,
  yGridTicks,
  plotSlotWidthPct,
  computedBrickWidthPct,
  isDenseBricks,
  chartDimension,
  showSignalLabels,
  isWaveActive,
  activePan,
  hoveredBrickIdx,
  newlyConfirmedIdx,
  cmp,
  brickIndexToPlotXPct,
  priceToYPercent,
  plotWidthPx,
}) => {
  const { isLight } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ width: number; height: number }>({ width: 0, height: 0 });
  const rafRef = useRef<number | null>(null);
  const renderFnRef = useRef<() => void>(() => {});

  renderFnRef.current = () => {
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

    const gridColor = isLight ? 'rgba(15, 23, 42, 0.065)' : 'rgba(148, 163, 184, 0.085)';
    const vGridColor = isLight ? 'rgba(15, 23, 42, 0.05)' : 'rgba(148, 163, 184, 0.07)';

    // 1. Crisp 1px Physical Horizontal Price Gridlines
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    for (const tick of yGridTicks) {
      const y = snapHalf((tick.yPct / 100) * height, dpr);
      if (y < 0 || y > height) continue;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // 2. Vertical Brick Grid Columns (Synced 1:1 with X-Axis Ruler)
    ctx.strokeStyle = vGridColor;
    const minGapPx = (plotWidthPx || width) < 480 ? 88 : 96;
    let lastGridPx = -Infinity;
    for (const b of visibleBricks) {
      const cxPct = brickIndexToPlotXPct(b.index);
      if (cxPct < 3 || cxPct > 97) continue;
      const xPx = (cxPct / 100) * width;
      if (xPx - lastGridPx < minGapPx) continue;
      lastGridPx = xPx;
      const sx = snapHalf(xPx, dpr);
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.lineTo(sx, height);
      ctx.stroke();
    }

    // 3. Subtle Close-to-Close Step Path
    if (visibleBricks.length > 1) {
      ctx.save();
      ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.22)' : 'rgba(148, 163, 184, 0.16)';
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      visibleBricks.forEach((b, idx) => {
        const x = (brickIndexToPlotXPct(b.index) / 100) * width;
        const y = (priceToYPercent(b.close) / 100) * height;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    // 4. High-Resolution TradingView Renko Bricks
    const brickWidthPxRaw = (computedBrickWidthPct / 100) * width;
    const is3D = chartDimension === '3d';
    const cornerR = isDenseBricks ? 0.5 : Math.min(2.5, brickWidthPxRaw * 0.12);

    for (let i = 0; i < visibleBricks.length; i++) {
      const brick = visibleBricks[i];
      const slotCenterPct = 1 + (i + 0.5) * plotSlotWidthPct;
      const slotLeftPct = slotCenterPct - computedBrickWidthPct / 2;

      const xRaw = (slotLeftPct / 100) * width;
      const wRaw = Math.max(2, brickWidthPxRaw);
      const topVal = Math.max(brick.open, brick.close);
      const botVal = Math.min(brick.open, brick.close);
      const topYRaw = (priceToYPercent(topVal) / 100) * height;
      const botYRaw = (priceToYPercent(botVal) / 100) * height;
      const hRaw = Math.max(2.5, botYRaw - topYRaw);

      const x = snapPx(xRaw, dpr);
      const y = snapPx(topYRaw, dpr);
      const w = Math.max(2, snapPx(xRaw + wRaw, dpr) - x);
      const h = Math.max(2.5, snapPx(topYRaw + hRaw, dpr) - y);

      const isGreen = brick.direction === 1;
      const isHovered = hoveredBrickIdx === brick.index;
      const isLatest = i === visibleBricks.length - 1 && activePan === 0;
      const isNewlyConfirmed =
        newlyConfirmedIdx !== null &&
        newlyConfirmedIdx !== undefined &&
        brick.index === newlyConfirmedIdx;

      const meta = brickRunMeta[brick.index] || {
        runCount: 1,
        isReversal: false,
        signalType: null,
      };
      const hmPoint = hilegaMilegaEnabled ? hilegaMilegaMap.get(brick.index) : undefined;
      const isHmCrossover = hmPoint?.crossover != null;

      // TradingView Palette: Emerald/Teal #089981 & Crimson #F23645 (Crossover Royal Blue #2962FF)
      let topColor = isGreen ? '#10b981' : '#f43f5e';
      let botColor = isGreen ? '#059669' : '#e11d48';
      let borderColor = isGreen
        ? isLight ? '#047857' : '#34d399'
        : isLight ? '#be123c' : '#fb7185';

      if (!is3D) {
        topColor = isGreen ? '#089981' : '#F23645';
        botColor = topColor;
        borderColor = isGreen
          ? isLight ? '#067a67' : '#26a69a'
          : isLight ? '#c92331' : '#ff5263';
      }

      if (isHmCrossover) {
        topColor = '#3b82f6';
        botColor = '#1d4ed8';
        borderColor = isLight ? '#1e40af' : '#93c5fd';
      }

      // Soft focus glow for hovered or newly confirmed bricks
      if (isHovered || isNewlyConfirmed) {
        ctx.save();
        ctx.shadowColor = isNewlyConfirmed
          ? 'rgba(250, 204, 21, 0.55)'
          : isLight ? 'rgba(37, 99, 235, 0.35)' : 'rgba(255, 255, 255, 0.35)';
        ctx.shadowBlur = isNewlyConfirmed ? 10 : 6;
        ctx.fillStyle = topColor;
        drawRoundedRect(ctx, x, y, w, h, cornerR);
        ctx.fill();
        ctx.restore();
      }

      // Brick Body Fill
      if (is3D) {
        const grad = ctx.createLinearGradient(x, y, x, y + h);
        grad.addColorStop(0, topColor);
        grad.addColorStop(1, botColor);
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = topColor;
      }
      drawRoundedRect(ctx, x, y, w, h, cornerR);
      ctx.fill();

      // Subtle 3D top specular bevel (crisp 1px, no blurry skew)
      if (is3D && !isDenseBricks && w >= 6 && h >= 5) {
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.lineWidth = 1;
        const bx1 = snapHalf(x + 1, dpr);
        const bx2 = snapHalf(x + w - 1, dpr);
        const by = snapHalf(y + 1, dpr);
        ctx.beginPath();
        ctx.moveTo(bx1, by);
        ctx.lineTo(bx2, by);
        ctx.stroke();
        ctx.restore();
      }

      // Brick Outline (sharp 1px, brightened on hover/latest/reversal)
      if (!isDenseBricks || isHovered || isLatest) {
        ctx.save();
        ctx.strokeStyle = isHovered
          ? (isLight ? '#0f172a' : '#ffffff')
          : isLatest
          ? '#f59e0b'
          : meta.isReversal && !isDenseBricks
          ? (isLight ? '#d97706' : '#fbbf24')
          : borderColor;
        ctx.lineWidth = isHovered ? 1.75 : isLatest ? 1.4 : 0.9;
        drawRoundedRect(ctx, x + 0.5, y + 0.5, Math.max(1, w - 1), Math.max(1, h - 1), cornerR);
        ctx.stroke();
        ctx.restore();
      }

      // Optional Entry Signal / Reversal Badge
      const showBrickSignal =
        showSignalLabels && meta.signalType && (!isWaveActive || isLatest);
      if (showBrickSignal && meta.signalType) {
        const isBuy = meta.signalType === 'BUY';
        const label = isBuy ? '▲ BUY 1' : '▼ SELL 1';
        ctx.save();
        ctx.font = '700 10px Inter, system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(label).width;
        const pw = tw + 10;
        const ph = 16;
        const cx = x + w / 2;
        const px = Math.max(2, Math.min(width - pw - 2, cx - pw / 2));
        const py = isBuy ? Math.max(2, y - ph - 4) : Math.min(height - ph - 2, y + h + 4);
        ctx.fillStyle = isBuy ? '#10b981' : '#f43f5e';
        drawRoundedRect(ctx, px, py, pw, ph, 4);
        ctx.fill();
        ctx.fillStyle = isBuy ? '#052e16' : '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, px + pw / 2, py + ph / 2 + 0.5);
        ctx.restore();
      } else if (showSignalLabels && meta.isReversal && !isDenseBricks && w >= 8) {
        const revLabel = isGreen ? '▲REV' : '▼REV';
        ctx.save();
        ctx.font = '700 9.5px Inter, system-ui, sans-serif';
        ctx.fillStyle = isGreen
          ? isLight ? '#047857' : '#6ee7b7'
          : isLight ? '#be123c' : '#fda4af';
        ctx.textAlign = 'center';
        ctx.textBaseline = isGreen ? 'top' : 'bottom';
        ctx.fillText(revLabel, x + w / 2, isGreen ? Math.min(height - 12, y + h + 2) : Math.max(12, y - 2));
        ctx.restore();
      }
    }

    // 5. Forming Renko Brick (Dashed Live Progress Brick)
    if (showFormingBrick && activePan === 0 && formingBrick && visibleBricks.length > 0) {
      const slotCenterPct = 1 + (visibleBricks.length + 0.5) * plotSlotWidthPct;
      const slotLeftPct = Math.min(97.5, slotCenterPct - computedBrickWidthPct / 2);
      const xRaw = (slotLeftPct / 100) * width;
      const wRaw = Math.max(3, brickWidthPxRaw);
      const topVal = Math.max(formingBrick.open, formingBrick.close);
      const botVal = Math.min(formingBrick.open, formingBrick.close);
      const topYRaw = (priceToYPercent(topVal) / 100) * height;
      const botYRaw = (priceToYPercent(botVal) / 100) * height;
      const hRaw = Math.max(4, botYRaw - topYRaw);

      const x = snapPx(xRaw, dpr);
      const y = snapPx(topYRaw, dpr);
      const w = Math.max(3, snapPx(xRaw + wRaw, dpr) - x);
      const h = Math.max(4, snapPx(topYRaw + hRaw, dpr) - y);
      const isFormingGreen = formingBrick.direction === 1;

      ctx.save();
      ctx.fillStyle = isFormingGreen
        ? isLight ? 'rgba(16, 185, 129, 0.18)' : 'rgba(16, 185, 129, 0.24)'
        : isLight ? 'rgba(244, 63, 94, 0.18)' : 'rgba(244, 63, 94, 0.24)';
      drawRoundedRect(ctx, x, y, w, h, cornerR);
      ctx.fill();

      ctx.strokeStyle = isFormingGreen
        ? isLight ? '#059669' : '#6ee7b7'
        : isLight ? '#e11d48' : '#fda4af';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([3, 2.5]);
      drawRoundedRect(ctx, x + 0.5, y + 0.5, Math.max(2, w - 1), Math.max(2, h - 1), cornerR);
      ctx.stroke();

      if (!isDenseBricks) {
        ctx.setLineDash([]);
        const pctLabel = `${Math.max(0, Math.min(99, Math.round(formingBrick.progressPct || 0)))}%`;
        ctx.font = '700 10px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(pctLabel).width;
        const pw = tw + 10;
        const ph = 16;
        const px = Math.max(2, Math.min(width - pw - 2, x + w / 2 - pw / 2));
        const py = Math.max(2, y - ph - 4);
        ctx.fillStyle = isLight ? '#fef3c7' : 'rgba(245, 158, 11, 0.24)';
        drawRoundedRect(ctx, px, py, pw, ph, 4);
        ctx.fill();
        ctx.strokeStyle = isLight ? '#f59e0b' : 'rgba(251, 191, 36, 0.65)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = isLight ? '#92400e' : '#fde68a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(pctLabel, px + pw / 2, py + ph / 2 + 0.5);
      }
      ctx.restore();
    }

    // 6. High-Resolution Supertrend Overlay (Drawn Directly in Canvas Space)
    if (supertrendEnabled && visibleBricks.length > 0 && supertrendMap.size > 0) {
      const segments: Array<{ dir: 1 | -1; pts: Array<{ x: number; y: number }> }> = [];
      let curSeg: { dir: 1 | -1; pts: Array<{ x: number; y: number }> } | null = null;

      for (const b of visibleBricks) {
        const pt = supertrendMap.get(b.index);
        if (!pt || pt.value === null || pt.direction === 0) {
          curSeg = null;
          continue;
        }
        const xPct = brickIndexToPlotXPct(b.index);
        const yPct = priceToYPercent(pt.value);
        if (!Number.isFinite(xPct) || !Number.isFinite(yPct)) continue;
        const px = (xPct / 100) * width;
        const py = (yPct / 100) * height;
        if (!curSeg || curSeg.dir !== pt.direction) {
          curSeg = { dir: pt.direction, pts: [{ x: px, y: py }] };
          segments.push(curSeg);
        } else {
          curSeg.pts.push({ x: px, y: py });
        }
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const seg of segments) {
        const color = seg.dir === 1 ? (isLight ? '#4f46e5' : '#818cf8') : (isLight ? '#e11d48' : '#fb7185');
        if (seg.pts.length === 1) {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(seg.pts[0].x, seg.pts[0].y, 3, 0, Math.PI * 2);
          ctx.fill();
        } else if (seg.pts.length > 1) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 2;
          ctx.beginPath();
          seg.pts.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 7. Crisp Live CMP Dashed Price Line
    if (cmp > 0) {
      const cmpYPct = priceToYPercent(cmp);
      if (cmpYPct >= 0 && cmpYPct <= 100) {
        const cy = snapHalf((cmpYPct / 100) * height, dpr);
        ctx.save();
        ctx.strokeStyle = isLight ? 'rgba(99, 102, 241, 0.8)' : 'rgba(139, 141, 248, 0.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(width, cy);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  };

  // Schedule crisp rAF repaint whenever props change
  useEffect(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      renderFnRef.current();
    });
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  });

  // ResizeObserver for crisp instant HiDPI canvas resize
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const syncSize = () => {
      sizeRef.current = { width: canvas.clientWidth, height: canvas.clientHeight };
      renderFnRef.current();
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

  return (
    <canvas
      ref={canvasRef}
      aria-label="Renko High-Resolution Canvas Chart"
      className="absolute inset-0 w-full h-full block pointer-events-none"
    />
  );
};
