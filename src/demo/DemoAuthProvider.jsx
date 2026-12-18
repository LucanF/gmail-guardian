import { useCallback, useMemo, useState } from 'react';
import { AuthContext } from '../auth.jsx';
import { createDemoGmail } from './demoGmail.js';
import { createStore } from '../lib/storage.js';

const DEMO_USER = { uid: 'demo', email: 'demo@example.com', photoURL: null };

export const isDemo = () => new URLSearchParams(window.location.search).has('demo');

export const exitDemo = () => window.location.assign(window.location.pathname);

// Each demo visit starts from the same sample mailbox, so forget the last visit's history.
function resetDemoStorage() {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(`gg.${DEMO_USER.uid}.`))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* storage unavailable */
  }
}

/** Stands in for AuthProvider in demo mode: a signed-in fake user backed by a sample mailbox. */
export function DemoAuthProvider({ children }) {
  const [gmail] = useState(() => {
    resetDemoStorage();
    const demoGmail = createDemoGmail();
    // Pretend there was an earlier visit, so the Overview can show what changed since.
    createStore(DEMO_USER.uid).setKpiSnapshot(demoGmail.previousVisitSnapshot());
    return demoGmail;
  });
  const [grantedExtras, setGrantedExtras] = useState([]);

  const connectGmail = useCallback(async ({ extra } = {}) => {
    if (extra) setGrantedExtras((list) => [...new Set([...list, extra])]);
  }, []);
  const dropExtra = useCallback((name) => setGrantedExtras((list) => list.filter((x) => x !== name)), []);
  const noop = useCallback(() => {}, []);
  const getAccessToken = useCallback(() => 'demo', []);
  const logout = useCallback(async () => exitDemo(), []);

  const value = useMemo(
    () => ({
      demo: true,
      gmail,
      user: DEMO_USER,
      hasGmail: true,
      grantedExtras,
      connectGmail,
      dropExtra,
      logout,
      getAccessToken,
      expireToken: noop,
    }),
    [gmail, grantedExtras, connectGmail, dropExtra, logout, getAccessToken, noop],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
