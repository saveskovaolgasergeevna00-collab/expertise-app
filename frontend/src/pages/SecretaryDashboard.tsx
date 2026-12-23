import { useCallback, useEffect, useState } from 'react';
import { fetchApplications, getRegistryExportUrl } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { StatusBadge } from '../components/StatusBadge';
import { ApplicationSummary, UserInfo } from '../types/domain';

export function SecretaryDashboard({ user }: { user: UserInfo }) {
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApplications({
        search: search || undefined,
        route: routeFilter || undefined,
        critical_only: criticalOnly,
        archived_only: tab === 'archive',
      });
      setApplications(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки реестра');
    } finally {
      setLoading(false);
    }
  }, [search, routeFilter, criticalOnly, tab]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  return (
    <div className="dashboard">
      <section className="panel">
        <div className="panel__head">
          <div className="tabs">
            <button
              type="button"
              className={`tab${tab === 'active' ? ' tab--active' : ''}`}
              onClick={() => setTab('active')}
            >
              Реестр заявок
            </button>
            <button
              type="button"
              className={`tab${tab === 'archive' ? ' tab--active' : ''}`}
              onClick={() => setTab('archive')}
            >
              Утвержденные и архив
            </button>
          </div>
          <a href={getRegistryExportUrl()} className="btn btn--secondary btn--sm">
            Экспорт реестра (CSV)
          </a>
        </div>

        <div className="filters-bar">
          <input
            className="input"
            placeholder="Поиск по названию, номеру, автору…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            className="input"
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
          >
            <option value="">Все маршруты</option>
            <option value="A">Маршрут А (Робототехника)</option>
            <option value="B">Маршрут Б (Остальные)</option>
          </select>
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={criticalOnly}
              onChange={(e) => setCriticalOnly(e.target.checked)}
            />
            Критичный срок (&lt;15 р.д.)
          </label>
        </div>

        {error && <div className="alert alert--error">{error}</div>}
        {loading ? (
          <div className="app-state">Загрузка реестра…</div>
        ) : applications.length === 0 ? (
          <div className="app-state">Заявки по заданным фильтрам не найдены.</div>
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
                    {app.reg_number || `ID ${app.id}`} · Автор: {app.author_name || app.author_id} · Маршрут {app.route} · Публикация: {app.publication_date}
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
