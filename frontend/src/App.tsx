import React, { useEffect, useState } from 'react';

const API = '/api';

interface DemoUser { id: number; email: string; full_name: string; role: string; is_active: boolean; }
interface AppItem {
  id: number; reg_number: string | null; title: string; planned_publication_date: string;
  business_days_left: number; is_critical: boolean; author_name: string; material_type: string;
  direction: string; workflow_status: string; return_reason: string | null; route_type: string | null;
  conclusion_text: string | null; files: { id: number; type: string; name: string }[];
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'Черновик', submitted: 'На проверке', accepted: 'Принята секретарем',
  returned: 'Возвращена на доработку', in_expertise: 'На экспертизе',
  reviews_collected: 'Заключения собраны', extra_expertise: 'Доп. экспертиза',
  signing: 'На подписании', completed: 'Завершена (утверждена)', archived: 'В архиве', withdrawn: 'Отозвана',
};

const CHECKBOXES = [
  ['А', 'Нет гостайны, материалы не подлежат засекречиванию'],
  ['Б', 'Нет сведений из списков контролируемых товаров и технологий'],
  ['В', 'Есть гостайна/служебная тайна, публикация запрещена'],
  ['Г', 'Есть сведения из списка Б, нужна лицензия ФСТЭК'],
  ['Д', 'Нужна дополнительная внешняя экспертиза / ФСТЭК'],
  ['Е', 'Возможен объект ИС, нужна патентная заявка'],
  ['Ж', 'Недостаточно сведений, возврат автору'],
];

export function App() {
  const [users, setUsers] = useState<DemoUser[]>([]);
  const [currentUser, setCurrentUser] = useState<DemoUser | null>(null);
  const [apps, setApps] = useState<AppItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [error, setError] = useState('');

  const [title, setTitle] = useState('');
  const [pubDate, setPubDate] = useState('2027-02-15');
  const [materialType, setMaterialType] = useState('Статья');
  const [coauthors, setCoauthors] = useState('');
  const [pubPlace, setPubPlace] = useState('Журнал «Вестник Сириус»');
  const [language, setLanguage] = useState('Русский');
  const [direction, setDirection] = useState('Математическая робототехника');
  const [fileToUpload, setFileToUpload] = useState<File | null>(null);

  const [selectedChecks, setSelectedChecks] = useState<Record<number, string[]>>({});
  const [opinions, setOpinions] = useState<Record<number, string>>({});
  const [returnReasons, setReturnReasons] = useState<Record<number, string>>({});

  useEffect(() => {
    fetch(`${API}/auth/demo-users`).then((r) => r.json()).then((data) => {
      setUsers(data);
      if (data.length > 0) setCurrentUser(data[0]);
    }).catch(() => setError('Не удалось подключиться к API'));
  }, []);

  const loadData = async (u: DemoUser) => {
    setError('');
    const headers = { 'X-User-Email': u.email };
    if (u.role === 'admin') {
      const r = await fetch(`${API}/admin/audit`, { headers });
      if (r.ok) setAuditLogs(await r.json());
      const ru = await fetch(`${API}/auth/demo-users`);
      if (ru.ok) setUsers(await ru.json());
      setApps([]);
    } else {
      const r = await fetch(`${API}/applications`, { headers });
      if (r.ok) setApps(await r.json());
    }
  };

  useEffect(() => { if (currentUser) loadData(currentUser); }, [currentUser]);

  const handleCreate = async (asDraft: boolean) => {
    if (!currentUser) return;
    setError('');
    const res = await fetch(`${API}/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Email': currentUser.email },
      body: JSON.stringify({ title, planned_publication_date: pubDate, material_type: materialType, coauthors, publication_place: pubPlace, language, direction, as_draft: asDraft }),
    });
    const data = await res.json();
    if (!res.ok) { setError(data.detail || 'Ошибка создания заявки'); return; }
    if (fileToUpload) {
      const fd = new FormData();
      fd.append('file', fileToUpload);
      await fetch(`${API}/applications/${data.id}/files`, { method: 'POST', headers: { 'X-User-Email': currentUser.email }, body: fd });
    }
    setTitle(''); setFileToUpload(null); loadData(currentUser);
  };

  const callAction = async (url: string, body?: any) => {
    if (!currentUser) return;
    const res = await fetch(`${API}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-User-Email': currentUser.email },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) { const d = await res.json(); setError(d.detail || 'Ошибка операции'); }
    else { loadData(currentUser); }
  };

  const toggleCheck = (appId: number, code: string) => {
    const prev = selectedChecks[appId] || [];
    setSelectedChecks({ ...selectedChecks, [appId]: prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code] });
  };

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 1050, margin: '0 auto', padding: 24, background: '#f8fafc', minHeight: '100vh' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0f172a', color: '#fff', padding: '16px 24px', borderRadius: 12, marginBottom: 20 }}>
        <div><h1 style={{ margin: 0, fontSize: 20 }}>Система «Экспертиза-Сириус» (КВЭК)</h1><small style={{ color: '#94a3b8' }}>Экспертный контроль материалов к открытому опубликованию</small></div>
        <div>
          <span style={{ marginRight: 8, fontSize: 13 }}>Тестовый SSO:</span>
          <select value={currentUser?.email || ''} onChange={(e) => setCurrentUser(users.find((u) => u.email === e.target.value) || null)} style={{ padding: '8px 12px', borderRadius: 8, fontWeight: 600 }}>
            {users.map((u) => <option key={u.id} value={u.email}>{u.full_name} ({u.role})</option>)}
          </select>
        </div>
      </header>
      {error && <div style={{ background: '#fee2e2', color: '#991b1b', padding: 12, borderRadius: 8, marginBottom: 16 }}>⚠️ {error}</div>}
      {currentUser?.role === 'author' && (
        <section style={{ background: '#fff', padding: 20, borderRadius: 12, marginBottom: 20 }}>
          <h2 style={{ marginTop: 0 }}>Мастер подачи заявки (Автор)</h2>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <input placeholder="Название материала *" value={title} onChange={(e) => setTitle(e.target.value)} style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }} />
            <input type="date" value={pubDate} onChange={(e) => setPubDate(e.target.value)} style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }} />
            <select value={materialType} onChange={(e) => setMaterialType(e.target.value)} style={{ padding: 10, borderRadius: 8 }}><option>Статья</option><option>Тезисы</option><option>Презентационный материал</option></select>
            <select value={direction} onChange={(e) => setDirection(e.target.value)} style={{ padding: 10, borderRadius: 8 }}><option>Математическая робототехника</option><option>Информационные технологии и ИИ</option><option>Биотехнологии и генетика</option></select>
            <input placeholder="Соавторы" value={coauthors} onChange={(e) => setCoauthors(e.target.value)} style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }} />
            <input placeholder="Место публикации" value={pubPlace} onChange={(e) => setPubPlace(e.target.value)} style={{ padding: 10, borderRadius: 8, border: '1px solid #cbd5e1' }} />
            <select value={language} onChange={(e) => setLanguage(e.target.value)} style={{ padding: 10, borderRadius: 8 }}><option>Русский</option><option>Английский</option></select>
            <input type="file" onChange={(e) => setFileToUpload(e.target.files?.[0] || null)} />
          </div>
          <div style={{ marginTop: 14, display: 'flex', gap: 10 }}>
            <button onClick={() => handleCreate(false)} style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '10px 18px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}>Отправить на экспертизу</button>
            <button onClick={() => handleCreate(true)} style={{ background: '#e2e8f0', border: 'none', padding: '10px 18px', borderRadius: 8, cursor: 'pointer' }}>Сохранить черновик</button>
          </div>
        </section>
      )}

      {currentUser?.role === 'admin' ? (
        <div style={{ display: 'grid', gap: 20 }}>
          <section style={{ background: '#fff', padding: 20, borderRadius: 12 }}>
            <h2 style={{ marginTop: 0 }}>Пользователи и роли</h2>
            {users.map((u) => <div key={u.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}><span><b>{u.full_name}</b> ({u.email}) — <code>{u.role}</code></span><button onClick={() => callAction(`/admin/users/${u.id}/toggle`)}>{u.is_active ? 'Заблокировать' : 'Разблокировать'}</button></div>)}
          </section>
          <section style={{ background: '#fff', padding: 20, borderRadius: 12 }}>
            <h2 style={{ marginTop: 0 }}>Неизменяемый журнал аудита</h2>
            {auditLogs.map((l) => <div key={l.id} style={{ fontSize: 13, padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}><code>{l.created_at}</code> | <b>{l.actor_email}</b> ({l.actor_role}) → <b>{l.action}</b> {l.target_id ? `[#${l.target_id}]` : ''} {l.details}</div>)}
          </section>
        </div>
      ) : (
        <section>
          <h2>Реестр заявок ({apps.length})</h2>
          {apps.map((a) => (
            <div key={a.id} style={{ background: '#fff', padding: 18, borderRadius: 12, marginBottom: 14, borderLeft: a.is_critical ? '5px solid #ef4444' : '5px solid #3b82f6' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <div><span style={{ background: '#e0f2fe', color: '#0369a1', padding: '3px 8px', borderRadius: 6, fontSize: 12, fontWeight: 700, marginRight: 8 }}>{STATUS_LABELS[a.workflow_status] || a.workflow_status}</span>{a.reg_number && <strong style={{ marginRight: 8 }}>{a.reg_number}</strong>}<strong>{a.title}</strong></div>
                <span style={{ fontSize: 13, color: a.is_critical ? '#dc2626' : '#475569' }}>Публикация: {a.planned_publication_date} ({a.business_days_left} раб. дн.)</span>
              </div>
              <p style={{ fontSize: 13, color: '#475569' }}>Автор: <b>{a.author_name}</b> | {a.material_type} | {a.direction} {a.route_type ? `(${a.route_type})` : ''} | Файлы: {a.files.map((f) => f.name).join(', ') || 'нет'}</p>
              {a.return_reason && <p style={{ color: '#b91c1c', fontSize: 13 }}>Причина возврата: {a.return_reason}</p>}
              {currentUser?.role === 'author' && (a.workflow_status === 'draft' || a.workflow_status === 'returned') && <button onClick={() => callAction(`/applications/${a.id}/submit`)} style={{ marginRight: 8 }}>Отправить</button>}
              {currentUser?.role === 'author' && (a.workflow_status === 'draft' || a.workflow_status === 'submitted') && <button onClick={() => callAction(`/applications/${a.id}/withdraw`)}>Отозвать</button>}
              {currentUser?.role === 'secretary' && (
                <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button onClick={() => callAction(`/applications/${a.id}/secretary`, { action: 'accept' })}>Принять (№)</button>
                  <button onClick={() => callAction(`/applications/${a.id}/secretary`, { action: 'route' })}>Назначить комиссию (Маршрут А/Б)</button>
                  <button onClick={() => callAction(`/applications/${a.id}/secretary`, { action: 'register_conclusion' })}>На подписание</button>
                  <button onClick={() => callAction(`/applications/${a.id}/secretary`, { action: 'archive' })}>В архив</button>
                  <input placeholder="Причина возврата..." value={returnReasons[a.id] || ''} onChange={(e) => setReturnReasons({ ...returnReasons, [a.id]: e.target.value })} />
                  <button onClick={() => callAction(`/applications/${a.id}/secretary`, { action: 'return', reason: returnReasons[a.id] || '' })}>Вернуть</button>
                </div>
              )}
              {(currentUser?.role === 'expert' || currentUser?.role === 'chair') && (
                <div style={{ marginTop: 12, padding: 12, background: '#f8fafc', borderRadius: 8 }}>
                  {CHECKBOXES.map(([code, label]) => (
                    <label key={code} style={{ display: 'block', fontSize: 13, marginBottom: 4 }}>
                      <input type="checkbox" checked={(selectedChecks[a.id] || []).includes(code)} onChange={() => toggleCheck(a.id, code)} style={{ marginRight: 6 }} />
                      <b>{code}.</b> {label}
                    </label>
                  ))}
                  <input placeholder="Мотивированное мнение..." value={opinions[a.id] || ''} onChange={(e) => setOpinions({ ...opinions, [a.id]: e.target.value })} style={{ width: '100%', padding: 8, margin: '6px 0' }} />
                  <button onClick={() => callAction(`/applications/${a.id}/review`, { checkboxes: selectedChecks[a.id] || ['А', 'Б'], opinion: opinions[a.id] || 'Замечаний нет', approve_as_chair: false })} style={{ marginRight: 8 }}>Подписать мнение</button>
                  {currentUser.role === 'chair' && <button onClick={() => callAction(`/applications/${a.id}/review`, { checkboxes: selectedChecks[a.id] || ['А', 'Б'], opinion: opinions[a.id] || 'Утверждено', approve_as_chair: true })} style={{ background: '#16a34a', color: '#fff', border: 'none', padding: '6px 12px', borderRadius: 6 }}>Утвердить заключение</button>}
                </div>
              )}
              {a.conclusion_text && <div style={{ marginTop: 10 }}><a href={`${API}/applications/${a.id}/conclusion/download`} target="_blank" rel="noreferrer">📄 Скачать экспертное заключение</a></div>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
