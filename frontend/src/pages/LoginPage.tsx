import { FormEvent, useEffect, useState } from 'react';
import { fetchDemoAccounts, loginSSO } from '../api/applications';
import { DemoAccount, ROLE_LABELS, UserInfo } from '../types/domain';

const siriusLogo = new URL('../assets/sirius-logo.svg', import.meta.url).href;

export function LoginPage({ onLoggedIn }: { onLoggedIn: (user: UserInfo) => void }) {
  const [login, setLogin] = useState('author1@sirius.ru');
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchDemoAccounts()
      .then(setAccounts)
      .catch(() => setAccounts([]));
  }, []);

  const performLogin = async (targetLogin: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await loginSSO(targetLogin);
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка входа через SSO');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!login.trim()) {
      setError('Введите корпоративный логин @sirius.ru');
      return;
    }
    void performLogin(login);
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-card__brand">
          <img src={siriusLogo} alt="Университет «Сириус»" className="login-card__logo" />
          <div>
            <h1 className="login-card__title">Экспертиза-Сириус</h1>
            <p className="login-card__subtitle">
              Система внутренней экспортной и экспертной оценки материалов к открытому опубликованию
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <label className="field-label" htmlFor="sso-login">
            Корпоративный логин (Yandex SSO Университета «Сириус»)
          </label>
          <div className="login-form__row">
            <input
              id="sso-login"
              type="email"
              className="input"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder="name@sirius.ru"
            />
            <button type="submit" className="btn btn--primary" disabled={loading}>
              {loading ? 'Вход…' : 'Войти через SSO'}
            </button>
          </div>
          {error && <div className="alert alert--error">{error}</div>}
        </form>

        <div className="demo-accounts">
          <h2 className="section-subtitle">Тестовые учетные записи (без хранения паролей)</h2>
          <div className="demo-accounts__grid">
            {accounts.map((acc) => (
              <button
                key={acc.login}
                type="button"
                className="demo-account-btn"
                disabled={loading}
                onClick={() => {
                  setLogin(acc.login);
                  void performLogin(acc.login);
                }}
              >
                <span className="demo-account-btn__role">{ROLE_LABELS[acc.role]}</span>
                <span className="demo-account-btn__name">{acc.full_name}</span>
                <span className="demo-account-btn__login">{acc.login}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
