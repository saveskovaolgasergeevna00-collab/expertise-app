import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApplications, getRegistryExportUrl } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { StatusBadge } from '../components/StatusBadge';
import {
  APPLICATION_STATUS_LABELS,
  ApplicationSummary,
  UserInfo,
} from '../types/domain';

export function SecretaryDashboard({ user }: { user: UserInfo }) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
  const [sortBy, setSortBy] = useState<'nearest' | 'farthest' | 'newest'>('nearest');
  const [criticalOnly, setCriticalOnly] = useState(false);
  const [allApplications, setAllApplications] = useState<ApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApplications();
      setAllApplications(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки реестра');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const reminders = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allApplications.filter((a) => {
      if (a.is_deadline_critical) return true;
      if (a.status === 'in_review' && a.review_deadline) {
        const dl = new Date(a.review_deadline + 'T00:00:00');
        const diffDays = (dl.getTime() - today.getTime()) / (1000 * 60 * 60 * 24);
        return diffDays <= 3;
      }
      return false;
    });
  }, [allApplications]);

  const counts = useMemo(() => {
    return {
      pending: allApplications.filter((a) => a.status === 'pending').length,
      accepted: allApplications.filter((a) => a.status === 'accepted').length,
      reviews_collected: allApplications.filter((a) => a.status === 'reviews_collected').length,
    };
  }, [allApplications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allApplications.filter((app) => {
      if (statusFilter && app.status !== statusFilter) return false;
      if (routeFilter && app.route !== routeFilter) return false;
      if (criticalOnly && !app.is_deadline_critical) return false;
      if (q) {
        const match =
          app.title.toLowerCase().includes(q) ||
          (app.reg_number && app.reg_number.toLowerCase().includes(q)) ||
          (app.author_name && app.author_name.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'newest') return b.id - a.id;
      const cmp = a.publication_date.localeCompare(b.publication_date);
      return sortBy === 'nearest' ? cmp : -cmp;
    });
  }, [allApplications, statusFilter, routeFilter, criticalOnly, search, sortBy]);

  return (
    <div className="dashboard">
      <div className="workspace-header">
        <div>
          <h1 className="workspace-header__title">Реестр заявок и управление КВЭК</h1>
          <p className="muted-sm" style={{ margin: '0.2rem 0 0' }}>
            Проверка комплектности, маршрутизация А/Б, контроль сроков и регистрация заключений
          </p>
        </div>
        <a href={getRegistryExportUrl()} className="btn btn--primary">
          Реестр разрешённых публикаций (CSV)
        </a>
      </div>

      {reminders.length > 0 && (
        <div className="alert alert--warn">
          <strong>Контроль сроков:</strong> {reminders.length} заявок требуют внимания (до публикации менее 15 р.д. или срок экспертизы истекает в ближайшие 3 дня).
        </div>
      )}

      <section className="panel">
        <div className="panel__head">
          <div className="kpi-pills">
            <button
              type="button"
              className={`kpi-pill${statusFilter === 'pending' ? ' kpi-pill--active' : ''}`}
              onClick={() => setStatusFilter((prev) => (prev === 'pending' ? '' : 'pending'))}
            >
              На проверке <span className="kpi-pill__count">{counts.pending}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${statusFilter === 'accepted' ? ' kpi-pill--active' : ''}`}
              onClick={() => setStatusFilter((prev) => (prev === 'accepted' ? '' : 'accepted'))}
            >
              Принята <span className="kpi-pill__count">{counts.accepted}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${statusFilter === 'reviews_collected' ? ' kpi-pill--active' : ''}`}
              onClick={() =>
                setStatusFilter((prev) => (prev === 'reviews_collected' ? '' : 'reviews_collected'))
              }
            >
              Заключения собраны <span className="kpi-pill__count">{counts.reviews_collected}</span>
            </button>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => void loadData()}>
            Обновить
          </button>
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
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Все статусы</option>
            {Object.entries(APPLICATION_STATUS_LABELS)
              .filter(([k]) => k !== 'draft')
              .map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
          </select>
          <select
            className="input"
            value={routeFilter}
            onChange={(e) => setRouteFilter(e.target.value)}
          >
            <option value="">Все маршруты</option>
            <option value="A">Маршрут А (Робототехника)</option>
            <option value="B">Маршрут Б (Остальные)</option>
          </select>
          <select
            className="input"
            aria-label="Сортировка"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'nearest' | 'farthest' | 'newest')}
          >
            <option value="nearest">Ближайший срок публикации</option>
            <option value="farthest">Поздний срок публикации</option>
            <option value="newest">Сначала новые заявки</option>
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
        ) : filtered.length === 0 ? (
          <div className="app-state">Заявки по заданным фильтрам не найдены.</div>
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
                    {app.reg_number || `ID ${app.id}`} · Автор: {app.author_name || app.author_id} · {app.direction} (Маршрут {app.route}) · Публикация: {app.publication_date}
                    {app.review_deadline ? ` · Срок экспертизы: ${app.review_deadline}` : ''}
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
