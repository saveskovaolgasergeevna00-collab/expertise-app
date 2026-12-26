import React, { useEffect, useMemo, useState } from 'react';
import { UserInfo } from '../types/domain';

interface Citation { snippet: string; reason: string; }
interface ChatMsg { role: 'user' | 'assistant'; text: string; provider?: string; citations?: Citation[]; }
interface DocFile { id: number; file_kind: string; original_name: string; text: string; }

interface Props {
  appId: number;
  user: UserInfo;
  onProceedToVerdict: () => void;
  onClose: () => void;
}

export const AiDocumentWorkspace: React.FC<Props> = ({ appId, user, onProceedToVerdict, onClose }) => {
  const [files, setFiles] = useState<DocFile[]>([]);
  const [selectedFileIdx, setSelectedFileIdx] = useState(0);
  const [title, setTitle] = useState('');
  const [splitPct, setSplitPct] = useState(56);
  const [docZoom, setDocZoom] = useState(100);
  const [chatZoom, setChatZoom] = useState(100);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setMessages([]);
    fetch('/api/applications/' + appId + '/ai-context', { credentials: 'include' })
      .then((r) => r.ok ? r.json() : Promise.reject())
      .then((res) => {
        if (!alive) return;
        setTitle(res.title || ('Заявка #' + appId));
        setFiles(res.files || []);
        setSelectedFileIdx(0);
      })
      .catch(() => {
        if (alive) setMessages([{ role: 'assistant', text: 'Не удалось загрузить материалы заявки.' }]);
      });
    return () => { alive = false; };
  }, [appId]);

  const activeFile = files[selectedFileIdx] || null;
  const activeCitations = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'assistant') return messages[i].citations || [];
    }
    return [];
  }, [messages]);

  const renderedDoc = useMemo(() => {
    const raw = activeFile?.text || 'Текст документа отсутствует или файл ещё не распознан.';
    const snippets = activeCitations.map((c) => c.snippet).filter((s) => s.length >= 10);
    if (!snippets.length) return <pre style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{raw}</pre>;
    const escaped = snippets.map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const parts = raw.split(new RegExp('(' + escaped.join('|') + ')', 'gi'));
    return (
      <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
        {parts.map((part, idx) => {
          const hit = activeCitations.find((c) => c.snippet.toLowerCase() === part.toLowerCase());
          return hit ? (
            <mark key={idx} title={hit.reason} style={{ background: '#fef08a', borderBottom: '2px solid #eab308', padding: '1px 3px', borderRadius: 4 }}>
              {part}
            </mark>
          ) : (
            <React.Fragment key={idx}>{part}</React.Fragment>
          );
        })}
      </div>
    );
  }, [activeFile, activeCitations]);

  const send = async (textToSend?: string) => {
    const q = (textToSend ?? input).trim();
    if (!q || busy || !activeFile) return;
    if (!textToSend) setInput('');
    const nextHist = [...messages, { role: 'user' as const, text: q }];
    setMessages(nextHist);
    setBusy(true);
    try {
      const csrf = document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';
      const rawRes = await fetch('/api/applications/' + appId + '/ai-chat', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ file_id: activeFile.id, message: q, history: nextHist.slice(-6).map((m) => ({ role: m.role, text: m.text })) }),
      });
      const res = await rawRes.json();
      if (!rawRes.ok) throw new Error(res.detail || 'Ошибка ИИ-запроса');
      setMessages((prev) => [...prev, { role: 'assistant', text: res.reply, provider: res.provider, citations: res.citations || [] }]);
    } catch (e: unknown) {
      setMessages((prev) => [...prev, { role: 'assistant', text: e instanceof Error ? e.message : 'Ошибка ИИ-запроса' }]);
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = () => {
    setMessages([]);
    onProceedToVerdict();
  };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 1300, background: '#0f172a', display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: '#0f172a', color: '#fff', borderBottom: '1px solid #334155', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong>🤖 ИИ-чат КВЭК · Локальная модель · 152-ФЗ:</strong>
          <span style={{ color: '#38bdf8', fontSize: 13 }}>{title}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12 }}>
          <span>Ширина документа: {splitPct}%</span>
          <input type="range" min={30} max={75} value={splitPct} onChange={(e) => setSplitPct(Number(e.target.value))} style={{ width: 110 }} />
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => { setMessages([]); onClose(); }}>Свернуть ✕</button>
        </div>
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0, overflow: 'hidden' }}>
        <div style={{ width: splitPct + '%', display: 'flex', flexDirection: 'column', background: '#ffffff', borderRight: '3px solid #cbd5e1' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', background: '#f1f5f9', borderBottom: '1px solid #cbd5e1', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {files.map((f, i) => (
                <button key={f.id} type="button" className={'btn btn--sm ' + (i === selectedFileIdx ? 'btn--primary' : 'btn--secondary')} disabled={busy} onClick={() => {
                  if (i !== selectedFileIdx) {
                    setSelectedFileIdx(i);
                    setMessages([]);
                    setInput('');
                  }
                }}>
                  📄 {f.original_name}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
              <span>Масштаб текста:</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDocZoom((z) => Math.max(75, z - 10))}>A−</button>
              <strong>{docZoom}%</strong>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDocZoom((z) => Math.min(160, z + 10))}>A+</button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 20, fontSize: (14 * docZoom) / 100 + 'px', userSelect: 'none' }}>
            <div style={{ position: 'sticky', top: 0, textAlign: 'right', fontSize: 11, color: 'rgba(15,23,42,0.35)', pointerEvents: 'none', marginBottom: 8 }}>
              🔒 Защищённый просмотр · {user.full_name} ({user.login}) · 152-ФЗ
            </div>
            {renderedDoc}
          </div>
        </div>

        <div style={{ width: (100 - splitPct) + '%', display: 'flex', flexDirection: 'column', background: '#f8fafc' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 14px', background: '#e0f2fe', borderBottom: '1px solid #bae6fd', fontSize: 12 }}>
            <span style={{ fontWeight: 700, color: '#0369a1' }}>💬 Диалог с ИИ КВЭК (память по документу)</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>Шрифт:</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setChatZoom((z) => Math.max(80, z - 10))}>−</button>
              <strong>{chatZoom}%</strong>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setChatZoom((z) => Math.min(150, z + 10))}>+</button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 10, fontSize: (13 * chatZoom) / 100 + 'px' }}>
            {messages.length === 0 && (
              <div style={{ background: '#fff', border: '1px solid #cbd5e1', borderRadius: 10, padding: 12 }}>
                <p style={{ margin: '0 0 8px' }}>Документ открыт слева. Нажмите кнопку ниже, чтобы ИИ проверил материал по пунктам <b>А–Ж</b> и подсветил ключевые фрагменты в тексте:</p>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button type="button" className="btn btn--primary btn--sm" disabled={!activeFile} onClick={() => void send('Проведи проверку материала по пунктам А–Ж и укажи ключевые фрагменты текста.')}>
                    ✨ Проверить А–Ж
                  </button>
                  <button type="button" className="btn btn--secondary btn--sm" disabled={!activeFile} onClick={() => void send('Проверь текст на признаки гостайны, ДСП, списков ФСТЭК и двойного назначения.')}>
                    ⚠️ Риски ФСТЭК
                  </button>
                  <button type="button" className="btn btn--secondary btn--sm" onClick={async () => {
                    const note = window.prompt('Введите обезличенный эталон вывода КВЭК для дообучения ИИ (без ФИО и закрытых данных):');
                    if (!note || note.trim().length < 4) return;
                    const csrf = document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';
                    const r = await fetch('/api/applications/' + appId + '/ai-train', {
                      method: 'POST', credentials: 'include',
                      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                      body: JSON.stringify({ pattern_note: note.trim() }),
                    });
                    if (r.ok) alert('Эталон сохранён в базу знаний КВЭК!');
                  }}>
                    🎓 Дообучить
                  </button>
                </div>
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === 'user' ? 'flex-end' : 'stretch', background: m.role === 'user' ? '#0284c7' : '#fff', color: m.role === 'user' ? '#fff' : '#0f172a', border: m.role === 'user' ? 'none' : '1px solid #cbd5e1', borderRadius: 10, padding: 10, whiteSpace: 'pre-wrap' }}>
                {m.provider && <div style={{ fontSize: 11, color: '#0369a1', fontWeight: 700, marginBottom: 4 }}>{m.provider}</div>}
                {m.text}
                {m.citations && m.citations.length > 0 && (
                  <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed #cbd5e1', fontSize: 11.5 }}>
                    <strong>📌 Подсвечено в документе:</strong>
                    {m.citations.map((c, ci) => (
                      <div key={ci} style={{ background: '#fef9c3', padding: '4px 6px', borderRadius: 6, marginTop: 4 }}>
                        <b>{c.reason}:</b> «{c.snippet}»
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div style={{ fontSize: 12, color: '#64748b' }}>⏳ ИИ анализирует документ и ищет подтверждающие фрагменты...</div>}
          </div>

          <div style={{ padding: 10, borderTop: '1px solid #cbd5e1', background: '#fff', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void send()} placeholder="Уточнить по документу (память диалога активна)..." style={{ flex: 1, padding: '7px 10px', borderRadius: 8, border: '1px solid #cbd5e1' }} />
              <button type="button" className="btn btn--primary btn--sm" onClick={() => void send()} disabled={busy}>➤</button>
            </div>
            <button type="button" className="btn btn--primary" style={{ width: '100%', background: '#15803d', borderColor: '#15803d', fontWeight: 700 }} onClick={handleFinish}>
              ✅ Завершить ИИ-анализ и перейти к заключению КВЭК
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
