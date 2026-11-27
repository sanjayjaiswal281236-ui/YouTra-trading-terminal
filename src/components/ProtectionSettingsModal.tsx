import React, { useState, useEffect } from 'react';
import { Shield, X } from 'lucide-react';
import { ProtectionSettings } from '../types/trading';

const DUBAI_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export const FALLBACK_PROTECTION_SETTINGS: ProtectionSettings = {
  weekendShieldEnabled: true,
  dubaiStopDay: 6,
  dubaiStopTime: '01:30',
  entryCutoffBeforeStopMin: 45,
  dubaiStartDay: 1,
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

interface ProtectionSettingsModalProps {
  isOpen: boolean;
  settings?: ProtectionSettings;
  isAdmin?: boolean;
  userTimerEnabled?: boolean;
  onToggleUserTimer?: (enabled: boolean) => Promise<void> | void;
  onClose: () => void;
  onSave: (next: Partial<ProtectionSettings>) => Promise<boolean>;
}

export const ProtectionSettingsModal: React.FC<ProtectionSettingsModalProps> = ({
  isOpen,
  settings,
  isAdmin = true,
  userTimerEnabled = true,
  onToggleUserTimer,
  onClose,
  onSave,
}) => {
  const activeSettings = settings || FALLBACK_PROTECTION_SETTINGS;
  const [draft, setDraft] = useState<ProtectionSettings>(activeSettings);
  const [saving, setSaving] = useState<boolean>(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft({ ...(settings || FALLBACK_PROTECTION_SETTINGS) });
      setErrorText(null);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorText(null);
    try {
      const ok = await onSave(draft);
      if (ok) {
        onClose();
      } else {
        setErrorText('Could not save protection settings. Please try again.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md max-h-[88vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#1f2937] p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Bot Schedule &amp; Account Protection
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close protection settings"
            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {errorText && (
          <div className="rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-500/35 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300">
            {errorText}
          </div>
        )}

        {/* 1. Weekend Gap Shield (Non-Crypto Only) */}
        <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Weekend Auto-Close Timer (UAE Dubai GST)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                User-specific toggle · Non-crypto AUTO positions close before weekend; Crypto stays 24/7
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={userTimerEnabled}
              onClick={() => {
                const next = !userTimerEnabled;
                setDraft(prev => ({ ...prev, weekendShieldEnabled: next }));
                void onToggleUserTimer?.(next);
              }}
              className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors cursor-pointer ${
                userTimerEnabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 mt-0.5 rounded-full bg-white shadow transition-transform ${
                  userTimerEnabled ? 'translate-x-[18px]' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Auto-Close Day (GST)
              </label>
              <select
                value={draft.dubaiStopDay}
                onChange={e =>
                  setDraft(prev => ({ ...prev, dubaiStopDay: Number(e.target.value) }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-semibold text-slate-900 dark:text-white"
              >
                {DUBAI_DAYS.map((d, idx) => (
                  <option key={d} value={idx}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Auto-Close Time (GST)
              </label>
              <input
                type="time"
                value={draft.dubaiStopTime}
                onChange={e =>
                  setDraft(prev => ({ ...prev, dubaiStopTime: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Bot Start Day (GST)
              </label>
              <select
                value={draft.dubaiStartDay}
                onChange={e =>
                  setDraft(prev => ({ ...prev, dubaiStartDay: Number(e.target.value) }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-semibold text-slate-900 dark:text-white"
              >
                {DUBAI_DAYS.map((d, idx) => (
                  <option key={d} value={idx}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Bot Start Time (GST)
              </label>
              <input
                type="time"
                value={draft.dubaiStartTime}
                onChange={e =>
                  setDraft(prev => ({ ...prev, dubaiStartTime: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Entry Cutoff Before Close (min)
              </label>
              <input
                type="number"
                min={5}
                max={360}
                value={draft.entryCutoffBeforeStopMin}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    entryCutoffBeforeStopMin: Math.max(5, Number(e.target.value) || 45),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                Monday Cooldown (min)
              </label>
              <input
                type="number"
                min={0}
                max={180}
                value={draft.mondayCooldownMin}
                onChange={e =>
                  setDraft(prev => ({
                    ...prev,
                    mondayCooldownMin: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* 2. Broker-Side Hard Catastrophe Stop-Loss */}
        <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Hard Catastrophe Stop-Loss (Broker-Side)
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Protects new AUTO positions against sudden market crashes
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.hardSlEnabled}
              onChange={e =>
                setDraft(prev => ({ ...prev, hardSlEnabled: e.target.checked }))
              }
              className="w-4 h-4 accent-emerald-600 cursor-pointer"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="text-[11.5px] text-slate-600 dark:text-slate-300">
              Stop Distance Multiplier
            </label>
            <input
              type="number"
              step={0.5}
              min={1.5}
              max={10}
              value={draft.hardSlBricks}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  hardSlBricks: Number(e.target.value) || 3.5,
                }))
              }
              className="w-24 h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold text-right tabular-nums text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* 3. Spread-Spike Guard & Trailing Stop */}
        <div className="rounded-xl border border-slate-200 dark:border-[#1f2937] bg-slate-50/70 dark:bg-[#090d14] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Spread-Spike Guard
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Pauses new AUTO entries when spread exceeds calm baseline
              </div>
            </div>
            <input
              type="checkbox"
              checked={draft.spreadGuardEnabled}
              onChange={e =>
                setDraft(prev => ({ ...prev, spreadGuardEnabled: e.target.checked }))
              }
              className="w-4 h-4 accent-emerald-600 cursor-pointer"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label className="text-[11.5px] text-slate-600 dark:text-slate-300">
              Max Spread Multiplier (× baseline)
            </label>
            <input
              type="number"
              step={0.5}
              min={1.5}
              max={15}
              value={draft.maxSpreadMultiplier}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  maxSpreadMultiplier: Number(e.target.value) || 3.0,
                }))
              }
              className="w-24 h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold text-right tabular-nums text-slate-900 dark:text-white"
            />
          </div>

          <div className="border-t border-slate-200/80 dark:border-[#1f2937] pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Broker-Side Trailing Stop
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Trails protective stop on runner positions in profitable trends
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.leg2TrailingEnabled}
                onChange={e =>
                  setDraft(prev => ({ ...prev, leg2TrailingEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-emerald-600 cursor-pointer"
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Activation Factor
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={0.5}
                  max={10}
                  value={draft.leg2TrailingActivationBricks}
                  onChange={e =>
                    setDraft(prev => ({
                      ...prev,
                      leg2TrailingActivationBricks: Number(e.target.value) || 2.0,
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Trail Distance Factor
                </label>
                <input
                  type="number"
                  step={0.5}
                  min={1}
                  max={8}
                  value={draft.leg2TrailingDistanceBricks}
                  onChange={e =>
                    setDraft(prev => ({
                      ...prev,
                      leg2TrailingDistanceBricks: Number(e.target.value) || 2.5,
                    }))
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-[#0e131b] border border-slate-200 dark:border-[#243043] text-xs font-bold tabular-nums text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-xl bg-slate-100 dark:bg-[#141b26] text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
          >
            {isAdmin ? 'Cancel' : 'Close'}
          </button>
          {isAdmin && (
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Schedule'}
            </button>
          )}
        </div>
      </form>
    </div>
  );
};
