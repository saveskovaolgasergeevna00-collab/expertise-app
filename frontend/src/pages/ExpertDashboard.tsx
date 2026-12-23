import { useCallback, useEffect, useState } from 'react';
import { fetchApplications } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { StatusBadge } from '../components/StatusBadge';
import { ApplicationSummary, UserInfo } from '../types/domain';

export function ExpertDashboard({ user }: { user: UserInfo }) {
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApplications();
      setApplications(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки назначенных заявок');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="dashboard">
      <section className="panel">
        <div className="panel__head">
          <div>
            <h2 className="panel__title">
              {user.role === 'chair'
                ? 'Заявки на рассмотрение и утверждение (Председатель КВЭК)'
                : 'Назначенные мне материалы на экспертизу'}
            </h2>
            <span className="muted-sm">
              Справочно: поисковая система{' '}
              <a href="https://www.ecguide.ru/" target="_blank" rel="noreferrer">
                ecguide.ru
              </a>{' '}
              (списки контролируемых товаров и технологий ФСТЭК).
            </span>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => void loadData()}>
            Обновить
          </button>
        </div>

        {error && <div className="alert alert--error">{error}</div>}
        {loading ? (
          <div className="app-state">Загрузка назначенных заявок…</div>
        ) : applications.length === 0 ? (
          <div className="app-state">Назначенных заявок пока нет.</div>
        ) : (
          <div className="table-list">
            {applications.map((app) => (
              <div
                key={app.id}
                className="table-row"
                role="button"
                tabIndex={0}
                onClick={() => setSelectedId(app.id)}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedId(app.id)}
              >
                <div className="table-row__main">
                  <div className="table-row__title">{app.title}</div>
                  <div className="muted-sm">
                    {app.reg_number || `ID ${app.id}`} · {app.direction} · Маршрут {app.route} · Срок: {app.review_deadline || 'не задан'}
                  </div>
                </div>
                <StatusBadge
                  status={app.status}
                  isCritical={app.is_deadline_critical}
                  daysLeft={app.working_days_left}
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {selectedId !== null && (
        <ApplicationDetailModal
          applicationId={selectedId}
          user={user}
          onClose={() => setSelectedId(null)}
          onUpdated={() => void loadData()}
        />
      )}
    </div>
  );
}
