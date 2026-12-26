import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  createAdminUser,
  createDirectoryEntry,
  deleteAdminApplication,
  deleteAdminUser,
  fetchAdminApplications,
  fetchAdminUsers,
  fetchAuditLog,
  fetchDirectories,
  fetchExperts,
  getAuditExportUrl,
  toggleDirectoryEntry,
  updateAdminUser,
  updateExpertProfile,
} from '../api/applications';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';
import {
  APPLICATION_STATUS_LABELS,
  AdminApplicationItem,
  AuditLogEntry,
  DirectoryItemInfo,
  EXPERT_STATUS_LABELS,
  ExpertRegistryItem,
  ROLE_LABELS,
  UserInfo,
  UserRole,
} from '../types/domain';

const DIR_CATEGORY_LABELS: Record<string, string> = {
  direction: 'Направление',
  material_type: 'Вид материала',
  return_reason: 'Причина возврата',
  checkbox_formula: 'Формулировки А–Ж',
  commission_config: 'Состав комиссии',
  doc_template: 'Шаблон документа',
};

export function AdminDashboard({ currentUser }: { currentUser: UserInfo }) {
  const [tab, setTab] = useState<'users' | 'experts' | 'applications' | 'directories' | 'audit'>('users');
  const [users, setUsers] = useState<UserInfo[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [experts, setExperts] = useState<ExpertRegistryItem[]>([]);
  const [savingExpert, setSavingExpert] = useState(false);
  const [adminApps, setAdminApps] = useState<AdminApplicationItem[]>([]);
  const [appSearch, setAppSearch] = useState('');
  const [appStatusFilter, setAppStatusFilter] = useState('');
  const [directories, setDirectories] = useState<DirectoryItemInfo[]>([]);
  const [auditItems, setAuditItems] = useState<AuditLogEntry[]>([]);
  const [chainValid, setChainValid] = useState(true);
  const [auditRoleFilter, setAuditRoleFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditUserFilter, setAuditUserFilter] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [newLogin, setNewLogin] = useState('');
  const [newPassword, setNewPassword] = useState('');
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
        setUsers(await fetchAdminUsers(userSearch || undefined, roleFilter || undefined));
      } else if (tab === 'experts') {
        setExperts(await fetchExperts());
      } else if (tab === 'applications') {
        setAdminApps(
          await fetchAdminApplications({
            search: appSearch || undefined,
            status: appStatusFilter || undefined,
          })
        );
      } else if (tab === 'directories') {
        setDirectories(await fetchDirectories());
      } else {
        const [res, registry] = await Promise.all([
          fetchAuditLog({
            role: auditRoleFilter || undefined,
            action: auditActionFilter || undefined,
            user_login: auditUserFilter || undefined,
          }),
          fetchExperts(),
        ]);
        setExperts(registry);
        setAuditItems(res.items);
        setChainValid(res.chain_valid);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки раздела');
    }
  }, [tab, userSearch, roleFilter, appSearch, appStatusFilter, auditRoleFilter, auditActionFilter, auditUserFilter]);

  const saveExpert = async (userId: number, changes: Parameters<typeof updateExpertProfile>[1]) => {
    setSavingExpert(true);
    setError(null);
    try {
      await updateExpertProfile(userId, changes);
      await loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка обновления профиля эксперта');
    } finally {
      setSavingExpert(false);
    }
  };

  const expertName = (id: number) => {
    if (!id) return 'Без замещающего';
    return experts.find((exp) => exp.user_id === id)?.full_name || 'Эксперт №' + id;
  };

  const expertAuditDetails = (item: AuditLogEntry) => {
    const { status, previous_status, deputy_user_id, previous_deputy_user_id } = item.details;
    if (item.action !== 'ADMIN_UPDATE_EXPERT' && item.action !== 'UPDATE_PROFILE') return null;
    if (typeof status !== 'string') return null;
    const changes = [expertName(Number(item.entity_id))];
    if (typeof previous_status === 'string' && previous_status !== status) {
      changes.push((EXPERT_STATUS_LABELS[previous_status] || previous_status) + ' → ' + (EXPERT_STATUS_LABELS[status] || status));
    } else {
      changes.push(EXPERT_STATUS_LABELS[status] || status);
    }
    if (typeof deputy_user_id === 'number') {
      const current = expertName(deputy_user_id);
      const previous = expertName(Number(previous_deputy_user_id));
      changes.push('Замещающий: ' + (previous === current ? current : previous + ' → ' + current));
    }
    return <div className="muted-sm">{changes.join(' · ')}</div>;
  };

  useEffect(() => {
    void loadTab();
  }, [loadTab]);

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    try {
      await createAdminUser({
        login: newLogin,
        password: newPassword,
        full_name: newFullName,
        role: newRole,
        position: '',
        department: newDept,
      });
      setNewLogin('');
      setNewFullName('');
      setNewDept('');
      setInfoMsg('Пользователь создан.');
      void loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка создания пользователя');
    }
  };

  const handleCreateDir = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMsg(null);
    try {
      await createDirectoryEntry({ category: dirCat, code: dirCode, name: dirName });
      setDirCode('');
      setDirName('');
      setInfoMsg('Запись добавлена в справочник.');
      void loadTab();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка добавления записи');
    }
  };

  return (
    <div className="dashboard">
      <div className="workspace-header">
        <div>
          <h1 className="workspace-header__title">Панель администратора</h1>
          <p className="muted-sm" style={{ margin: '0.2rem 0 0' }}>
            Управление пользователями, реестром экспертов, справочниками и журналом аудита (доступ к текстам материалов ограничен по ТЗ п. 2.5)
          </p>
        </div>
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
            <button type="button" className={`tab${tab === 'applications' ? ' tab--active' : ''}`} onClick={() => setTab('applications')}>
              Заявки
            </button>
            <button type="button" className={`tab${tab === 'directories' ? ' tab--active' : ''}`} onClick={() => setTab('directories')}>
              Справочники и шаблоны
            </button>
            <button type="button" className={`tab${tab === 'audit' ? ' tab--active' : ''}`} onClick={() => setTab('audit')}>
              Журнал аудита
            </button>
          </div>
        </div>

        {error && <div className="alert alert--error">{error}</div>}
        {infoMsg && <div className="alert alert--ok">{infoMsg}</div>}

        {tab === 'users' && (
          <div>
            <div className="filters-bar">
              <input
                className="input"
                placeholder="Поиск пользователей по ФИО или логину…"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
              <select
                className="input"
                aria-label="Фильтр по роли"
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value)}
              >
                <option value="">Все роли</option>
                {Object.entries(ROLE_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            <form onSubmit={handleCreateUser} className="filters-bar">
              <input className="input" placeholder="Email / логин" value={newLogin} onChange={(e) => setNewLogin(e.target.value)} />
              <input className="input" type="password" placeholder="Пароль (мин. 8 симв.)" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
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
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <div key={u.id} className="table-row">
                    <div className="table-row__main">
                      <div className="table-row__title">
                        {u.full_name} {isSelf && <span className="muted-sm">(вы)</span>}
                      </div>
                      <div className="muted-sm">
                        {u.login} · {ROLE_LABELS[u.role]} · {u.department || '—'}
                        {!u.is_active ? ' · Заблокирован' : ''}
                      </div>
                    </div>
                    <div className="file-list__actions">
                      <select
                        className="input input--sm"
                        value={u.role}
                        disabled={isSelf}
                        onChange={(e) => {
                          const nextRole = e.target.value as UserRole;
                          setConfirmState({
                            title: 'Изменить роль пользователя?',
                            message: `Назначить пользователю ${u.full_name} роль «${ROLE_LABELS[nextRole]}»? Активные сессии пользователя будут завершены.`,
                            confirmLabel: 'Сменить роль',
                            onConfirm: async () => {
                              await updateAdminUser(u.id, { role: nextRole });
                              setInfoMsg(`Роль пользователя ${u.full_name} изменена.`);
                              await loadTab();
                            },
                          });
                        }}
                      >
                        {Object.entries(ROLE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>{v}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={isSelf}
                        onClick={() =>
                          setConfirmState({
                            title: u.is_active ? 'Заблокировать учетную запись?' : 'Разблокировать учетную запись?',
                            message: u.is_active
                              ? `Пользователь ${u.full_name} (${u.login}) потеряет доступ к системе, а его активные сессии будут завершены.`
                              : `Восстановить доступ пользователя ${u.full_name} (${u.login}) к системе?`,
                            confirmLabel: u.is_active ? 'Заблокировать' : 'Разблокировать',
                            danger: u.is_active,
                            onConfirm: async () => {
                              await updateAdminUser(u.id, { is_active: !u.is_active });
                              setInfoMsg(
                                u.is_active
                                  ? `Пользователь ${u.full_name} заблокирован.`
                                  : `Пользователь ${u.full_name} разблокирован.`
                              );
                              await loadTab();
                            },
                          })
                        }
                      >
                        {u.is_active ? 'Заблокировать' : 'Разблокировать'}
                      </button>
                      <button
                        type="button"
                        className="btn btn--danger btn--sm"
                        disabled={isSelf}
                        onClick={() =>
                          setConfirmState({
                            title: 'Удалить учетную запись?',
                            message: `Учетная запись ${u.full_name} (${u.login}) будет удалена безвозвратно. Для пользователей с заявками, файлами или подписанными заключениями используйте блокировку.`,
                            confirmLabel: 'Удалить',
                            danger: true,
                            onConfirm: async () => {
                              await deleteAdminUser(u.id);
                              setInfoMsg(`Учетная запись ${u.full_name} удалена.`);
                              await loadTab();
                            },
                          })
                        }
                      >
                        Удалить
                      </button>
                    </div>
                  </div>
                );
              })}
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
                    {exp.position || 'Эксперт'} · {exp.department || '—'}
                  </div>
                  <div className="muted-sm">
                    Маршруты: {exp.routes} · Нагрузка: {exp.active_load} заявок · Замещающий: {exp.deputy_name || '—'}
                  </div>
                </div>
                <div className="file-list__actions">
                  <select
                    className="input input--sm"
                    value={exp.routes}
                    title="Маршруты"
                    disabled={savingExpert}
                    onChange={(e) => void saveExpert(exp.user_id, { routes: e.target.value })}
                  >
                    <option value="A">Маршрут А</option>
                    <option value="B">Маршрут Б</option>
                    <option value="A,B">А и Б</option>
                  </select>
                  <select
                    className="input input--sm"
                    value={exp.deputy_user_id ?? ''}
                    title="Замещающий эксперт"
                    disabled={savingExpert}
                    onChange={(e) => void saveExpert(exp.user_id, {
                      deputy_user_id: e.target.value ? Number(e.target.value) : null,
                    })}
                  >
                    <option value="">Без замещающего</option>
                    {experts
                      .filter((other) => other.user_id !== exp.user_id && (
                        other.user_id === exp.deputy_user_id ||
                        (other.is_active && other.status === 'available' && other.is_chair === exp.is_chair &&
                          other.routes.split(',').some((route) => exp.routes.split(',').includes(route)))
                      ))
                      .map((other) => (
                        <option key={other.user_id} value={other.user_id}>
                          Зам: {other.full_name}
                        </option>
                      ))}
                  </select>
                  <select
                    className="input input--sm"
                    value={exp.status}
                    title="Статус доступности"
                    disabled={savingExpert}
                    onChange={(e) => void saveExpert(exp.user_id, { status: e.target.value })}
                  >
                    {Object.entries(EXPERT_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'applications' && (
          <div>
            <p className="muted-sm" style={{ marginTop: 0 }}>
              Доступны только сведения о заявках. При переносе в архив файлы, назначения и заключения сохраняются.
            </p>
            <div className="filters-bar">
              <input
                className="input"
                placeholder="Поиск по названию, номеру или автору…"
                value={appSearch}
                onChange={(e) => setAppSearch(e.target.value)}
              />
              <select
                className="input"
                aria-label="Фильтр по статусу заявки"
                value={appStatusFilter}
                onChange={(e) => setAppStatusFilter(e.target.value)}
              >
                <option value="">Все статусы</option>
                {Object.entries(APPLICATION_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </div>

            {adminApps.length === 0 ? (
              <div className="app-state">Заявки не найдены.</div>
            ) : (
              <div className="table-list">
                {adminApps.map((app) => (
                  <div key={app.id} className="table-row">
                    <div className="table-row__main">
                      <div className="table-row__title">{app.title}</div>
                      <div className="muted-sm">
                        {app.reg_number || `ID ${app.id}`} · Автор: {app.author_name || '—'} · {app.direction} (Маршрут {app.route}) · Публикация: {app.publication_date}
                      </div>
                    </div>
                    <div className="file-list__actions">
                      <StatusBadge status={app.status} />
                      {app.status !== 'archived' && (
                        <button
                          type="button"
                          className="btn btn--danger btn--sm"
                          onClick={() =>
                            setConfirmState({
                              title: 'Перенести заявку в архив?',
                              message: `Заявка «${app.title}» (${app.reg_number || `#${app.id}`}) перейдёт в архив вместе с файлами, назначениями и заключениями.`,
                              confirmLabel: 'Перенести в архив',
                              danger: true,
                              onConfirm: async () => {
                                await deleteAdminApplication(app.id);
                                setInfoMsg(`Заявка ${app.reg_number || `#${app.id}`} перенесена в архив.`);
                                await loadTab();
                              },
                            })
                          }
                        >
                          Перенести в архив
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'directories' && (
          <div>
            <form onSubmit={handleCreateDir} className="filters-bar">
              <select className="input" value={dirCat} onChange={(e) => setDirCat(e.target.value)}>
                {Object.entries(DIR_CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
              <input className="input" placeholder="Код" value={dirCode} onChange={(e) => setDirCode(e.target.value)} />
              <input className="input" placeholder="Название / формулировка" value={dirName} onChange={(e) => setDirName(e.target.value)} />
              <button type="submit" className="btn btn--primary btn--sm">Добавить</button>
            </form>

            <div className="table-list">
              {directories.map((d) => (
                <div key={d.id} className="table-row">
                  <div className="table-row__main">
                    <div className="table-row__title">{d.name}</div>
                    <div className="muted-sm">{DIR_CATEGORY_LABELS[d.category] || d.category} · {d.code}</div>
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
              <input
                className="input"
                placeholder="Фильтр по действию (action)…"
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
              />
              <input
                className="input"
                placeholder="Фильтр по логину…"
                value={auditUserFilter}
                onChange={(e) => setAuditUserFilter(e.target.value)}
              />
              <a href={getAuditExportUrl()} className="btn btn--secondary btn--sm">
                Экспорт (CSV)
              </a>
            </div>
            <div className="muted-sm" style={{ marginBottom: '0.65rem' }}>
              Целостность хеш-цепочки: {chainValid ? 'Подтверждена (SHA-256)' : 'Нарушена!'}
            </div>

            <div className="table-list">
              {auditItems.map((item) => (
                <div key={item.id} className="table-row">
                  <div className="table-row__main">
                    <div className="table-row__title">
                      {item.action} · {item.entity_type} {item.entity_id ? `#${item.entity_id}` : ''}
                    </div>
                    {expertAuditDetails(item)}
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
      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Подтвердить'}
        danger={confirmState?.danger}
        busy={confirmBusy}
        onCancel={() => {
          if (!confirmBusy) setConfirmState(null);
        }}
        onConfirm={() => {
          if (!confirmState) return;
          setConfirmBusy(true);
          setError(null);
          void confirmState
            .onConfirm()
            .then(() => setConfirmState(null))
            .catch((err) => {
              setError(err instanceof Error ? err.message : 'Ошибка выполнения операции');
              setConfirmState(null);
            })
            .finally(() => setConfirmBusy(false));
        }}
      />
    </div>
  );
}
