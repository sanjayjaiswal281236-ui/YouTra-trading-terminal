import React, { useState, useEffect } from 'react';
import { X, SlidersHorizontal, Check } from 'lucide-react';
import { SymbolMarket, SymbolStrategyConfig } from '../../types/trading';

interface StrategySettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeSymbol: SymbolMarket | null;
  onSaveConfig: (epic: string, config: Partial<SymbolStrategyConfig>) => Promise<void>;
}

export const StrategySettingsModal: React.FC<StrategySettingsModalProps> = ({
  isOpen,
  onClose,
  activeSymbol,
  onSaveConfig,
}) => {
  const cfg = activeSymbol?.config;
  const [atrLen, setAtrLen] = useState<number>(cfg?.atrLen ?? 5);
  const [atrDiv, setAtrDiv] = useState<number>(cfg?.atrDiv ?? 5);
  const [greenBuy, setGreenBuy] = useState<number>(cfg?.greenBuy ?? 2);
  const [redSell, setRedSell] = useState<number>(cfg?.redSell ?? 2);
  const [entryMode, setEntryMode] = useState<'while_holds' | 'first_crossover'>(
    cfg?.entryMode || 'first_crossover'
  );
  const [useSupertrend, setUseSupertrend] = useState<boolean>(Boolean(cfg?.useSupertrend));
  const [stAtrLen, setStAtrLen] = useState<number>(cfg?.stAtrLen ?? 1);
  const [stFactor, setStFactor] = useState<number>(cfg?.stFactor ?? 2.1);
  const [exitOnSupertrendFlip, setExitOnSupertrendFlip] = useState<boolean>(
    Boolean(cfg?.exitOnSupertrendFlip)
  );
  const [useHilegaMilega, setUseHilegaMilega] = useState<boolean>(Boolean(cfg?.useHilegaMilega));
  const [hmRsiLen, setHmRsiLen] = useState<number>(cfg?.hmRsiLen ?? 9);
  const [hmWmaLen, setHmWmaLen] = useState<number>(cfg?.hmWmaLen ?? 21);
  const [hmEmaLen, setHmEmaLen] = useState<number>(cfg?.hmEmaLen ?? 3);
  const [saving, setSaving] = useState<boolean>(false);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen || !activeSymbol) return;
    const c = activeSymbol.config;
    setAtrLen(Number(c?.atrLen ?? 5));
    setAtrDiv(Number(c?.atrDiv ?? 5));
    setGreenBuy(Number(c?.greenBuy ?? 2));
    setRedSell(Number(c?.redSell ?? 2));
    setEntryMode(c?.entryMode === 'while_holds' ? 'while_holds' : 'first_crossover');
    setUseSupertrend(Boolean(c?.useSupertrend));
    setStAtrLen(Number(c?.stAtrLen ?? 1));
    setStFactor(Number(c?.stFactor ?? 2.1));
    setExitOnSupertrendFlip(Boolean(c?.exitOnSupertrendFlip));
    setUseHilegaMilega(Boolean(c?.useHilegaMilega));
    setHmRsiLen(Number(c?.hmRsiLen ?? 9));
    setHmWmaLen(Number(c?.hmWmaLen ?? 21));
    setHmEmaLen(Number(c?.hmEmaLen ?? 3));
    setSavedSuccess(false);
  }, [isOpen, activeSymbol?.epic]);

  if (!isOpen || !activeSymbol) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig(activeSymbol.epic, {
        atrLen,
        atrDiv,
        greenBuy,
        redSell,
        entryMode,
        useSupertrend,
        stAtrLen,
        stFactor,
        exitOnSupertrendFlip,
        useHilegaMilega,
        hmRsiLen,
        hmWmaLen,
        hmEmaLen,
      });
      setSavedSuccess(true);
      setTimeout(() => {
        setSavedSuccess(false);
        onClose();
      }, 650);
    } catch {
      // Handled by parent
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-2xl space-y-4 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#242B42] pb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 flex items-center justify-center text-indigo-600 dark:text-[#818CF8]">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold">Strategy Settings</h3>
              <p className="text-xs text-slate-500 dark:text-[#8B93B2]">
                Renko, ATR, Supertrend and Hilega-Milega on {activeSymbol.epic}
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

        <form onSubmit={handleSave} className="space-y-4 text-xs">
          {/* Renko ATR Section */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] space-y-3">
            <h4 className="font-bold text-slate-800 dark:text-slate-200">Renko ATR & Signal Rules</h4>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">ATR Length (Sessions)</label>
                <input
                  type="number"
                  min="1"
                  max="50"
                  value={atrLen}
                  onChange={e => setAtrLen(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">ATR Divisor (Brick Factor)</label>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="50"
                  value={atrDiv}
                  onChange={e => setAtrDiv(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Green Buy Bricks</label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={greenBuy}
                  onChange={e => setGreenBuy(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-600 dark:text-slate-400 mb-1">Red Sell Bricks</label>
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={redSell}
                  onChange={e => setRedSell(Number(e.target.value))}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                />
              </div>
            </div>
            <div className="pt-1">
              <label className="block text-slate-600 dark:text-slate-400 mb-1">Signal Entry Trigger</label>
              <div className="grid grid-cols-2 p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#131726] border border-slate-200 dark:border-[#242B42]">
                <button
                  type="button"
                  onClick={() => setEntryMode('first_crossover')}
                  className={`h-8 rounded-md font-bold transition cursor-pointer ${
                    entryMode === 'first_crossover'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  First Crossover
                </button>
                <button
                  type="button"
                  onClick={() => setEntryMode('while_holds')}
                  className={`h-8 rounded-md font-bold transition cursor-pointer ${
                    entryMode === 'while_holds'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  While Trend Holds
                </button>
              </div>
            </div>
          </div>

          {/* Supertrend Section */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-800 dark:text-slate-200">Supertrend Filter</h4>
              <button
                type="button"
                onClick={() => setUseSupertrend(!useSupertrend)}
                className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${
                  useSupertrend ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    useSupertrend ? 'left-5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
            {useSupertrend && (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">ST ATR Period</label>
                    <input
                      type="number"
                      min="1"
                      max="50"
                      value={stAtrLen}
                      onChange={e => setStAtrLen(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">ST Multiplier Factor</label>
                    <input
                      type="number"
                      step="0.1"
                      min="0.5"
                      max="10"
                      value={stFactor}
                      onChange={e => setStFactor(Number(e.target.value))}
                      className="w-full h-9 px-3 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                    />
                  </div>
                </div>
                <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                  <span className="text-slate-700 dark:text-slate-300 font-semibold">
                    Exit open wave on Supertrend flip
                  </span>
                  <input
                    type="checkbox"
                    checked={exitOnSupertrendFlip}
                    onChange={e => setExitOnSupertrendFlip(e.target.checked)}
                    className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Hilega-Milega Section */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0D101B] border border-slate-200 dark:border-[#1E253B] space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-bold text-slate-800 dark:text-slate-200">Hilega-Milega Momentum</h4>
              <button
                type="button"
                onClick={() => setUseHilegaMilega(!useHilegaMilega)}
                className={`w-10 h-5 rounded-full transition-colors relative cursor-pointer ${
                  useHilegaMilega ? 'bg-indigo-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-transform ${
                    useHilegaMilega ? 'left-5' : 'left-0.5'
                  }`}
                />
              </button>
            </div>
            {useHilegaMilega && (
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">RSI Len</label>
                  <input
                    type="number"
                    min="2"
                    max="50"
                    value={hmRsiLen}
                    onChange={e => setHmRsiLen(Number(e.target.value))}
                    className="w-full h-9 px-2 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">WMA Len</label>
                  <input
                    type="number"
                    min="2"
                    max="100"
                    value={hmWmaLen}
                    onChange={e => setHmWmaLen(Number(e.target.value))}
                    className="w-full h-9 px-2 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-600 dark:text-slate-400 mb-1">EMA Len</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={hmEmaLen}
                    onChange={e => setHmEmaLen(Number(e.target.value))}
                    className="w-full h-9 px-2 rounded-lg bg-white dark:bg-[#131726] border border-slate-200 dark:border-[#242B42] font-semibold font-mono"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-[#242B42]">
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
                <span>Save Strategy</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
