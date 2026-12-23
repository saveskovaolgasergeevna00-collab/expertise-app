import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  createAdminUser,
  createDirectoryEntry,
  fetchAdminUsers,
  fetchAuditLog,
  fetchDirectories,
  fetchExperts,
  getAuditExportUrl,
  toggleDirectoryEntry,
  updateAdminUser,
  updateExpertStatus,
} from '../api/applications';
import {
  AuditLogEntry,
  DirectoryItemInfo,
  EXPERT_STATUS_LABELS,
  ExpertRegistryItem,
  ROLE_LABELS,
  UserInfo,
  UserRole,
} from '../types/domain';

export function AdminDashboard() {
  const [tab, setTab] = useState<'users' | 'experts' | 'directories' | 'audit'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [experts, setExperts] = useState<ExpertRegistryItem[]>([]);
  const [directories, setDirectories] = useState<DirectoryItemInfo[]>([]);
  const [auditItems, setAuditItems] = useState<AuditLogEntry[]>([]);
  const [chainValid, setChainValid] = useState(true);
  const [auditRoleFilter, setAuditRoleFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [newLogin, setNewLogin] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('author');
  const [newDept, setNewDept] = useState('');

  const [dirCat, setDirCat] = useState('direction');
  const [dirCode, setDirCode] = useState('');
  const [dirName, setDirName] = useState('');

  const loadTab = useCallback(async () => {
    setError(null);
    try {
      if (tab === 'users') {
        setUsers(await fetchAdminUsers());
      } else if (tab === 'experts') {
        setExperts(await fetchExperts());
      } else if (tab === 'directories') {
        setDirectories(await fetchDirectories());
      } else {
        const res = await fetchAuditLog({ role: auditRoleFilter || undefined });
        setAuditItems(res.items);
        setChainValid(res.chain_valid);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки раздела');
    }
  }, [tab, auditRoleFilter]);

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createAdminUser({
        login: newLogin,
        full_name: newFullName,
        role: newRole,
        position: '',
        department: newDept,
      });
      setNewLogin('');
      setNewFullName('');
      setNewDept('');
      void loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания пользователя');
    }
  };

  const handleCreateDir = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await createDirectoryEntry({ category: dirCat, code: dirCode, name: dirName });
      setDirCode('');
      setDirName('');
      void loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка добавления записи');
    }
  };

  return (
    <div className="dashboard">
      <div className="alert alert--ok">
        Администратор управляет пользователями, ролями, реестром экспертов, справочниками и журналом аудита. Доступ к текстам материалов ограничен по ТЗ п. 2.5.
      </div>

      <section className="panel">
        <div className="panel__head">
          <div className="tabs">
            <button type="button" className={`tab${tab === 'users' ? ' tab--active' : ''}`} onClick={() => setTab('users')}>
              Пользователи и роли
            </button>
            <button type="button" className={`tab${tab === 'experts' ? ' tab--active' : ''}`} onClick={() => setTab('experts')}>
              Реестр экспертов
            </button>
            <button type="button" className={`tab${tab === 'directories' ? ' tab--active' : ''}`} onClick={() => setTab('directories')}>
              Справочники
            </button>
            <button type="button" className={`tab${tab === 'audit' ? ' tab--active' : ''}`} onClick={() => setTab('audit')}>
              Журнал аудита
            </button>
          </div>
        </div>

        {error && <div className="alert alert--error">{error}</div>}

        {tab === 'users' && (
          <div>
            <form onSubmit={handleCreateUser} className="filters-bar">
              <input className="input" placeholder="Логин @sirius.ru" value={newLogin} onChange={(e) => setNewLogin(e.target.value)} />
              <input className="input" placeholder="ФИО" value={newFullName} onChange={(e) => setNewFullName(e.target.value)} />
              <select className="input" value={newRole} onChange={(e) => setNewRole(e.target.value as UserRole)}>
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <input className="input" placeholder="Подразделение" value={newDept} onChange={(e) => setNewDept(e.target.value)} />
              <button type="submit" className="btn btn--primary btn--sm">Добавить</button>
            </form>

            <div className="table-list">
              {users.map((u) => (
                <div key={u.id} className="table-row">
                  <div className="table-row__main">
                    <div className="table-row__title">{u.full_name}</div>
                    <div className="muted-sm">{u.login} · {u.department || '—'}</div>
                  </div>
                  <div className="file-list__actions">
                    <select
                      className="input input--sm"
                      value={u.role}
                      onChange={(e) =>
                        void updateAdminUser(u.id, { role: e.target.value }).then(() => loadTab())
                      }
                    >
                      {Object.entries(ROLE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() =>
                        void updateAdminUser(u.id, { is_active: !u.is_active }).then(() => loadTab())
                      }
                    >
                      {u.is_active ? 'Заблокировать' : 'Разблокировать'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'experts' && (
          <div className="table-list">
            {experts.map((exp) => (
              <div key={exp.user_id} className="table-row">
                <div className="table-row__main">
                  <div className="table-row__title">
                    {exp.full_name} {exp.is_chair ? '(Председатель КВЭК)' : ''}
                  </div>
                  <div className="muted-sm">
                    Маршруты: {exp.routes} · Нагрузка: {exp.active_load} заявок · Замещающий: {exp.deputy_name || '—'}
                  </div>
                </div>
                <select
                  className="input input--sm"
                  value={exp.status}
                  onChange={(e) =>
                    void updateExpertStatus(exp.user_id, e.target.value, exp.deputy_user_id).then(() => loadTab())
                  }
                >
                  {Object.entries(EXPERT_STATUS_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}

        {tab === 'directories' && (
          <div>
            <form onSubmit={handleCreateDir} className="filters-bar">
              <select className="input" value={dirCat} onChange={(e) => setDirCat(e.target.value)}>
                <option value="direction">Направление</option>
                <option value="material_type">Вид материала</option>
                <option value="return_reason">Причина возврата</option>
              </select>
              <input className="input" placeholder="Код" value={dirCode} onChange={(e) => setDirCode(e.target.value)} />
              <input className="input" placeholder="Название" value={dirName} onChange={(e) => setDirName(e.target.value)} />
              <button type="submit" className="btn btn--primary btn--sm">Добавить</button>
            </form>

            <div className="table-list">
              {directories.map((d) => (
                <div key={d.id} className="table-row">
                  <div className="table-row__main">
                    <div className="table-row__title">{d.name}</div>
                    <div className="muted-sm">{d.category} · {d.code}</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() =>
                      void toggleDirectoryEntry(d.id, !d.is_active).then(() => loadTab())
                    }
                  >
                    {d.is_active ? 'Активен' : 'Отключен'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div>
            <div className="filters-bar">
              <select
                className="input"
                value={auditRoleFilter}
                onChange={(e) => setAuditRoleFilter(e.target.value)}
              >
                <option value="">Все роли</option>
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <span className="muted-sm">
                Целостность хеш-цепочки: {chainValid ? 'Подтверждена (SHA-256)' : 'Нарушена!'}
              </span>
              <a href={getAuditExportUrl()} className="btn btn--secondary btn--sm">
                Экспорт журнала (CSV)
              </a>
            </div>

            <div className="table-list">
              {auditItems.map((item) => (
                <div key={item.id} className="table-row">
                  <div className="table-row__main">
                    <div className="table-row__title">
                      {item.action} · {item.entity_type} {item.entity_id ? `#${item.entity_id}` : ''}
                    </div>
                    <div className="muted-sm">
                      {new Date(item.timestamp).toLocaleString('ru-RU')} · {item.user_login} ({item.user_role}) · Хеш: {item.entry_hash}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
