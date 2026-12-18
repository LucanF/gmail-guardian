import { useAuth } from './auth.jsx';
import Login from './components/Login.jsx';
import Dashboard from './components/Dashboard.jsx';

export default function App() {
  const { user, hasGmail } = useAuth();

  if (user === undefined) {
    return (
      <div className="center-screen" aria-busy="true">
        <div className="spinner" role="status" aria-label="Loading" />
      </div>
    );
  }
  if (!user) return <Login />;
  if (!hasGmail) return <Login reconnect />;
  return <Dashboard />;
}
