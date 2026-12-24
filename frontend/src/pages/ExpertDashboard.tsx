import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApplications } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { StatusBadge } from '../components/StatusBadge';
import { ApplicationSummary, UserInfo } from '../types/domain';

type ExpertFilter = 'all' | 'review' | 'signing' | 'done';

export function ExpertDashboard({ user }: { user: UserInfo }) {
  const [filter, setFilter] = useState<ExpertFilter>('all');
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

  const counts = useMemo(() => {
    return {
      all: applications.length,
      review: applications.filter((a) => ['in_review', 'extra_review', 'reviews_collected'].includes(a.status)).length,
      signing: applications.filter((a) => a.status === 'on_signing').length,
      done: applications.filter((a) => ['approved', 'rejected', 'archived'].includes(a.status)).length,
    };
  }, [applications]);

  const filtered = useMemo(() => {
    if (filter === 'all') return applications;
    if (filter === 'review') return applications.filter((a) => ['in_review', 'extra_review', 'reviews_collected'].includes(a.status));
    if (filter === 'signing') return applications.filter((a) => a.status === 'on_signing');
    return applications.filter((a) => ['approved', 'rejected', 'archived'].includes(a.status));
  }, [applications, filter]);

  return (
    <div className="dashboard">
      <div className="workspace-header">
        <div>
          <h1 className="workspace-header__title">
            {user.role === 'chair'
              ? 'Экспертиза и утверждение заключений (Председатель КВЭК)'
              : 'Назначенные мне материалы на экспертизу'}
          </h1>
          <p className="muted-sm" style={{ margin: '0.2rem 0 0' }}>
            Проверка материалов по чек-боксам А–Ж ·{' '}
            <a href="https://www.ecguide.ru/" target="_blank" rel="noreferrer">
              Поисковая система ФСТЭК (ecguide.ru) ↗
            </a>{' '}
            ·{' '}
            <a href="https://fstec.ru/" target="_blank" rel="noreferrer">
              Списки контролируемых товаров ↗
            </a>
          </p>
        </div>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => void loadData()}>
          Обновить
        </button>
      </div>

      <section className="panel">
        <div className="panel__head">
          <div className="kpi-pills">
            <button
              type="button"
              className={`kpi-pill${filter === 'all' ? ' kpi-pill--active' : ''}`}
              onClick={() => setFilter('all')}
            >
              Все назначенные <span className="kpi-pill__count">{counts.all}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${filter === 'review' ? ' kpi-pill--active' : ''}`}
              onClick={() => setFilter('review')}
            >
              Ожидают оценки <span className="kpi-pill__count">{counts.review}</span>
            </button>
            {user.role === 'chair' && (
              <button
                type="button"
                className={`kpi-pill${filter === 'signing' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('signing')}
              >
                На утверждении <span className="kpi-pill__count">{counts.signing}</span>
              </button>
            )}
            <button
              type="button"
              className={`kpi-pill${filter === 'done' ? ' kpi-pill--active' : ''}`}
              onClick={() => setFilter('done')}
            >
              Завершенные <span className="kpi-pill__count">{counts.done}</span>
            </button>
          </div>
        </div>

        {error && <div className="alert alert--error">{error}</div>}
        {loading ? (
          <div className="app-state">Загрузка назначенных заявок…</div>
        ) : filtered.length === 0 ? (
          <div className="app-state">Заявок в выбранной категории нет.</div>
        ) : (
          <div className="table-list">
            {filtered.map((app) => (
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
