import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId);

export const app = firebaseConfigured ? initializeApp(config) : null;
export const auth = app ? getAuth(app) : null;

// gmail.modify lets the app read headers, move mail to Trash/Spam, change labels
// and send the unsubscribe e-mails some senders require. It cannot permanently
// delete mail, which keeps every action recoverable from Gmail's Trash for 30 days.
export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.modify';

// Extra permissions, requested only when the user first uses the feature:
//  - delete:  permanently delete mail (Empty Trash)
//  - filters: create Gmail filters so future mail is sorted automatically (Organize)
export const EXTRA_SCOPES = {
  delete: 'https://mail.google.com/',
  filters: 'https://www.googleapis.com/auth/gmail.settings.basic',
};

export function makeGoogleProvider({ extras = [] } = {}) {
  const provider = new GoogleAuthProvider();
  provider.addScope(GMAIL_SCOPE);
  extras.forEach((k) => provider.addScope(EXTRA_SCOPES[k]));
  const email = auth?.currentUser?.email;
  provider.setCustomParameters(
    extras.length && email ? { login_hint: email, prompt: 'consent' } : { prompt: 'select_account' },
  );
  return provider;
}
