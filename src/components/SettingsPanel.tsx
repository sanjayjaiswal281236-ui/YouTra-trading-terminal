import React from 'react';
import { useTheme, ThemeId, AccentId, FontSizeId, ViewMode } from '../context/ThemeContext';
import { PythonExporter } from './PythonExporter';
import { PWAInstallButton } from './PWAInstallButton';
import {
  Palette,
  Type,
  Eye,
  Sparkles,
  RotateCcw,
  Check,
  ShieldCheck,
  Smartphone,
  Monitor,
  Laptop,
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
    viewMode,
    setViewMode,
    isMobileLayout,
    isStandalonePwa,
    resetPreferences,
    cardClass,
    insetClass,
    textPrimary,
    textMuted,
  } = useTheme();

  const themes: Array<{
    id: ThemeId;
    name: string;
    subtitle: string;
    previewBg: string;
    previewSurface: string;
    previewBorder: string;
    previewText: string;
  }> = [
    {
      id: 'dark',
      name: 'Dark Theme',
      subtitle: 'Pure black canvas with crisp white Roboto typography and dark hairline dividers',
      previewBg: '#000000',
      previewSurface: '#0b0d11',
      previewBorder: '#1f242d',
      previewText: '#ffffff',
    },
    {
      id: 'light',
      name: 'Light Theme',
      subtitle: 'Pure white canvas with crisp black Roboto typography and clean gray borders',
      previewBg: '#ffffff',
      previewSurface: '#f8f9fa',
      previewBorder: '#e5e7eb',
      previewText: '#111827',
    },
  ];

  const accents: Array<{ id: AccentId; label: string; hex: string }> = [
    { id: 'emerald', label: 'Institutional Emerald', hex: '#10b981' },
    { id: 'cyan', label: 'Electric Cyan', hex: '#06b6d4' },
    { id: 'blue', label: 'Cobalt Blue', hex: '#3b82f6' },
    { id: 'violet', label: 'Quantum Violet', hex: '#8b5cf6' },
    { id: 'amber', label: 'Warm Bronze', hex: '#b07d56' },
  ];

  const fontSizes: Array<{ id: FontSizeId; label: string; desc: string }> = [
    { id: 'small', label: 'Small (Compact 13px)', desc: 'Maximum data density for multi-monitor setups' },
    { id: 'medium', label: 'Medium (Standard 14px)', desc: 'Matches Capital.com Roboto terminal readability' },
    { id: 'large', label: 'Large (Accessible 15.5px)', desc: 'Enhanced legibility for high-resolution displays' },
  ];

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className={`rounded-xl p-6 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className={`text-base sm:text-lg font-bold flex items-center gap-2 ${textPrimary}`}>
              <Palette className="w-5 h-5 text-[#b07d56]" />
              <span>Terminal Appearance, Themes &amp; Typography</span>
            </h1>
            <p className={`text-xs mt-1 max-w-3xl ${textMuted}`}>
              Switch between Dark and Light themes or adjust Roboto typography scale and motion preferences. Visual preferences are saved locally in your browser and never affect AUTO/MANUAL trading states.
            </p>
          </div>
          <button
            type="button"
            onClick={resetPreferences}
            className={`px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition self-start sm:self-auto ${insetClass}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Defaults</span>
          </button>
        </div>
      </div>

      {/* 0. Display Mode (Mobile App / Desktop) & Home Screen App */}
      <div className={`rounded-xl p-6 space-y-4 ${cardClass}`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className={`text-sm font-bold flex items-center gap-2 ${textPrimary}`}>
              <Smartphone className="w-4 h-4 text-emerald-500" />
              <span>Display Mode &amp; Mobile Home Screen App</span>
            </h2>
            <p className={`text-xs mt-0.5 ${textMuted}`}>
              Use the exact same link on your phone and computer. In Auto mode, phones open in Mobile App layout and computers open in Desktop layout—or switch manually anytime.
            </p>
          </div>
          <div className="shrink-0">
            <PWAInstallButton />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              {
                id: 'auto' as ViewMode,
                title: 'Auto (Recommended)',
                desc: 'Mobile layout on phones, Desktop sidebar on larger screens',
                icon: <Laptop className="w-4 h-4 text-emerald-500" />,
              },
              {
                id: 'mobile' as ViewMode,
                title: 'Mobile App Mode',
                desc: 'Bottom tab bar and touch-friendly stacked cards',
                icon: <Smartphone className="w-4 h-4 text-cyan-500" />,
              },
              {
                id: 'desktop' as ViewMode,
                title: 'Desktop Mode',
                desc: 'Left navigation sidebar and full wide data tables',
                icon: <Monitor className="w-4 h-4 text-[#b07d56]" />,
              },
            ]
          ).map(opt => {
            const active = viewMode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setViewMode(opt.id)}
                className={`p-3.5 rounded-xl text-left border transition cursor-pointer ${
                  active ? 'ring-2 ring-emerald-500 border-emerald-500' : 'hover:border-gray-400 dark:hover:border-gray-600'
                } ${insetClass}`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {opt.icon}
                    <span className={`text-xs font-bold ${textPrimary}`}>{opt.title}</span>
                  </div>
                  {active && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                </div>
                <p className={`text-[11px] mt-1.5 leading-snug ${textMuted}`}>{opt.desc}</p>
              </button>
            );
          })}
        </div>

        <div className={`p-3.5 rounded-xl text-xs space-y-1 ${insetClass}`}>
          <div className={`font-semibold ${textPrimary}`}>
            {isStandalonePwa
              ? 'Installed Home Screen App Active'
              : `Currently viewing in ${isMobileLayout ? 'Mobile App' : 'Desktop'} layout`}
          </div>
          <p className={textMuted}>
            On <strong>iPhone Safari</strong>: tap <strong>Share → Add to Home Screen</strong>. On <strong>Android Chrome</strong>: tap <strong>Install App</strong> above or menu <strong>⋮ → Add to Home screen</strong>. Opening the icon launches YouTra full-screen like a native app.
          </p>
        </div>
      </div>

      {/* 1. Theme Selector (2 Themes: Dark & Light) */}
      <div className={`rounded-xl p-6 space-y-4 ${cardClass}`}>
        <div className="flex items-center justify-between">
          <div>
            <h2 className={`text-sm font-bold flex items-center gap-2 ${textPrimary}`}>
              <Sparkles className="w-4 h-4 text-[#b07d56]" />
              <span>1. Select Theme (Dark or Light)</span>
            </h2>
            <p className={`text-xs ${textMuted}`}>
              You can also toggle anytime using the Moon / Sun slide switch next to the YouTra logo.
            </p>
          </div>
          <span className="text-xs text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
            <ShieldCheck className="w-4 h-4" /> Decoupled from Trading Engine
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {themes.map(t => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTheme(t.id)}
                className={`p-4 rounded-xl text-left border transition-all flex flex-col justify-between space-y-3 ${
                  active
                    ? 'ring-2 ring-[#b07d56] border-[#b07d56]'
                    : 'hover:border-gray-400 dark:hover:border-gray-600'
                } ${insetClass}`}
              >
                <div className="space-y-2.5">
                  {/* Visual Swatch Preview */}
                  <div
                    style={{
                      backgroundColor: t.previewBg,
                      borderColor: t.previewBorder,
                    }}
                    className="h-16 rounded-lg p-2.5 border flex flex-col justify-between"
                  >
                    <div className="flex items-center justify-between">
                      <span
                        style={{
                          backgroundColor: t.previewSurface,
                          borderColor: t.previewBorder,
                          color: t.previewText,
                        }}
                        className="px-2 py-0.5 text-[10px] font-bold rounded border"
                      >
                        YouTra
                      </span>
                      <span className="w-4 h-4 rounded-full bg-[#b07d56]" />
                    </div>
                    <div className="flex gap-1.5">
                      <span className="h-2 w-8 rounded-xs bg-emerald-500" />
                      <span className="h-2 w-8 rounded-xs bg-rose-500" />
                      <span className="h-2 w-10 rounded-xs bg-[#b07d56]" />
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-1">
                    <span className={`text-sm font-bold ${textPrimary}`}>{t.name}</span>
                    {active && (
                      <span className="px-2 py-0.5 rounded bg-[#b07d56] text-white text-[10px] font-bold flex items-center gap-1">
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
