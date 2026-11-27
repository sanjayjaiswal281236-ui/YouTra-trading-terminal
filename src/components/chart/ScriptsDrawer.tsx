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
      className="bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#1f242d] rounded-xl p-3.5 sm:p-4 shadow-sm dark:shadow-xl space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 dark:border-[#1f242d] pb-2.5">
        <div className="flex items-center gap-2">
          <FileCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h2 className="text-xs sm:text-sm font-extrabold text-gray-900 dark:text-white">
            Strategy Scripts &amp; Production Worker Exporter
          </h2>
          <span className="text-[11px] font-mono text-gray-500 dark:text-slate-400">
            {activeSymbol.epic} · Proprietary Execution Engine
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenTuner}
            className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-[#11151d] dark:hover:bg-[#1a202c] border border-gray-200 dark:border-[#2a3140] text-xs font-mono text-blue-600 dark:text-cyan-300 flex items-center gap-1.5 transition"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Open Strategy Tuner</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scripts Section"
            className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-[#161b26] dark:hover:bg-[#1f2636] text-gray-700 dark:text-slate-200 text-xs font-mono flex items-center gap-1 transition"
          >
            <X className="w-3.5 h-3.5" />
            <span>Collapse</span>
          </button>
        </div>
      </div>

      {/* Execution Status Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 font-mono text-xs">
        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-slate-400 font-bold flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> Signal Engine
          </div>
          <div className="text-gray-900 dark:text-slate-200 font-bold tabular-nums">
            Automated Qualification Active
          </div>
          <div className="text-[11px] text-gray-500 dark:text-slate-400">
            Internal strategy rules protected server-side
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-slate-400 font-bold">
            Live Unit Sizing
          </div>
          <div className="text-blue-600 dark:text-cyan-300 font-bold tabular-nums">
            Unit Size = ${activeSymbol.brickSize.toFixed(2)}
          </div>
          <div className="text-[11px] text-gray-500 dark:text-slate-400">
            Real-time broker margin &amp; stop validation
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 dark:bg-[#050608] border border-gray-200 dark:border-[#1f242d] p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-gray-500 dark:text-slate-400 font-bold">
            Execution Lot Size
          </div>
          <div className="text-emerald-600 dark:text-emerald-300 font-bold tabular-nums">
            Order 1: {activeSymbol.config.lot1Size || activeSymbol.minDealSize} Lots · Order 2:{' '}
            {activeSymbol.config.lot2Size || activeSymbol.config.lot1Size || activeSymbol.minDealSize} Lots
          </div>
          <div className="text-[11px] text-gray-500 dark:text-slate-400">
            State: {activeSymbol.config.autoMode ? 'AUTO' : 'MANUAL'} (unchanged by chart view)
          </div>
        </div>
      </div>

      {/* Full Existing Scripts & Standalone Python Exporter */}
      <PythonExporter />
    </section>
  );
};
