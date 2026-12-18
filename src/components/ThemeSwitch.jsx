import { useEffect, useState } from 'react';
import { applyTheme, getThemePref, onSystemThemeChange, setThemePref } from '../lib/theme.js';

const ICONS = {
  system: (
    <>
      <rect x="2.5" y="3.5" width="15" height="10" rx="1.5" />
      <path d="M7 16.5h6M10 13.5v3" />
    </>
  ),
  light: (
    <>
      <circle cx="10" cy="10" r="3.2" />
      <path d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4" />
    </>
  ),
  dark: <path d="M16 12.2A6.5 6.5 0 0 1 7.8 4a6.5 6.5 0 1 0 8.2 8.2Z" />,
};
const LABELS = { system: 'System', light: 'Light', dark: 'Dark' };

/** Three-way theme control: follow the system, or force light or dark. */
export default function ThemeSwitch({ className = '' }) {
  const [pref, setPref] = useState(getThemePref);

  useEffect(() => {
    if (pref !== 'system') return undefined;
    applyTheme('system');
    return onSystemThemeChange(() => applyTheme('system'));
  }, [pref]);

  function choose(next) {
    setPref(next);
    setThemePref(next);
  }

  return (
    <div className={`theme-switch ${className}`} role="group" aria-label="Colour theme">
      {Object.keys(LABELS).map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={pref === id}
          onClick={() => choose(id)}
          title={id === 'system' ? 'Follow your device setting' : `${LABELS[id]} theme`}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            {ICONS[id]}
          </svg>
          <span className="theme-label">{LABELS[id]}</span>
        </button>
      ))}
    </div>
  );
}
