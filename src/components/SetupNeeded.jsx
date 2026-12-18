import Logo from './Logo.jsx';

export default function SetupNeeded() {
  return (
    <div className="center-screen">
      <div className="card setup-card">
        <div className="brand-row">
          <Logo size={36} />
          <h1>Gmail Guardian</h1>
        </div>
        <h2>Firebase isn’t configured yet</h2>
        <p>
          Copy <code>.env.example</code> to <code>.env.local</code>, paste your Firebase web-app
          config values, then restart <code>npm run dev</code>.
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
    </div>
  );
}
