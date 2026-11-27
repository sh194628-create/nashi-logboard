// src/utils/theme.ts
// ライト / ダークモード切替＆永続化

export type ThemeMode = 'light' | 'dark';

const THEME_STORAGE_KEY = 'nashi_logboard_theme';

let currentTheme: ThemeMode = 'light';

export function initTheme(): ThemeMode {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(THEME_STORAGE_KEY);
  } catch {
    saved = null;
  }

  if (saved === 'dark' || saved === 'light') {
    currentTheme = saved;
  } else if (window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    currentTheme = 'dark';
  } else {
    currentTheme = 'light';
  }

  applyThemeDom(currentTheme);
  return currentTheme;
}

export function getTheme(): ThemeMode {
  return currentTheme;
}

export function toggleTheme(): ThemeMode {
  const next: ThemeMode = currentTheme === 'dark' ? 'light' : 'dark';
  currentTheme = next;
  applyThemeDom(next);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // ignore storage errors
  }
  return next;
}

function applyThemeDom(mode: ThemeMode): void {
  document.documentElement.classList.toggle('dark', mode === 'dark');
}
