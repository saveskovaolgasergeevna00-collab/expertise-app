import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchApplications, fetchDirectories } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { ApplicationWizard } from '../components/ApplicationWizard';
import { StatusBadge } from '../components/StatusBadge';
import {
  ApplicationSummary,
  DirectoryItemInfo,
  UserInfo,
} from '../types/domain';

type AuthorFilter = 'all' | 'draft' | 'in_work' | 'returned' | 'done';

const IN_WORK_STATUSES = new Set([
  'pending',
  'accepted',
  'in_review',
  'reviews_collected',
  'extra_review',
  'on_signing',
]);
const DONE_STATUSES = new Set(['approved', 'rejected', 'archived']);

export function AuthorDashboard({
  user,
  initialShowWizard = false,
}: {
  user: UserInfo;
  initialShowWizard?: boolean;
}) {
  const [showWizard, setShowWizard] = useState(initialShowWizard);
  const [filter, setFilter] = useState<AuthorFilter>('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'nearest' | 'farthest' | 'newest'>('nearest');
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [directions, setDirections] = useState<DirectoryItemInfo[]>([]);
  const [materialTypes, setMaterialTypes] = useState<DirectoryItemInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    setShowWizard(initialShowWizard);
  }, [initialShowWizard]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [apps, dirs] = await Promise.all([
        fetchApplications(user.role === 'author' ? undefined : { scope: 'mine' }),
        fetchDirectories(),
      ]);
      setApplications(apps);
      setDirections(dirs.filter((d) => d.category === 'direction' && d.is_active));
      setMaterialTypes(dirs.filter((d) => d.category === 'material_type' && d.is_active));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки заявок');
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
      draft: applications.filter((a) => a.status === 'draft').length,
      in_work: applications.filter((a) => IN_WORK_STATUSES.has(a.status)).length,
      returned: applications.filter((a) => a.status === 'returned').length,
      done: applications.filter((a) => DONE_STATUSES.has(a.status)).length,
    };
  }, [applications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = applications.filter((a) => {
      if (filter === 'draft' && a.status !== 'draft') return false;
      if (filter === 'in_work' && !IN_WORK_STATUSES.has(a.status)) return false;
      if (filter === 'returned' && a.status !== 'returned') return false;
      if (filter === 'done' && !DONE_STATUSES.has(a.status)) return false;
      if (q) {
        const hit =
          a.title.toLowerCase().includes(q) ||
          (a.reg_number && a.reg_number.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'newest') return b.id - a.id;
      const cmp = a.publication_date.localeCompare(b.publication_date);
      return sortBy === 'nearest' ? cmp : -cmp;
    });
  }, [applications, filter, search, sortBy]);

  return (
    <div className="dashboard">
      <div className="workspace-header">
        <div>
          <h1 className="workspace-header__title">Мои заявки на экспертизу</h1>
          <p className="muted-sm" style={{ margin: '0.2rem 0 0' }}>
            Подача материалов, отслеживание статусов, доработка замечаний и скачивание заключений
          </p>
        </div>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => {
            if (showWizard) void loadData();
            setShowWizard(!showWizard);
          }}
        >
          {showWizard ? '← К списку заявок' : '+ Подать заявку'}
        </button>
      </div>

      {showWizard ? (
        <ApplicationWizard
          user={user}
          directions={directions}
          materialTypes={materialTypes}
          onCancel={() => {
            setShowWizard(false);
            void loadData();
          }}
          onCreated={() => {
            setShowWizard(false);
            void loadData();
          }}
        />
      ) : (
        <section className="panel">
          <div className="panel__head">
            <div className="kpi-pills" role="tablist">
              <button
                type="button"
                className={`kpi-pill${filter === 'all' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('all')}
              >
                Все заявки <span className="kpi-pill__count">{counts.all}</span>
              </button>
              <button
                type="button"
                className={`kpi-pill${filter === 'in_work' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('in_work')}
              >
                В работе <span className="kpi-pill__count">{counts.in_work}</span>
              </button>
              <button
                type="button"
                className={`kpi-pill${filter === 'returned' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('returned')}
              >
                На доработке <span className="kpi-pill__count">{counts.returned}</span>
              </button>
              <button
                type="button"
                className={`kpi-pill${filter === 'draft' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('draft')}
              >
                Черновики <span className="kpi-pill__count">{counts.draft}</span>
              </button>
              <button
                type="button"
                className={`kpi-pill${filter === 'done' ? ' kpi-pill--active' : ''}`}
                onClick={() => setFilter('done')}
              >
                Завершенные <span className="kpi-pill__count">{counts.done}</span>
              </button>
            </div>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => void loadData()}>
              Обновить
            </button>
          </div>

          <div className="filters-bar">
            <input
              className="input"
              placeholder="Поиск по названию или номеру заявки…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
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
          </div>

          {error && <div className="alert alert--error">{error}</div>}
          {loading ? (
            <div className="app-state">Загрузка заявок…</div>
          ) : filtered.length === 0 ? (
            <div className="app-state">
              Заявок в выбранной категории нет. Нажмите «+ Подать заявку».
            </div>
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
                      {app.reg_number || `Черновик #${app.id}`} · {app.direction} (Маршрут {app.route}) · Публикация: {app.publication_date} (осталось {app.working_days_left} р.д.)
                    </div>
                    {app.status === 'returned' && app.return_reason && (
                      <div className="field-error" style={{ marginTop: '0.25rem' }}>
                        Замечание секретаря: {app.return_reason}
                        {app.secretary_comment ? ` — ${app.secretary_comment}` : ''}
                      </div>
                    )}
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
      )}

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
