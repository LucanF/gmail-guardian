import { useState } from 'react';
import { describeAuthError, useAuth } from '../auth.jsx';
import Logo from './Logo.jsx';
import ThemeSwitch from './ThemeSwitch.jsx';

const FEATURES = [
  ['Find every newsletter', 'Scans your mail headers and ranks senders by how much they send you.'],
  ['Unsubscribe in one click', 'Uses the official unsubscribe channel each sender provides.'],
  ['Bulk clean-up', 'Empty Spam, clear old Promotions and Social mail, archive stale updates.'],
  ['Private by design', 'Runs in your browser. Your email is never stored on a server.'],
];

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export default function Login({ reconnect = false }) {
  const { user, connectGmail, logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function onConnect() {
    setBusy(true);
    setError(null);
    try {
      await connectGmail();
    } catch (e) {
      setError(describeAuthError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <section className="login-hero">
        <div className="brand-row">
          <Logo size={36} />
          <span className="brand-name">Gmail Guardian</span>
        </div>
        <div className="login-copy">
          <h1>Take back your inbox.</h1>
          <p className="lead">
            Unsubscribe from newsletters you never read, sweep out spam and clear years of promotions, in
            minutes rather than weekends.
          </p>
        </div>
        <dl className="feature-list">
          {FEATURES.map(([title, text]) => (
            <div key={title}>
              <dt>{title}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </section>

      <main className="login-panel">
        <ThemeSwitch className="login-theme" />
        <div className="login-card">
          {reconnect ? (
            <>
              <h2>Reconnect Gmail</h2>
              <p className="muted">
                Signed in as <strong>{user?.email}</strong>. For your security Google’s Gmail access
                lasts one hour. Reconnect to keep cleaning.
              </p>
            </>
          ) : (
            <>
              <h2>Sign in</h2>
              <p className="muted">
                Use the Google account whose Gmail you want to clean. Google will ask you to let the app
                manage your email.
              </p>
            </>
          )}

          <button className="btn btn-google" onClick={onConnect} disabled={busy}>
            <GoogleIcon />
            {busy ? 'Waiting for Google…' : reconnect ? 'Reconnect with Google' : 'Continue with Google'}
          </button>

          {error && (
            <p className="error-text" role="alert">
              {error}
            </p>
          )}

          {reconnect && (
            <button className="btn btn-link" onClick={logout}>
              Sign out instead
            </button>
          )}

          {!reconnect && (
            <a className="btn btn-link" href="?demo">
              Or try the demo with a sample mailbox
            </a>
          )}

          <p className="fine-print">
            Cleaned mail goes to Gmail’s Trash, where it stays for 30 days. Nothing is deleted forever
            unless you choose Empty Trash and confirm it. You can revoke access any time at{' '}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">
              myaccount.google.com/permissions
            </a>
            .
          </p>
        </div>
      </main>
    </div>
  );
}
