import { useEffect, useState } from 'react';
import {
  acceptApplication,
  approveConclusion,
  archiveApplication,
  autoRouteApplication,
  fetchApplicationDetail,
  fetchExperts,
  generateAuthorRef,
  generateConclusion,
  getFileDownloadUrl,
  getFileInlineUrl,
  previewFile,
  returnApplication,
  runAiAnalyze,
  setCommission,
  submitApplication,
  submitReview,
  uploadApplicationFile,
  withdrawApplication,
} from '../api/applications';
import {
  ApplicationDetail,
  CHECKBOX_OPTIONS,
  ExpertRegistryItem,
  UserInfo,
} from '../types/domain';
import { StatusBadge } from './StatusBadge';

const FILE_KIND_LABELS: Record<string, string> = {
  material: 'Материал к публикации',
  abstract_ru: 'Реферат на русском языке',
  author_ref_signed: 'Подписанная авторская справка (скан)',
  author_ref_generated: 'Авторская справка (Приложение № 1)',
  conclusion_pdf: 'Экспертное заключение (PDF)',
  conclusion_docx: 'Экспертное заключение (DOCX)',
};

export function ApplicationDetailModal({
  applicationId,
  user,
  onClose,
  onUpdated,
}: {
  applicationId: number;
  user: UserInfo;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [app, setApp] = useState<ApplicationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const [previewData, setPreviewData] = useState<{
    filename: string;
    extracted_text: string;
    inline_url: string | null;
  } | null>(null);

  // Secretary controls
  const [returnReason, setReturnReason] = useState('Отсутствует или некорректно оформлена авторская справка');
  const [returnComment, setReturnComment] = useState('');
  const [experts, setExperts] = useState<ExpertRegistryItem[]>([]);
  const [selectedExpertIds, setSelectedExpertIds] = useState<number[]>([]);
  const [reviewDeadline, setReviewDeadline] = useState('');
  const [routeNotes, setRouteNotes] = useState<string[]>([]);

  // Expert controls
  const [checkboxes, setCheckboxes] = useState<string[]>(['А', 'Б']);
  const [motivatedOpinion, setMotivatedOpinion] = useState('');
  const [decision, setDecision] = useState('approve');

  // Author re-upload
  const [extraFile, setExtraFile] = useState<File | null>(null);
  const [extraFileKind, setExtraFileKind] = useState('material');

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApplicationDetail(applicationId);
      setApp(data);
      setReviewDeadline(data.review_deadline || '');
      if (data.commission.length > 0) {
        setSelectedExpertIds(data.commission.map((c) => c.expert_id));
      }
      const myRev = data.reviews.find((r) => r.expert_id === user.id);
      if (myRev) {
        setCheckboxes(myRev.checkboxes);
        setMotivatedOpinion(myRev.motivated_opinion);
        setDecision(myRev.decision);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки карточки');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
    if (user.role === 'secretary') {
      fetchExperts()
        .then(setExperts)
        .catch(() => setExperts([]));
    }
  }, [applicationId]);

  const runAction = async (fn: () => Promise<ApplicationDetail>, msg?: string) => {
    setBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      const updated = await fn();
      setApp(updated);
      if (msg) setInfoMsg(msg);
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка выполнения операции');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async (fileId: number) => {
    if (!app) return;
    setError(null);
    try {
      const res = await previewFile(app.id, fileId);
      setPreviewData({
        filename: res.original_filename,
        extracted_text: res.extracted_text,
        inline_url: res.inline_url ? getFileInlineUrl(app.id, fileId) : null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка предпросмотра');
    }
  };

  const handleAutoRoutePreview = async (applyNow: boolean) => {
    if (!app) return;
    setBusy(true);
    setError(null);
    try {
      const res = await autoRouteApplication(app.id, applyNow, reviewDeadline || undefined);
      setRouteNotes(res.suggestion.notes);
      setSelectedExpertIds(res.suggestion.members.map((m) => m.expert_id));
      if (res.application) {
        setApp(res.application);
        setInfoMsg(`Комиссия сформирована (Маршрут ${res.suggestion.route}) и направлена на экспертизу.`);
        onUpdated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка автомаршрутизации');
    } finally {
      setBusy(false);
    }
  };

  const toggleExpert = (id: number) => {
    setSelectedExpertIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleCheckbox = (code: string) => {
    setCheckboxes((prev) =>
      prev.includes(code) ? prev.filter((x) => x !== code) : [...prev, code]
    );
  };

  const isExpertOrChair = user.role === 'expert' || user.role === 'chair';

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card">
        <div className="modal-card__head">
          <div>
            <span className="muted-sm">
              {app?.reg_number || `Заявка #${applicationId}`} · Маршрут {app?.route || '—'}
            </span>
            <h2 className="modal-card__title">{app?.title || 'Загрузка…'}</h2>
          </div>
          <button type="button" className="btn btn--secondary" onClick={onClose}>
            Закрыть
          </button>
        </div>

        {loading && <div className="app-state">Загрузка данных заявки…</div>}
        {error && <div className="alert alert--error">{error}</div>}
        {infoMsg && <div className="alert alert--ok">{infoMsg}</div>}

        {app && (
          <div className="modal-card__body">
            <div className="detail-meta">
              <div>
                <span className="muted-sm">Статус:</span>{' '}
                <StatusBadge
                  status={app.status}
                  isCritical={app.is_deadline_critical}
                  daysLeft={app.working_days_left}
                />
              </div>
              <div>
                <span className="muted-sm">Автор:</span> {app.author_name || `ID ${app.author_id}`}
              </div>
              <div>
                <span className="muted-sm">Соавторы:</span>{' '}
                {app.coauthors.length ? app.coauthors.join(', ') : '—'}
              </div>
              <div>
                <span className="muted-sm">Редакторы:</span>{' '}
                {app.editors.length ? app.editors.join(', ') : '—'}
              </div>
              <div>
                <span className="muted-sm">Направление:</span> {app.direction}
              </div>
              <div>
                <span className="muted-sm">Место и дата публикации:</span>{' '}
                {app.publication_place || '—'} · {app.publication_date} (осталось {app.working_days_left} раб. дн.)
              </div>
              <div>
                <span className="muted-sm">Язык / Объем:</span> {app.language.toUpperCase()} · {app.pages_count} л.
              </div>
              {app.is_student_work && (
                <div>
                  <span className="muted-sm">Научный руководитель:</span>{' '}
                  {app.supervisor_name || 'не указан'}
                </div>
              )}
            </div>

            {app.status === 'returned' && (
              <div className="alert alert--warn">
                <strong>Возвращено на доработку:</strong> {app.return_reason}
                {app.secretary_comment ? ` — ${app.secretary_comment}` : ''}
              </div>
            )}

            {/* Файлы */}
            <section className="detail-section">
              <div className="detail-section__head">
                <h3>Материалы и документы</h3>
                {isExpertOrChair && (
                  <span className="muted-sm">
                    Для эксперта доступен просмотр в браузере (скачивание исходных материалов ограничено)
                  </span>
                )}
              </div>
              {app.files.length === 0 ? (
                <p className="muted-sm">Файлы не прикреплены.</p>
              ) : (
                <ul className="file-list">
                  {app.files.map((f) => {
                    const isManuscript =
                      f.file_kind === 'material' || f.file_kind === 'abstract_ru';
                    const allowDownload = !(isExpertOrChair && isManuscript);
                    return (
                      <li key={f.id} className="file-list__item">
                        <div>
                          <strong>{f.original_filename}</strong>{' '}
                          <span className="muted-sm">
                            ({FILE_KIND_LABELS[f.file_kind] || f.file_kind}, v{f.version},{' '}
                            {Math.max(1, Math.round(f.size_bytes / 1024))} КБ)
                          </span>
                          {f.signed_by && (
                            <div className="muted-sm">
                              Подписано: {f.signed_by}
                            </div>
                          )}
                        </div>
                        <div className="file-list__actions">
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() => void handlePreview(f.id)}
                          >
                            Просмотр в браузере
                          </button>
                          {allowDownload && (
                            <a
                              href={getFileDownloadUrl(app.id, f.id)}
                              target="_blank"
                              rel="noreferrer"
                              className="btn btn--secondary btn--sm"
                            >
                              Скачать
                            </a>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {previewData && (
                <div className="preview-box">
                  <div className="preview-box__head">
                    <strong>Предпросмотр: {previewData.filename}</strong>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setPreviewData(null)}
                    >
                      Скрыть
                    </button>
                  </div>
                  {previewData.inline_url ? (
                    <iframe
                      title={previewData.filename}
                      src={previewData.inline_url}
                      className="preview-box__iframe"
                    />
                  ) : (
                    <pre className="preview-box__text">
                      {previewData.extracted_text || 'Текстовое содержимое не извлечено.'}
                    </pre>
                  )}
                </div>
              )}
            </section>

            {/* Действия Автора */}
            {user.role === 'author' && (app.status === 'draft' || app.status === 'returned') && (
              <section className="detail-section">
                <h3>Действия автора</h3>
                <div className="inline-upload">
                  <select
                    className="input"
                    value={extraFileKind}
                    onChange={(e) => setExtraFileKind(e.target.value)}
                  >
                    <option value="material">Материал</option>
                    <option value="abstract_ru">Реферат (RU)</option>
                    <option value="author_ref_signed">Авторская справка (скан)</option>
                  </select>
                  <input
                    type="file"
                    accept=".docx,.pdf,.doc,.txt"
                    onChange={(e) => setExtraFile(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={!extraFile || busy}
                    onClick={() => {
                      if (!extraFile) return;
                      void runAction(async () => {
                        await uploadApplicationFile(app.id, extraFileKind, extraFile);
                        setExtraFile(null);
                        return fetchApplicationDetail(app.id);
                      }, 'Файл загружен');
                    }}
                  >
                    Дозагрузить файл
                  </button>
                </div>
                <div className="panel__actions">
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => generateAuthorRef(app.id),
                        'Авторская справка сформирована (PDF + DOCX) и подписана.'
                      )
                    }
                  >
                    Сформировать и подписать справку
                  </button>
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(() => withdrawApplication(app.id), 'Заявка отозвана.')
                    }
                  >
                    Отозвать заявку
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => submitApplication(app.id),
                        'Заявка направлена секретарю КВЭК.'
                      )
                    }
                  >
                    Отправить на проверку
                  </button>
                </div>
              </section>
            )}

            {user.role === 'author' && app.status === 'pending' && (
              <div className="panel__actions">
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={busy}
                  onClick={() =>
                    void runAction(() => withdrawApplication(app.id), 'Заявка отозвана.')
                  }
                >
                  Отозвать заявку до приема секретарем
                </button>
              </div>
            )}

            {/* Действия Секретаря */}
            {user.role === 'secretary' && (
              <section className="detail-section">
                <h3>Управление заявкой (Секретарь КВЭК)</h3>

                {app.status === 'pending' && (
                  <div className="secretary-block">
                    <div className="panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () => acceptApplication(app.id),
                            'Заявка принята и зарегистрирована.'
                          )
                        }
                      >
                        Принять заявку и присвоить номер
                      </button>
                    </div>
                  </div>
                )}

                {['pending', 'accepted', 'reviews_collected', 'extra_review'].includes(app.status) && (
                  <div className="secretary-block">
                    <label className="field-label">Возврат на доработку</label>
                    <div className="form-grid">
                      <input
                        className="input"
                        value={returnReason}
                        onChange={(e) => setReturnReason(e.target.value)}
                        placeholder="Причина возврата"
                      />
                      <input
                        className="input"
                        value={returnComment}
                        onChange={(e) => setReturnComment(e.target.value)}
                        placeholder="Комментарий автору"
                      />
                    </div>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      style={{ marginTop: '0.5rem' }}
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => returnApplication(app.id, returnReason, returnComment),
                          'Заявка возвращена автору.'
                        )
                      }
                    >
                      Вернуть автору
                    </button>
                  </div>
                )}

                {['accepted', 'in_review', 'extra_review'].includes(app.status) && (
                  <div className="secretary-block">
                    <div className="detail-section__head">
                      <strong>Состав комиссии КВЭК (Маршрут {app.route})</strong>
                      <div className="panel__actions" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          disabled={busy}
                          onClick={() => void handleAutoRoutePreview(false)}
                        >
                          Подобрать состав
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          disabled={busy}
                          onClick={() => void handleAutoRoutePreview(true)}
                        >
                          Автоподбор и запуск экспертизы
                        </button>
                      </div>
                    </div>

                    {routeNotes.length > 0 && (
                      <div className="alert alert--ok">
                        {routeNotes.map((n, i) => (
                          <div key={i}>{n}</div>
                        ))}
                      </div>
                    )}

                    <div className="expert-picker">
                      {experts.map((exp) => (
                        <label key={exp.user_id} className="checkbox-label">
                          <input
                            type="checkbox"
                            checked={selectedExpertIds.includes(exp.user_id)}
                            onChange={() => toggleExpert(exp.user_id)}
                          />
                          <span>
                            {exp.full_name} ({exp.routes}, {exp.status})
                          </span>
                        </label>
                      ))}
                    </div>

                    <div className="inline-upload" style={{ marginTop: '0.5rem' }}>
                      <label className="field-label">Срок экспертизы:</label>
                      <input
                        type="date"
                        className="input"
                        value={reviewDeadline}
                        onChange={(e) => setReviewDeadline(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn--secondary"
                        disabled={busy}
                        onClick={() =>
                          void runAction(
                            () => setCommission(app.id, selectedExpertIds, reviewDeadline || undefined),
                            'Состав комиссии сохранен.'
                          )
                        }
                      >
                        Сохранить выбранный состав
                      </button>
                    </div>
                  </div>
                )}

                {['reviews_collected', 'extra_review'].includes(app.status) && (
                  <div className="panel__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => generateConclusion(app.id),
                          'Экспертное заключение (PDF и DOCX) сформировано и передано на подписание Председателю.'
                        )
                      }
                    >
                      Сформировать и зарегистрировать заключение
                    </button>
                  </div>
                )}

                {['approved', 'rejected'].includes(app.status) && (
                  <div className="panel__actions">
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() =>
                        void runAction(
                          () => archiveApplication(app.id),
                          'Заявка передана в архив и реестр.'
                        )
                      }
                    >
                      Передать в архив
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Назначенная комиссия */}
            {app.commission.length > 0 && (
              <section className="detail-section">
                <h3>Состав комиссии КВЭК</h3>
                <ul className="file-list">
                  {app.commission.map((c) => (
                    <li key={c.id} className="file-list__item">
                      <div>
                        <strong>{c.expert_name}</strong>{' '}
                        <span className="muted-sm">
                          ({c.role_in_commission === 'chair' ? 'Председатель КВЭК' : 'Член КВЭК'})
                        </span>
                        <div className="muted-sm">{c.assignment_reason}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* ИИ-подсветка и ссылки на списки контроля */}
            {(isExpertOrChair || user.role === 'secretary') && (
              <section className="detail-section">
                <div className="detail-section__head">
                  <div>
                    <h3>ИИ-подсветка рисков (вспомогательный инструмент)</h3>
                    <span className="muted-sm">
                      Поисковая система ФСТЭК:{' '}
                      <a href="https://www.ecguide.ru/" target="_blank" rel="noreferrer">
                        ecguide.ru
                      </a>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => runAiAnalyze(app.id),
                        'Автоматический анализ текста выполнен. Решение принимает эксперт.'
                      )
                    }
                  >
                    Запустить ИИ-анализ
                  </button>
                </div>

                {app.ai_highlights.length > 0 && (
                  <ul className="file-list">
                    {app.ai_highlights.map((h) => (
                      <li key={h.id} className={`ai-item ai-item--${h.severity}`}>
                        <div>
                          <strong>[{h.category}]</strong> {h.fragment}
                          <div className="muted-sm">{h.reason}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Мнения экспертов и форма экспертизы */}
            {app.reviews.length > 0 && (
              <section className="detail-section">
                <h3>Мнения экспертов ({app.reviews.length} / {Math.max(3, app.commission.length)})</h3>
                <ul className="file-list">
                  {app.reviews.map((r) => (
                    <li key={r.id} className="file-list__item">
                      <div>
                        <strong>{r.expert_name}</strong> — пункты: {r.checkboxes.join(', ')}
                        <div className="muted-sm">{r.motivated_opinion || 'Без комментария'}</div>
                      </div>
                      <span className="muted-sm">
                        {new Date(r.signed_at).toLocaleString('ru-RU')}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {isExpertOrChair && ['in_review', 'extra_review', 'reviews_collected'].includes(app.status) && (
              <section className="detail-section">
                <h3>Экспертная оценка (чек-боксы А–Ж)</h3>
                <div className="checkbox-list">
                  {CHECKBOX_OPTIONS.map((opt) => (
                    <label key={opt.code} className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={checkboxes.includes(opt.code)}
                        onChange={() => toggleCheckbox(opt.code)}
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>

                <div className="field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Мотивированное мнение эксперта</label>
                  <textarea
                    className="input"
                    rows={3}
                    value={motivatedOpinion}
                    onChange={(e) => setMotivatedOpinion(e.target.value)}
                    placeholder="Обоснование выбранных формулировок…"
                  />
                </div>

                <div className="inline-upload" style={{ marginTop: '0.75rem' }}>
                  <select
                    className="input"
                    value={decision}
                    onChange={(e) => setDecision(e.target.value)}
                  >
                    <option value="approve">Одобрить публикацию</option>
                    <option value="extra_review">Направить на доп. экспертизу</option>
                    <option value="return_to_author">Вернуть автору</option>
                    <option value="reject">Запретить публикацию</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => submitReview(app.id, checkboxes, motivatedOpinion, decision),
                        'Экспертное мнение подписано и сохранено.'
                      )
                    }
                  >
                    Подписать экспертное мнение
                  </button>
                </div>
              </section>
            )}

            {user.role === 'chair' && app.status === 'on_signing' && (
              <section className="detail-section">
                <h3>Утверждение итогового заключения (Председатель КВЭК)</h3>
                <pre className="preview-box__text">{app.conclusion_text}</pre>
                <div className="panel__actions">
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => approveConclusion(app.id),
                        'Итоговое экспертное заключение утверждено.'
                      )
                    }
                  >
                    Утвердить итоговое заключение
                  </button>
                </div>
              </section>
            )}

            {app.conclusion_text && app.status !== 'on_signing' && (
              <section className="detail-section">
                <h3>Экспертное заключение {app.conclusion_reg_number}</h3>
                <pre className="preview-box__text">{app.conclusion_text}</pre>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
