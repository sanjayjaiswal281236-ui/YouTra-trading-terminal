import React from 'react';
import { Activity, RotateCcw, X } from 'lucide-react';
import {
  ChartIndicatorsState,
  DEFAULT_CHART_INDICATORS_STATE,
} from '../../utils/chartIndicators';

interface IndicatorsPanelProps {
  open: boolean;
  onClose: () => void;
  state: ChartIndicatorsState;
  onChange: (next: ChartIndicatorsState) => void;
}

export const IndicatorsPanel: React.FC<IndicatorsPanelProps> = ({
  open,
  onClose,
  state,
  onChange,
}) => {
  if (!open) return null;

  const updateHilega = (patch: Partial<ChartIndicatorsState['hilegaMilega']>) => {
    onChange({
      ...state,
      hilegaMilega: { ...state.hilegaMilega, ...patch },
    });
  };

  const updateSupertrend = (patch: Partial<ChartIndicatorsState['supertrend']>) => {
    onChange({
      ...state,
      supertrend: { ...state.supertrend, ...patch },
    });
  };

  return (
    <div
      role="dialog"
      aria-label="Chart Indicators"
      onMouseDown={e => e.stopPropagation()}
      onPointerDown={e => e.stopPropagation()}
      className="absolute top-10 right-2 z-50 w-[min(340px,calc(100vw-1.5rem))] bg-white dark:bg-[#0b0d11] border border-gray-200 dark:border-[#2a3140] rounded-xl shadow-2xl overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-gray-200 dark:border-[#1f242d] bg-gray-50 dark:bg-[#050608]">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <h3 className="text-xs font-bold text-gray-900 dark:text-white whitespace-nowrap">Chart Indicators</h3>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange(DEFAULT_CHART_INDICATORS_STATE)}
            title="Reset indicator defaults"
            className="px-2 py-1 rounded text-[11px] font-mono text-gray-600 hover:text-black hover:bg-gray-200 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 flex items-center gap-1 transition whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close indicators menu"
            className="p-1 rounded text-gray-500 hover:text-black hover:bg-gray-200 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Indicator List */}
      <div className="divide-y divide-gray-200 dark:divide-[#1f242d] p-3 space-y-3">
        {/* 1. Hilega-Milega Oscillator */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-gray-900 dark:text-white">Hilega-Milega</div>
              <div className="text-[11px] text-gray-500 dark:text-slate-400">
                Oscillator pane · RSI / Price (EMA) / Strength (WMA)
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.hilegaMilega.enabled}
              onClick={() => updateHilega({ enabled: !state.hilegaMilega.enabled })}
              className={`px-3 py-1 rounded-md font-mono text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                state.hilegaMilega.enabled
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/60'
                  : 'bg-gray-100 text-gray-600 border-gray-200 hover:text-black dark:bg-[#11151d] dark:text-slate-400 dark:border-[#2a3140] dark:hover:text-slate-200'
              }`}
            >
              {state.hilegaMilega.enabled ? 'Visible' : 'Hidden'}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 font-mono">
            <label className="block space-y-1">
              <span className="text-[10px] text-gray-500 dark:text-slate-400 block">RSI Length</span>
              <input
                type="number"
                min={2}
                max={100}
                step={1}
                value={state.hilegaMilega.rsiLength}
                onChange={e => {
                  const v = Math.max(2, Math.min(100, Math.floor(Number(e.target.value) || 9)));
                  updateHilega({ rsiLength: v });
                }}
                className="w-full h-8 px-2 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-emerald-600 dark:text-emerald-400 block">Price (EMA)</span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                value={state.hilegaMilega.priceEmaLength}
                onChange={e => {
                  const v = Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 3)));
                  updateHilega({ priceEmaLength: v });
                }}
                className="w-full h-8 px-2 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-rose-600 dark:text-rose-400 block">Strength (WMA)</span>
              <input
                type="number"
                min={2}
                max={100}
                step={1}
                value={state.hilegaMilega.strengthWmaLength}
                onChange={e => {
                  const v = Math.max(2, Math.min(100, Math.floor(Number(e.target.value) || 21)));
                  updateHilega({ strengthWmaLength: v });
                }}
                className="w-full h-8 px-2 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* 2. Supertrend Chart Overlay */}
        <div className="pt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-gray-900 dark:text-white">Supertrend</div>
              <div className="text-[11px] text-gray-500 dark:text-slate-400">
                Main chart trend overlay · Bull support / Bear resistance
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={state.supertrend.enabled}
              onClick={() => updateSupertrend({ enabled: !state.supertrend.enabled })}
              className={`px-3 py-1 rounded-md font-mono text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                state.supertrend.enabled
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/60'
                  : 'bg-gray-100 text-gray-600 border-gray-200 hover:text-black dark:bg-[#11151d] dark:text-slate-400 dark:border-[#2a3140] dark:hover:text-slate-200'
              }`}
            >
              {state.supertrend.enabled ? 'Visible' : 'Hidden'}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2 font-mono">
            <label className="block space-y-1">
              <span className="text-[10px] text-gray-500 dark:text-slate-400 block">ATR Length</span>
              <input
                type="number"
                min={1}
                max={50}
                step={1}
                value={state.supertrend.atrLength}
                onChange={e => {
                  const v = Math.max(1, Math.min(50, Math.floor(Number(e.target.value) || 1)));
                  updateSupertrend({ atrLength: v });
                }}
                className="w-full h-8 px-2 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[10px] text-gray-500 dark:text-slate-400 block">Factor</span>
              <input
                type="number"
                min={0.1}
                max={10}
                step={0.1}
                value={state.supertrend.factor}
                onChange={e => {
                  const v = Math.max(0.1, Math.min(10, Number(e.target.value) || 2.1));
                  updateSupertrend({ factor: v });
                }}
                className="w-full h-8 px-2 rounded bg-white dark:bg-[#050608] border border-gray-300 dark:border-[#2a3140] text-xs text-gray-900 dark:text-white tabular-nums focus:border-emerald-500 focus:outline-none"
              />
            </label>
          </div>
        </div>
      </div>

      {/* Clear safety footer */}
      <div className="px-3.5 py-2 bg-gray-50 dark:bg-[#050608] border-t border-gray-200 dark:border-[#1f242d] text-[10.5px] text-gray-500 dark:text-slate-400">
        Visual chart indicators only — live auto-trading rules and broker execution are unaffected.
      </div>
    </div>
  );
};
