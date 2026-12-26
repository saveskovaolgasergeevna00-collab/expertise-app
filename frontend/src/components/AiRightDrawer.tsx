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
    { r: 'a', t: 'Выберите заявку в списке и задайте вопрос по тексту или запустите быструю проверку.' },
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
      setMsgs((p) => [...p, { r: 'a', t: `Эталон сохранён в базу КВЭК (всего: ${d.total_examples}).` }]);
    }
  };

  if (!open) {
    return (
      <button type="button" className="btn btn--primary ai-drawer-fab" onClick={() => setOpen(true)}>
        ИИ-помощник КВЭК
      </button>
    );
  }

  return (
    <aside className="ai-drawer">
      <div className="ai-drawer__head">
        <div>
          <div className="ai-drawer__title">ИИ-помощник КВЭК</div>
          <div className="ai-drawer__sub">Локальный контур · 152-ФЗ</div>
        </div>
        <button type="button" className="btn btn--secondary btn--sm" onClick={() => setOpen(false)}>Свернуть</button>
      </div>
      <div className="ai-drawer__toolbar">
        <select className="input" value={id} onChange={(e) => setId(Number(e.target.value))} style={{ fontSize: '0.82rem', padding: '0.35rem 0.55rem' }}>
          {apps.map((a) => <option key={a.id} value={a.id}>{a.reg_number || `#${a.id}`} · {a.title.slice(0, 42)}</option>)}
        </select>
        <div className="ai-drawer__chips">
          <button type="button" className="btn btn--secondary btn--sm" disabled={!id || busy} onClick={() => void ask('Проверь материал по пунктам А–Ж.')}>Проверить А–Ж</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!id || busy} onClick={() => void ask('Есть ли признаки двойного назначения или гостайны?')}>Риски ФСТЭК</button>
          <button type="button" className="btn btn--secondary btn--sm" disabled={!id || busy} onClick={() => void train()}>Эталон</button>
        </div>
      </div>
      <div className="ai-drawer__messages">
        {msgs.map((m, i) => (
          <div key={i} className={'ai-msg ' + (m.r === 'u' ? 'ai-msg--user' : 'ai-msg--assistant')} style={{ fontSize: '0.84rem' }}>
            {m.b && <div className="ai-msg__provider">{m.b}</div>}
            {m.t}
          </div>
        ))}
        {busy && <div className="muted-sm">Анализирую материал…</div>}
        <div ref={endRef} />
      </div>
      <form className="ai-drawer__form" onSubmit={(e) => { e.preventDefault(); void ask(txt); }}>
        <input type="text" className="input" placeholder="Спросить по заявке…" value={txt} onChange={(e) => setTxt(e.target.value)} disabled={!id || busy} style={{ flex: 1, fontSize: '0.84rem', padding: '0.4rem 0.6rem' }} />
        <button type="submit" className="btn btn--primary btn--sm" disabled={!id || busy || !txt.trim()}>Отправить</button>
      </form>
    </aside>
  );
}
