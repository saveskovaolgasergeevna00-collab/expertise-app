import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApplications, getRegistryExportUrl } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { StatusBadge } from '../components/StatusBadge';
import {
  APPLICATION_STATUS_LABELS,
  ApplicationSummary,
  UserInfo,
} from '../types/domain';

const ARCHIVE_STATUSES = new Set(['approved', 'rejected', 'archived']);

export function SecretaryDashboard({ user }: { user: UserInfo }) {
  const [tab, setTab] = useState<'active' | 'archive'>('active');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [routeFilter, setRouteFilter] = useState('');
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
      active: allApplications.filter((a) => !ARCHIVE_STATUSES.has(a.status)).length,
      pending: allApplications.filter((a) => a.status === 'pending').length,
      in_review: allApplications.filter((a) => a.status === 'in_review').length,
      critical: reminders.length,
      archive: allApplications.filter((a) => ARCHIVE_STATUSES.has(a.status)).length,
    };
  }, [allApplications, reminders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allApplications.filter((app) => {
      if (tab === 'archive' && !ARCHIVE_STATUSES.has(app.status)) return false;
      if (tab === 'active' && statusFilter && app.status !== statusFilter) return false;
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
  }, [allApplications, tab, statusFilter, routeFilter, criticalOnly, search]);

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
          Экспорт реестра (CSV)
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
              className={`kpi-pill${tab === 'active' && !statusFilter && !criticalOnly ? ' kpi-pill--active' : ''}`}
              onClick={() => {
                setTab('active');
                setStatusFilter('');
                setCriticalOnly(false);
              }}
            >
              Все заявки <span className="kpi-pill__count">{allApplications.length}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${tab === 'active' && statusFilter === 'pending' ? ' kpi-pill--active' : ''}`}
              onClick={() => {
                setTab('active');
                setStatusFilter('pending');
                setCriticalOnly(false);
              }}
            >
              На проверке <span className="kpi-pill__count">{counts.pending}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${tab === 'active' && statusFilter === 'in_review' ? ' kpi-pill--active' : ''}`}
              onClick={() => {
                setTab('active');
                setStatusFilter('in_review');
                setCriticalOnly(false);
              }}
            >
              На экспертизе <span className="kpi-pill__count">{counts.in_review}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${tab === 'active' && criticalOnly ? ' kpi-pill--active' : ''}`}
              onClick={() => {
                setTab('active');
                setStatusFilter('');
                setCriticalOnly(true);
              }}
            >
              Критичный срок <span className="kpi-pill__count">{counts.critical}</span>
            </button>
            <button
              type="button"
              className={`kpi-pill${tab === 'archive' ? ' kpi-pill--active' : ''}`}
              onClick={() => {
                setTab('archive');
                setStatusFilter('');
                setCriticalOnly(false);
              }}
            >
              Утвержденные и архив <span className="kpi-pill__count">{counts.archive}</span>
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
          {tab === 'active' && (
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
          )}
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
