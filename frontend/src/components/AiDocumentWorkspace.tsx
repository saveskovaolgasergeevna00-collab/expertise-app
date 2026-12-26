import React, { useEffect, useMemo, useState } from 'react';
import { UserInfo } from '../types/domain';
import { SiriusLogo } from './SiriusLogo';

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
      .then((r) => (r.ok ? r.json() : Promise.reject()))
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
            <mark key={idx} title={hit.reason} className="ai-workspace__mark">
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
    <div className="ai-workspace">
      <header className="ai-workspace__topbar">
        <div className="ai-workspace__brand">
          <SiriusLogo className="ai-workspace__logo" />
          <div className="ai-workspace__title-wrap">
            <span className="ai-workspace__title">{title || `Заявка #${appId}`}</span>
            <span className="ai-workspace__subtitle">ИИ-помощник КВЭК · Локальный контур · 152-ФЗ</span>
          </div>
        </div>
        <div className="ai-workspace__controls">
          <span>Ширина документа: {splitPct}%</span>
          <input
            type="range"
            className="ai-workspace__range"
            min={30}
            max={75}
            value={splitPct}
            onChange={(e) => setSplitPct(Number(e.target.value))}
          />
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => { setMessages([]); onClose(); }}>
            Закрыть
          </button>
        </div>
      </header>

      <div className="ai-workspace__body">
        <section className="ai-workspace__doc-pane" style={{ width: splitPct + '%' }}>
          <div className="ai-workspace__subbar">
            <div className="ai-workspace__tabs">
              {files.map((f, i) => (
                <button
                  key={f.id}
                  type="button"
                  className={'btn btn--sm ' + (i === selectedFileIdx ? 'btn--primary' : 'btn--secondary')}
                  disabled={busy}
                  onClick={() => {
                    if (i !== selectedFileIdx) {
                      setSelectedFileIdx(i);
                      setMessages([]);
                      setInput('');
                    }
                  }}
                >
                  {f.original_name}
                </button>
              ))}
            </div>
            <div className="ai-workspace__zoom">
              <span>Масштаб текста:</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDocZoom((z) => Math.max(75, z - 10))}>A−</button>
              <strong>{docZoom}%</strong>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setDocZoom((z) => Math.min(160, z + 10))}>A+</button>
            </div>
          </div>

          <div
            className="ai-workspace__doc-scroll"
            onCopy={(e) => e.preventDefault()}
            onCut={(e) => e.preventDefault()}
            onContextMenu={(e) => e.preventDefault()}
            style={{ fontSize: (14 * docZoom) / 100 + 'px' }}
          >
            <div className="ai-workspace__watermark">
              Защищённый просмотр · {user.full_name} ({user.login}) · 152-ФЗ
            </div>
            {renderedDoc}
          </div>
        </section>

        <section className="ai-workspace__chat-pane" style={{ width: (100 - splitPct) + '%' }}>
          <div className="ai-workspace__subbar">
            <strong>Диалог с ИИ-помощником КВЭК</strong>
            <div className="ai-workspace__zoom">
              <span>Шрифт:</span>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setChatZoom((z) => Math.max(80, z - 10))}>−</button>
              <strong>{chatZoom}%</strong>
              <button type="button" className="btn btn--secondary btn--sm" onClick={() => setChatZoom((z) => Math.min(150, z + 10))}>+</button>
            </div>
          </div>

          <div className="ai-workspace__chat-scroll" style={{ fontSize: (13.5 * chatZoom) / 100 + 'px' }}>
            {messages.length === 0 && (
              <div className="ai-workspace__welcome">
                <p style={{ margin: 0 }}>
                  Документ открыт слева. Запустите проверку по критериям <b>А–Ж</b> или задайте вопрос по тексту:
                </p>
                <div className="ai-workspace__actions">
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    disabled={!activeFile}
                    onClick={() => void send('Проведи проверку материала по пунктам А–Ж и укажи ключевые фрагменты текста.')}
                  >
                    Проверить по А–Ж
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={!activeFile}
                    onClick={() => void send('Проверь текст на признаки гостайны, ДСП, списков ФСТЭК и двойного назначения.')}
                  >
                    Риски ФСТЭК
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={async () => {
                      const note = window.prompt('Введите обезличенный эталон вывода КВЭК для дообучения ИИ (без ФИО и закрытых данных):');
                      if (!note || note.trim().length < 4) return;
                      const csrf = document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';
                      const r = await fetch('/api/applications/' + appId + '/ai-train', {
                        method: 'POST',
                        credentials: 'include',
                        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                        body: JSON.stringify({ pattern_note: note.trim() }),
                      });
                      if (r.ok) alert('Эталон сохранён в базу знаний КВЭК.');
                    }}
                  >
                    Добавить эталон
                  </button>
                </div>
              </div>
            )}

            {messages.map((m, i) => (
              <div key={i} className={'ai-msg ' + (m.role === 'user' ? 'ai-msg--user' : 'ai-msg--assistant')}>
                {m.provider && <div className="ai-msg__provider">{m.provider}</div>}
                {m.text}
                {m.citations && m.citations.length > 0 && (
                  <div
                    className="ai-msg__citations"
                    onCopy={(e) => e.preventDefault()}
                    onCut={(e) => e.preventDefault()}
                    onContextMenu={(e) => e.preventDefault()}
                  >
                    <strong>Выделено в документе:</strong>
                    {m.citations.map((c, ci) => (
                      <div key={ci} className="ai-msg__citation">
                        <b>{c.reason}:</b> «{c.snippet}»
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="muted-sm">Анализирую документ и подбираю фрагменты…</div>}
          </div>

          <div className="ai-workspace__composer">
            <div className="ai-workspace__input-row">
              <input
                className="input"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && void send()}
                placeholder="Уточнить по документу…"
              />
              <button type="button" className="btn btn--primary btn--sm" onClick={() => void send()} disabled={busy || !input.trim()}>
                Отправить
              </button>
            </div>
            <button type="button" className="btn btn--primary ai-workspace__footer-btn" onClick={handleFinish}>
              Завершить анализ и перейти к заключению КВЭК
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
