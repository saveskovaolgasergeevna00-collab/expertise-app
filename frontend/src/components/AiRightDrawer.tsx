import { useEffect, useState } from 'react';
import { fetchApplications } from '../api/applications';
import { ApplicationSummary, UserInfo } from '../types/domain';

export function AiRightDrawer({ user }: { user: UserInfo }) {
  if (user.role === 'admin') return null;

  const [open, setOpen] = useState(true);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | ''>('');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<string>('Выберите заявку выше и нажмите «Проверить риски».');

  useEffect(() => {
    fetchApplications()
      .then((list) => {
        setApps(list);
        if (list.length > 0) setSelectedId(list[0].id);
      })
      .catch(() => {});
  }, []);

  const getCsrf = () =>
    document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';

  const handleCheck = async () => {
    if (!selectedId) return;
    setLoading(true);
    setOutput('⏳ Локальный ИИ анализирует материалы заявки...');
    try {
      const res = await fetch(`/api/applications/${selectedId}/ai-check`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': getCsrf() },
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setOutput(`[${data.provider}]\n\n${data.summary}`);
    } catch {
      setOutput('Ошибка при обращении к локальному ИИ.');
    } finally {
      setLoading(false);
    }
  };

  const handleTrain = async () => {
    if (!selectedId) return;
    const note = window.prompt(
      'Введите обезличенный вывод для дообучения ИИ (без ФИО и гостайны):',
      'Материал не содержит закрытых параметров — пункты А, Б'
    );
    if (!note) return;
    try {
      const res = await fetch(`/api/applications/${selectedId}/ai-train`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrf() },
        body: JSON.stringify({ pattern_note: note }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setOutput(`✅ Эталон добавлен в базу знаний ИИ! Всего примеров: ${data.total_examples}`);
    } catch {
      setOutput('Не удалось сохранить эталон (проверьте права роли).');
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        style={{
          position: 'fixed',
          right: 20,
          bottom: 20,
          zIndex: 999,
          background: '#00b4d8',
          color: '#fff',
          border: 'none',
          borderRadius: 999,
          padding: '12px 18px',
          fontWeight: 700,
          boxShadow: '0 8px 24px rgba(0,180,216,0.35)',
          cursor: 'pointer',
        }}
      >
        🤖 ИИ-ассистент КВЭК
      </button>
    );
  }

  return (
    <aside
      style={{
        position: 'fixed',
        right: 16,
        top: 76,
        bottom: 16,
        width: 340,
        maxWidth: '92vw',
        background: '#ffffff',
        border: '1px solid #bae6fd',
        borderRadius: 14,
        boxShadow: '0 12px 32px rgba(15, 23, 42, 0.12)',
        zIndex: 999,
        display: 'flex',
        flexDirection: 'column',
        padding: 16,
        gap: 12,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 15, color: '#0f172a' }}>🤖 ИИ-помощник КВЭК</strong>
        <button
          type="button"
          onClick={() => setOpen(false)}
          style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: '#64748b' }}
          title="Свернуть панель"
        >
          ✕
        </button>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Заявка для проверки:</label>
        <select
          className="input"
          value={selectedId}
          onChange={(e) => setSelectedId(Number(e.target.value))}
          style={{ fontSize: 13 }}
        >
          {apps.length === 0 && <option value="">Нет доступных заявок</option>}
          {apps.map((a) => (
            <option key={a.id} value={a.id}>
              {a.reg_number || `#${a.id}`} — {a.title.slice(0, 42)}
            </option>
          ))}
        </select>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          disabled={!selectedId || loading}
          onClick={() => void handleCheck()}
          style={{ flex: 1 }}
        >
          Проверить риски
        </button>
        {(user.role === 'expert' || user.role === 'chair' || user.role === 'secretary') && (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={!selectedId || loading}
            onClick={() => void handleTrain()}
          >
            🎓 Дообучить
          </button>
        )}
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          background: '#f8fafc',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: 12,
          fontSize: 13,
          lineHeight: 1.5,
          whiteSpace: 'pre-wrap',
          color: '#1e293b',
        }}
      >
        {output}
      </div>
    </aside>
  );
}
