import React, { createContext, useContext, useState, useEffect } from 'react';

export type ThemeId = 'light' | 'dark';
export type FontSizeId = 'small' | 'medium' | 'large';
export type ViewMode = 'auto' | 'mobile' | 'desktop';
export type ScreenTier = 'mobile' | 'tablet' | 'desktop';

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
  viewportWidth: number;
  viewportHeight: number;
  screenTier: ScreenTier;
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
  theme: 'dark',
  fontSize: 'medium',
  highContrast: false,
  reducedMotion: false,
  viewMode: 'auto',
};

function normalizeTheme(raw: unknown): ThemeId {
  return raw === 'light' ? 'light' : 'dark';
}

function normalizeViewMode(raw: unknown): ViewMode {
  if (raw === 'mobile' || raw === 'desktop' || raw === 'auto') return raw;
  return 'auto';
}

function resolveScreenTier(width: number): ScreenTier {
  if (width < 640) return 'mobile';
  if (width < 1024) return 'tablet';
  return 'desktop';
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
          viewMode: normalizeViewMode(parsed.viewMode),
        };
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_PREFS;
  });

  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => {
    if (typeof window === 'undefined') return { width: 1280, height: 800 };
    return {
      width: window.innerWidth || 1280,
      height: window.innerHeight || 800,
    };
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

    const handleResize = () => {
      setViewportSize({
        width: window.innerWidth || 1280,
        height: window.innerHeight || 800,
      });
    };

    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayMode = () => {
      setIsStandalonePwa(
        mq.matches || (window.navigator as { standalone?: boolean }).standalone === true
      );
    };

    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    mq.addEventListener?.('change', onDisplayMode);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      mq.removeEventListener?.('change', onDisplayMode);
    };
  }, []);

  const screenTier: ScreenTier = resolveScreenTier(viewportSize.width);
  const isMobileLayout =
    prefs.viewMode === 'mobile'
      ? true
      : prefs.viewMode === 'desktop'
      ? false
      : viewportSize.width < 1024;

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
    root.setAttribute('data-view-mode', prefs.viewMode);
    root.setAttribute('data-layout-mode', isMobileLayout ? 'mobile' : 'desktop');
    root.setAttribute('data-screen-tier', screenTier);
    root.style.setProperty('--accent-primary', '#6366f1');

    if (prefs.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [prefs, isMobileLayout, screenTier]);

  const isLight = prefs.theme === 'light';

  const cardClass = isLight
    ? 'bg-white border border-slate-200/90 text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)]'
    : 'bg-[#131726] border border-[#242B42] text-white';

  const insetClass = isLight
    ? 'bg-slate-50 border border-slate-200/80 text-slate-900'
    : 'bg-[#0D101B] border border-[#1E253B] text-white';

  const headerClass = isLight
    ? 'bg-white/95 backdrop-blur-md border-b border-slate-200/90 text-slate-900'
    : 'bg-[#0E1220]/95 backdrop-blur-md border-b border-[#1C2237] text-white';

  const sidebarClass = isLight
    ? 'bg-white border-r border-slate-200 text-slate-900'
    : 'bg-[#0E1220] border-r border-[#1C2237] text-white';

  const textPrimary = isLight ? 'text-slate-900' : 'text-white';
  const textSecondary = isLight ? 'text-slate-700' : 'text-slate-200';
  const textMuted = isLight ? 'text-slate-500' : 'text-[#8B93B2]';
  const borderClass = isLight ? 'border-slate-200' : 'border-[#242B42]';

  return (
    <ThemeContext.Provider
      value={{
        ...prefs,
        setTheme: theme => setPrefs(p => ({ ...p, theme: normalizeTheme(theme) })),
        toggleTheme: () => setPrefs(p => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
        setFontSize: fontSize => setPrefs(p => ({ ...p, fontSize })),
        setHighContrast: highContrast => setPrefs(p => ({ ...p, highContrast })),
        setReducedMotion: reducedMotion => setPrefs(p => ({ ...p, reducedMotion })),
        setViewMode: viewMode => setPrefs(p => ({ ...p, viewMode: normalizeViewMode(viewMode) })),
        resetPreferences: () => setPrefs(DEFAULT_PREFS),
        isLight,
        viewportWidth: viewportSize.width,
        viewportHeight: viewportSize.height,
        screenTier,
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
        accentHex: '#6366f1',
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
