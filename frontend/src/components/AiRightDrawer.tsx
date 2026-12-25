import { useEffect, useRef, useState } from 'react';
import { fetchApplications } from '../api/applications';
import { ApplicationSummary, UserInfo } from '../types/domain';

export function AiRightDrawer({ user }: { user: UserInfo }) {
  if (user.role !== 'expert' && user.role !== 'chair') return null;
  const [open, setOpen] = useState(false);
  const [apps, setApps] = useState<ApplicationSummary[]>([]);
  const [id, setId] = useState<number | ''>('');
  const [txt, setTxt] = useState('');
  const [busy, setBusy] = useState(false);
  const [msgs, setMsgs] = useState<{ r: 'u' | 'a'; t: string; b?: string }[]>([
    { r: 'a', t: 'Привет! Выберите заявку вверху и задайте вопрос по тексту или нажмите быструю проверку.' },
  ]);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchApplications().then((l) => { setApps(l); if (l.length && !id) setId(l[0].id); }).catch(() => {});
  }, [open]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, open]);

  const csrf = () => document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';

  const ask = async (q: string) => {
    const clean = q.trim();
    if (!clean || !id || busy) return;
    setMsgs((p) => [...p, { r: 'u', t: clean }]);
    setTxt('');
    setBusy(true);
    try {
      const res = await fetch(`/api/applications/${id}/ai-chat`, {
        method: 'POST', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
        body: JSON.stringify({ message: clean }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || 'Ошибка ИИ');
      setMsgs((p) => [...p, { r: 'a', t: d.reply, b: d.provider }]);
    } catch (e: unknown) {
      setMsgs((p) => [...p, { r: 'a', t: e instanceof Error ? e.message : 'Ошибка связи с ИИ' }]);
    } finally { setBusy(false); }
  };

  const train = async () => {
    if (!id) return;
    const note = window.prompt('Обезличенный эталон для ИИ (без ФИО и гостайны):', 'Статья без закрытых параметров — пункты А, Б');
    if (!note) return;
    const res = await fetch(`/api/applications/${id}/ai-train`, {
      method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf() },
      body: JSON.stringify({ pattern_note: note }),
    });
    if (res.ok) {
      const d = await res.json();
      setMsgs((p) => [...p, { r: 'a', t: `🎓 Эталон сохранён в базу ИИ (всего: ${d.total_examples}).` }]);
    }
  };

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} style={{ position: 'fixed', right: 20, bottom: 20, zIndex: 1000, background: '#0096c7', color: '#fff', border: 'none', borderRadius: 999, padding: '12px 20px', fontSize: 14, fontWeight: 700, boxShadow: '0 8px 24px rgba(0,150,199,0.35)', cursor: 'pointer' }}>
        🤖 ИИ-чат КВЭК
      </button>
    );
  }

  return (
    <aside style={{ position: 'fixed', right: 18, bottom: 18, width: 370, maxWidth: '94vw', height: 500, maxHeight: '80vh', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 16, boxShadow: '0 16px 40px rgba(15,23,42,0.2)', zIndex: 1000, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      <div style={{ background: '#0f172a', color: '#fff', padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div><div style={{ fontWeight: 700, fontSize: 14 }}>🤖 ИИ-чат КВЭК</div><div style={{ fontSize: 11, color: '#94a3b8' }}>Локальная модель · 152-ФЗ</div></div>
        <button type="button" onClick={() => setOpen(false)} style={{ background: 'rgba(255,255,255,0.16)', color: '#fff', border: 'none', borderRadius: 8, padding: '4px 10px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>— Свернуть</button>
      </div>
      <div style={{ padding: '8px 12px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
        <select className="input" value={id} onChange={(e) => setId(Number(e.target.value))} style={{ fontSize: 12.5, padding: '5px 8px' }}>
          {apps.map((a) => <option key={a.id} value={a.id}>{a.reg_number || `#${a.id}`} · {a.title.slice(0, 42)}</option>)}
        </select>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
          <button type="button" disabled={!id || busy} onClick={() => void ask('Проверь материал по пунктам А–Ж.')} style={{ fontSize: 11.5, padding: '3px 8px', borderRadius: 10, border: '1px solid #bae6fd', background: '#e0f2fe', color: '#0369a1', fontWeight: 600, cursor: 'pointer' }}>✨ Проверить А–Ж</button>
          <button type="button" disabled={!id || busy} onClick={() => void ask('Есть ли признаки двойного назначения или гостайны?')} style={{ fontSize: 11.5, padding: '3px 8px', borderRadius: 10, border: '1px solid #e2e8f0', background: '#fff', color: '#334155', fontWeight: 600, cursor: 'pointer' }}>🔍 Риски ФСТЭК</button>
          <button type="button" disabled={!id || busy} onClick={() => void train()} style={{ fontSize: 11.5, padding: '3px 8px', borderRadius: 10, border: '1px solid #bbf7d0', background: '#dcfce7', color: '#166534', fontWeight: 600, cursor: 'pointer' }}>🎓 Дообучить</button>
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {msgs.map((m, i) => (
          <div key={i} style={{ alignSelf: m.r === 'u' ? 'flex-end' : 'flex-start', maxWidth: '88%', background: m.r === 'u' ? '#0096c7' : '#f1f5f9', color: m.r === 'u' ? '#fff' : '#0f172a', padding: '8px 11px', borderRadius: 12, fontSize: 13, lineHeight: 1.4, whiteSpace: 'pre-wrap' }}>
            {m.b && <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.75, marginBottom: 3 }}>{m.b}</div>}
            {m.t}
          </div>
        ))}
        {busy && <div style={{ fontSize: 12.5, color: '#64748b', fontStyle: 'italic' }}>⏳ Нейросеть думает...</div>}
        <div ref={endRef} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(txt); }} style={{ padding: 8, borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', gap: 6 }}>
        <input type="text" className="input" placeholder="Спросите ИИ..." value={txt} onChange={(e) => setTxt(e.target.value)} disabled={!id || busy} style={{ flex: 1, fontSize: 13, padding: '6px 9px' }} />
        <button type="submit" className="btn btn--primary btn--sm" disabled={!id || busy || !txt.trim()}>➤</button>
      </form>
    </aside>
  );
}
