import type {
  ProtectionSettings,
  ProtectionStatusSnapshot,
  WeekendShieldPhase,
} from '../src/types/trading';

const DUBAI_OFFSET_MS = 4 * 60 * 60 * 1000; // UAE Dubai Time (GST, UTC+4 — no DST)
const WEEK_MINUTES = 7 * 24 * 60;
const DAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const DEFAULT_PROTECTION_SETTINGS: ProtectionSettings = {
  weekendShieldEnabled: true,
  dubaiStopDay: 6, // Saturday 01:30 GST (Fri night, 15 min before market close)
  dubaiStopTime: '01:30',
  entryCutoffBeforeStopMin: 45, // Stops new AUTO entries at Sat 00:45 GST (60 min before close)
  dubaiStartDay: 1, // Monday 02:25 GST (includes 25-min Monday open cooldown)
  dubaiStartTime: '02:25',
  mondayCooldownMin: 25,
  hardSlEnabled: true,
  hardSlBricks: 3.5,
  spreadGuardEnabled: true,
  maxSpreadMultiplier: 3.0,
  leg2TrailingEnabled: true,
  leg2TrailingActivationBricks: 2.0,
  leg2TrailingDistanceBricks: 2.5,
};

function parseTimeHHMM(raw: string, fallbackH: number, fallbackM: number): { hours: number; minutes: number; normalized: string } {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) {
    return {
      hours: fallbackH,
      minutes: fallbackM,
      normalized: `${String(fallbackH).padStart(2, '0')}:${String(fallbackM).padStart(2, '0')}`,
    };
  }
  const hours = Math.max(0, Math.min(23, Number(m[1])));
  const minutes = Math.max(0, Math.min(59, Number(m[2])));
  return {
    hours,
    minutes,
    normalized: `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`,
  };
}

export function sanitizeProtectionSettings(
  input?: Partial<ProtectionSettings> | null,
  base: ProtectionSettings = DEFAULT_PROTECTION_SETTINGS
): ProtectionSettings {
  const src = input && typeof input === 'object' ? input : {};
  const stopParsed = parseTimeHHMM(
    typeof src.dubaiStopTime === 'string' ? src.dubaiStopTime : base.dubaiStopTime,
    1,
    30
  );
  const startParsed = parseTimeHHMM(
    typeof src.dubaiStartTime === 'string' ? src.dubaiStartTime : base.dubaiStartTime,
    2,
    25
  );
  const clampNum = (val: unknown, fallback: number, min: number, max: number, decimals = 2): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const c = Math.max(min, Math.min(max, n));
    return Number(c.toFixed(decimals));
  };
  const clampInt = (val: unknown, fallback: number, min: number, max: number): number => {
    const n = Math.round(Number(val));
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
  };

  return {
    weekendShieldEnabled:
      typeof src.weekendShieldEnabled === 'boolean' ? src.weekendShieldEnabled : base.weekendShieldEnabled,
    dubaiStopDay: clampInt(src.dubaiStopDay, base.dubaiStopDay, 0, 6),
    dubaiStopTime: stopParsed.normalized,
    entryCutoffBeforeStopMin: clampInt(src.entryCutoffBeforeStopMin, base.entryCutoffBeforeStopMin, 5, 360),
    dubaiStartDay: clampInt(src.dubaiStartDay, base.dubaiStartDay, 0, 6),
    dubaiStartTime: startParsed.normalized,
    mondayCooldownMin: clampInt(src.mondayCooldownMin, base.mondayCooldownMin, 0, 180),
    hardSlEnabled: typeof src.hardSlEnabled === 'boolean' ? src.hardSlEnabled : base.hardSlEnabled,
    hardSlBricks: clampNum(src.hardSlBricks, base.hardSlBricks, 1.5, 10, 2),
    spreadGuardEnabled:
      typeof src.spreadGuardEnabled === 'boolean' ? src.spreadGuardEnabled : base.spreadGuardEnabled,
    maxSpreadMultiplier: clampNum(src.maxSpreadMultiplier, base.maxSpreadMultiplier, 1.5, 15, 2),
    leg2TrailingEnabled:
      typeof src.leg2TrailingEnabled === 'boolean' ? src.leg2TrailingEnabled : base.leg2TrailingEnabled,
    leg2TrailingActivationBricks: clampNum(
      src.leg2TrailingActivationBricks,
      base.leg2TrailingActivationBricks,
      0.5,
      10,
      2
    ),
    leg2TrailingDistanceBricks: clampNum(
      src.leg2TrailingDistanceBricks,
      base.leg2TrailingDistanceBricks,
      1.0,
      8,
      2
    ),
  };
}

export function isCryptoInstrument(epic: string, category?: string): boolean {
  if (String(category || '').trim().toLowerCase() === 'crypto') return true;
  const upper = String(epic || '').trim().toUpperCase();
  return /^(BTC|ETH|SOL|XRP|ADA|DOGE|LTC|BNB|DOT|AVAX|LINK|MATIC|BCH|SHIB|TON|TRX|UNI|NEAR|SUI)/.test(upper);
}

function modWeek(min: number): number {
  return ((min % WEEK_MINUTES) + WEEK_MINUTES) % WEEK_MINUTES;
}

function inCyclicWeekInterval(curMin: number, startMin: number, endMin: number): boolean {
  const c = modWeek(curMin);
  const a = modWeek(startMin);
  const b = modWeek(endMin);
  if (a === b) return false;
  if (a < b) return c >= a && c < b;
  return c >= a || c < b;
}

export interface ComputedDubaiSchedule extends ProtectionStatusSnapshot {
  mostRecentStopAtMs: number;
  weekendAutoCloseKey: string;
  withinAutoCloseTriggerWindow: boolean;
}

export function computeProtectionStatus(
  settings: ProtectionSettings,
  nowMs: number = Date.now(),
  meta?: {
    lastWeekendAutoCloseKey?: string | null;
    lastWeekendAutoCloseAt?: string | null;
    lastWeekendAutoClosedCount?: number;
    spreadGuardBlockedEpics?: Record<
      string,
      { spread: number; baseline: number; multiplier: number; reason: string }
    >;
  }
): ComputedDubaiSchedule {
  const dubaiDate = new Date(nowMs + DUBAI_OFFSET_MS);
  const curDay = dubaiDate.getUTCDay();
  const curHour = dubaiDate.getUTCHours();
  const curMin = dubaiDate.getUTCMinutes();
  const curSec = dubaiDate.getUTCSeconds();
  const curMsInSec = dubaiDate.getUTCMilliseconds();

  const curWeekMinExact = curDay * 1440 + curHour * 60 + curMin + curSec / 60;
  const stopT = parseTimeHHMM(settings.dubaiStopTime, 1, 30);
  const startT = parseTimeHHMM(settings.dubaiStartTime, 2, 25);

  const stopWeekMin = settings.dubaiStopDay * 1440 + stopT.hours * 60 + stopT.minutes;
  const startWeekMin = settings.dubaiStartDay * 1440 + startT.hours * 60 + startT.minutes;
  const cutoffWeekMin = modWeek(stopWeekMin - settings.entryCutoffBeforeStopMin);
  const cooldownBeginWeekMin = modWeek(startWeekMin - settings.mondayCooldownMin);

  // Determine active weekend shield phase
  let phase: WeekendShieldPhase = 'ACTIVE';
  if (settings.weekendShieldEnabled) {
    if (inCyclicWeekInterval(curWeekMinExact, cutoffWeekMin, stopWeekMin)) {
      phase = 'PRE_CLOSE_CUTOFF';
    } else if (inCyclicWeekInterval(curWeekMinExact, stopWeekMin, cooldownBeginWeekMin)) {
      phase = 'WEEKEND_SHIELD';
    } else if (inCyclicWeekInterval(curWeekMinExact, cooldownBeginWeekMin, startWeekMin)) {
      phase = 'MONDAY_COOLDOWN';
    } else {
      phase = 'ACTIVE';
    }
  }

  // Exact ms until next stop and next start
  const weekStartUtcMs =
    nowMs -
    (((curDay * 86400 + curHour * 3600 + curMin * 60 + curSec) * 1000) + curMsInSec);
  const weekMs = WEEK_MINUTES * 60 * 1000;

  let nextStopAtMs = weekStartUtcMs + stopWeekMin * 60 * 1000;
  if (nextStopAtMs <= nowMs) nextStopAtMs += weekMs;
  const mostRecentStopAtMs = nextStopAtMs - weekMs;

  let nextStartAtMs = weekStartUtcMs + startWeekMin * 60 * 1000;
  if (nextStartAtMs <= nowMs) nextStartAtMs += weekMs;

  const stopDubaiDate = new Date(mostRecentStopAtMs + DUBAI_OFFSET_MS);
  const weekendAutoCloseKey = `${stopDubaiDate.getUTCFullYear()}-${String(stopDubaiDate.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}-${String(stopDubaiDate.getUTCDate()).padStart(2, '0')}T${stopT.normalized}-GST`;

  // Trigger window: only auto-close within 2 hours AFTER the configured Dubai stop time
  // so restarting mid-Sunday when markets are already closed won't fire stale close attempts
  const elapsedSinceStopMs = nowMs - mostRecentStopAtMs;
  const withinAutoCloseTriggerWindow =
    settings.weekendShieldEnabled &&
    phase === 'WEEKEND_SHIELD' &&
    elapsedSinceStopMs >= 0 &&
    elapsedSinceStopMs <= 2 * 60 * 60 * 1000;

  const dubaiTimeText = `${String(curHour).padStart(2, '0')}:${String(curMin).padStart(2, '0')}:${String(
    curSec
  ).padStart(2, '0')} GST`;
  const dubaiDayLabel = DAY_SHORT_NAMES[curDay];
  const nextStopDubaiLabel = `${DAY_SHORT_NAMES[settings.dubaiStopDay]} ${stopT.normalized} GST`;
  const nextStartDubaiLabel = `${DAY_SHORT_NAMES[settings.dubaiStartDay]} ${startT.normalized} GST`;

  return {
    serverNowMs: nowMs,
    dubaiTimeText,
    dubaiDayLabel,
    phase,
    blockingNewNonCryptoAutoEntries: settings.weekendShieldEnabled && phase !== 'ACTIVE',
    nextStopAtMs,
    nextStopDubaiLabel,
    msUntilStop: Math.max(0, nextStopAtMs - nowMs),
    nextStartAtMs,
    nextStartDubaiLabel,
    msUntilStart: Math.max(0, nextStartAtMs - nowMs),
    mostRecentStopAtMs,
    weekendAutoCloseKey,
    withinAutoCloseTriggerWindow,
    lastWeekendAutoCloseKey: meta?.lastWeekendAutoCloseKey ?? null,
    lastWeekendAutoCloseAt: meta?.lastWeekendAutoCloseAt ?? null,
    lastWeekendAutoClosedCount: meta?.lastWeekendAutoClosedCount ?? 0,
    spreadGuardBlockedEpics: meta?.spreadGuardBlockedEpics ? { ...meta.spreadGuardBlockedEpics } : {},
  };
}

/**
 * Tracks rolling calm-market normal spread baseline per instrument so transient spikes
 * are detected accurately without contaminating the baseline.
 */
export class SpreadBaselineTracker {
  private readonly baselines = new Map<string, { ema: number; samples: number }>();

  observe(epic: string, spread: number, tick: number): void {
    if (!Number.isFinite(spread) || spread <= 0) return;
    const minTick = Math.max(1e-8, Number(tick) || 0.01);
    const cleanSpread = Math.max(minTick, spread);
    const cur = this.baselines.get(epic);
    if (!cur) {
      this.baselines.set(epic, { ema: cleanSpread, samples: 1 });
      return;
    }
    // Only feed calm readings (<= 1.8x current baseline) into the EMA so spikes never inflate baseline
    if (cleanSpread <= cur.ema * 1.8 || cur.samples < 5) {
      const alpha = cur.samples < 10 ? 0.25 : 0.08;
      cur.ema = cur.ema * (1 - alpha) + cleanSpread * alpha;
      cur.samples += 1;
    }
  }

  evaluate(
    epic: string,
    liveSpread: number,
    tick: number,
    settings: ProtectionSettings
  ): { blocked: boolean; spread: number; baseline: number; multiplier: number; reason: string | null } {
    const minTick = Math.max(1e-8, Number(tick) || 0.01);
    const spread = Number.isFinite(liveSpread) && liveSpread > 0 ? liveSpread : minTick;
    const cur = this.baselines.get(epic);
    const baseline = cur && cur.ema > 0 ? cur.ema : spread;
    const multiplier = baseline > 0 ? spread / baseline : 1;

    if (!settings.spreadGuardEnabled) {
      return { blocked: false, spread, baseline, multiplier, reason: null };
    }
    // Require at least 3 calm samples and spread exceeding 2 ticks before flagging a spike
    if (!cur || cur.samples < 3 || spread <= minTick * 2) {
      return { blocked: false, spread, baseline, multiplier, reason: null };
    }
    if (multiplier > settings.maxSpreadMultiplier) {
      return {
        blocked: true,
        spread,
        baseline,
        multiplier: Number(multiplier.toFixed(2)),
        reason: `Spread spike on ${epic}: live ${spread.toFixed(4)} is ${multiplier.toFixed(1)}x normal ${baseline.toFixed(4)} (limit ${settings.maxSpreadMultiplier}x)`,
      };
    }
    return { blocked: false, spread, baseline, multiplier: Number(multiplier.toFixed(2)), reason: null };
  }
}

function snapToTick(val: number, tick: number): number {
  const t = Math.max(1e-8, Number(tick) || 0.01);
  const decimals = t < 0.0001 ? 5 : t < 0.001 ? 4 : t < 0.01 ? 3 : t < 0.1 ? 2 : t < 1 ? 1 : 0;
  return Number((Math.round(val / t) * t).toFixed(decimals));
}

export function computeHardCatastropheStopPrice(params: {
  direction: 'BUY' | 'SELL';
  refEntryPrice: number;
  brickSize: number;
  tick: number;
  hardSlBricks: number;
  minStopDistance?: number;
}): number | null {
  const { direction, refEntryPrice, brickSize, tick, hardSlBricks, minStopDistance = 0 } = params;
  if (!Number.isFinite(refEntryPrice) || refEntryPrice <= 0) return null;
  if (!Number.isFinite(brickSize) || brickSize <= 0) return null;
  const dist = Math.max(hardSlBricks * brickSize, Math.max(0, minStopDistance) * 1.05);
  const raw = direction === 'BUY' ? refEntryPrice - dist : refEntryPrice + dist;
  const snapped = snapToTick(raw, tick);
  return snapped > 0 ? snapped : null;
}

export function computeLeg2TrailingStopCandidate(params: {
  direction: 'BUY' | 'SELL';
  entryPrice: number;
  latestBrickClose: number;
  brickSize: number;
  tick: number;
  currentSl: number;
  currentBid: number;
  currentAsk: number;
  activationBricks: number;
  distanceBricks: number;
  useSupertrend?: boolean;
  supertrendValue?: number | null;
  minStopDistance?: number;
}): number | null {
  const {
    direction,
    entryPrice,
    latestBrickClose,
    brickSize,
    tick,
    currentSl,
    currentBid,
    currentAsk,
    activationBricks,
    distanceBricks,
    useSupertrend = false,
    supertrendValue = null,
    minStopDistance = 0,
  } = params;

  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return null;
  if (!Number.isFinite(latestBrickClose) || latestBrickClose <= 0) return null;
  if (!Number.isFinite(brickSize) || brickSize <= 0) return null;

  const profitBricks =
    direction === 'BUY'
      ? (latestBrickClose - entryPrice) / brickSize
      : (entryPrice - latestBrickClose) / brickSize;

  if (profitBricks < activationBricks) return null;

  const safeMinDist = Math.max(tick * 2, Math.max(0, minStopDistance) * 1.1);
  let rawTrail =
    direction === 'BUY'
      ? latestBrickClose - distanceBricks * brickSize
      : latestBrickClose + distanceBricks * brickSize;

  // Respect Supertrend line when Supertrend is active so trailing SL sits cleanly behind ST
  if (useSupertrend && typeof supertrendValue === 'number' && Number.isFinite(supertrendValue) && supertrendValue > 0) {
    if (direction === 'BUY') {
      rawTrail = Math.min(rawTrail, supertrendValue - 0.5 * brickSize);
    } else {
      rawTrail = Math.max(rawTrail, supertrendValue + 0.5 * brickSize);
    }
  }

  const candidate = snapToTick(rawTrail, tick);
  if (candidate <= 0) return null;

  if (direction === 'BUY') {
    const maxAllowedSl = (currentBid > 0 ? currentBid : latestBrickClose) - safeMinDist;
    if (candidate >= maxAllowedSl) return null;
    // Strictly tighten upward only
    if (currentSl > 0 && candidate <= currentSl + tick * 0.5) return null;
    return candidate;
  } else {
    const minAllowedSl = (currentAsk > 0 ? currentAsk : latestBrickClose) + safeMinDist;
    if (candidate <= minAllowedSl) return null;
    // Strictly tighten downward only
    if (currentSl > 0 && candidate >= currentSl - tick * 0.5) return null;
    return candidate;
  }
}
