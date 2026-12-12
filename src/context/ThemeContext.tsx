import React, { createContext, useContext, useState, useEffect } from 'react';

export type ThemeId = 'light' | 'dark';
export type FontSizeId = 'small' | 'medium' | 'large';
export type ViewMode = 'auto' | 'mobile' | 'desktop';

export type NavTabId =
  | 'dashboard'
  | 'chart'
  | 'trades'
  | 'settings'
  | 'watchlist'
  | 'trade'
  | 'broker'
  | 'profile'
  | 'admin';

export interface ThemePreferences {
  theme: ThemeId;
  fontSize: FontSizeId;
  highContrast: boolean;
  reducedMotion: boolean;
  viewMode: ViewMode;
}

interface ThemeContextValue extends ThemePreferences {
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  setFontSize: (size: FontSizeId) => void;
  setHighContrast: (hc: boolean) => void;
  setReducedMotion: (rm: boolean) => void;
  setViewMode: (mode: ViewMode) => void;
  resetPreferences: () => void;
  isLight: boolean;
  isMobileLayout: boolean;
  isStandalonePwa: boolean;
  cardClass: string;
  insetClass: string;
  headerClass: string;
  sidebarClass: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  borderClass: string;
  accentHex: string;
}

const STORAGE_KEY = 'youtra_pro_theme_prefs_v2';

const DEFAULT_PREFS: ThemePreferences = {
  theme: 'light',
  fontSize: 'medium',
  highContrast: false,
  reducedMotion: false,
  viewMode: 'mobile',
};

function normalizeTheme(raw: unknown): ThemeId {
  return raw === 'dark' ? 'dark' : 'light';
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [prefs, setPrefs] = useState<ThemePreferences>(() => {
    if (typeof window === 'undefined') return DEFAULT_PREFS;
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        return {
          theme: normalizeTheme(parsed.theme),
          fontSize: ['small', 'medium', 'large'].includes(parsed.fontSize) ? parsed.fontSize : 'medium',
          highContrast: Boolean(parsed.highContrast),
          reducedMotion: Boolean(parsed.reducedMotion),
          viewMode: 'mobile',
        };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_PREFS;
  });

  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayMode = () => {
      setIsStandalonePwa(
        mq.matches || (window.navigator as { standalone?: boolean }).standalone === true
      );
    };
    mq.addEventListener?.('change', onDisplayMode);
    return () => {
      mq.removeEventListener?.('change', onDisplayMode);
    };
  }, []);

  // Mobile-first high-resolution experience
  const isMobileLayout = true;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore storage errors
    }

    const root = document.documentElement;
    root.setAttribute('data-theme', prefs.theme);
    root.setAttribute('data-font-size', prefs.fontSize);
    root.setAttribute('data-high-contrast', String(prefs.highContrast));
    root.setAttribute('data-reduced-motion', String(prefs.reducedMotion));
    root.setAttribute('data-view-mode', 'mobile');
    root.setAttribute('data-layout-mode', 'mobile');
    root.style.setProperty('--accent-primary', '#059669');

    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [prefs]);

  const isLight = prefs.theme === 'light';

  const cardClass = isLight
    ? 'bg-white border border-slate-200/90 text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
    : 'bg-[#0e131b] border border-[#1f2937] text-white';

  const insetClass = isLight
    ? 'bg-slate-50 border border-slate-200/80 text-slate-900'
    : 'bg-[#090d14] border border-[#1c2432] text-white';

  const headerClass = isLight
    ? 'bg-white/95 backdrop-blur-md border-b border-slate-200/90 text-slate-900'
    : 'bg-[#090c12]/95 backdrop-blur-md border-b border-[#1c2432] text-white';

  const sidebarClass = isLight
    ? 'bg-white border-r border-slate-200 text-slate-900'
    : 'bg-[#090c12] border-r border-[#1c2432] text-white';

  const textPrimary = isLight ? 'text-slate-900' : 'text-white';
  const textSecondary = isLight ? 'text-slate-700' : 'text-slate-200';
  const textMuted = isLight ? 'text-slate-500' : 'text-slate-400';
  const borderClass = isLight ? 'border-slate-200' : 'border-[#1f2937]';

  return (
    <ThemeContext.Provider
      value={{
        ...prefs,
        setTheme: theme => setPrefs(p => ({ ...p, theme: normalizeTheme(theme) })),
        toggleTheme: () => setPrefs(p => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
        setFontSize: fontSize => setPrefs(p => ({ ...p, fontSize })),
        setHighContrast: highContrast => setPrefs(p => ({ ...p, highContrast })),
        setReducedMotion: reducedMotion => setPrefs(p => ({ ...p, reducedMotion })),
        setViewMode: () => setPrefs(p => ({ ...p, viewMode: 'mobile' })),
        resetPreferences: () => setPrefs(DEFAULT_PREFS),
        isLight,
        isMobileLayout,
        isStandalonePwa,
        cardClass,
        insetClass,
        headerClass,
        sidebarClass,
        textPrimary,
        textSecondary,
        textMuted,
        borderClass,
        accentHex: '#059669',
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
