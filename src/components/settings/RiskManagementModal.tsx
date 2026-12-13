import React, { useState, useEffect } from 'react';
import { X, ShieldAlert, Check } from 'lucide-react';
import { SymbolMarket, SymbolStrategyConfig } from '../../types/trading';

interface RiskManagementModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSymbol: SymbolMarket | null;
  onSaveConfig: (epic: string, config: Partial<SymbolStrategyConfig>) => Promise<void>;
  maxMarginAllocationUsd?: number;
  onSaveMaxMarginUsd?: (nextCapUsd: number) => Promise<void>;
}

export const RiskManagementModal: React.FC<RiskManagementModalProps> = ({
  isOpen,
  onClose,
  activeSymbol,
  onSaveConfig,
  maxMarginAllocationUsd = 10000,
  onSaveMaxMarginUsd,
}) => {
  const cfg = activeSymbol?.config;
  const [allocationMode, setAllocationMode] = useState<'margin' | 'lot'>(
    cfg?.allocationMode === 'lot' ? 'lot' : 'margin'
  );
  const [lot1MarginPct, setLot1MarginPct] = useState<number>(cfg?.lot1MarginPct ?? 0.5);
  const [lot2MarginPct, setLot2MarginPct] = useState<number>(cfg?.lot2MarginPct ?? 0.5);
  const [lot1Size, setLot1Size] = useState<number>(cfg?.lot1Size ?? activeSymbol?.minDealSize ?? 0.01);
  const [lot2Size, setLot2Size] = useState<number>(cfg?.lot2Size ?? activeSymbol?.minDealSize ?? 0.01);
  const [marginSlPct, setMarginSlPct] = useState<number>(cfg?.marginSlPct ?? 1);
  const [marginRewardPct, setMarginRewardPct] = useState<number>(cfg?.marginRewardPct ?? 1);
  const [capUsd, setCapUsd] = useState<number>(maxMarginAllocationUsd || 10000);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !activeSymbol) return;
    const c = activeSymbol.config;
    setAllocationMode(c?.allocationMode === 'lot' ? 'lot' : 'margin');
    setLot1MarginPct(Number(c?.lot1MarginPct ?? 0.5));
    setLot2MarginPct(Number(c?.lot2MarginPct ?? 0.5));
    setLot1Size(Number(c?.lot1Size ?? activeSymbol.minDealSize ?? 0.01));
    setLot2Size(Number(c?.lot2Size ?? activeSymbol.minDealSize ?? 0.01));
    setMarginSlPct(Number(c?.marginSlPct ?? 1));
    setMarginRewardPct(Number(c?.marginRewardPct ?? 1));
    setCapUsd(Number(maxMarginAllocationUsd || 10000));
    setErrorMsg(null);
    setSavedSuccess(false);
  }, [isOpen, activeSymbol?.epic, maxMarginAllocationUsd]);

  if (!isOpen || !activeSymbol) return null;

  const minLot = activeSymbol.minDealSize || 0.0001;
  const lotStep = activeSymbol.dealSizeIncrement || 0.01;
  const maxLot = activeSymbol.maxDealSize || 1000;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload: Partial<SymbolStrategyConfig> = {
        allocationMode,
      };

      if (allocationMode === 'margin') {
        payload.lot1MarginPct = Math.max(0.05, Math.min(100, Number(lot1MarginPct) || 0.5));
        payload.lot2MarginPct = Math.max(0.05, Math.min(100, Number(lot2MarginPct) || 0.5));
        payload.marginSlPct = Math.max(0.05, Math.min(50, Number(marginSlPct) || 1));
        payload.marginRewardPct = Math.max(0.05, Math.min(100, Number(marginRewardPct) || 1));
      } else {
        payload.lot1Size = Math.max(minLot, Math.min(maxLot, Number(lot1Size) || minLot));
        payload.lot2Size = Math.max(minLot, Math.min(maxLot, Number(lot2Size) || minLot));
      }

      await onSaveConfig(activeSymbol.epic, payload);

      if (onSaveMaxMarginUsd && Number.isFinite(capUsd) && capUsd > 0 && capUsd !== maxMarginAllocationUsd) {
        await onSaveMaxMarginUsd(capUsd);
      }

      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 650);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not update risk parameters.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#242B42] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8]">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold">Risk Management</h3>
              <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
                {allocationMode === 'margin'
                  ? `Margin sizing, equity guard & cap for ${activeSymbol.epic}`
                  : `Fixed lot sizing & account margin cap for ${activeSymbol.epic}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          {/* Allocation Mode Switch */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Position Sizing Mode
            </label>
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42]">
              <button
                type="button"
                onClick={() => setAllocationMode('margin')}
                className={`h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                  allocationMode === 'margin'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Margin %
              </button>
              <button
                type="button"
                onClick={() => setAllocationMode('lot')}
                className={`h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                  allocationMode === 'lot'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Fixed Lot Size
              </button>
            </div>
          </div>

          {allocationMode === 'margin' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Leg 1 Margin (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    max="100"
                    value={lot1MarginPct}
                    onChange={e => setLot1MarginPct(Number(e.target.value))}
                    className="w-full h-10 px-3 pr-7 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">%</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Leg 2 (0.5B) Margin (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    max="100"
                    value={lot2MarginPct}
                    onChange={e => setLot2MarginPct(Number(e.target.value))}
                    className="w-full h-10 px-3 pr-7 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">%</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Leg 1 Size (Lots)
                </label>
                <input
                  type="number"
                  step={lotStep}
                  min={minLot}
                  max={maxLot}
                  value={lot1Size}
                  onChange={e => setLot1Size(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Leg 2 Size (Lots)
                </label>
                <input
                  type="number"
                  step={lotStep}
                  min={minLot}
                  max={maxLot}
                  value={lot2Size}
                  onChange={e => setLot2Size(Number(e.target.value))}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>
            </div>
          )}

          {allocationMode === 'margin' ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Margin SL Risk (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0.05"
                    max="50"
                    value={marginSlPct}
                    onChange={e => setMarginSlPct(Number(e.target.value))}
                    className="w-full h-10 px-3 pr-7 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">%</span>
                </div>
                <p className="text-[10.5px] text-slate-500 dark:text-[#8B93B2] mt-1">
                  Supertrend risk target
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Margin Reward (%)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.1"
                    min="0.05"
                    max="100"
                    value={marginRewardPct}
                    onChange={e => setMarginRewardPct(Number(e.target.value))}
                    className="w-full h-10 px-3 pr-7 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                  />
                  <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">%</span>
                </div>
                <p className="text-[10.5px] text-slate-500 dark:text-[#8B93B2] mt-1">
                  Equity reward %
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Lot Mode Exit Rules (No Equity Guard %)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-[#8B93B2]">
                Leg 1 targets +3 bricks TP, Leg 2 shifts to Breakeven and Stage-2 Trail, and active exits follow confirmed opposite bricks and enabled indicators.
              </div>
            </div>
          )}

          {/* Account Max Margin Cap (USD) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Max Account Margin Cap (USD)
            </label>
            {onSaveMaxMarginUsd ? (
              <div className="relative">
                <input
                  type="number"
                  step="50"
                  min="10"
                  value={capUsd}
                  onChange={e => setCapUsd(Number(e.target.value))}
                  className="w-full h-10 px-3 pr-12 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#242B42] text-sm font-semibold font-mono focus:outline-none focus:border-indigo-500"
                />
                <span className="absolute right-3 top-2.5 text-xs text-slate-400 font-bold">USD</span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-[#8B93B2]">Max Account Cap</span>
                <span className="font-mono font-bold">${maxMarginAllocationUsd.toLocaleString()} USD</span>
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-500">
              {errorMsg}
            </div>
          )}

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
              className="h-9 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold transition flex items-center gap-1.5 shadow-xs cursor-pointer disabled:opacity-50"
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
