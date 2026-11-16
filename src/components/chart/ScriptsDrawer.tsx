import React from 'react';
import { FileCode, X, Sliders, Shield } from 'lucide-react';
import { SymbolMarket, SymbolStrategyConfig } from '../../types/trading';
import { PythonExporter } from '../PythonExporter';

interface ScriptsDrawerProps {
  open: boolean;
  onClose: () => void;
  activeSymbol: SymbolMarket;
  onOpenTuner: () => void;
  onUpdateSymbolConfig: (epic: SymbolMarket['epic'], config: Partial<SymbolStrategyConfig>) => Promise<void>;
}

export const ScriptsDrawer: React.FC<ScriptsDrawerProps> = ({
  open,
  onClose,
  activeSymbol,
  onOpenTuner,
}) => {
  if (!open) return null;

  return (
    <section
      aria-label="Scripts and Strategy Configuration"
      className="bg-[#090d16] border border-slate-800/95 rounded-xl p-3.5 sm:p-4 shadow-xl space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
        <div className="flex items-center gap-2">
          <FileCode className="w-4 h-4 text-emerald-400 shrink-0" />
          <h2 className="text-xs sm:text-sm font-extrabold text-white">
            Strategy Scripts &amp; Production Worker Exporter
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            {activeSymbol.epic} · ATR({activeSymbol.config.atrLen})/{activeSymbol.config.atrDiv} ·{' '}
            {activeSymbol.config.greenBuy}G BUY / {activeSymbol.config.redSell}R SELL
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenTuner}
            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-mono text-cyan-300 flex items-center gap-1.5 transition"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Open Strategy Tuner</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scripts Section"
            className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-mono flex items-center gap-1 transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>Collapse</span>
          </button>
        </div>
      </div>

      {/* Strategy Script Rules Summary (Read-only display) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
        <div className="rounded-xl bg-[#060911] border border-slate-800/90 p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-400" /> Renko Qualification Script
          </div>
          <div className="text-slate-200 font-bold tabular-nums">
            BUY Setup: {activeSymbol.config.greenBuy} Green · SELL Setup: {activeSymbol.config.redSell} Red
          </div>
          <div className="text-[11px] text-slate-400">
            Reversal Exit: {activeSymbol.config.redExit}R / {activeSymbol.config.greenCover}G · Mode:{' '}
            {activeSymbol.config.entryMode}
          </div>
        </div>

        <div className="rounded-xl bg-[#060911] border border-slate-800/90 p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
            Confirmed Brick Parameters
          </div>
          <div className="text-cyan-300 font-bold tabular-nums">
            ATR({activeSymbol.config.atrLen}) = ${activeSymbol.atr23h.toFixed(2)} · Brick = $
            {activeSymbol.brickSize.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400">
            5-Brick TP on Leg 1 · 50% Midpoint Pullback on Leg 2
          </div>
        </div>

        <div className="rounded-xl bg-[#060911] border border-slate-800/90 p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
            Execution Margin Allocation
          </div>
          <div className="text-emerald-300 font-bold tabular-nums">
            Leg 1: {activeSymbol.config.lot1MarginPct}% ({activeSymbol.config.lot1Size} Lots) · Leg 2:{' '}
            {activeSymbol.config.lot2MarginPct}% ({activeSymbol.config.lot2Size} Lots)
          </div>
          <div className="text-[11px] text-slate-400">
            State: {activeSymbol.config.autoMode ? 'AUTO' : 'MANUAL'} (unchanged by chart view)
          </div>
        </div>
      </div>

      {/* Full Existing Scripts & Standalone Python Exporter */}
      <PythonExporter />
    </section>
  );
};
