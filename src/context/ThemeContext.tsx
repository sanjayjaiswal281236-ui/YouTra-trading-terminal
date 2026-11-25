import React, { createContext, useContext, useState, useEffect } from 'react';

export type ThemeId = 'dark' | 'light';
export type AccentId = 'emerald' | 'cyan' | 'blue' | 'violet' | 'amber';
export type FontSizeId = 'small' | 'medium' | 'large';
export type ViewMode = 'auto' | 'mobile' | 'desktop';

export type NavTabId =
  | 'overview'
  | 'terminal'
  | 'instruments'
  | 'positions'
  | 'orders'
  | 'history'
  | 'members'
  | 'portfolios'
  | 'risk'
  | 'settings';

export interface ThemePreferences {
  theme: ThemeId;
  accentColor: AccentId;
  fontSize: FontSizeId;
  highContrast: boolean;
  reducedMotion: boolean;
  viewMode: ViewMode;
}

interface ThemeContextValue extends ThemePreferences {
  setTheme: (theme: ThemeId) => void;
  toggleTheme: () => void;
  setAccentColor: (accent: AccentId) => void;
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

const STORAGE_KEY = 'capital_renko_ui_preferences_v1';

const DEFAULT_PREFS: ThemePreferences = {
  theme: 'dark',
  accentColor: 'emerald',
  fontSize: 'medium',
  highContrast: false,
  reducedMotion: false,
  viewMode: 'auto',
};

const ACCENT_HEX_MAP: Record<AccentId, string> = {
  emerald: '#10b981',
  cyan: '#06b6d4',
  blue: '#3b82f6',
  violet: '#8b5cf6',
  amber: '#b07d56',
};

function normalizeTheme(raw: unknown): ThemeId {
  if (raw === 'light' || raw === 'arctic') return 'light';
  return 'dark';
}

function normalizeViewMode(raw: unknown): ViewMode {
  if (raw === 'mobile' || raw === 'desktop' || raw === 'auto') return raw;
  return 'auto';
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
          accentColor: ['emerald', 'cyan', 'blue', 'violet', 'amber'].includes(parsed.accentColor)
            ? parsed.accentColor
            : 'emerald',
          fontSize: ['small', 'medium', 'large'].includes(parsed.fontSize) ? parsed.fontSize : 'medium',
          highContrast: Boolean(parsed.highContrast),
          reducedMotion: Boolean(parsed.reducedMotion),
          viewMode: normalizeViewMode(parsed.viewMode),
        };
      }
    } catch {
      // ignore localStorage read errors
    }
    return DEFAULT_PREFS;
  });

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  const [isStandalonePwa, setIsStandalonePwa] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as { standalone?: boolean }).standalone === true
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize, { passive: true });
    const mq = window.matchMedia('(display-mode: standalone)');
    const onDisplayMode = () => {
      setIsStandalonePwa(
        mq.matches || (window.navigator as { standalone?: boolean }).standalone === true
      );
    };
    mq.addEventListener?.('change', onDisplayMode);
    return () => {
      window.removeEventListener('resize', onResize);
      mq.removeEventListener?.('change', onDisplayMode);
    };
  }, []);

  const isMobileLayout =
    prefs.viewMode === 'mobile' || (prefs.viewMode === 'auto' && viewportWidth < 1024);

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
    root.setAttribute('data-view-mode', prefs.viewMode);
    root.setAttribute('data-layout-mode', isMobileLayout ? 'mobile' : 'desktop');
    root.style.setProperty('--accent-primary', ACCENT_HEX_MAP[prefs.accentColor]);

    if (prefs.theme === 'light') {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
  }, [prefs, isMobileLayout]);

  const isLight = prefs.theme === 'light';

  const cardClass = isLight
    ? 'bg-white border border-gray-200 text-gray-900 shadow-xs'
    : 'bg-[#0b0d11] border border-[#1f242d] text-white';

  const insetClass = isLight
    ? 'bg-gray-100 border border-gray-200 text-gray-900'
    : 'bg-[#08090c] border border-[#1f242d] text-white';

  const headerClass = isLight
    ? 'bg-white border-b border-gray-200 text-gray-900'
    : 'bg-[#050608] border-b border-[#1f242d] text-white';

  const sidebarClass = isLight
    ? 'bg-[#fafafa] border-r border-gray-200 text-gray-900'
    : 'bg-[#090b0f] border-r border-[#1f242d] text-white';

  const textPrimary = isLight ? 'text-gray-900' : 'text-white';
  const textSecondary = isLight ? 'text-gray-700' : 'text-[#e5e7eb]';
  const textMuted = isLight ? 'text-gray-500' : 'text-[#a1a8b3]';
  const borderClass = isLight ? 'border-gray-200' : 'border-[#1f242d]';

  return (
    <ThemeContext.Provider
      value={{
        ...prefs,
        setTheme: theme => setPrefs(p => ({ ...p, theme })),
        toggleTheme: () => setPrefs(p => ({ ...p, theme: p.theme === 'dark' ? 'light' : 'dark' })),
        setAccentColor: accentColor => setPrefs(p => ({ ...p, accentColor })),
        setFontSize: fontSize => setPrefs(p => ({ ...p, fontSize })),
        setHighContrast: highContrast => setPrefs(p => ({ ...p, highContrast })),
        setReducedMotion: reducedMotion => setPrefs(p => ({ ...p, reducedMotion })),
        setViewMode: viewMode => setPrefs(p => ({ ...p, viewMode })),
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
