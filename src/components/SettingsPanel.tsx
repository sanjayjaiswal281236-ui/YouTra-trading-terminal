import React from 'react';
import { useTheme, ThemeId, AccentId, FontSizeId } from '../context/ThemeContext';
import { PythonExporter } from './PythonExporter';
import {
  Palette,
  Type,
  Eye,
  Sparkles,
  RotateCcw,
  Check,
  ShieldCheck,
} from 'lucide-react';

export const SettingsPanel: React.FC = () => {
  const {
    theme,
    setTheme,
    accentColor,
    setAccentColor,
    fontSize,
    setFontSize,
    highContrast,
    setHighContrast,
    reducedMotion,
    setReducedMotion,
    resetPreferences,
    cardClass,
    insetClass,
    textPrimary,
    textSecondary,
    textMuted,
  } = useTheme();

  const themes: Array<{
    id: ThemeId;
    name: string;
    subtitle: string;
    previewBg: string;
    previewSurface: string;
    previewAccent: string;
  }> = [
    {
      id: 'midnight',
      name: 'Midnight Dark',
      subtitle: 'Deep institutional slate with high-contrast emerald & cyan telemetry',
      previewBg: '#060911',
      previewSurface: '#0b101b',
      previewAccent: '#10b981',
    },
    {
      id: 'arctic',
      name: 'Arctic Light',
      subtitle: 'Crisp daylight trading desk with clean white cards and dark Renko canvas',
      previewBg: '#f1f5f9',
      previewSurface: '#ffffff',
      previewAccent: '#059669',
    },
    {
      id: 'cyber',
      name: 'Cyber Neon',
      subtitle: 'Obsidian indigo terminal with electric cyan highlights and luminous borders',
      previewBg: '#050511',
      previewSurface: '#0c0d21',
      previewAccent: '#06b6d4',
    },
    {
      id: 'emerald',
      name: 'Emerald Professional',
      subtitle: 'Quantitative forest-slate aesthetic tailored for multi-asset execution',
      previewBg: '#040d0a',
      previewSurface: '#081813',
      previewAccent: '#10b981',
    },
  ];

  const accents: Array<{ id: AccentId; label: string; hex: string }> = [
    { id: 'emerald', label: 'Institutional Emerald', hex: '#10b981' },
    { id: 'cyan', label: 'Electric Cyan', hex: '#06b6d4' },
    { id: 'blue', label: 'Cobalt Blue', hex: '#3b82f6' },
    { id: 'violet', label: 'Quantum Violet', hex: '#8b5cf6' },
    { id: 'amber', label: 'Bullion Gold', hex: '#f59e0b' },
  ];

  const fontSizes: Array<{ id: FontSizeId; label: string; desc: string }> = [
    { id: 'small', label: 'Small (Compact 14px)', desc: 'Maximum data density for multi-monitor setups' },
    { id: 'medium', label: 'Medium (Standard 16px)', desc: 'Balanced readability for desktop and iPad' },
    { id: 'large', label: 'Large (Accessible 17.5px)', desc: 'Enhanced legibility for high-resolution displays' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className={`rounded-2xl p-6 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className={`text-base sm:text-lg font-extrabold flex items-center gap-2 ${textPrimary}`}>
              <Palette className="w-5 h-5 text-emerald-500" />
              <span>Terminal Appearance, Themes &amp; Accessibility Studio</span>
            </h1>
            <p className={`text-xs mt-1 max-w-3xl ${textMuted}`}>
              Customize visual themes, accent colours, typography scale, and motion preferences. All visual preferences are saved independently in your browser and never alter AUTO/MANUAL trading states.
            </p>
          </div>
          <button
            type="button"
            onClick={resetPreferences}
            className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 transition self-start sm:self-auto ${insetClass}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </div>

      {/* 1. Theme Selector (4 Themes) */}
      <div className={`rounded-2xl p-6 space-y-4 ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-sm font-bold flex items-center gap-2 ${textPrimary}`}>
              <Sparkles className="w-4 h-4 text-cyan-500" />
              <span>1. Select Terminal Theme</span>
            </h2>
            <p className={`text-xs ${textMuted}`}>
              Persisted automatically across browser refreshes (`localStorage`).
            </p>
          </div>
          <span className="text-xs font-mono text-emerald-500 font-bold flex items-center gap-1">
            <ShieldCheck className="w-4 h-4" /> Decoupled from Trading Engine
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {themes.map(t => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`p-4 rounded-2xl text-left border transition-all flex flex-col justify-between space-y-3 ${
                  active
                    ? 'ring-2 ring-emerald-500 border-emerald-500/60 scale-[1.01]'
                    : 'hover:border-slate-500/50'
                } ${insetClass}`}
              >
                <div className="space-y-2">
                  {/* Visual Swatch Preview */}
                  <div
                    style={{ backgroundColor: t.previewBg }}
                    className="h-16 rounded-xl p-2.5 border border-slate-700/40 flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        style={{ backgroundColor: t.previewSurface }}
                        className="w-16 h-3 rounded border border-slate-600/30"
                      />
                      <span
                        style={{ backgroundColor: t.previewAccent }}
                        className="w-4 h-4 rounded-full"
                      />
                    </div>
                    <div className="flex gap-1">
                      <span className="h-2 w-8 rounded bg-emerald-500/80" />
                      <span className="h-2 w-8 rounded bg-rose-500/80" />
                      <span className="h-2 w-8 rounded bg-amber-400/80" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className={`text-sm font-extrabold ${textPrimary}`}>{t.name}</span>
                    {active && (
                      <span className="px-2 py-0.5 rounded bg-emerald-500 text-slate-950 font-mono text-[10px] font-extrabold flex items-center gap-1">
                        <Check className="w-3 h-3" /> Active
                      </span>
                    )}
                  </div>
                  <p className={`text-xs leading-relaxed ${textMuted}`}>{t.subtitle}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Accent Colour & Typography Scale */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Custom Accent Colour */}
        <div className={`rounded-2xl p-6 space-y-4 ${cardClass}`}>
          <div>
            <h2 className={`text-sm font-bold flex items-center gap-2 ${textPrimary}`}>
              <Palette className="w-4 h-4 text-emerald-500" />
              <span>2. Custom Accent Colour</span>
            </h2>
            <p className={`text-xs ${textMuted}`}>
              Customize interactive highlights while preserving strict green/red trading direction colors.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {accents.map(ac => {
              const isSelected = accentColor === ac.id;
              return (
                <button
                  key={ac.id}
                  type="button"
                  onClick={() => setAccentColor(ac.id)}
                  className={`p-3 rounded-xl flex items-center justify-between border transition ${
                    isSelected ? 'border-emerald-500 ring-1 ring-emerald-500/40' : ''
                  } ${insetClass}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      style={{ backgroundColor: ac.hex }}
                      className="w-4 h-4 rounded-full shrink-0 shadow-sm"
                    />
                    <span className={`text-xs font-bold ${textPrimary}`}>{ac.label}</span>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-emerald-500" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Font Size & Accessibility */}
        <div className={`rounded-2xl p-6 space-y-4 ${cardClass}`}>
          <div>
            <h2 className={`text-sm font-bold flex items-center gap-2 ${textPrimary}`}>
              <Type className="w-4 h-4 text-cyan-500" />
              <span>3. Font Size &amp; Accessibility</span>
            </h2>
            <p className={`text-xs ${textMuted}`}>
              Adjust numerical display scale, contrast borders, and animation preferences.
            </p>
          </div>

          <div className="space-y-2">
            {fontSizes.map(fs => {
              const isSelected = fontSize === fs.id;
              return (
                <button
                  key={fs.id}
                  type="button"
                  onClick={() => setFontSize(fs.id)}
                  className={`w-full p-3 rounded-xl flex items-center justify-between border text-left transition ${
                    isSelected ? 'border-emerald-500 ring-1 ring-emerald-500/40' : ''
                  } ${insetClass}`}
                >
                  <div>
                    <div className={`text-xs font-bold ${textPrimary}`}>{fs.label}</div>
                    <div className={`text-[11px] ${textMuted}`}>{fs.desc}</div>
                  </div>
                  {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <label
              className={`p-3 rounded-xl flex items-center justify-between cursor-pointer ${insetClass}`}
            >
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-amber-500" />
                <div>
                  <div className={`text-xs font-bold ${textPrimary}`}>High-Contrast Mode</div>
                  <div className={`text-[10px] ${textMuted}`}>Sharper borders &amp; labels</div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={highContrast}
                onChange={e => setHighContrast(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
            </label>

            <label
              className={`p-3 rounded-xl flex items-center justify-between cursor-pointer ${insetClass}`}
            >
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-cyan-500" />
                <div>
                  <div className={`text-xs font-bold ${textPrimary}`}>Reduced Motion</div>
                  <div className={`text-[10px] ${textMuted}`}>Disable price tick flashes</div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={e => setReducedMotion(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 rounded"
              />
            </label>
          </div>
        </div>
      </div>

      {/* 4. Standalone 24x7 Python Daemon Exporter */}
      <PythonExporter />

      {/* 5. About Application */}
      <div className={`rounded-2xl p-6 space-y-3 ${cardClass}`}>
        <div className="flex items-center gap-3">
          <img
            src="/app-icon.jpg"
            alt="Youtra Multi Portfolio Bot"
            className="w-11 h-11 rounded-xl border border-emerald-500/40 object-cover shrink-0"
          />
          <div>
            <h2 className={`text-sm font-extrabold ${textPrimary}`}>About Youtra Multi Portfolio Bot</h2>
            <p className={`text-xs ${textMuted}`}>
              Application ID: <code className="text-emerald-400">youtra-multi-portfolio-bot</code> · Version 1.0.0
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className={`p-3 rounded-xl ${insetClass}`}>
            <div className={`text-[11px] ${textMuted}`}>Display Name</div>
            <div className={`font-bold mt-0.5 ${textPrimary}`}>Youtra Multi Portfolio Bot</div>
          </div>
          <div className={`p-3 rounded-xl ${insetClass}`}>
            <div className={`text-[11px] ${textMuted}`}>Broker &amp; Engine</div>
            <div className={`font-bold mt-0.5 ${textPrimary}`}>Capital.com Renko ATR(5) Multi-Portfolio</div>
          </div>
          <div className={`p-3 rounded-xl ${insetClass}`}>
            <div className={`text-[11px] ${textMuted}`}>Configured Instruments</div>
            <div className={`font-bold mt-0.5 ${textPrimary}`}>XAUUSD · US100 · ETHUSD · BTCUSD · USOIL</div>
          </div>
        </div>
      </div>
    </div>
  );
};
