import React, { useState } from 'react';
import { X, ShieldAlert, Check } from 'lucide-react';
import { SymbolMarket } from '../../types/trading';

interface RiskManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSymbol: SymbolMarket | null;
  onSaveConfig: (epic: string, config: any) => Promise<void>;
  maxMarginAllocationUsd?: number;
}

export const RiskManagementModal: React.FC<RiskManagementModalProps> = ({
  isOpen,
  onClose,
  activeSymbol,
  onSaveConfig,
  maxMarginAllocationUsd = 10000,
}) => {
  const currentMarginSl = activeSymbol?.config?.marginSlPct ?? 20;
  const currentMarginReward = activeSymbol?.config?.marginRewardPct ?? 40;
  const [margin1, setMargin1] = useState<number>(currentMarginSl);
  const [maxMarginCap, setMaxMarginCap] = useState<number>(currentMarginReward);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  if (!isOpen || !activeSymbol) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig(activeSymbol.epic, {
        marginSlPct: margin1,
        marginRewardPct: maxMarginCap,
      });
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 700);
    } catch {
      // Handled by parent
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 text-slate-900 dark:text-white">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#242B42] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8]">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold">Risk Management</h3>
              <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
                Configure margin allocation and limits for {activeSymbol.epic}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Margin 1 Allocation / SL (%)
            </label>
            <div className="relative">
              <input
                type="number"
                step="0.5"
                min="0.1"
                max="100"
                value={margin1}
                onChange={e => setMargin1(Number(e.target.value))}
                className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold focus:outline-none focus:border-indigo-500"
              />
              <span className="absolute right-3.5 top-2.5 text-xs text-slate-400 font-bold">%</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8B93B2] mt-1">
              Percentage of available equity deployed for Leg 1 risk baseline.
            </p>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Max Margin Cap (%)
            </label>
            <div className="relative">
              <input
                type="number"
                step="0.5"
                min="1"
                max="100"
                value={maxMarginCap}
                onChange={e => setMaxMarginCap(Number(e.target.value))}
                className="w-full h-10 px-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold focus:outline-none focus:border-indigo-500"
              />
              <span className="absolute right-3.5 top-2.5 text-xs text-slate-400 font-bold">%</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-[#8B93B2] mt-1">
              Hard circuit breaker cap across both Leg 1 and Leg 2 positions combined.
            </p>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-[#8B93B2]">Max Account Cap</span>
            <span className="font-mono font-bold">${maxMarginAllocationUsd.toLocaleString()} USD</span>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl border border-slate-200 dark:border-[#242B42] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            >
              {savedSuccess ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Saved!</span>
                </>
              ) : saving ? (
                <span>Saving...</span>
              ) : (
                <span>Save Parameters</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
