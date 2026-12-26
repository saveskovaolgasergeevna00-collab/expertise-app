import { useEffect, useState } from 'react';
import {
  acceptApplication,
  approveConclusion,
  archiveApplication,
  autoRouteApplication,
  fetchApplicationDetail,
  fetchDirectories,
  fetchExperts,
  generateAuthorRef,
  generateConclusion,
  getFileDownloadUrl,
  getFileInlineUrl,
  previewFile,
  returnApplication,
  setCommission,
  submitApplication,
  submitReview,
  updateApplication,
  updateApplicationDirection,
  uploadApplicationFile,
  withdrawApplication,
} from '../api/applications';
import {
  ApplicationDetail,
  ApplicationStatus,
  CHECKBOX_OPTIONS,
  DirectoryItemInfo,
  ExpertRegistryItem,
  UserInfo,
} from '../types/domain';
import { ProtectedDocumentViewer } from './ProtectedDocumentViewer';
import { AiDocumentWorkspace } from './AiDocumentWorkspace';
import { StatusBadge } from './StatusBadge';

const FILE_KIND_LABELS: Record<string, string> = {
  material: 'Материал к публикации',
  abstract_ru: 'Реферат на русском языке',
  author_ref_signed: 'Подписанная авторская справка (скан)',
  author_ref_pdf: 'Авторская справка (PDF)',
  author_ref_docx: 'Авторская справка (DOCX)',
  author_ref_generated: 'Авторская справка (Приложение № 1)',
  conclusion_pdf: 'Экспертное заключение (PDF)',
  conclusion_docx: 'Экспертное заключение (DOCX)',
};

const CONCLUSION_DECISIONS: Record<string, string> = {
  approved: 'Комиссия рекомендует разрешить публикацию',
  rejected: 'Открытая публикация запрещена',
  extra_review: 'Требуется дополнительная экспертиза',
  returned: 'Материал нужно вернуть автору на доработку',
};

const WORKFLOW_STAGES: Array<{ key: string; label: string }> = [
  { key: 'pending', label: '1. Подача' },
  { key: 'accepted', label: '2. Проверка' },
  { key: 'in_review', label: '3. Экспертиза' },
  { key: 'reviews_collected', label: '4. Мнения собраны' },
  { key: 'on_signing', label: '5. Заключение' },
  { key: 'approved', label: '6. Утверждено' },
  { key: 'archived', label: '7. Архив' },
];

function getStageIndex(status: ApplicationStatus): number {
  switch (status) {
    case 'draft':
    case 'returned':
    case 'withdrawn':
      return -1;
    case 'pending':
      return 0;
    case 'accepted':
      return 1;
    case 'in_review':
    case 'extra_review':
      return 2;
    case 'reviews_collected':
      return 3;
    case 'on_signing':
      return 4;
    case 'approved':
    case 'rejected':
      return 5;
    case 'archived':
      return 6;
    default:
      return 0;
  }
}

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
  const [aiSplitOpen, setAiSplitOpen] = useState(false);

  const [previewData, setPreviewData] = useState<{
    fileId: number;
    filename: string;
    extracted_text: string;
    inline_url: string | null;
    protected: boolean;
    watermark: string;
  } | null>(null);

  // Secretary controls
  const [returnReasons, setReturnReasons] = useState<DirectoryItemInfo[]>([]);
  const [returnReason, setReturnReason] = useState('');
  const [returnComment, setReturnComment] = useState('');
  const [experts, setExperts] = useState<ExpertRegistryItem[]>([]);
  const [directions, setDirections] = useState<DirectoryItemInfo[]>([]);
  const [selectedDirection, setSelectedDirection] = useState('');
  const [selectedExpertIds, setSelectedExpertIds] = useState<number[]>([]);
  const [reviewDeadline, setReviewDeadline] = useState('');
  const [routeNotes, setRouteNotes] = useState<string[]>([]);

  // Author edit controls
  const [editTitle, setEditTitle] = useState('');
  const [editPubDate, setEditPubDate] = useState('');
  const [editPubPlace, setEditPubPlace] = useState('');
  const [editCoauthors, setEditCoauthors] = useState('');
  const [editEditors, setEditEditors] = useState('');
  const [editSupervisor, setEditSupervisor] = useState('');

  // Expert controls
  const [checkboxes, setCheckboxes] = useState<string[]>(['А', 'Б']);
  const [formulas, setFormulas] = useState(CHECKBOX_OPTIONS);
  const [motivatedOpinion, setMotivatedOpinion] = useState('');
  const decision = checkboxes.includes('В') ? 'reject'
    : checkboxes.includes('Д') ? 'extra_review'
    : checkboxes.includes('Ж') ? 'return_to_author'
    : 'approve';

  // Author re-upload
  const [extraFile, setExtraFile] = useState<File | null>(null);
  const [extraFileKind, setExtraFileKind] = useState('material');

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchApplicationDetail(applicationId);
      setApp(data);
      setSelectedDirection(data.direction);
      setEditTitle(data.title);
      setEditPubDate(data.publication_date);
      setEditPubPlace(data.publication_place);
      setEditCoauthors(data.coauthors.join(', '));
      setEditEditors(data.editors.join(', '));
      setEditSupervisor(data.supervisor_name || '');
      setReviewDeadline(data.review_deadline || '');
      setSelectedExpertIds(data.commission.map((c) => c.expert_id));
      const myRev = data.reviews.find((r) => r.expert_id === user.id);
      if (myRev) {
        setCheckboxes(myRev.checkboxes);
        setMotivatedOpinion(myRev.motivated_opinion);
      } else {
        setCheckboxes(['А', 'Б']);
        setMotivatedOpinion('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки карточки');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPreviewData(null);
    setRouteNotes([]);
    setInfoMsg(null);
    setError(null);
    void loadDetail();

    if (user.role === 'secretary') {
      fetchExperts()
        .then(setExperts)
        .catch(() => setExperts([]));
      fetchDirectories('return_reason')
        .then((items) => {
          const active = items.filter((d) => d.is_active);
          setReturnReasons(active);
          if (active.length > 0) setReturnReason(active[0].name);
        })
        .catch(() => setReturnReasons([]));
    }

    if (user.role === 'expert' || user.role === 'chair') {
      fetchDirectories('checkbox_formula')
        .then((items) => {
          const options = CHECKBOX_OPTIONS.flatMap((opt) => {
            const item = items.find((entry) => entry.code === opt.code);
            if (!item) return [opt];
            return item.is_active ? [{ code: item.code, label: item.name }] : [];
          });
          setFormulas(options);
          setCheckboxes((codes) => codes.filter((code) => options.some((opt) => opt.code === code)));
        })
        .catch(() => setError('Не удалось загрузить формулировки экспертизы.'));
    }

    fetchDirectories('direction')
      .then((items) => setDirections(items.filter((d) => d.is_active)))
      .catch(() => setDirections([]));
  }, [applicationId]);

  const runAction = async (fn: () => Promise<ApplicationDetail>, msg?: string) => {
    setBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      const updated = await fn();
      setApp(updated);
      setSelectedDirection(updated.direction);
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
      const isExpertManuscript =
        isExpertOrChair &&
        (res.file_kind === 'material' || res.file_kind === 'abstract_ru');
      const isProtected = res.protected ?? isExpertManuscript;
      setPreviewData({
        fileId,
        filename: res.original_filename,
        extracted_text: res.extracted_text,
        inline_url: !isProtected && res.inline_url ? getFileInlineUrl(app.id, fileId) : null,
        protected: isProtected,
        watermark: res.watermark || `${user.full_name} · ${user.login}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка предпросмотра');
    }
  };

  const getNewTabPreviewUrl = (appId: number, fileId: number) =>
    `/?view=preview&appId=${appId}&fileId=${fileId}`;

  const handleAutoRoutePreview = async (applyNow: boolean) => {
    if (!app) return;
    setBusy(true);
    setError(null);
    setInfoMsg(null);
    try {
      const res = await autoRouteApplication(
        app.id,
        applyNow,
        reviewDeadline || undefined,
        app.status === 'accepted' ? selectedDirection || undefined : undefined
      );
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

  const hasFormula = (code: string) => formulas.some((opt) => opt.code === code);
  const toggleCheckbox = (code: string) => {
    if (checkboxes.includes(code)) {
      setCheckboxes(checkboxes.filter((item) => item !== code));
      return;
    }
    const excluded: Record<string, string[]> = {
      А: ['В'],
      Б: ['Г', 'Д'],
      В: ['А', 'Д', 'Ж'],
      Г: ['Б'],
      Д: ['Б', 'В', 'Ж'],
      Ж: ['В', 'Д'],
    };
    setCheckboxes([...checkboxes.filter((item) => !excluded[code]?.includes(item)), code]);
  };

  const changeDecision = (value: string) => {
    const codes: Record<string, string> = { reject: 'В', extra_review: 'Д', return_to_author: 'Ж' };
    const code = codes[value];
    if (code) {
      toggleCheckbox(code);
      return;
    }
    const remaining = checkboxes.filter((item) => !['В', 'Д', 'Ж'].includes(item));
    setCheckboxes(remaining.length ? remaining : ['А', 'Б'].filter(hasFormula));
  };

  const isOwnApplication = app?.author_id === user.id;
  const isExpertOrChair = !isOwnApplication && (user.role === 'expert' || user.role === 'chair');
  const canChangeDirection = app?.status === 'pending' || app?.status === 'accepted';
  const canAssignCommission = app?.status === 'accepted' || app?.status === 'in_review' || app?.status === 'extra_review';
  const isAssignedToMe = isExpertOrChair && app?.commission.some((member) => member.expert_id === user.id);

  const canRepeatReview = isOwnApplication && (
    app?.status === 'approved' || (app?.status === 'archived' && app.conclusion_decision === 'approved')
  );
  const stageIndex = app ? getStageIndex(app.status) : -1;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      {aiSplitOpen && app && (
        <AiDocumentWorkspace
          appId={app.id}
          user={user}
          onClose={() => setAiSplitOpen(false)}
          onProceedToVerdict={() => {
            setAiSplitOpen(false);
            setTimeout(() => document.querySelector('.modal-card')?.scrollTo({ top: 99999, behavior: 'smooth' }), 80);
          }}
        />
      )}
      <div className="modal-card">
        <div className="modal-card__head">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {isAssignedToMe && (
              <button type="button" className="btn btn--primary btn--sm" style={{ alignSelf: 'flex-start' }} onClick={() => setAiSplitOpen(true)}>
                🤖 Совмещённый просмотр документа + ИИ
              </button>
            )}
            <span className="muted-sm">
              {app?.reg_number || `Заявка #${applicationId}`} · Маршрут {app?.route || '—'}
            </span>
            <h2 className="modal-card__title">{app?.title || 'Загрузка…'}</h2>
          </div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onClose}>
            Закрыть
          </button>
        </div>

        {loading && <div className="app-state">Загрузка данных заявки…</div>}
        {error && <div className="alert alert--error">{error}</div>}
        {infoMsg && <div className="alert alert--ok">{infoMsg}</div>}

        {app && (
          <div className="modal-card__body">
            {/* Сквозная шкала этапов */}
            {stageIndex >= 0 && (
              <div className="stepper" aria-label="Этапы экспертизы">
                {WORKFLOW_STAGES.map((st, idx) => (
                  <div
                    key={st.key}
                    className={`stepper__item${
                      idx < stageIndex
                        ? ' stepper__item--done'
                        : idx === stageIndex
                          ? ' stepper__item--current'
                          : ''
                    }`}
                  >
                    {st.label}
                  </div>
                ))}
              </div>
            )}


            {app.status === 'extra_review' && (
              <div className="alert" style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', marginTop: 10 }}>
                <strong>Шаг 05 Инструкции — Направление на внешнюю экспертизу (**):</strong>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                  При отсутствии единого мнения комиссии отв. автор готовит служебную записку (СЗ) у руководителя проекта/НЦ и загружает в СЭД «Тесса» (Прочие СЗ). Согласующие: <b>ПО (Векуа А.Б.) → ФЭУ (Моор Ю.А.) → получатель ЦИСПТ (Денисенко Наталья Дмитриевна)</b>.
                </div>
              </div>
            )}

            {canRepeatReview && (
              <div style={{ marginTop: 10, padding: '10px 12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12.5, color: '#334155' }}>
                  <b>(!) По Инструкции КВЭК:</b> если после получения ЭЗ материалы существенно изменились по сути и содержанию, требуется повторная экспертиза.
                </span>
                <button
                  type="button"
                  className="btn btn--secondary btn--sm"
                  onClick={async () => {
                    const csrf = document.cookie.split('; ').find((r) => r.startsWith('sirius_csrf='))?.split('=')[1] || '';
                    const res = await fetch('/api/applications', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                      body: JSON.stringify({
                        title: `${app.title} (новая редакция)`,
                        title_ru: app.title_ru,
                        material_type: app.material_type,
                        coauthors: app.coauthors,
                        editors: app.editors,
                        publication_place: app.publication_place,
                        publication_date: app.publication_date,
                        language: app.language,
                        direction: app.direction,
                        pages_count: app.pages_count,
                        is_student_work: app.is_student_work,
                        supervisor_name: app.supervisor_name,
                      }),
                    });
                    if (res.ok) {
                      alert('Создан новый черновик для повторной экспертизы! Прикрепите обновлённый файл материала и отправьте заявку.');
                      window.location.reload();
                    } else {
                      alert('Не удалось создать повторную заявку (проверьте срок 15 рабочих дней).');
                    }
                  }}
                >
                  🔄 Подать на повторную экспертизу
                </button>
              </div>
            )}


            {app.status === 'on_signing' && (
              <div className="alert alert--ok" style={{ marginTop: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span>
                  <strong>{CONCLUSION_DECISIONS[app.conclusion_decision || ''] || 'Заключение сформировано'}</strong>
                  {' · '}Мнения экспертов ({app.reviews.length} / {app.commission.length}).
                  Заключение передано на утверждение председателю КВЭК.
                </span>
              </div>
            )}

            <div className="detail-meta">
              <div>
                <span className="muted-sm">Статус:</span>{' '}
                <StatusBadge
                  status={app.status}
                  isCritical={app.is_deadline_critical}
                  daysLeft={app.working_days_left}
                />
              </div>
              {app.submitted_at && (
                <div>
                  <span className="muted-sm">Дата подачи:</span> {new Date(app.submitted_at).toLocaleString('ru-RU')}
                </div>
              )}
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
                {app.publication_place || '—'} · {app.publication_date} (осталось {app.working_days_left} р.д.)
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
                    Для эксперта доступен защищенный просмотр (копирование, печать и скачивание исходных материалов ограничены)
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
                        <div className="file-list__info">
                          <strong>{f.original_filename}</strong>{' '}
                          <span className="muted-sm">
                            ({FILE_KIND_LABELS[f.file_kind] || f.file_kind}, v{f.version},{' '}
                            {Math.max(1, Math.round(f.size_bytes / 1024))} КБ)
                          </span>
                          {f.signed_by && (
                            <div className="muted-sm">Подписано: {f.signed_by}</div>
                          )}
                        </div>
                        <div className="file-list__actions">
                          <a
                            href={getNewTabPreviewUrl(app.id, f.id)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn--primary btn--sm"
                          >
                            В отдельной вкладке ↗
                          </a>
                          <button
                            type="button"
                            className="btn btn--secondary btn--sm"
                            onClick={() => void handlePreview(f.id)}
                          >
                            Просмотр здесь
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
                    <div className="preview-box__title">
                      <strong>Предпросмотр: {previewData.filename}</strong>
                      {previewData.protected && (
                        <span className="badge badge--returned">
                          Защищено от копирования
                        </span>
                      )}
                    </div>
                    <div className="file-list__actions">
                      <a
                        href={getNewTabPreviewUrl(app.id, previewData.fileId)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn--primary btn--sm"
                      >
                        На весь экран ↗
                      </a>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        onClick={() => setPreviewData(null)}
                      >
                        Скрыть
                      </button>
                    </div>
                  </div>
                  {previewData.protected ? (
                    <ProtectedDocumentViewer
                      text={previewData.extracted_text}
                      watermarkText={previewData.watermark}
                      fontSize={14}
                    />
                  ) : previewData.inline_url ? (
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
            {isOwnApplication && (app.status === 'draft' || app.status === 'returned') && (
              <section className="detail-section">
                <h3>Редактирование и отправка (Автор)</h3>
                <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
                  <div className="field field--full">
                    <label className="field-label">Название материала</label>
                    <input className="input" value={editTitle} onChange={(e) => setEditTitle(e.target.value)} />
                  </div>
                  <div className="field">
                    <label className="field-label">Место публикации</label>
                    <input className="input" value={editPubPlace} onChange={(e) => setEditPubPlace(e.target.value)} />
                  </div>
                  <div className="field">
                    <label className="field-label">Дата публикации</label>
                    <input type="date" className="input" value={editPubDate} onChange={(e) => setEditPubDate(e.target.value)} />
                  </div>
                  <div className="field field--full">
                    <label className="field-label">Соавторы (через запятую)</label>
                    <input className="input" value={editCoauthors} onChange={(e) => setEditCoauthors(e.target.value)} />
                  </div>
                  <div className="field field--full">
                    <label className="field-label">Редакторы (через запятую)</label>
                    <input className="input" value={editEditors} onChange={(e) => setEditEditors(e.target.value)} />
                  </div>
                  {app.is_student_work && (
                    <div className="field field--full">
                      <label className="field-label">ФИО научного руководителя</label>
                      <input className="input" value={editSupervisor} onChange={(e) => setEditSupervisor(e.target.value)} />
                    </div>
                  )}
                </div>
                <div className="panel__actions" style={{ marginTop: 0, marginBottom: '0.75rem' }}>
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () =>
                          updateApplication(app.id, {
                            title: editTitle,
                            publication_date: editPubDate,
                            publication_place: editPubPlace,
                            coauthors: editCoauthors.split(',').map((s) => s.trim()).filter(Boolean),
                            editors: editEditors.split(',').map((s) => s.trim()).filter(Boolean),
                            supervisor_name: app.is_student_work ? editSupervisor.trim() : undefined,
                          }),
                        'Данные заявки сохранены.'
                      )
                    }
                  >
                    Сохранить изменения
                  </button>
                </div>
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
                    accept={extraFileKind === 'author_ref_signed' ? '.pdf,.docx' : '.docx,.pdf,.doc,.txt'}
                    onChange={(e) => setExtraFile(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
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
                    Сформировать справку
                  </button>
                  {!app.accepted_at && (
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
                  )}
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

            {isOwnApplication && app.status === 'pending' && !app.accepted_at && (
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
                    <div className="panel__actions" style={{ marginTop: 0 }}>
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
                      {returnReasons.length > 0 ? (
                        <select
                          className="input"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                        >
                          {returnReasons.map((r) => (
                            <option key={r.code} value={r.name}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          className="input"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          placeholder="Причина возврата"
                        />
                      )}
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

                {(canChangeDirection || canAssignCommission) && (
                  <div className="secretary-block">
                    <div className="detail-section__head">
                      <strong>Направление и состав комиссии КВЭК (Маршрут {app.route})</strong>
                      <div className="panel__actions" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          className="btn btn--secondary btn--sm"
                          disabled={busy || !canAssignCommission}
                          onClick={() => void handleAutoRoutePreview(false)}
                        >
                          Подобрать состав
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary btn--sm"
                          disabled={busy || !canAssignCommission}
                          onClick={() => void handleAutoRoutePreview(true)}
                        >
                          Автоподбор и запуск экспертизы
                        </button>
                      </div>
                    </div>

                    <div className="inline-upload" style={{ marginBottom: '0.65rem' }}>
                      <label className="field-label">Направление (определяет секретарь):</label>
                      <select
                        className="input"
                        disabled={busy || !canChangeDirection}
                        value={selectedDirection}
                        onChange={(e) => setSelectedDirection(e.target.value)}
                      >
                        {(directions.length ? directions : [{ code: 'DEFAULT', name: app.direction }]).map((d) => (
                          <option key={d.code} value={d.name}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={busy || !selectedDirection || !canChangeDirection}
                        onClick={() =>
                          void runAction(
                            () => updateApplicationDirection(app.id, selectedDirection),
                            'Направление обновлено, маршрут А/Б пересчитан.'
                          )
                        }
                      >
                        Применить направление
                      </button>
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
                            disabled={
                              busy || !canAssignCommission ||
                              (!selectedExpertIds.includes(exp.user_id) && (!exp.is_active || exp.status !== 'available'))
                            }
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
                        disabled={busy || !canAssignCommission}
                        value={reviewDeadline}
                        onChange={(e) => setReviewDeadline(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn--secondary btn--sm"
                        disabled={busy || !canAssignCommission}
                        onClick={() =>
                          void runAction(
                            () =>
                              setCommission(
                                app.id,
                                selectedExpertIds,
                                reviewDeadline || undefined,
                                app.status === 'accepted' ? selectedDirection || undefined : undefined
                              ),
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

            {/* Справочные ссылки для эксперта */}
            {isExpertOrChair && (
              <section className="detail-section">
                <h3>Справочные ресурсы экспортного контроля</h3>
                <div className="muted-sm">
                  Для проверки сведений используйте:{' '}
                  <a href="https://www.ecguide.ru/" target="_blank" rel="noreferrer">
                    Поисковая система ФСТЭК (ecguide.ru) ↗
                  </a>{' '}
                  ·{' '}
                  <a href="https://fstec.ru/" target="_blank" rel="noreferrer">
                    Списки контролируемых товаров и технологий ФСТЭК России ↗
                  </a>
                </div>
              </section>
            )}

            {/* Мнения экспертов */}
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

            {isAssignedToMe && ['in_review', 'extra_review', 'reviews_collected'].includes(app.status) && (
              <section className="detail-section">
                <h3>Экспертная оценка (чек-боксы А–Ж)</h3>
                <div className="checkbox-list">
                  {formulas.map((opt) => (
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
                  <label className="field-label">Предпросмотр автоформируемого текста заключения</label>
                  <pre className="preview-box__text">
                    {checkboxes.length === 0
                      ? 'Выберите хотя бы один пункт А–Ж.'
                      : formulas.filter((o) => checkboxes.includes(o.code))
                          .map((o) => o.label)
                          .join('\n') +
                        (motivatedOpinion.trim()
                          ? `\n\nМотивированное мнение: ${motivatedOpinion.trim()}`
                          : '')}
                  </pre>
                </div>

                <div className="field" style={{ marginTop: '0.75rem' }}>
                  <label className="field-label">Мотивированное мнение эксперта *</label>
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
                    onChange={(e) => changeDecision(e.target.value)}
                  >
                    <option value="approve">Одобрить публикацию</option>
                    <option value="extra_review" disabled={!hasFormula('Д')}>Направить на доп. экспертизу</option>
                    <option value="return_to_author" disabled={!hasFormula('Ж')}>Вернуть автору</option>
                    <option value="reject" disabled={!hasFormula('В')}>Запретить публикацию</option>
                  </select>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy || !checkboxes.length || !checkboxes.every(hasFormula) || !motivatedOpinion.trim()}
                    onClick={async () => {
                      setBusy(true);
                      setError(null);
                      try {
                        await submitReview(app.id, checkboxes, motivatedOpinion, decision);
                        onUpdated();
                        onClose();
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Ошибка сохранения экспертного мнения');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Подписать экспертное мнение
                  </button>
                </div>
              </section>
            )}

            {isAssignedToMe && user.role === 'chair' && app.status === 'on_signing' && (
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
