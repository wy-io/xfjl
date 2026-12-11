'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { Toaster } from 'sonner';

export type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  theme: ThemeMode;
  resolvedTheme: 'light' | 'dark';
  setTheme: (next: ThemeMode) => void;
  toggleTheme: () => void;
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined);

export const THEME_STORAGE_KEY = 'ai_studio_theme';

function resolveSystemTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>('light');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');

  const applyTheme = useCallback((mode: ThemeMode) => {
    const effective: 'light' | 'dark' =
      mode === 'system' ? resolveSystemTheme() : mode;
    setResolvedTheme(effective);
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', effective === 'dark');
      document.documentElement.style.colorScheme = effective;
    }
  }, []);

  useEffect(() => {
    const stored =
      (typeof window !== 'undefined'
        ? (window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null)
        : null) || 'light';
    const valid: ThemeMode =
      stored === 'dark' || stored === 'light' || stored === 'system'
        ? stored
        : 'light';
    setThemeState(valid);
    applyTheme(valid);

    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      const current =
        (window.localStorage.getItem(THEME_STORAGE_KEY) as ThemeMode | null) ||
        'light';
      if (current === 'system') {
        applyTheme('system');
      }
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [applyTheme]);

  const setTheme = useCallback(
    (next: ThemeMode) => {
      setThemeState(next);
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      }
      applyTheme(next);
    },
    [applyTheme]
  );

  const toggleTheme = useCallback(() => {
    setTheme(resolvedTheme === 'dark' ? 'light' : 'dark');
  }, [resolvedTheme, setTheme]);

  return (
    <ThemeContext.Provider
      value={{ theme, resolvedTheme, setTheme, toggleTheme }}
    >
      {children}
      <Toaster
        position="top-center"
        theme={resolvedTheme}
        richColors
        closeButton
      />
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
