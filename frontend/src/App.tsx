import { useEffect, useState } from 'react';
import { fetchCurrentUser, logoutSSO } from './api/applications';
import { AdminDashboard } from './pages/AdminDashboard';
import { AuthorDashboard } from './pages/AuthorDashboard';
import { ExpertDashboard } from './pages/ExpertDashboard';
import { LoginPage } from './pages/LoginPage';
import { SecretaryDashboard } from './pages/SecretaryDashboard';
import { ROLE_LABELS, UserInfo } from './types/domain';
import './App.css';

const siriusLogo = new URL('./assets/sirius-logo.svg', import.meta.url).href;

export function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    fetchCurrentUser()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLogout = async () => {
    await logoutSSO().catch(() => undefined);
    setUser(null);
  };

  if (checkingAuth) {
    return <div className="app-state">Проверка корпоративной сессии…</div>;
  }

  if (!user) {
    return <LoginPage onLoggedIn={setUser} />;
  }

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar__inner">
          <div className="app-topbar__left">
            <img src={siriusLogo} alt="Университет «Сириус»" className="app-topbar__logo" />
            <span className="app-topbar__service">Экспертиза-Сириус</span>
          </div>
          <div className="app-topbar__right">
            <div className="user-pill">
              <strong>{user.full_name}</strong>
              <span className="badge badge--accepted">{ROLE_LABELS[user.role]}</span>
            </div>
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => void handleLogout()}
            >
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="app-page">
        {user.role === 'author' && <AuthorDashboard user={user} />}
        {user.role === 'secretary' && <SecretaryDashboard user={user} />}
        {(user.role === 'expert' || user.role === 'chair') && (
          <ExpertDashboard user={user} />
        )}
        {user.role === 'admin' && <AdminDashboard />}
      </main>
    </div>
  );
}
