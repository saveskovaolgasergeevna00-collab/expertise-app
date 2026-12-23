import { useCallback, useEffect, useState } from 'react';
import { fetchApplications, fetchDirectories } from '../api/applications';
import { ApplicationDetailModal } from '../components/ApplicationDetailModal';
import { ApplicationWizard } from '../components/ApplicationWizard';
import { StatusBadge } from '../components/StatusBadge';
import { ApplicationSummary, DirectoryItemInfo, UserInfo } from '../types/domain';

export function AuthorDashboard({ user }: { user: UserInfo }) {
  const [applications, setApplications] = useState<ApplicationSummary[]>([]);
  const [directions, setDirections] = useState<DirectoryItemInfo[]>([]);
  const [materialTypes, setMaterialTypes] = useState<DirectoryItemInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [apps, dirs] = await Promise.all([
        fetchApplications(),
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

  return (
    <div className="dashboard">
      <ApplicationWizard
        user={user}
        directions={directions}
        materialTypes={materialTypes}
        onCreated={() => void loadData()}
      />

      <section className="panel">
        <div className="panel__head">
          <h2 className="panel__title">Мои заявки</h2>
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => void loadData()}>
            Обновить
          </button>
        </div>

        {error && <div className="alert alert--error">{error}</div>}
        {loading ? (
          <div className="app-state">Загрузка заявок…</div>
        ) : applications.length === 0 ? (
          <div className="app-state">У вас пока нет поданных заявок.</div>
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
                    {app.reg_number || `Черновик #${app.id}`} · {app.direction} (Маршрут {app.route}) · Публикация: {app.publication_date}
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
