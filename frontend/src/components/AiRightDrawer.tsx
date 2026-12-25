import { useEffect, useRef, useState } from 'react';
import { fetchApplications } from '../api/applications';
import { ApplicationSummary, UserInfo } from '../types/domain';

interface ChatMsg { role: 'user' | 'ai'; text: string; badge?: string; }

export function AiRightDrawer({ user }: { user: UserInfo }) {
  if (user.role === 'admin') return null;

  const [open, setOpen] = useState(false);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | ''>('');
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([
    { role: 'ai', text: 'Привет! Выберите заявку вверху чата и задайте любой вопрос по статье или нажмите быструю проверку.' },
  ]);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchApplications().then((list) => { setApps(list); if (list.length > 0) setSelectedId(list[0].id); }).catch(() => {});
  }, []);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, open]);

  const getCsrf = () => document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';

  const sendMessage = async (promptText: string) => {
    const clean = promptText.trim();
    if (!clean || !selectedId || loading) return;
    setMessages((prev) => [...prev, { role: 'user', text: clean }]);
    setInput('');
    setLoading(true);
    try {
      const res = await fetch(`/api/applications/${selectedId}/ai-chat`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrf() },
        body: JSON.stringify({ message: clean }),
      });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setMessages((prev) => [...prev, { role: 'ai', text: data.reply, badge: data.provider }]);
    } catch {
      setMessages((prev) => [...prev, { role: 'ai', text: 'Ошибка ответа ИИ. Проверьте, запущен ли сервер.' }]);
    } finally {
      setLoading(false);
    }
  };

  const handleTrain = async () => {
    if (!selectedId) return;
    const note = window.prompt('Обезличенный вывод для дообучения ИИ (без ФИО и гостайны):', 'Статья без закрытых параметров — пункты А, Б');
    if (!note) return;
    const res = await fetch(`/api/applications/${selectedId}/ai-train`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrf() },
      body: JSON.stringify({ pattern_note: note }),
    });
    if (res.ok) {
      const d = await res.json();
      setMessages((prev) => [...prev, { role: 'ai', text: `🎓 Эталон сохранён в базу ИИ! Всего примеров: ${d.total_examples}.` }]);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1000, background: 'linear-gradient(135deg, #0096c7, #00b4d8)', color: '#fff', border: 'none', borderRadius: 999, padding: '12px 20px', fontSize: 14, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,150,199,0.35)', cursor: 'pointer' }}>
        🤖 ИИ-чат КВЭК
      </button>
    );
  }

  return (
    <aside style={{ position: 'fixed', right: 18, bottom: 18, width: 370, maxWidth: '94vw', height: 520, maxHeight: '82vh', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 16, boxShadow: '0 18px 44px rgba(15,23,42,0.18)', zIndex: 1000, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ background: '#0f172a', color: '#fff', padding: '11px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div><div style={{ fontWeight: 700, fontSize: 14 }}>🤖 ИИ-ассистент КВЭК</div><div style={{ fontSize: 11, color: '#94a3b8' }}>Локальная модель · 152-ФЗ</div></div>
        <button type="button" onClick={() => setOpen(false)} style={{ background: 'rgba(255,255,255,0.15)', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 10px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>— Свернуть</button>
      </div>
      <div style={{ padding: '9px 12px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
        <select className="input" value={selectedId} onChange={(e) => setSelectedId(Number(e.target.value))} style={{ fontSize: 12.5, padding: '6px 8px' }}>
          {apps.map((a) => (<option key={a.id} value={a.id}>{a.reg_number || `#${a.id}`} · {a.title.slice(0, 42)}</option>))}
        </select>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 7 }}>
          <button type="button" disabled={!selectedId || loading} onClick={() => void sendMessage('Проведи проверку материала по пунктам А–Ж.')} style={{ fontSize: 11.5, padding: '4px 8px', borderRadius: 12, border: '1px solid #bae6fd', background: '#e0f2fe', color: '#0369a1', fontWeight: 600, cursor: 'pointer' }}>✨ Проверить А–Ж</button>
          <button type="button" disabled={!selectedId || loading} onClick={() => void sendMessage('Есть ли признаки двойного назначения или гостайны?')} style={{ fontSize: 11.5, padding: '4px 8px', borderRadius: 12, border: '1px solid #e2e8f0', background: '#fff', color: '#334155', fontWeight: 600, cursor: 'pointer' }}>🔍 Риски ФСТЭК</button>
          {(user.role === 'expert' || user.role === 'chair' || user.role === 'secretary') && (
            <button type="button" disabled={!selectedId || loading} onClick={() => void handleTrain()} style={{ fontSize: 11.5, padding: '4px 8px', borderRadius: 12, border: '1px solid #bbf7d0', background: '#dcfce7', color: '#166534', fontWeight: 600, cursor: 'pointer' }}>🎓 Дообучить</button>
          )}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 9 }}>
        {messages.map((m, i) => (
          <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '88%', background: m.role === 'user' ? '#0096c7' : '#f1f5f9', color: m.role === 'user' ? '#fff' : '#0f172a', padding: '8px 12px', borderRadius: 14, fontSize: 13, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>
            {m.badge && <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.75, marginBottom: 3 }}>{m.badge}</div>}
            {m.text}
          </div>
        ))}
        {loading && <div style={{ fontSize: 12.5, color: '#64748b', fontStyle: 'italic' }}>⏳ Нейросеть отвечает...</div>}
        <div ref={bottomRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void sendMessage(input); }} style={{ padding: 9, borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', gap: 6 }}>
        <input type="text" className="input" placeholder="Спросите ИИ по заявке..." value={input} onChange={(e) => setInput(e.target.value)} disabled={!selectedId || loading} style={{ flex: 1, fontSize: 13, padding: '6px 10px' }} />
        <button type="submit" className="btn btn--primary btn--sm" disabled={!selectedId || loading || !input.trim()}>➤</button>
      </form>
    </aside>
  );
}
