// Light / dark / follow-the-system theme. index.html applies the saved choice before the
// first paint; this module keeps it in sync afterwards.

const KEY = 'gg.theme';
export const THEMES = ['system', 'light', 'dark'];
const THEME_COLOR = { light: '#f2f3ef', dark: '#121917' };

const media = () => window.matchMedia?.('(prefers-color-scheme: dark)');

export function getThemePref() {
  try {
    const v = localStorage.getItem(KEY);
    return THEMES.includes(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

export function resolveTheme(pref) {
  if (pref === 'light' || pref === 'dark') return pref;
  return media()?.matches ? 'dark' : 'light';
}

export function applyTheme(pref) {
  const theme = resolveTheme(pref);
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  return theme;
}

export function setThemePref(pref) {
  try {
    if (pref === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
  return applyTheme(pref);
}

/** Calls `fn` when the system theme changes. Returns an unsubscribe function. */
export function onSystemThemeChange(fn) {
  const m = media();
  if (!m) return () => {};
  m.addEventListener('change', fn);
  return () => m.removeEventListener('change', fn);
}
