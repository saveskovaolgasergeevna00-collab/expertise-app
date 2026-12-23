import { useCallback, useEffect, useState } from 'react';
import { createApplication, fetchApplications } from './api/applications';
import { ApplicationCard } from './components/ApplicationCard';
import { ApplicationForm } from './components/ApplicationForm';
import { Application, ApplicationCreatePayload } from './types/application';
import './App.css';

export function App() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadApplications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchApplications();
      setApplications(data);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Не удалось загрузить список заявок'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadApplications();
  }, [loadApplications]);

  const handleAddApplication = async (payload: ApplicationCreatePayload) => {
    setError(null);
    try {
      const created = await createApplication(payload);
      setApplications((prev) => [created, ...prev]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Не удалось сохранить заявку'
      );
    }
  };

  return (
    <div className="app-shell">
      <header className="app-topbar">
        <div className="app-topbar__inner">
          <img
            src="https://siriusuniversity.ru/local/templates/main/img/header_logo_new.svg"
            alt="Университет «Сириус»"
            className="app-topbar__logo"
          />
          <span className="app-topbar__service">
            Экспертиза-Сириус · Реестр заявок
          </span>
        </div>
      </header>

      <main className="app-page">
        <ApplicationForm onSubmit={handleAddApplication} />

        {error && (
          <div className="app-state app-state--error" role="alert">
            <span>{error}</span>
            <button
              type="button"
              className="app-retry-btn"
              onClick={() => void loadApplications()}
            >
              Повторить
            </button>
          </div>
        )}

        {isLoading ? (
          <div className="app-state" role="status" aria-live="polite">
            Загрузка заявок…
          </div>
        ) : !error && applications.length === 0 ? (
          <div className="app-state">
            Заявок пока нет. Заполните форму выше, чтобы подать первую заявку.
          </div>
        ) : (
          <section className="app-list" aria-label="Список заявок">
            {applications.map((app) => (
              <ApplicationCard
                key={app.id}
                application={app}
                onSelect={(selected) =>
                  console.log('Выбрана заявка:', selected.id)
                }
              />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}
