import { useEffect, useState } from 'react';
import { fetchCurrentUser, logoutSession } from './api/applications';
import { AdminDashboard } from './pages/AdminDashboard';
import { AuthorDashboard } from './pages/AuthorDashboard';
import { ExpertDashboard } from './pages/ExpertDashboard';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { ProtectedPreviewPage } from './pages/ProtectedPreviewPage';
import { SecretaryDashboard } from './pages/SecretaryDashboard';
import { SiriusLogo } from './components/SiriusLogo';
import { AiRightDrawer } from './components/AiRightDrawer';
import { ROLE_LABELS, UserInfo } from './types/domain';
import './App.css';

function getPreviewParams(): { appId: number; fileId: number } | null {
  const params = new URLSearchParams(window.location.search);
  if (params.get('view') !== 'preview') return null;
  const appId = Number(params.get('appId'));
  const fileId = Number(params.get('fileId'));
  if (!Number.isFinite(appId) || appId <= 0 || !Number.isFinite(fileId) || fileId <= 0) {
    return null;
  }
  return { appId, fileId };
}

export function App() {
  const [user, setUser] = useState<UserInfo | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [section, setSection] = useState<'workspace' | 'my_apps' | 'profile'>('workspace');
  const previewParams = getPreviewParams();

  useEffect(() => {
    fetchCurrentUser()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setCheckingAuth(false));
  }, []);

  const handleLoggedIn = (loggedInUser: UserInfo) => {
    setUser(loggedInUser);
    setSection('workspace');
  };

  const handleLogout = async () => {
    await logoutSession().catch(() => undefined);
    setUser(null);
    setSection('workspace');
  };

  if (checkingAuth) {
    return <div className="app-state">Проверка сессии…</div>;
  }

  if (!user) {
    return <LoginPage onLoggedIn={handleLoggedIn} />;
  }

  if (previewParams) {
    return (
      <ProtectedPreviewPage
        appId={previewParams.appId}
        fileId={previewParams.fileId}
        user={user}
      />
    );
  }

  const canAuthor = user.role !== 'admin';

  const workspaceLabel =
    user.role === 'author'
      ? 'МОИ ЗАЯВКИ'
      : user.role === 'secretary'
        ? 'РЕЕСТР КВЭК'
        : user.role === 'admin'
          ? 'АДМИНИСТРИРОВАНИЕ'
          : 'ЭКСПЕРТИЗА';

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar__inner">
          <div className="app-topbar__left">
            <SiriusLogo className="app-topbar__logo" />
            <nav className="app-topbar__nav" aria-label="Разделы системы">
              <button
                type="button"
                className={`app-topbar__nav-btn${section === 'workspace' ? ' app-topbar__nav-btn--active' : ''}`}
                onClick={() => setSection('workspace')}
              >
                {workspaceLabel}
              </button>
              {canAuthor && user.role !== 'author' && (
                <button
                  type="button"
                  className={`app-topbar__nav-btn${section === 'my_apps' ? ' app-topbar__nav-btn--active' : ''}`}
                  onClick={() => setSection('my_apps')}
                >
                  МОИ СТАТЬИ
                </button>
              )}
              <button
                type="button"
                className={`app-topbar__nav-btn${section === 'profile' ? ' app-topbar__nav-btn--active' : ''}`}
                onClick={() => setSection('profile')}
              >
                ЛИЧНЫЙ КАБИНЕТ
              </button>
            </nav>
          </div>
          <div className="app-topbar__right">
            <div className="user-pill">
              <strong>{user.full_name}</strong>
              <span className="muted-sm">{ROLE_LABELS[user.role]}</span>
            </div>
            <button
              type="button"
              className="btn-link"
              onClick={() => void handleLogout()}
            >
              Выйти
            </button>
          </div>
        </div>
      </header>

      <main className="app-page">
        {section === 'profile' ? (
          <ProfilePage
            user={user}
            onUserUpdated={setUser}
            onOpenApplications={() => setSection('workspace')}
          />
        ) : section === 'my_apps' ? (
          <AuthorDashboard user={user} />
        ) : (
          <>
            {user.role === 'author' && <AuthorDashboard user={user} />}
            {user.role === 'secretary' && <SecretaryDashboard user={user} />}
            {(user.role === 'expert' || user.role === 'chair') && (
              <ExpertDashboard user={user} />
            )}
            {user.role === 'admin' && <AdminDashboard currentUser={user} />}
          </>
        )}
      </main>
      <AiRightDrawer user={user} />
    </div>
  );
}
