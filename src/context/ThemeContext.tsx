import React, { createContext, useContext, useState, useEffect } from 'react';

export type ThemeId = 'midnight' | 'arctic' | 'cyber' | 'emerald';
export type AccentId = 'emerald' | 'cyan' | 'blue' | 'violet' | 'amber';
export type FontSizeId = 'small' | 'medium' | 'large';

export type NavTabId =
  | 'overview'
  | 'terminal'
  | 'instruments'
  | 'positions'
  | 'orders'
  | 'history'
  | 'portfolios'
  | 'risk'
  | 'settings';

export interface ThemePreferences {
  theme: ThemeId;
  accentColor: AccentId;
  fontSize: FontSizeId;
  highContrast: boolean;
  reducedMotion: boolean;
}

interface ThemeContextValue extends ThemePreferences {
  setTheme: (theme: ThemeId) => void;
  setAccentColor: (accent: AccentId) => void;
  setFontSize: (size: FontSizeId) => void;
  setHighContrast: (hc: boolean) => void;
  setReducedMotion: (rm: boolean) => void;
  resetPreferences: () => void;
  isLight: boolean;
  cardClass: string;
  insetClass: string;
  headerClass: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderClass: string;
  accentHex: string;
}

const STORAGE_KEY = 'capital_renko_ui_preferences_v1';

const DEFAULT_PREFS: ThemePreferences = {
  theme: 'midnight',
  accentColor: 'emerald',
  fontSize: 'medium',
  highContrast: false,
  reducedMotion: false,
};

const ACCENT_HEX_MAP: Record<AccentId, string> = {
  emerald: '#10b981',
  cyan: '#06b6d4',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  amber: '#f59e0b',
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<ThemePreferences>(() => {
    if (typeof window === 'undefined') return DEFAULT_PREFS;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          theme: ['midnight', 'arctic', 'cyber', 'emerald'].includes(parsed.theme) ? parsed.theme : 'midnight',
          accentColor: ['emerald', 'cyan', 'blue', 'violet', 'amber'].includes(parsed.accentColor)
            ? parsed.accentColor
            : 'emerald',
          fontSize: ['small', 'medium', 'large'].includes(parsed.fontSize) ? parsed.fontSize : 'medium',
          highContrast: Boolean(parsed.highContrast),
          reducedMotion: Boolean(parsed.reducedMotion),
        };
      }
    } catch {
      // ignore localStorage read errors
    }
    return DEFAULT_PREFS;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore localStorage write errors
    }

    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.theme);
    root.setAttribute('data-font-size', prefs.fontSize);
    root.setAttribute('data-high-contrast', String(prefs.highContrast));
    root.setAttribute('data-reduced-motion', String(prefs.reducedMotion));
    root.style.setProperty('--accent-primary', ACCENT_HEX_MAP[prefs.accentColor]);

    if (prefs.theme === 'arctic') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [prefs]);

  const isLight = prefs.theme === 'arctic';

  const cardClass =
    prefs.theme === 'arctic'
      ? 'bg-white border border-slate-200/90 text-slate-900 shadow-sm'
      : prefs.theme === 'cyber'
      ? 'bg-[#0c0d21] border border-cyan-500/25 text-slate-100 shadow-xl'
      : prefs.theme === 'emerald'
      ? 'bg-[#081813] border border-emerald-500/25 text-emerald-50 shadow-xl'
      : 'bg-[#0b101b] border border-slate-800/90 text-slate-100 shadow-xl';

  const insetClass =
    prefs.theme === 'arctic'
      ? 'bg-slate-100/90 border border-slate-200/90 text-slate-900'
      : prefs.theme === 'cyber'
      ? 'bg-[#070817] border border-cyan-500/20 text-slate-100'
      : prefs.theme === 'emerald'
      ? 'bg-[#05110d] border border-emerald-500/20 text-emerald-50'
      : 'bg-[#070a12] border border-slate-800/90 text-slate-100';

  const headerClass =
    prefs.theme === 'arctic'
      ? 'bg-white/95 border-b border-slate-200 text-slate-900'
      : prefs.theme === 'cyber'
      ? 'bg-[#080919]/95 border-b border-cyan-500/25 text-slate-100'
      : prefs.theme === 'emerald'
      ? 'bg-[#05100c]/95 border-b border-emerald-500/25 text-emerald-50'
      : 'bg-[#080c14]/95 border-b border-slate-800/80 text-slate-100';

  const textPrimary = isLight ? 'text-slate-900' : 'text-white';
  const textSecondary = isLight ? 'text-slate-600' : 'text-slate-300';
  const textMuted = isLight ? 'text-slate-500' : 'text-slate-400';
  const borderClass = isLight ? 'border-slate-200' : 'border-slate-800/90';

  return (
    <ThemeContext.Provider
      value={{
        ...prefs,
        setTheme: theme => setPrefs(p => ({ ...p, theme })),
        setAccentColor: accentColor => setPrefs(p => ({ ...p, accentColor })),
        setFontSize: fontSize => setPrefs(p => ({ ...p, fontSize })),
        setHighContrast: highContrast => setPrefs(p => ({ ...p, highContrast })),
        setReducedMotion: reducedMotion => setPrefs(p => ({ ...p, reducedMotion })),
        resetPreferences: () => setPrefs(DEFAULT_PREFS),
        isLight,
        cardClass,
        insetClass,
        headerClass,
        textPrimary,
        textSecondary,
        textMuted,
        borderClass,
        accentHex: ACCENT_HEX_MAP[prefs.accentColor],
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
};
