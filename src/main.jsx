import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { AuthProvider } from './auth.jsx';
import { firebaseConfigured } from './firebase.js';
import { DemoAuthProvider, isDemo } from './demo/DemoAuthProvider.jsx';
import SetupNeeded from './components/SetupNeeded.jsx';
import '@fontsource-variable/public-sans/wght.css';
import '@fontsource-variable/source-serif-4/wght.css';
import './styles.css';

function Root() {
  // ?demo runs the app against a made-up mailbox, with no Google sign-in.
  if (isDemo()) {
    return (
      <DemoAuthProvider>
        <App />
      </DemoAuthProvider>
    );
  }
  if (!firebaseConfigured) return <SetupNeeded />;
  return (
    <AuthProvider>
      <App />
    </AuthProvider>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
