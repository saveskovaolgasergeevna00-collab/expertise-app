import { FormEvent, useEffect, useState } from 'react';
import {
  fetchDemoAccounts,
  loginWithPassword,
  registerAuthor,
} from '../api/applications';
import { SiriusLogo } from '../components/SiriusLogo';
import { DemoAccount, ROLE_LABELS, UserInfo } from '../types/domain';

export function LoginPage({ onLoggedIn }: { onLoggedIn: (user: UserInfo) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');

  // Login state
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');

  // Registration state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regDept, setRegDept] = useState('');
  const [regPosition, setRegPosition] = useState('');
  const [regIsStudent, setRegIsStudent] = useState(false);
  const [regSupervisor, setRegSupervisor] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');

  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchDemoAccounts()
      .then(setAccounts)
      .catch(() => setAccounts([]));
  }, []);

  const performLogin = async (targetLogin: string, targetPassword: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await loginWithPassword(targetLogin, targetPassword);
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка авторизации');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!login.trim() || !password) {
      setError('Введите логин и пароль.');
      return;
    }
    void performLogin(login, password);
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const nameParts = regName.trim().split(/\s+/).filter(Boolean);
    const wordRe = /^[A-Za-zА-Яа-яЁё]+(?:-[A-Za-zА-Яа-яЁё]+)*$/;
    if (nameParts.length < 3 || nameParts.some((p) => p.length < 2 || !wordRe.test(p))) {
      setError('Укажите полные Фамилию, Имя и Отчество (три слова полностью, без инициалов).');
      return;
    }
    if (!regEmail.includes('@')) {
      setError('Укажите корректный email.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Пароль должен содержать не менее 8 символов.');
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      setError('Пароли не совпадают.');
      return;
    }

    setLoading(true);
    try {
      const res = await registerAuthor({
        login: regEmail.trim(),
        password: regPassword,
        full_name: regName.trim(),
        department: regDept.trim(),
        position: regPosition.trim(),
        is_student: regIsStudent,
        supervisor_name: regIsStudent ? regSupervisor.trim() || undefined : undefined,
      });
      onLoggedIn(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка регистрации');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-card__brand">
          <SiriusLogo className="login-card__logo" />
          <div>
            <h1 className="login-card__title">Экспертиза-Сириус</h1>
            <p className="login-card__subtitle">
              Система внутреннего экспертного контроля материалов к открытому опубликованию
            </p>
          </div>
        </div>

        <div className="tabs tabs--login">
          <button
            type="button"
            className={`tab${mode === 'login' ? ' tab--active' : ''}`}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Вход в систему
          </button>
          <button
            type="button"
            className={`tab${mode === 'register' ? ' tab--active' : ''}`}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            Регистрация автора
          </button>
        </div>

        {mode === 'login' ? (
          <form onSubmit={handleLoginSubmit} className="login-form">
            <div className="form-grid">
              <div className="field field--full">
                <label className="field-label" htmlFor="auth-login">
                  Корпоративный email / логин
                </label>
                <input
                  id="auth-login"
                  type="email"
                  className="input"
                  value={login}
                  onChange={(e) => setLogin(e.target.value)}
                  placeholder="name@sirius.ru"
                  autoComplete="username"
                />
              </div>
              <div className="field field--full">
                <label className="field-label" htmlFor="auth-password">
                  Пароль
                </label>
                <input
                  id="auth-password"
                  type="password"
                  className="input"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Введите пароль"
                  autoComplete="current-password"
                />
              </div>
            </div>
            {error && <div className="alert alert--error">{error}</div>}
            <div className="panel__actions" style={{ justifyContent: 'flex-start' }}>
              <button type="submit" className="btn btn--primary" disabled={loading}>
                {loading ? 'Вход…' : 'Войти'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleRegisterSubmit} className="login-form">
            <div className="form-grid">
              <div className="field field--full">
                <label className="field-label" htmlFor="reg-name">
                  Полное ФИО (Фамилия Имя Отчество) <span className="required-star">*</span>
                </label>
                <input
                  id="reg-name"
                  className="input"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  placeholder="Иванов Иван Иванович"
                />
              </div>
              <div className="field field--full">
                <label className="field-label" htmlFor="reg-email">
                  Email <span className="required-star">*</span>
                </label>
                <input
                  id="reg-email"
                  type="email"
                  className="input"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder="ivanov@sirius.ru"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="reg-dept">
                  Подразделение / Научный центр
                </label>
                <input
                  id="reg-dept"
                  className="input"
                  value={regDept}
                  onChange={(e) => setRegDept(e.target.value)}
                  placeholder="НЦ ИТ и ИИ"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="reg-pos">
                  Должность / статус
                </label>
                <input
                  id="reg-pos"
                  className="input"
                  value={regPosition}
                  onChange={(e) => setRegPosition(e.target.value)}
                  placeholder="Обучающийся / научный сотрудник"
                />
              </div>
              <div className="field field--full checkbox-row">
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={regIsStudent}
                    onChange={(e) => setRegIsStudent(e.target.checked)}
                  />
                  Являюсь обучающимся (студент / магистрант / аспирант)
                </label>
              </div>
              {regIsStudent && (
                <div className="field field--full">
                  <label className="field-label" htmlFor="reg-sup">
                    ФИО научного руководителя
                  </label>
                  <input
                    id="reg-sup"
                    className="input"
                    value={regSupervisor}
                    onChange={(e) => setRegSupervisor(e.target.value)}
                    placeholder="Петров П.П."
                  />
                </div>
              )}
              <div className="field">
                <label className="field-label" htmlFor="reg-pass">
                  Пароль <span className="required-star">*</span> (минимум 8 символов)
                </label>
                <input
                  id="reg-pass"
                  type="password"
                  className="input"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="reg-pass2">
                  Повторите пароль <span className="required-star">*</span>
                </label>
                <input
                  id="reg-pass2"
                  type="password"
                  className="input"
                  value={regPasswordConfirm}
                  onChange={(e) => setRegPasswordConfirm(e.target.value)}
                  autoComplete="new-password"
                />
              </div>
            </div>
            {error && <div className="alert alert--error">{error}</div>}
            <div className="panel__actions" style={{ justifyContent: 'flex-start' }}>
              <button type="submit" className="btn btn--primary" disabled={loading}>
                {loading ? 'Регистрация…' : 'Зарегистрироваться и войти'}
              </button>
            </div>
          </form>
        )}

        <details className="demo-details">
          <summary className="demo-details__summary">
            Демо-аккаунты для проверки жюри (пароль: <code>Sirius2026!</code>)
          </summary>
          <div className="demo-accounts__grid" style={{ marginTop: '0.75rem' }}>
            {accounts.map((acc) => (
              <button
                key={acc.login}
                type="button"
                className="demo-account-btn"
                disabled={loading}
                onClick={() => {
                  setMode('login');
                  setLogin(acc.login);
                  setPassword('Sirius2026!');
                  void performLogin(acc.login, 'Sirius2026!');
                }}
              >
                <span className="demo-account-btn__role">{ROLE_LABELS[acc.role]}</span>
                <span className="demo-account-btn__name">{acc.full_name}</span>
                <span className="demo-account-btn__login">{acc.login}</span>
              </button>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}
