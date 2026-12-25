import { FormEvent, useEffect, useState } from 'react';
import {
  changeMyPassword,
  fetchApplications,
  updateMyProfile,
} from '../api/applications';
import {
  ApplicationSummary,
  EXPERT_STATUS_LABELS,
  ROLE_LABELS,
  UserInfo,
} from '../types/domain';
import { StatusBadge } from '../components/StatusBadge';

export function ProfilePage({
  user,
  onUserUpdated,
  onOpenApplications,
}: {
  user: UserInfo;
  onUserUpdated: (updated: UserInfo) => void;
  onOpenApplications?: () => void;
}) {
  const [fullName, setFullName] = useState(user.full_name);
  const [position, setPosition] = useState(user.position);
  const [department, setDepartment] = useState(user.department);
  const [isStudent, setIsStudent] = useState(user.is_student);
  const [supervisorName, setSupervisorName] = useState(user.supervisor_name || '');
  const [expertStatus, setExpertStatus] = useState(user.expert_profile?.status || 'available');

  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passMsg, setPassMsg] = useState<string | null>(null);
  const [passErr, setPassErr] = useState<string | null>(null);

  const [apps, setApps] = useState<ApplicationSummary[]>([]);

  useEffect(() => {
    setFullName(user.full_name);
    setPosition(user.position);
    setDepartment(user.department);
    setIsStudent(user.is_student);
    setSupervisorName(user.supervisor_name || '');
    setExpertStatus(user.expert_profile?.status || 'available');

    if (user.role !== 'admin') {
      fetchApplications()
        .then(setApps)
        .catch(() => setApps([]));
    }
  }, [user]);

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    setProfileBusy(true);
    try {
      const updated = await updateMyProfile({
        full_name: fullName.trim(),
        position: position.trim(),
        department: department.trim(),
        is_student: isStudent,
        supervisor_name: supervisorName.trim() || undefined,
        expert_status: user.expert_profile ? expertStatus : undefined,
      });
      onUserUpdated(updated);
      setProfileMsg('Данные профиля сохранены.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Ошибка сохранения профиля');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    setPassMsg(null);
    setPassErr(null);
    if (newPassword.length < 8) {
      setPassErr('Новый пароль должен содержать не менее 8 символов.');
      return;
    }
    if (newPassword === currentPassword) {
      setPassErr('Новый пароль должен отличаться от текущего.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassErr('Новые пароли не совпадают.');
      return;
    }

    setPassBusy(true);
    try {
      await changeMyPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPassMsg('Пароль успешно обновлен.');
    } catch (err) {
      setPassErr(err instanceof Error ? err.message : 'Ошибка смены пароля');
    } finally {
      setPassBusy(false);
    }
  };

  return (
    <div className="dashboard">
      <div className="cabinet-grid">
        <section className="panel">
          <div className="panel__head">
            <div>
              <span className="cabinet-hero__kicker">ЛИЧНЫЙ КАБИНЕТ</span>
              <h2 className="panel__title" style={{ marginBottom: 0 }}>
                Профиль и данные учетной записи
              </h2>
            </div>
            <span className="badge badge--accepted">{ROLE_LABELS[user.role]}</span>
          </div>

          <form onSubmit={handleSaveProfile}>
            <div className="form-grid">
              <div className="field field--full">
                <label className="field-label">Логин / Email</label>
                <input className="input" value={user.login} disabled />
              </div>
              <div className="field field--full">
                <label className="field-label">
                  ФИО <span className="required-star">*</span>
                </label>
                <input
                  className="input"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">Должность</label>
                <input
                  className="input"
                  value={position}
                  onChange={(e) => setPosition(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">Подразделение</label>
                <input
                  className="input"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                />
              </div>

              {user.role === 'author' && (
                <>
                  <div className="field field--full checkbox-row">
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={isStudent}
                        onChange={(e) => setIsStudent(e.target.checked)}
                      />
                      Являюсь обучающимся (студент / магистрант / аспирант)
                    </label>
                  </div>
                  {isStudent && (
                    <div className="field field--full">
                      <label className="field-label">ФИО научного руководителя</label>
                      <input
                        className="input"
                        value={supervisorName}
                        onChange={(e) => setSupervisorName(e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}

              {user.expert_profile && (
                <>
                  <div className="field">
                    <label className="field-label">Маршруты КВЭК</label>
                    <input className="input" value={user.expert_profile.routes} disabled />
                  </div>
                  <div className="field">
                    <label className="field-label">Статус доступности</label>
                    <select
                      className="input"
                      value={expertStatus}
                      onChange={(e) => setExpertStatus(e.target.value)}
                    >
                      {['available', 'vacation', 'business_trip', 'sick_leave'].map((st) => (
                        <option key={st} value={st}>
                          {EXPERT_STATUS_LABELS[st]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {user.expert_profile.deputy_name && (
                    <div className="field field--full">
                      <span className="muted-sm">
                        Замещающий эксперт при отсутствии: <strong>{user.expert_profile.deputy_name}</strong>
                      </span>
                    </div>
                  )}
                </>
              )}
            </div>

            {profileErr && <div className="alert alert--error">{profileErr}</div>}
            {profileMsg && <div className="alert alert--ok">{profileMsg}</div>}

            <div className="panel__actions">
              <button type="submit" className="btn btn--primary" disabled={profileBusy}>
                {profileBusy ? 'Сохранение…' : 'Сохранить профиль'}
              </button>
            </div>
          </form>
        </section>

        <div className="dashboard">
          <section className="panel">
            <h2 className="panel__title">Безопасность и смена пароля</h2>
            <form onSubmit={handleChangePassword}>
              <div className="form-grid">
                <div className="field field--full">
                  <label className="field-label">Текущий пароль</label>
                  <input
                    type="password"
                    className="input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    autoComplete="current-password"
                  />
                </div>
                <div className="field">
                  <label className="field-label">Новый пароль (мин. 8 симв.)</label>
                  <input
                    type="password"
                    className="input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                </div>
                <div className="field">
                  <label className="field-label">Повтор нового пароля</label>
                  <input
                    type="password"
                    className="input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    autoComplete="new-password"
                  />
                </div>
              </div>
              {passErr && <div className="alert alert--error">{passErr}</div>}
              {passMsg && <div className="alert alert--ok">{passMsg}</div>}
              <div className="panel__actions">
                <button type="submit" className="btn btn--primary" disabled={passBusy}>
                  {passBusy ? 'Обновление…' : 'Сменить пароль'}
                </button>
              </div>
            </form>
          </section>

          {user.role !== 'admin' && (
            <section className="panel panel--compact">
              <div className="panel__head">
                <h2 className="panel__title" style={{ marginBottom: 0 }}>
                  Сводка по моим заявкам
                </h2>
                {onOpenApplications && (
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={onOpenApplications}
                  >
                    К заявкам →
                  </button>
                )}
              </div>
              {apps.length === 0 ? (
                <p className="muted-sm" style={{ margin: 0 }}>Заявок пока нет.</p>
              ) : (
                <div className="table-list">
                  {apps.slice(0, 3).map((a) => (
                    <div key={a.id} className="table-row">
                      <div className="table-row__main">
                        <div className="table-row__title">{a.title}</div>
                        <div className="muted-sm">
                          {a.reg_number || `#${a.id}`} · {a.publication_date}
                        </div>
                      </div>
                      <StatusBadge
                        status={a.status}
                        isCritical={a.is_deadline_critical}
                        daysLeft={a.working_days_left}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
