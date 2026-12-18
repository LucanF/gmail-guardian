import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, makeGoogleProvider } from './firebase.js';

// Google access tokens obtained through Firebase last 1 hour and Firebase does not
// refresh them. We keep the token in sessionStorage (cleared when the tab closes)
// and ask the user to reconnect once it expires.
const TOKEN_KEY = 'gg.gmailToken';
const TOKEN_TTL_MS = 55 * 60 * 1000;

function loadToken() {
  try {
    const t = JSON.parse(sessionStorage.getItem(TOKEN_KEY));
    return t && t.expiresAt > Date.now() ? t : null;
  } catch {
    return null;
  }
}

function saveToken(t) {
  try {
    if (t) sessionStorage.setItem(TOKEN_KEY, JSON.stringify(t));
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* storage unavailable */
  }
}

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still loading
  const [token, setTokenState] = useState(loadToken);
  const tokenRef = useRef(token);

  const setToken = useCallback((t) => {
    tokenRef.current = t;
    saveToken(t);
    setTokenState(t);
  }, []);

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setUser(u);
        if (!u) setToken(null);
      }),
    [setToken],
  );

  // Drop the token when it expires so the UI shows the reconnect screen.
  useEffect(() => {
    if (!token) return undefined;
    const id = setTimeout(() => setToken(null), Math.max(0, token.expiresAt - Date.now()));
    return () => clearTimeout(id);
  }, [token, setToken]);

  /** Signs in / reconnects. `extra` adds an extra permission (see EXTRA_SCOPES), keeping ones already granted. */
  const connectGmail = useCallback(async ({ extra } = {}) => {
    const current = tokenRef.current?.uid === auth.currentUser?.uid ? tokenRef.current?.extras || [] : [];
    const extras = extra ? [...new Set([...current, extra])] : [];
    const result = await signInWithPopup(auth, makeGoogleProvider({ extras }));
    const cred = GoogleAuthProvider.credentialFromResult(result);
    if (!cred?.accessToken) {
      throw new Error('Google did not return a Gmail access token. Please try again.');
    }
    setToken({
      value: cred.accessToken,
      uid: result.user.uid,
      expiresAt: Date.now() + TOKEN_TTL_MS,
      extras,
    });
  }, [setToken]);

  const logout = useCallback(async () => {
    setToken(null);
    await signOut(auth);
  }, [setToken]);

  const getAccessToken = useCallback(() => {
    const t = tokenRef.current;
    if (!t || t.expiresAt <= Date.now() || t.uid !== auth.currentUser?.uid) return null;
    return t.value;
  }, []);

  const expireToken = useCallback(() => setToken(null), [setToken]);

  const hasGmail = Boolean(user && token && token.uid === user.uid);
  const grantedExtras = useMemo(() => (hasGmail ? token.extras || [] : []), [hasGmail, token]);
  const dropExtra = useCallback(
    (name) => {
      const t = tokenRef.current;
      if (t) setToken({ ...t, extras: (t.extras || []).filter((x) => x !== name) });
    },
    [setToken],
  );

  const value = useMemo(
    () => ({ user, hasGmail, grantedExtras, connectGmail, dropExtra, logout, getAccessToken, expireToken }),
    [user, hasGmail, grantedExtras, connectGmail, dropExtra, logout, getAccessToken, expireToken],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  return useContext(AuthContext);
}

export function describeAuthError(err) {
  switch (err?.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return null; // user closed the popup, nothing to report
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorised in Firebase. Add it under Authentication → Settings → Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'Google sign-in is not enabled. Turn it on under Authentication → Sign-in method in the Firebase console.';
    default:
      return err?.message || 'Sign-in failed.';
  }
}
