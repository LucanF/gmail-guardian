import Logo from './Logo.jsx';
import ThemeSwitch from './ThemeSwitch.jsx';

export default function SetupNeeded() {
  return (
    <main className="center-screen">
      <div className="panel setup-card">
        <div className="setup-head">
          <div className="brand-row">
            <Logo size={32} />
            <span className="brand-name">Gmail Guardian</span>
          </div>
          <ThemeSwitch />
        </div>
        <h1>Firebase isn’t configured yet</h1>
        <p>
          Copy <code>.env.example</code> to <code>.env.local</code>, paste your Firebase web-app config
          values, then restart <code>npm run dev</code>.
        </p>
        <pre className="code-block">{`VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your-project
VITE_FIREBASE_APP_ID=...`}</pre>
        <p className="muted">
          The full checklist is in README.md. Just looking around?{' '}
          <a href="?demo">Open the demo with a sample mailbox</a>.
        </p>
      </div>
    </main>
  );
}
