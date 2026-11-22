import React, { useState } from 'react';
import {
  Download,
  Copy,
  Check,
  FileCode,
  Terminal,
  Server,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { downloadProtectedApiFile } from '../utils/nativeBridge';

export const PythonExporter: React.FC = () => {
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<'bot' | 'config' | 'systemd' | 'sh'>('bot');

  const handleCopy = (filename: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedFile(filename);
    setTimeout(() => setCopiedFile(null), 2000);
  };

  const systemdService = `[Unit]
Description=Youtra Multi Portfolio Bot (Capital.com LIVE Renko ATR Trading Bot)
After=network.target

[Service]
Type=simple
User=root
WorkingDirectory=/opt/capital_renko_bot
ExecStart=/usr/bin/python3 capital_renko_bot.py config.yaml
Restart=always
RestartSec=5
StandardOutput=append:/var/log/capital_renko_bot.log
StandardError=append:/var/log/capital_renko_bot.log

[Install]
WantedBy=multi-user.target`;

  const bashScript = `#!/usr/bin/env bash
# Quickstart script for Capital.com LIVE Autonomous Renko Bot
set -e

echo "=== Youtra Multi Portfolio Bot — Standalone Worker Setup ==="

python3 --version

if [ ! -d "venv" ]; then
    echo "Creating Python virtual environment..."
    python3 -m venv venv
fi

source venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt

echo "Starting LIVE bot in 24x7 daemon mode with config.yaml..."
python3 capital_renko_bot.py config.yaml
`;

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-6 shadow-sm dark:shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Server className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              Standalone Python 3 Live Production Bot
            </h2>
            <p className="text-xs text-gray-500 dark:text-slate-400 mt-1 max-w-3xl">
              One single autonomous Python process configured strictly for LIVE Capital.com accounts (`api-capital.backend-capital.com/api/v1`)
              across XAUUSD, US100, US30, ETHUSD, BTCUSD, and USOIL. Zero TradingView or browser dependency.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void downloadProtectedApiFile('/api/export/capital_renko_bot.py', 'capital_renko_bot.py');
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-md"
            >
              <Download className="w-4 h-4" /> Download .py
            </button>
            <button
              type="button"
              onClick={() => {
                void downloadProtectedApiFile('/api/export/config.yaml', 'config.yaml');
              }}
              className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-gray-900 dark:text-white text-xs font-bold transition border border-gray-300 dark:border-slate-700"
            >
              <Download className="w-4 h-4" /> Download .yaml
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 space-y-2 shadow-xs dark:shadow-none">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-emerald-700 dark:text-emerald-400">
            <Terminal className="w-4 h-4" /> 1. Install Dependencies
          </div>
          <div className="bg-gray-50 dark:bg-[#050608] p-2.5 rounded-lg border border-gray-200 dark:border-[#1f242d] font-mono text-[11px] text-gray-800 dark:text-slate-300">
            pip install -r requirements.txt
          </div>
          <p className="text-[11px] text-gray-500 dark:text-slate-400">
            Uses lightweight asynchronous <code className="text-emerald-700 dark:text-emerald-300">aiohttp</code> and <code className="text-emerald-700 dark:text-emerald-300">pyyaml</code>.
          </p>
        </div>

        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 space-y-2 shadow-xs dark:shadow-none">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-blue-700 dark:text-cyan-400">
            <Server className="w-4 h-4" /> 2. Run Live Daemon
          </div>
          <div className="bg-gray-50 dark:bg-[#050608] p-2.5 rounded-lg border border-gray-200 dark:border-[#1f242d] font-mono text-[11px] text-gray-800 dark:text-slate-300">
            python3 capital_renko_bot.py config.yaml
          </div>
          <p className="text-[11px] text-gray-500 dark:text-slate-400">
            Streams XAUUSD, US100, US30, ETHUSD, BTCUSD, and USOIL 24x7 and persists Renko grid state to <code className="text-gray-900 dark:text-slate-200">bot_state.json</code>.
          </p>
        </div>

        <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl p-5 space-y-2 shadow-xs dark:shadow-none">
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-amber-700 dark:text-amber-400">
            <ShieldCheck className="w-4 h-4" /> 3. Emergency Kill Switch
          </div>
          <div className="bg-gray-50 dark:bg-[#050608] p-2.5 rounded-lg border border-gray-200 dark:border-[#1f242d] font-mono text-[11px] text-gray-800 dark:text-slate-300">
            touch STOP # halts new trades
          </div>
          <p className="text-[11px] text-gray-500 dark:text-slate-400">
            Creating a file named <code className="text-amber-800 dark:text-amber-300">STOP</code> immediately halts all new entries while keeping open positions guarded.
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-2xl overflow-hidden shadow-sm dark:shadow-xl">
        <div className="flex items-center justify-between border-b border-gray-200 dark:border-[#1f242d] px-4 py-2.5 bg-gray-50 dark:bg-[#050608]">
          <div className="flex items-center gap-1">
            <button
              onClick={() => setSelectedFile('bot')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono transition ${
                selectedFile === 'bot'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs dark:shadow-none border border-gray-200 dark:border-transparent'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <FileCode className="w-3.5 h-3.5" />
              capital_renko_bot.py
            </button>
            <button
              onClick={() => setSelectedFile('config')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono transition ${
                selectedFile === 'config'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs dark:shadow-none border border-gray-200 dark:border-transparent'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              config.yaml
            </button>
            <button
              onClick={() => setSelectedFile('systemd')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono transition ${
                selectedFile === 'systemd'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs dark:shadow-none border border-gray-200 dark:border-transparent'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Server className="w-3.5 h-3.5" />
              capital-bot.service
            </button>
            <button
              onClick={() => setSelectedFile('sh')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono transition ${
                selectedFile === 'sh'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 font-bold shadow-xs dark:shadow-none border border-gray-200 dark:border-transparent'
                  : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              run_bot.sh
            </button>
          </div>

          <button
            onClick={() => {
              const fileContent =
                selectedFile === 'systemd'
                  ? systemdService
                  : selectedFile === 'sh'
                  ? bashScript
                  : 'Downloaded directly via API';
              handleCopy(selectedFile, fileContent);
            }}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-gray-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-gray-200 dark:border-transparent text-gray-700 dark:text-slate-300 text-xs transition"
          >
            {copiedFile === selectedFile ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-600 dark:text-emerald-400">Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Code</span>
              </>
            )}
          </button>
        </div>

        <div className="p-4 bg-gray-50 dark:bg-[#050608] font-mono text-xs overflow-x-auto max-h-[500px]">
          {selectedFile === 'systemd' && <pre className="text-gray-800 dark:text-slate-300 leading-relaxed">{systemdService}</pre>}
          {selectedFile === 'sh' && <pre className="text-gray-800 dark:text-slate-300 leading-relaxed">{bashScript}</pre>}
          {selectedFile === 'config' && (
            <pre className="text-gray-800 dark:text-slate-300 leading-relaxed">
{`# Capital.com LIVE Autonomous Multi-Portfolio Renko ATR Strategy Configuration
log_level: "INFO"
log_file: "capital_renko_bot.log"
state_file: "bot_state.json"
stop_file: "STOP"

risk_management:
  lot_sizing_mode: "percent_risk"     # "percent_risk" | "percent_capital" | "fixed"
  risk_per_trade_percent: 1.0         # Risk 1.0% of live account equity per trade
  lot1_risk_share: 0.5                # 50% risk to Lot 1 (Edge Breakout Stop)
  lot2_risk_share: 0.5                # 50% risk to Lot 2 (50% Pullback Limit)
  max_risk_per_trade_percent: 2.5     # Hard ceiling
  max_daily_drawdown_percent: 4.0     # Circuit breaker
  max_open_positions_per_acct: 6      # Max concurrent deals
  max_leverage_allowed: 500.0
  require_hedging: true

strategy:
  atr_tf_min: 1380                    # 23-hour HTF bar + 1-hour remainder per 24h
  session_start_utc_hour: 22          # 22:00 UTC anchor
  atr_len: 5                          # ATR Length (23h)
  atr_div: 5.0                        # Brick size = ATR / 5.0
  green_buy: 2                        # Green Bricks -> BUY
  red_exit: 1                         # Red Bricks -> EXIT
  red_sell: 2                         # Red Bricks -> SELL
  green_cover: 1                      # Green Bricks -> COVER
  use_high_low: true
  use_supertrend: true
  st_atr_len: 1
  st_factor: 2.1
  use_second: true                    # Enable Lot 2 pullback limit entry
  tp1: 5                              # Lot 1 target: 5 bricks
  tp2: 0                              # Lot 2 target: 0 (runner)

symbols:
  "XAUUSD": { tick: 0.01, fallback_size: 17.43 }
  "US100":  { tick: 0.1,  fallback_size: 171.8 }
  "ETHUSD": { tick: 0.01, fallback_size: 19.76 }
  "BTCUSD": { tick: 0.1,  fallback_size: 446.96 }
  "USOIL":  { tick: 0.01, fallback_size: 0.79 }

accounts:
  - name: "Primary Live Portfolio"
    # Credentials must be configured locally via environment variables on your host
    # (CAPITAL_IDENTIFIER, CAPITAL_PASSWORD, CAPITAL_API_KEY) and are never bundled:
    identifier: "\${CAPITAL_IDENTIFIER}"
    password: "\${CAPITAL_PASSWORD}"
    api_key: "\${CAPITAL_API_KEY}"
    symbols:
      "XAUUSD": {}
      "US100": {}
      "ETHUSD": {}
      "BTCUSD": {}
      "USOIL": {}
    risk_management:
      risk_per_trade_percent: 1.0
      max_leverage_allowed: 500.0`}
            </pre>
          )}
          {selectedFile === 'bot' && (
            <pre className="text-gray-800 dark:text-slate-300 leading-relaxed">
{`# LIVE Capital.com Endpoint Configuration in capital_renko_bot.py:
LIVE_REST = "https://api-capital.backend-capital.com/api/v1"
STREAM_WS = "wss://api-streaming-capital.backend-capital.com/connect"

# Dynamic Percentage-of-Capital Lot Sizing:
async def compute_dynamic_lot_size(self, lot_index: int, entry_px: float, sl_px: float) -> float:
    await self.acct.refresh_account_metrics()
    equity = max(10.0, self.acct.equity)
    mode = self.risk.get("lot_sizing_mode", "percent_risk")
    lot_share = self.risk.get(f"lot{lot_index + 1}_risk_share", 0.5)

    info = await self.acct.get_market_info(self.epic)
    min_deal, step_inc, max_deal = info["minDealSize"], info["dealSizeIncrement"], info["maxDealSize"]

    risk_pct = min(float(self.risk.get("risk_per_trade_percent", 1.0)),
                   float(self.risk.get("max_risk_per_trade_percent", 2.5)))
    risk_amount = equity * (risk_pct / 100.0) * lot_share
    sl_dist = abs(entry_px - sl_px) if (sl_px and abs(entry_px - sl_px) > 0) else (self.run.bs * 2)
    target_size = risk_amount / max(sl_dist, self.tick)

    steps = math.floor(target_size / step_inc)
    return clamp(round(steps * step_inc, 6), min_deal, max_deal)

# Download complete standalone Python file via the 'Download .py' button above.`}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
};
