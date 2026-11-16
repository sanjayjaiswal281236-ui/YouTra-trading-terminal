import { useEffect, useRef, useState } from 'react';
import { SymbolMarket } from '../types/trading';

export type FlashDirection = 'up' | 'down' | null;

/**
 * Tracks real-time market price ticks across all instruments and triggers
 * a non-blocking 550ms directional flash animation when actual received price changes.
 * Also preserves the last tick direction ('up' | 'down') for directional arrows.
 */
export function usePriceFlashes(symbols: Record<string, SymbolMarket>) {
  const prevPricesRef = useRef<Record<string, number>>({});
  const [flashes, setFlashes] = useState<Record<string, FlashDirection>>({});
  const [lastTickDir, setLastTickDir] = useState<Record<string, 'up' | 'down'>>({});

  useEffect(() => {
    const newFlashes: Record<string, FlashDirection> = {};
    const newDirs: Record<string, 'up' | 'down'> = {};
    let hasChanges = false;

    Object.values(symbols).forEach(sym => {
      if (!sym || typeof sym.cmp !== 'number') return;
      const prev = prevPricesRef.current[sym.epic];
      if (prev !== undefined && prev !== sym.cmp && prev > 0) {
        const dir = sym.cmp > prev ? 'up' : 'down';
        newFlashes[sym.epic] = dir;
        newDirs[sym.epic] = dir;
        hasChanges = true;
      }
      prevPricesRef.current[sym.epic] = sym.cmp;
    });

    if (hasChanges) {
      setFlashes(prev => ({ ...prev, ...newFlashes }));
      setLastTickDir(prev => ({ ...prev, ...newDirs }));
      const timer = setTimeout(() => {
        setFlashes(prev => {
          const cleared = { ...prev };
          Object.keys(newFlashes).forEach(k => {
            cleared[k] = null;
          });
          return cleared;
        });
      }, 550);
      return () => clearTimeout(timer);
    }
  }, [symbols]);

  return Object.assign(flashes, { lastTickDir });
}

/**
 * Tracks newly confirmed Renko bricks per instrument.
 * Only animates a brick when a genuinely new confirmed brick index arrives from the engine,
 * keeping all historical bricks stable.
 */
export function useConfirmedBrickTracker(symbols: Record<string, SymbolMarket>) {
  const maxBrickIndexRef = useRef<Record<string, number>>({});
  const [newlyConfirmedBrick, setNewlyConfirmedBrick] = useState<Record<string, number | null>>({});

  useEffect(() => {
    const updates: Record<string, number> = {};
    let changed = false;

    Object.values(symbols).forEach(sym => {
      if (!sym || !Array.isArray(sym.bricksHistory) || sym.bricksHistory.length === 0) return;
      const latestBrick = sym.bricksHistory[sym.bricksHistory.length - 1];
      if (!latestBrick) return;

      const prevMax = maxBrickIndexRef.current[sym.epic];
      if (prevMax !== undefined && latestBrick.index > prevMax) {
        updates[sym.epic] = latestBrick.index;
        changed = true;
      }
      maxBrickIndexRef.current[sym.epic] = latestBrick.index;
    });

    if (changed) {
      setNewlyConfirmedBrick(prev => ({ ...prev, ...updates }));
      const timer = setTimeout(() => {
        setNewlyConfirmedBrick(prev => {
          const next = { ...prev };
          Object.keys(updates).forEach(ep => {
            next[ep] = null;
          });
          return next;
        });
      }, 3200);
      return () => clearTimeout(timer);
    }
  }, [symbols]);

  return newlyConfirmedBrick;
}

/**
 * Smoothly interpolates an actual numeric value (Balance, Equity, P&L)
 * without fabricating or altering backend financial figures.
 */
export function useAnimatedNumber(targetValue: number, durationMs = 360): {
  displayValue: number;
  flash: FlashDirection;
} {
  const [displayValue, setDisplayValue] = useState<number>(targetValue);
  const [flash, setFlash] = useState<FlashDirection>(null);
  const prevTargetRef = useRef<number>(targetValue);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevTargetRef.current;
    if (prev === targetValue) return;

    const dir: FlashDirection = targetValue > prev ? 'up' : 'down';
    setFlash(dir);
    prevTargetRef.current = targetValue;

    const startTime = performance.now();
    const startVal = displayValue;
    const delta = targetValue - startVal;

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayValue(startVal + delta * eased);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        setDisplayValue(targetValue);
      }
    };

    rafRef.current = requestAnimationFrame(step);
    const clearTimer = setTimeout(() => setFlash(null), 550);

    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      clearTimeout(clearTimer);
    };
  }, [targetValue, durationMs]);

  return { displayValue, flash };
}
