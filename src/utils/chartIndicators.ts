import { RenkoBrick } from '../types/trading';

export interface HilegaMilegaConfig {
  enabled: boolean;
  rsiLength: number;
  strengthWmaLength: number;
  priceEmaLength: number;
}

export interface SupertrendConfig {
  enabled: boolean;
  atrLength: number;
  factor: number;
}

export interface ChartIndicatorsState {
  hilegaMilega: HilegaMilegaConfig;
  supertrend: SupertrendConfig;
}

export const DEFAULT_CHART_INDICATORS_STATE: ChartIndicatorsState = {
  hilegaMilega: {
    enabled: true,
    rsiLength: 9,
    strengthWmaLength: 21,
    priceEmaLength: 3,
  },
  supertrend: {
    enabled: false,
    atrLength: 1,
    factor: 2.1,
  },
};

export interface HilegaMilegaPoint {
  brickIndex: number;
  rsi: number | null;
  strengthWma: number | null;
  priceEma: number | null;
  direction: 1 | -1 | 0 | null;
  crossover: 'BULL' | 'BEAR' | null;
}

export interface SupertrendPoint {
  brickIndex: number;
  value: number | null;
  direction: 1 | -1 | 0; // 1 = bullish (green support below), -1 = bearish (red resistance above)
}

/**
 * Pine Script v4 rma(s, n) — SMA-seeded Wilder's moving average.
 * Matches:
 *   start = firstValid + n - 1
 *   out[start] = mean(v[firstValid : start + 1])
 *   out[i] = (out[i - 1] * (n - 1) + v[i]) / n
 */
export function computeRma(values: number[], length: number): number[] {
  const n = Math.max(1, Math.floor(length));
  const out = new Array<number>(values.length).fill(NaN);
  let firstValid = -1;
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      firstValid = i;
      break;
    }
  }
  if (firstValid === -1) return out;
  const start = firstValid + n - 1;
  if (start >= values.length) return out;

  let sum = 0;
  for (let i = firstValid; i <= start; i++) {
    if (!Number.isFinite(values[i])) return out;
    sum += values[i];
  }
  out[start] = sum / n;

  for (let i = start + 1; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      out[i] = out[i - 1];
    } else {
      out[i] = (out[i - 1] * (n - 1) + v) / n;
    }
  }
  return out;
}

/**
 * Pine Script v4 rsi(src, len).
 * Matches:
 *   d = src.diff()
 *   up, down = rma(clip(d, 0), n), rma(clip(-d, 0), n)
 *   rsi = down == 0 ? 100.0 : 100 - 100 / (1 + up / down)
 */
export function computeRsi(src: number[], length: number): number[] {
  const n = Math.max(1, Math.floor(length));
  const len = src.length;
  const out = new Array<number>(len).fill(NaN);
  if (len < 2) return out;

  const upRaw = new Array<number>(len).fill(NaN);
  const downRaw = new Array<number>(len).fill(NaN);
  for (let i = 1; i < len; i++) {
    const prev = src[i - 1];
    const curr = src[i];
    if (Number.isFinite(prev) && Number.isFinite(curr)) {
      const diff = curr - prev;
      upRaw[i] = diff > 0 ? diff : 0;
      downRaw[i] = diff < 0 ? -diff : 0;
    }
  }

  const up = computeRma(upRaw, n);
  const down = computeRma(downRaw, n);

  for (let i = 0; i < len; i++) {
    const u = up[i];
    const d = down[i];
    if (!Number.isFinite(u) || !Number.isFinite(d)) continue;
    if (d === 0) {
      out[i] = 100.0;
    } else {
      out[i] = 100 - 100 / (1 + u / d);
    }
  }
  return out;
}

/**
 * Pine Script v4 ema(s, n) — SMA-seeded exponential moving average.
 * Matches:
 *   start = firstValid + n - 1
 *   out[start] = mean(v[firstValid : start + 1])
 *   k = 2 / (n + 1)
 *   out[i] = v[i] * k + out[i - 1] * (1 - k)
 */
export function computeEma(values: number[], length: number): number[] {
  const n = Math.max(1, Math.floor(length));
  const out = new Array<number>(values.length).fill(NaN);
  let firstValid = -1;
  for (let i = 0; i < values.length; i++) {
    if (Number.isFinite(values[i])) {
      firstValid = i;
      break;
    }
  }
  if (firstValid === -1) return out;
  const start = firstValid + n - 1;
  if (start >= values.length) return out;

  let sum = 0;
  for (let i = firstValid; i <= start; i++) {
    if (!Number.isFinite(values[i])) return out;
    sum += values[i];
  }
  out[start] = sum / n;

  const k = 2 / (n + 1);
  for (let i = start + 1; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) {
      out[i] = out[i - 1];
    } else {
      out[i] = v * k + out[i - 1] * (1 - k);
    }
  }
  return out;
}

/**
 * Pine Script v4 wma(s, n) — Linearly weighted moving average.
 * Weights: [1, 2, ..., n], divided by n*(n+1)/2.
 */
export function computeWma(values: number[], length: number): number[] {
  const n = Math.max(1, Math.floor(length));
  const out = new Array<number>(values.length).fill(NaN);
  const weightSum = (n * (n + 1)) / 2;

  for (let i = n - 1; i < values.length; i++) {
    let acc = 0;
    let valid = true;
    for (let j = 0; j < n; j++) {
      const v = values[i - n + 1 + j];
      if (!Number.isFinite(v)) {
        valid = false;
        break;
      }
      acc += v * (j + 1);
    }
    if (valid) {
      out[i] = acc / weightSum;
    }
  }
  return out;
}

/**
 * Direct 1-for-1 implementation of the Pine v4 "Hilega-Milega" indicator:
 *   _rsi   = rsi(close, rsiLength)       // default 9 ("RSI - Plot")
 *   wma_21 = wma(_rsi, strengthWmaLength) // default 21 ("Strength")
 *   ema_3  = ema(_rsi, priceEmaLength)    // default 3 ("Price")
 */
export function computeHilegaMilega(
  bricks: RenkoBrick[],
  rsiLength = 9,
  strengthWmaLength = 21,
  priceEmaLength = 3
): Map<number, HilegaMilegaPoint> {
  const map = new Map<number, HilegaMilegaPoint>();
  if (!bricks || bricks.length === 0) return map;

  const closes = bricks.map(b => b.close);
  const rsiArr = computeRsi(closes, rsiLength);
  const wmaArr = computeWma(rsiArr, strengthWmaLength);
  const emaArr = computeEma(rsiArr, priceEmaLength);

  let lastNonZeroDir: 1 | -1 | null = null;

  for (let i = 0; i < bricks.length; i++) {
    const rsi = Number.isFinite(rsiArr[i]) ? rsiArr[i] : null;
    const strengthWma = Number.isFinite(wmaArr[i]) ? wmaArr[i] : null;
    const priceEma = Number.isFinite(emaArr[i]) ? emaArr[i] : null;
    const hasAll = rsi !== null && strengthWma !== null && priceEma !== null;
    const isBull = hasAll && rsi > strengthWma && priceEma > strengthWma;
    const isBear = hasAll && rsi < strengthWma && priceEma < strengthWma;
    const direction: 1 | -1 | 0 | null = !hasAll ? null : isBull ? 1 : isBear ? -1 : 0;

    let crossover: 'BULL' | 'BEAR' | null = null;
    if (direction === 1) {
      if (lastNonZeroDir === -1) {
        crossover = 'BULL';
      }
      lastNonZeroDir = 1;
    } else if (direction === -1) {
      if (lastNonZeroDir === 1) {
        crossover = 'BEAR';
      }
      lastNonZeroDir = -1;
    }

    map.set(bricks[i].index, {
      brickIndex: bricks[i].index,
      rsi,
      strengthWma,
      priceEma,
      direction,
      crossover,
    });
  }
  return map;
}

/**
 * Standard Pine Script Supertrend computed across Renko bricks.
 * Purely visual overlay for chart analysis.
 */
export function computeSupertrend(
  bricks: RenkoBrick[],
  atrLength = 1,
  factor = 2.1
): Map<number, SupertrendPoint> {
  const map = new Map<number, SupertrendPoint>();
  if (!bricks || bricks.length === 0) return map;

  const n = Math.max(1, Math.floor(atrLength));
  const mult = Math.max(0.1, Number.isFinite(factor) ? factor : 2.1);

  const highs = bricks.map(b => Math.max(b.open, b.close));
  const lows = bricks.map(b => Math.min(b.open, b.close));
  const closes = bricks.map(b => b.close);

  const tr = new Array<number>(bricks.length).fill(NaN);
  for (let i = 0; i < bricks.length; i++) {
    if (i === 0) {
      tr[i] = highs[i] - lows[i];
    } else {
      const prevClose = closes[i - 1];
      tr[i] = Math.max(
        highs[i] - lows[i],
        Math.abs(highs[i] - prevClose),
        Math.abs(lows[i] - prevClose)
      );
    }
  }

  const atr = computeRma(tr, n);
  const finalUpper = new Array<number>(bricks.length).fill(NaN);
  const finalLower = new Array<number>(bricks.length).fill(NaN);
  const dir = new Array<1 | -1 | 0>(bricks.length).fill(0);
  const stVal = new Array<number>(bricks.length).fill(NaN);

  for (let i = 0; i < bricks.length; i++) {
    const a = atr[i];
    if (!Number.isFinite(a)) {
      map.set(bricks[i].index, { brickIndex: bricks[i].index, value: null, direction: 0 });
      continue;
    }

    const hl2 = (highs[i] + lows[i]) / 2;
    const basicUpper = hl2 + mult * a;
    const basicLower = hl2 - mult * a;

    if (i === 0 || !Number.isFinite(finalUpper[i - 1]) || !Number.isFinite(finalLower[i - 1])) {
      finalUpper[i] = basicUpper;
      finalLower[i] = basicLower;
      dir[i] = bricks[i].close >= bricks[i].open ? 1 : -1;
      stVal[i] = dir[i] === 1 ? finalLower[i] : finalUpper[i];
    } else {
      const prevUpper = finalUpper[i - 1];
      const prevLower = finalLower[i - 1];
      const prevClose = closes[i - 1];

      finalUpper[i] = basicUpper < prevUpper || prevClose > prevUpper ? basicUpper : prevUpper;
      finalLower[i] = basicLower > prevLower || prevClose < prevLower ? basicLower : prevLower;

      const prevDir = dir[i - 1];
      if (prevDir === 1) {
        if (closes[i] < finalLower[i]) {
          dir[i] = -1;
          stVal[i] = finalUpper[i];
        } else {
          dir[i] = 1;
          stVal[i] = finalLower[i];
        }
      } else {
        if (closes[i] > finalUpper[i]) {
          dir[i] = 1;
          stVal[i] = finalLower[i];
        } else {
          dir[i] = -1;
          stVal[i] = finalUpper[i];
        }
      }
    }

    map.set(bricks[i].index, {
      brickIndex: bricks[i].index,
      value: Number.isFinite(stVal[i]) ? stVal[i] : null,
      direction: dir[i],
    });
  }

  return map;
}
