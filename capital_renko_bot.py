#!/usr/bin/env python3
"""
Autonomous Multi-Portfolio LIVE Renko ATR Strategy Bot for Capital.com
======================================================================
- LIVE Capital.com Only (`https://api-capital.backend-capital.com/api/v1`)
- Standalone Python 3 daemon: One process, zero TradingView dependency, 24x7 runtime.
- Monitored Live Instruments: XAUUSD, US100, US30, ETHUSD, BTCUSD, USOIL
- Dynamic Percentage-of-Capital Lot Sizing: Calculates position sizing per trade based on
  live account equity and distance to Stop Loss (or % capital allocation).
- Strategy Guard (2-Brick Qualification) + Optional Supertrend Filter
- Broker-side trailing SL/TP guards + software execution + state persistence.
"""

import asyncio
import json
import logging
import math
import os
import signal
import sys
import time
from bisect import bisect_left
from datetime import datetime, timedelta, timezone

import aiohttp
import yaml

LIVE_REST = "https://api-capital.backend-capital.com/api/v1"
STREAM_WS = "wss://api-streaming-capital.backend-capital.com/connect"

log = logging.getLogger("renko_live")

DEFAULT_STRATEGY = {
    "atr_tf_min": 1380,              # 23-hour HTF bar (1380m) + 1-hour remainder per 24h session
    "session_start_utc_hour": 22,    # UTC session anchor (22:00 UTC)
    "atr_len": 5,                    # ATR period (ta.atr RMA seeded)
    "atr_div": 5.0,                  # Brick size divisor: brick_size = ATR / atr_div
    "round_tick": True,
    "fallback_size": 10.0,
    "tick": 0.01,

    # Renko brick triggers
    "green_buy": 2,                  # Consecutive green bricks required to arm BUY
    "red_exit": 1,                   # Consecutive red bricks to exit BUY
    "red_sell": 2,                   # Consecutive red bricks required to arm SELL
    "green_cover": 1,                # Consecutive green bricks to exit SELL
    "enable_long": True,
    "enable_short": True,

    # Supertrend Filter & Brick Options
    "use_high_low": True,
    "use_supertrend": True,
    "exit_on_supertrend_flip": False,
    "st_atr_len": 1,
    "st_factor": 2.1,

    # 2-Lot execution settings
    "use_second": True,              # Enable Lot 2 pullback limit entry (50% brick retrace)
    "tp1": 5,                        # Target bricks for Lot 1
    "tp2": 0,                        # Target bricks for Lot 2 (0 = ride until exit signal)
    "bootstrap_days": 4,             # Days of 1m history to replay on cold start
    "seed": None,
}

DEFAULT_RISK = {
    "lot_sizing_mode": "percent_risk",
    "risk_per_trade_percent": 1.0,    # Risk 1.0% of account equity per trade
    "lot1_risk_share": 0.5,           # 50% of trade risk allocated to Lot 1 (Edge)
    "lot2_risk_share": 0.5,           # 50% of trade risk allocated to Lot 2 (50% Pullback)
    "capital_equity_percent": 2.0,
    "fixed_lot_size": 0.1,
    "max_risk_per_trade_percent": 2.5,
    "max_daily_drawdown_percent": 4.0,
    "max_open_positions_per_acct": 6,
    "max_leverage_allowed": 500.0,
    "require_hedging": True,
}


def rnd(val: float, tick: float) -> float:
    if tick <= 0:
        return val
    return round(round(val / tick) * tick, 8)


def clamp(val: float, low: float, high: float) -> float:
    return max(low, min(val, high))


class ApiError(Exception):
    def __init__(self, status: int, body):
        super().__init__(f"HTTP {status}: {body}")
        self.status = status
        self.body = body


class CapitalLiveAccount:
    """Manages LIVE Capital.com authentication, real-time equity, and order routing."""
    def __init__(self, cfg: dict, http: aiohttp.ClientSession):
        self.cfg = cfg
        self.http = http
        self.name = cfg.get("name", "Live-Portfolio-1")
        self.base = LIVE_REST
        self.cst = None
        self.tok = None
        self.account_id = cfg.get("account_id")

        self.equity = 0.0
        self.balance = 0.0
        self.available_margin = 0.0
        self.deposit = 0.0
        self.currency = "USD"
        self.day_start_equity = 0.0
        self.last_day_reset = datetime.now(timezone.utc).date()
        self.circuit_breaker_tripped = False

        self.market_info = {}
        self.strats = []
        self._last_req = 0.0
        self._throttle_lock = asyncio.Lock()
        self._login_lock = asyncio.Lock()

    async def _throttle(self):
        async with self._throttle_lock:
            wait = 0.15 - (time.monotonic() - self._last_req)
            if wait > 0:
                await asyncio.sleep(wait)
            self._last_req = time.monotonic()

    async def login(self):
        async with self._login_lock:
            await self._throttle()
            url = f"{self.base}/session"
            api_key = os.environ.get("CAPITAL_API_KEY") or self.cfg.get("api_key", "")
            identifier = os.environ.get("CAPITAL_IDENTIFIER") or self.cfg.get("identifier", "")
            password = os.environ.get("CAPITAL_PASSWORD") or self.cfg.get("password", "")
            headers = {"X-CAP-API-KEY": api_key}
            payload = {
                "identifier": identifier,
                "password": password,
                "encryptedPassword": False,
            }
            log.info("[%s] Authenticating with LIVE Capital.com API...", self.name)
            async with self.http.post(url, headers=headers, json=payload, timeout=aiohttp.ClientTimeout(total=15)) as r:
                body = await r.json(content_type=None)
                if r.status != 200:
                    raise ApiError(r.status, body)
                self.cst = r.headers.get("CST")
                self.tok = r.headers.get("X-SECURITY-TOKEN")

            want_id = self.cfg.get("account_id")
            if want_id and body.get("currentAccountId") != want_id:
                log.info("[%s] Switching to Live Sub-Account ID: %s", self.name, want_id)
                await self.req("PUT", "/session", json={"accountId": want_id}, relogin=False)

            await self.refresh_account_metrics()
            if self.day_start_equity <= 0:
                self.day_start_equity = self.equity
            log.info("[%s] LIVE Session Active | Currency: %s | Equity: %.2f | Available Margin: %.2f",
                     self.name, self.currency, self.equity, self.available_margin)

    async def req(self, method: str, path: str, retry: bool = True, relogin: bool = True, **kwargs):
        for attempt in range(3):
            if not self.cst or not self.tok:
                await self.login()
            await self._throttle()
            current_tok = self.tok
            headers = {
                "X-SECURITY-TOKEN": self.tok,
                "CST": self.cst,
                "X-CAP-API-KEY": os.environ.get("CAPITAL_API_KEY") or self.cfg.get("api_key", ""),
            }
            try:
                async with self.http.request(
                    method, f"{self.base}{path}", headers=headers,
                    timeout=aiohttp.ClientTimeout(total=15), **kwargs
                ) as resp:
                    body = await resp.json(content_type=None)
                    if resp.status == 401 and relogin:
                        if current_tok == self.tok:
                            self.cst = None
                            self.tok = None
                        continue
                    if resp.status == 429:
                        await asyncio.sleep(1 + attempt)
                        continue
                    if resp.status >= 400:
                        raise ApiError(resp.status, body)
                    return body
            except (aiohttp.ClientError, asyncio.TimeoutError):
                if not retry:
                    raise
                await asyncio.sleep(1 + attempt)
        raise ApiError(0, "Retries exhausted")

    async def refresh_account_metrics(self):
        try:
            res = await self.req("GET", "/accounts")
            accounts = res.get("accounts", [])
            target = None
            if self.account_id:
                target = next((a for a in accounts if a.get("accountId") == self.account_id), None)
            if not target and accounts:
                target = accounts[0]

            if target:
                b = target.get("balance", {})
                self.balance = float(b.get("balance", 0.0))
                self.deposit = float(b.get("deposit", 0.0))
                self.available_margin = float(b.get("available", self.balance))
                pnl = float(b.get("profitLoss", 0.0))
                self.equity = max(0.01, float(target.get("equity", self.balance + pnl)))
                self.currency = target.get("currency", "USD")

                today = datetime.now(timezone.utc).date()
                if today != self.last_day_reset:
                    self.day_start_equity = self.equity
                    self.last_day_reset = today
                    self.circuit_breaker_tripped = False
        except Exception as e:
            log.warning("[%s] Failed to refresh live account metrics: %s", self.name, e)

    async def get_market_info(self, epic: str) -> dict:
        if epic in self.market_info:
            return self.market_info[epic]
        try:
            res = await self.req("GET", f"/markets/{epic}")
            inst = res.get("instrument", {})
            rules = res.get("dealingRules", {})
            info = {
                "minDealSize": float(rules.get("minDealSize", {}).get("value", 0.1)),
                "maxDealSize": float(rules.get("maxDealSize", {}).get("value", 1000.0)),
                "dealSizeIncrement": float(rules.get("dealSizeIncrement", {}).get("value", 0.01)),
                "currency": inst.get("currency", self.currency),
                "pipTick": float(inst.get("tickSize", 0.01)),
            }
            self.market_info[epic] = info
            return info
        except Exception as e:
            log.warning("[%s] Could not fetch market rules for %s: %s", self.name, epic, e)
            info = {"minDealSize": 0.1, "maxDealSize": 1000.0, "dealSizeIncrement": 0.01, "currency": self.currency, "pipTick": 0.01}
            self.market_info[epic] = info
            return info

    async def candles(self, epic: str, res: str, start: datetime = None, end: datetime = None):
        out = []
        if res == "HOUR":
            rows = (await self.req("GET", f"/prices/{epic}?resolution=HOUR&max=1000")).get("prices", [])
            out = [self._parse_candle(p) for p in rows]
        else:
            t = start
            while t < end:
                t2 = min(t + timedelta(minutes=950), end)
                q = f"/prices/{epic}?resolution=MINUTE&max=1000&from={t:%Y-%m-%dT%H:%M:%S}&to={t2:%Y-%m-%dT%H:%M:%S}"
                rows = (await self.req("GET", q)).get("prices", [])
                out += [self._parse_candle(p) for p in rows]
                t = t2
        return sorted(set(out))

    @staticmethod
    def _parse_candle(p):
        t = datetime.fromisoformat(p["snapshotTimeUTC"]).replace(tzinfo=timezone.utc)
        g = lambda k: p[k]["bid"]
        return (int(t.timestamp() // 60), g("openPrice"), g("highPrice"), g("lowPrice"), g("closePrice"))


def step(last_close: float, trend: int, hi: float, lo: float, brick_size: float):
    up = hi - last_close
    dn = last_close - lo
    e = 1e-9
    cnt = lambda x: int(x / brick_size + e)

    if trend == 0:
        if up >= brick_size - e and up >= dn:
            return 1, cnt(up), last_close
        if dn >= brick_size - e:
            return -1, cnt(dn), last_close
    elif trend == 1:
        if up >= brick_size - e:
            return 1, cnt(up), last_close
        if dn >= 2 * brick_size - e:
            return -1, cnt(dn) - 1, last_close - brick_size
    else:
        if dn >= brick_size - e:
            return -1, cnt(dn), last_close
        if up >= 2 * brick_size - e:
            return 1, cnt(up) - 1, last_close + brick_size
    return 0, 0, None


class Renko:
    def __init__(self):
        self.lc = None
        self.trend = 0
        self.g = 0
        self.r = 0
        self.n = 0

    def update(self, hi: float, lo: float, brick_size: float) -> int:
        if self.lc is None:
            self.lc = (hi + lo) / 2
            return 0
        d, n, st = step(self.lc, self.trend, hi, lo, brick_size)
        if n <= 0:
            return 0
        self.lc = round(st + d * n * brick_size, 8)
        self.trend = d
        self.n += n
        if d == 1:
            self.g += n
            self.r = 0
        else:
            self.r += n
            self.g = 0
        return n

    def dump(self) -> dict:
        return {"lc": self.lc, "trend": self.trend, "g": self.g, "r": self.r, "n": self.n}

    def load(self, d: dict):
        self.lc, self.trend, self.g, self.r, self.n = d["lc"], d["trend"], d["g"], d["r"], d["n"]


def htf_start(tmin: int, tf: int, sh: int) -> int:
    m = tmin - sh * 60
    return (m // 1440) * 1440 + ((m % 1440) // tf) * tf + sh * 60


def aggregate_bars(cs, tf: int, sh: int):
    d = {}
    for t, o, h, l, c in cs:
        k = htf_start(t, tf, sh)
        if k not in d:
            d[k] = [o, h, l, c]
        else:
            b = d[k]
            b[1], b[2], b[3] = max(b[1], h), min(b[2], l), c
    ks = sorted(d)
    return ks, [d[k] for k in ks]


def atr_series(bars, n: int):
    out, trs, prev_c, atr = [], [], None, None
    for o, h, l, c in bars:
        tr = h - l if prev_c is None else max(h - l, abs(h - prev_c), abs(l - prev_c))
        prev_c = c
        if atr is None:
            trs.append(tr)
            if len(trs) == n:
                atr = sum(trs) / n
        else:
            atr = (atr * (n - 1) + tr) / n
        out.append(atr)
    return out


class SymbolRunner:
    def __init__(self, epic: str, params: dict, feed_client: CapitalLiveAccount, state):
        self.epic = epic
        self.p = params
        self.feed = feed_client
        self.state = state
        self.rk = Renko()
        self.strats = []
        self.atr = None
        self.bs = None
        self.hi = self.lo = self.bid = self.ask = None
        self.evt = asyncio.Event()

    def size_from_atr(self, atr: float) -> float:
        p = self.p
        if atr is None:
            raw = p["fallback_size"]
        else:
            raw = atr / p["atr_div"]
            raw = rnd(raw, p["tick"]) if p["round_tick"] else raw
        return max(raw, p["tick"])

    def on_quote(self, bid: float, ask: float):
        self.bid, self.ask = bid, ask
        self.hi = bid if self.hi is None else max(self.hi, bid)
        self.lo = bid if self.lo is None else min(self.lo, bid)
        self.evt.set()

    async def refresh_atr(self):
        p = self.p
        cs = await self.feed.candles(self.epic, "HOUR")
        ks, bars = aggregate_bars(cs, p["atr_tf_min"], p["session_start_utc_hour"])
        cur = htf_start(int(time.time() // 60), p["atr_tf_min"], p["session_start_utc_hour"])
        done = [(k, b) for k, b in zip(ks, bars) if k < cur]
        series = atr_series([b for _, b in done], p["atr_len"])
        self.atr = series[-1] if series else None
        new_bs = self.size_from_atr(self.atr)
        if new_bs != self.bs:
            log.info("[%s] 23h ATR=%.5f | Brick size updated: %s -> %s", self.epic, self.atr or 0, self.bs, new_bs)
        self.bs = new_bs
        return ks, bars

    async def init(self):
        saved = self.state.data["renko"].get(self.epic)
        ks, bars = await self.refresh_atr()
        if saved:
            self.rk.load(saved)
            log.info("[%s] Restored Renko state from disk: %s", self.epic, saved)
            return

        if self.p.get("seed"):
            s = self.p["seed"]
            self.rk.lc = s["last_close"]
            self.rk.trend = s["trend"]
            self.rk.g = s.get("green_run", 0)
            self.rk.r = s.get("red_run", 0)
            log.info("[%s] Seeded Renko from configuration: %s", self.epic, s)
            return

        if self.p["bootstrap_days"] > 0:
            end = datetime.now(timezone.utc)
            start = end - timedelta(days=self.p["bootstrap_days"])
            mins = await self.feed.candles(self.epic, "MINUTE", start, end)
            atrs = atr_series(bars, self.p["atr_len"])
            for t, o, h, l, c in mins:
                idx = bisect_left(ks, htf_start(t, self.p["atr_tf_min"], self.p["session_start_utc_hour"])) - 1
                curr_atr = atrs[idx] if idx >= 0 else None
                bs = self.size_from_atr(curr_atr)
                self.rk.update(h, l, bs)
            log.info("[%s] Bootstrapped Renko grid over %d minute bars: %s", self.epic, len(mins), self.rk.dump())

    async def run(self):
        while True:
            await self.evt.wait()
            self.evt.clear()
            hi, lo, bid, ask = self.hi, self.lo, self.bid, self.ask
            self.hi = self.lo = None
            if self.bs is None or hi is None:
                continue
            if self.rk.lc is None:
                self.rk.lc = bid

            await asyncio.gather(*(self._safe(s.pre(hi, lo, bid, ask)) for s in self.strats))
            n = self.rk.update(hi, lo, self.bs)
            if n > 0:
                log.info("[%s] +%d Brick(s) formed | Trend=%d | LastClose=%.5f | Green=%d | Red=%d | BS=%.5f",
                         self.epic, n, self.rk.trend, self.rk.lc, self.rk.g, self.rk.r, self.bs)
            await asyncio.gather(*(self._safe(s.post(self.bs)) for s in self.strats))

    @staticmethod
    async def _safe(coro):
        try:
            await coro
        except Exception:
            log.exception("Strategy iteration failed")

    async def atr_loop(self):
        while True:
            await asyncio.sleep(300)
            try:
                await self.refresh_atr()
            except Exception as e:
                log.warning("[%s] ATR refresh cycle failed: %s", self.epic, e)


class SideState:
    def __init__(self, sign: int, entry_n: int, exit_n: int, enabled: bool):
        self.s = sign
        self.entry_n = entry_n
        self.exit_n = exit_n
        self.enabled = enabled
        self.name = "LONG" if sign == 1 else "SHORT"
        self.used = [False, False]
        self.cyc1 = None
        self.pend1 = None
        self.pend2 = None
        self.lots = [None, None]
        self.sl = None
        self.tp = [None, None]
        self.guard = [None, None]
        self.retry_at = 0.0

    def dump(self) -> dict:
        return {"used": self.used, "cyc1": self.cyc1, "lots": self.lots, "guard": self.guard}

    def load(self, d: dict):
        self.used = d["used"]
        self.cyc1 = d["cyc1"]
        self.lots = d["lots"]
        self.guard = d["guard"]


class StrategyInstance:
    def __init__(self, acct: CapitalLiveAccount, epic: str, runner: SymbolRunner, notify_fn, stop_file: str, risk_cfg: dict):
        self.acct = acct
        self.epic = epic
        self.run = runner
        self.notify = notify_fn
        self.stop_file = stop_file
        self.p = runner.p
        self.rk = runner.rk
        self.tick = runner.p["tick"]
        self.risk = risk_cfg

        self.L = SideState(1, self.p["green_buy"], self.p["red_exit"], self.p["enable_long"])
        self.S = SideState(-1, self.p["red_sell"], self.p["green_cover"], self.p["enable_short"])
        self.lock = asyncio.Lock()
        self.tag = f"{acct.name}/{epic}"

    def dump(self) -> dict:
        return {"L": self.L.dump(), "S": self.S.dump()}

    def load(self, d: dict):
        self.L.load(d["L"])
        self.S.load(d["S"])

    def runs(self, side: SideState):
        return (self.rk.g, self.rk.r) if side.s == 1 else (self.rk.r, self.rk.g)

    def busy(self, side: SideState):
        return any(side.lots) and not (self.runs(side)[1] >= side.exit_n)

    async def compute_dynamic_lot_size(self, lot_index: int, entry_px: float, sl_px: float) -> float:
        await self.acct.refresh_account_metrics()
        equity = max(10.0, self.acct.equity)
        mode = self.risk.get("lot_sizing_mode", "percent_risk")
        lot_share = self.risk.get(f"lot{lot_index + 1}_risk_share", 0.5)

        info = await self.acct.get_market_info(self.epic)
        min_deal = info["minDealSize"]
        step_inc = info["dealSizeIncrement"]
        max_deal = info["maxDealSize"]

        if mode == "fixed":
            target_size = float(self.risk.get("fixed_lot_size", min_deal))
        elif mode == "percent_capital":
            alloc_pct = float(self.risk.get("capital_equity_percent", 2.0)) / 100.0
            allocated_cash = equity * alloc_pct * lot_share
            target_size = allocated_cash / max(entry_px, 0.0001)
        else:
            risk_pct = float(self.risk.get("risk_per_trade_percent", 1.0))
            max_risk_pct = float(self.risk.get("max_risk_per_trade_percent", 2.5))
            effective_risk_pct = min(risk_pct, max_risk_pct)

            risk_amount = equity * (effective_risk_pct / 100.0) * lot_share
            sl_dist = abs(entry_px - sl_px) if (sl_px and abs(entry_px - sl_px) > 0) else (self.run.bs * 2)
            target_size = risk_amount / max(sl_dist, self.tick)

        max_lev = float(self.risk.get("max_leverage_allowed", 200.0))
        max_size_by_leverage = (equity * max_lev * lot_share) / max(entry_px, 0.0001)
        target_size = min(target_size, max_size_by_leverage)

        steps = math.floor(target_size / step_inc)
        snapped_size = round(steps * step_inc, 6)
        final_size = clamp(snapped_size, min_deal, max_deal)

        log.info(
            "[%s] Dynamic Lot Sizing (Lot %d): Equity=%.2f %s | Mode=%s | Entry=%.4f | SL=%.4f | Size=%.4f",
            self.tag, lot_index + 1, equity, self.acct.currency, mode, entry_px, sl_px or 0, final_size
        )
        return final_size

    def check_risk_rules(self) -> tuple[bool, str]:
        if os.path.exists(self.stop_file):
            return False, f"Emergency kill switch active ('{self.stop_file}' file exists)"

        if self.acct.day_start_equity > 0:
            current_drawdown_pct = ((self.acct.day_start_equity - self.acct.equity) / self.acct.day_start_equity) * 100.0
            max_dd = float(self.risk.get("max_daily_drawdown_percent", 4.0))
            if current_drawdown_pct >= max_dd:
                if not self.acct.circuit_breaker_tripped:
                    self.acct.circuit_breaker_tripped = True
                    log.warning("[%s] CIRCUIT BREAKER TRIPPED! Daily drawdown %.2f%% >= %.2f%%",
                                self.acct.name, current_drawdown_pct, max_dd)
                return False, f"Daily drawdown limit reached ({current_drawdown_pct:.1f}% >= {max_dd}%)"

        total_open = sum(1 for st in self.acct.strats for s_ in (st.L, st.S) for l in s_.lots if l)
        max_open = int(self.risk.get("max_open_positions_per_acct", 6))
        if total_open >= max_open:
            return False, f"Max open positions reached ({total_open}/{max_open})"

        return True, "OK"

    async def pre(self, hi: float, lo: float, bid: float, ask: float):
        async with self.lock:
            for side in (self.L, self.S):
                s = side.s
                hit = lambda v: hi >= v if s == 1 else lo <= v
                pull = lambda v: lo <= v if s == 1 else hi >= v

                for i in (0, 1):
                    if not side.lots[i] or time.time() < side.retry_at:
                        continue
                    if side.sl is not None and pull(side.sl):
                        await self.close(side, i, "STOP_LOSS")
                    elif side.tp[i] is not None and hit(side.tp[i]):
                        await self.close(side, i, "TAKE_PROFIT")

                allowed, _ = self.check_risk_rules()
                if not allowed or time.time() < side.retry_at:
                    continue

                if side.pend1 is not None and side.lots[0] is None and hit(side.pend1):
                    await self.open(side, 0, side.pend1)

                p2 = side.pend2
                if p2 and side.lots[1] is None:
                    was = p2["trig"]
                    if not was and (p2["stop"] is None or hit(p2["stop"])):
                        p2["trig"] = True
                    if p2["trig"]:
                        ok = pull(p2["level"]) if (was or p2["stop"] is None) else (bid <= p2["level"] if s == 1 else bid >= p2["level"])
                        if ok:
                            await self.open(side, 1, p2["level"])

    async def post(self, brick_size: float):
        async with self.lock:
            rk, p = self.rk, self.p
            if rk.lc is None:
                return
            lc, tr = rk.lc, rk.trend

            for side in (self.L, self.S):
                fav, adv = self.runs(side)
                if any(side.lots):
                    if adv >= side.exit_n:
                        for i in (0, 1):
                            if side.lots[i]:
                                await self.close(side, i, "EXIT_SIGNAL")
                    else:
                        if side.lots[0] and fav >= p["tp1"]:
                            await self.close(side, 0, "TP1_BRICK")
                        if side.lots[1] and p["tp2"] > 0 and fav >= p["tp2"]:
                            await self.close(side, 1, "TP2_BRICK")
                if adv > 0 and not any(side.lots):
                    side.used = [False, False]

            allowed, _ = self.check_risk_rules()
            for side in (self.L, self.S):
                s = side.s
                other = self.S if side is self.L else self.L
                fav, adv = self.runs(side)
                exit_now = adv >= side.exit_n
                blocked = self.busy(other) or not allowed

                lv1 = None
                if side.enabled and not side.used[0] and side.lots[0] is None and not blocked:
                    if tr == s and fav < side.entry_n:
                        lv1 = rnd(lc + s * (side.entry_n - fav) * brick_size, self.tick)
                    elif tr == -s and side.entry_n == 1:
                        lv1 = rnd(lc + s * 2 * brick_size, self.tick)
                if lv1 != side.pend1:
                    log.info("[%s] %s Lot 1 Entry Stop -> %s", self.tag, side.name, lv1)
                side.pend1 = lv1
                if lv1 is not None:
                    side.cyc1 = lv1

                lv2 = stop2 = None
                if p["use_second"] and side.enabled and not side.used[1] and side.lots[1] is None and not exit_now and not blocked:
                    if lv1 is not None:
                        lv2, stop2 = rnd(lv1 - s * brick_size / 2, self.tick), lv1
                    elif side.lots[0] and tr == s and fav < p["tp1"] and side.cyc1 is not None:
                        lv2 = rnd(side.cyc1 - s * brick_size / 2, self.tick)

                if lv2 is None:
                    side.pend2 = None
                else:
                    o = side.pend2
                    keep = o and o["level"] == lv2 and o["stop"] == stop2
                    side.pend2 = o if keep else {"level": lv2, "stop": stop2, "trig": False}

                live = lv1 is not None or side.pend2 is not None or any(side.lots)
                if live and not exit_now:
                    aLC, aTr, aF = (lv1, s, side.entry_n) if lv1 is not None else (lc, tr, fav)
                    sl = aLC - s * (side.exit_n + 1) * brick_size if aTr == s else aLC - s * (side.exit_n - adv) * brick_size
                    tpf = lambda k: rnd(aLC + s * (k - aF) * brick_size, self.tick) if (aTr == s and k > 0 and k > aF) else None
                    side.sl = rnd(sl, self.tick)
                    side.tp = [tpf(p["tp1"]), tpf(p["tp2"])]
                else:
                    side.sl = None
                    side.tp = [None, None]

                await self.sync_guards(side)

    async def open(self, side: SideState, i: int, level: float):
        calculated_size = await self.compute_dynamic_lot_size(i, level, side.sl)

        body = {
            "epic": self.epic,
            "direction": "BUY" if side.s == 1 else "SELL",
            "size": calculated_size,
            "guaranteedStop": False,
        }
        if side.sl is not None:
            body["stopLevel"] = side.sl
        if side.tp[i] is not None:
            body["profitLevel"] = side.tp[i]

        label = f"{'BUY' if side.s == 1 else 'SELL'} Lot {i + 1}"
        try:
            try:
                r = await self.acct.req("POST", "/positions", retry=False, json=body)
            except ApiError as e:
                if e.status == 400 and ("stopLevel" in body or "profitLevel" in body):
                    body.pop("stopLevel", None)
                    body.pop("profitLevel", None)
                    r = await self.acct.req("POST", "/positions", retry=False, json=body)
                else:
                    raise

            conf = await self.acct.req("GET", f"/confirms/{r['dealReference']}")
            if conf.get("dealStatus") != "ACCEPTED":
                raise ApiError(0, conf)

            deal = (conf.get("affectedDeals") or [{}])[0].get("dealId") or conf.get("dealId")
            px = conf.get("level")
        except Exception as e:
            side.retry_at = time.time() + 10
            msg = f"[{self.tag}] {label} FAILED @ target level {level}: {e}"
            log.error(msg)
            await self.notify(msg)
            return

        side.lots[i] = {"deal": deal, "px": px, "size": calculated_size}
        side.guard[i] = [body.get("stopLevel"), body.get("profitLevel")]
        side.used[i] = True
        if i == 0:
            side.pend1 = None
        else:
            side.pend2 = None

        msg = f"[{self.tag}] {label} FILLED @ {px} | Size: {calculated_size} | Deal ID: {deal} | SL: {side.sl} | TP: {side.tp[i]}"
        log.info(msg)
        await self.notify(msg)

    async def close(self, side: SideState, i: int, reason: str):
        lot = side.lots[i]
        if not lot:
            return
        px = None
        deal_id = lot["deal"]
        try:
            r = await self.acct.req("DELETE", f"/positions/{deal_id}", retry=False)
            px = (await self.acct.req("GET", f"/confirms/{r['dealReference']}")).get("level")
        except ApiError as e:
            if e.status != 404:
                side.retry_at = time.time() + 2
                log.error("[%s] Close deal %s failed: %s", self.tag, deal_id, e)
                return
        except Exception as e:
            side.retry_at = time.time() + 2
            log.error("[%s] Close deal %s failed: %s", self.tag, deal_id, e)
            return

        side.lots[i] = None
        side.guard[i] = None
        msg = f"[{self.tag}] {side.name} Lot {i + 1} CLOSED ({reason}) @ {px or 'broker'} | Deal: {deal_id}"
        log.info(msg)
        await self.notify(msg)

    async def sync_guards(self, side: SideState):
        near = lambda a, b: (a is None and b is None) or (a is not None and b is not None and abs(a - b) < self.tick / 2)
        for i in (0, 1):
            if not side.lots[i]:
                continue
            want = [side.sl, side.tp[i]]
            have = side.guard[i] or [None, None]
            if all(near(a, b) for a, b in zip(want, have)):
                continue

            body = {}
            if want[0] is not None:
                body["stopLevel"] = want[0]
            if want[1] is not None:
                body["profitLevel"] = want[1]

            side.guard[i] = want
            if not body:
                continue

            try:
                await self.acct.req("PUT", f"/positions/{side.lots[i]['deal']}", json=body)
            except ApiError as e:
                log.warning("[%s] Broker guard update rejected %s: %s (Software stop remains active)",
                            self.tag, body, e)

    async def reconcile(self, open_positions: list):
        async with self.lock:
            live_deals = {x["position"]["dealId"] for x in open_positions}
            for side in (self.L, self.S):
                for i in (0, 1):
                    lot = side.lots[i]
                    if lot and lot["deal"] not in live_deals:
                        side.lots[i] = None
                        side.guard[i] = None
                        msg = f"[{self.tag}] {side.name} Lot {i + 1} confirmed CLOSED at broker (SL/TP executed)"
                        log.info(msg)
                        await self.notify(msg)


class BotState:
    def __init__(self, path: str):
        self.path = path
        self.last_dump = ""
        self.data = {"renko": {}, "strat": {}}
        if os.path.exists(path):
            try:
                self.data = json.load(open(path))
            except Exception:
                pass

    def save(self):
        s = json.dumps(self.data, indent=2)
        if s != self.last_dump:
            tmp = f"{self.path}.tmp"
            with open(tmp, "w") as f:
                f.write(s)
            os.replace(tmp, self.path)
            self.last_dump = s


def make_notifier(cfg: dict, http: aiohttp.ClientSession):
    tg = cfg.get("telegram", {})

    async def notify(msg: str):
        log.info("[NOTIFICATION] %s", msg)
        token = tg.get("token")
        chat_id = tg.get("chat_id")
        if token and chat_id:
            try:
                url = f"https://api.telegram.org/bot{token}/sendMessage"
                await http.post(url, json={"chat_id": chat_id, "text": msg}, timeout=aiohttp.ClientTimeout(total=8))
            except Exception as e:
                log.debug("Telegram alert delivery failed: %s", e)

    return notify


async def stream_quotes(client: CapitalLiveAccount, runners: dict):
    epics = list(runners.keys())
    while True:
        try:
            if not client.cst:
                await client.login()
            async with client.http.ws_connect(STREAM_WS, heartbeat=None) as ws:
                msg_gen = lambda d, pl=None: {
                    "destination": d,
                    "correlationId": str(time.time_ns()),
                    "cst": client.cst,
                    "securityToken": client.tok,
                    **({"payload": pl} if pl else {}),
                }
                await ws.send_json(msg_gen("marketData.subscribe", {"epics": epics}))

                async def pinger():
                    while True:
                        await asyncio.sleep(240)
                        await ws.send_json(msg_gen("ping"))

                ping_task = asyncio.create_task(pinger())
                log.info("LIVE WebSocket stream connected for symbols: %s", epics)
                try:
                    while True:
                        m = await ws.receive(timeout=180)
                        if m.type == aiohttp.WSMsgType.TEXT:
                            data = json.loads(m.data)
                            if data.get("destination") == "quote":
                                q = data["payload"]
                                epic = q.get("epic")
                                if epic in runners:
                                    runners[epic].on_quote(q["bid"], q["ofr"])
                        elif m.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.CLOSING, aiohttp.WSMsgType.ERROR):
                            break
                finally:
                    ping_task.cancel()
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.warning("Quote stream disconnected (%s) — reconnecting in 5s...", e)
        await asyncio.sleep(5)
        try:
            await client.req("GET", "/ping")
        except Exception:
            client.cst = None


async def account_keepalive_loop(client: CapitalLiveAccount):
    cycles = 0
    while True:
        await asyncio.sleep(15)
        try:
            pos = (await client.req("GET", "/positions")).get("positions", [])
            for st in client.strats:
                await st.reconcile(pos)
            cycles += 1
            if cycles % 4 == 0:
                await client.refresh_account_metrics()
            if cycles % 20 == 0:
                await client.req("GET", "/ping")
        except Exception as e:
            log.warning("[%s] Reconcile loop error: %s", client.name, e)


async def state_saver_loop(state: BotState, runners: dict):
    while True:
        await asyncio.sleep(3)
        for e, r in runners.items():
            state.data["renko"][e] = r.rk.dump()
            for st in r.strats:
                state.data["strat"][st.tag] = st.dump()
        state.save()


async def verify_hedging_mode(account: CapitalLiveAccount, require_hedging: bool):
    try:
        pref = await account.req("GET", "/accounts/preferences")
        hedging_on = pref.get("hedgingMode", False)
        if not hedging_on:
            msg = (
                f"[{account.name}] Hedging mode is DISABLED on your Live Capital.com account. "
                f"In netting mode, opening Lot 2 merges into Lot 1, breaking 2-lot Stop/Limit logic. "
                f"Enable Hedging Mode in Capital.com Settings -> Trading Preferences."
            )
            if require_hedging:
                log.error(msg)
                raise SystemExit(msg)
            else:
                log.warning(msg)
        else:
            log.info("[%s] Hedging mode verified: ACTIVE", account.name)
    except ApiError as e:
        log.warning("[%s] Could not read account preferences: %s", account.name, e)


async def run_bot(config_path: str):
    if not os.path.exists(config_path):
        raise FileNotFoundError(f"Configuration file not found: {config_path}")

    raw_yaml = os.path.expandvars(open(config_path).read())
    cfg = yaml.safe_load(raw_yaml)

    log_level = cfg.get("log_level", "INFO").upper()
    log_file = cfg.get("log_file", "capital_renko_bot.log")
    logging.basicConfig(
        level=getattr(logging, log_level, logging.INFO),
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        handlers=[logging.StreamHandler(sys.stdout), logging.FileHandler(log_file)],
    )

    log.info("Starting Capital.com LIVE Renko ATR Multi-Portfolio Autonomous Bot...")
    state = BotState(cfg.get("state_file", "bot_state.json"))
    stop_file = cfg.get("stop_file", "STOP")
    global_risk = {**DEFAULT_RISK, **cfg.get("risk_management", {})}

    async with aiohttp.ClientSession() as http:
        notify_fn = make_notifier(cfg, http)

        accounts = [CapitalLiveAccount(acct_cfg, http) for acct_cfg in cfg["accounts"]]
        for acct in accounts:
            await acct.login()
            if cfg.get("strategy", {}).get("use_second", True):
                await verify_hedging_mode(acct, global_risk.get("require_hedging", True))

        runners = {}
        for epic, sym_cfg in cfg["symbols"].items():
            sym_params = {**DEFAULT_STRATEGY, **cfg.get("strategy", {}), **(sym_cfg or {})}
            runners[epic] = SymbolRunner(epic, sym_params, accounts[0], state)

        for acct in accounts:
            acct_risk = {**global_risk, **acct.cfg.get("risk_management", {})}
            for epic in acct.cfg.get("symbols", {}).keys():
                if epic not in runners:
                    continue
                r = runners[epic]
                st = StrategyInstance(acct, epic, r, notify_fn, stop_file, acct_risk)
                if st.tag in state.data["strat"]:
                    st.load(state.data["strat"][st.tag])
                acct.strats.append(st)
                r.strats.append(st)

        for r in runners.values():
            await r.init()

        for acct in accounts:
            pos = (await acct.req("GET", "/positions")).get("positions", [])
            for st in acct.strats:
                await st.reconcile(pos)

        tasks = [
            asyncio.create_task(stream_quotes(accounts[0], runners)),
            asyncio.create_task(state_saver_loop(state, runners)),
        ]
        tasks += [asyncio.create_task(r.run()) for r in runners.values()]
        tasks += [asyncio.create_task(r.atr_loop()) for r in runners.values()]
        tasks += [asyncio.create_task(account_keepalive_loop(a)) for a in accounts]

        startup_msg = (
            f"Renko LIVE Bot ACTIVE: {len(accounts)} Live Portfolio(s) | "
            f"Symbols: {list(runners.keys())} | "
            f"Risk Mode: {global_risk.get('lot_sizing_mode')} ({global_risk.get('risk_per_trade_percent')}%)"
        )
        await notify_fn(startup_msg)

        stop_signal = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, stop_signal.set)
            except NotImplementedError:
                pass

        await stop_signal.wait()
        log.info("Shutdown signal received — canceling tasks & saving final state...")

        for t in tasks:
            t.cancel()

        for e, r in runners.items():
            state.data["renko"][e] = r.rk.dump()
            for st in r.strats:
                state.data["strat"][st.tag] = st.dump()
        state.save()

        await notify_fn("Renko Live bot safely stopped. Open trades remain protected by broker-side SL/TP.")


if __name__ == "__main__":
    conf = sys.argv[1] if len(sys.argv) > 1 else "config.yaml"
    try:
        asyncio.run(run_bot(conf))
    except KeyboardInterrupt:
        pass
