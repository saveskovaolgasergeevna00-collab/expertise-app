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
  CHECKBOX_OPTIONS,
  DirectoryItemInfo,
  EXPERT_STATUS_LABELS,
  ExpertRegistryItem,
  UserInfo,
} from '../types/domain';
import { ConfirmDialog } from './ConfirmDialog';
import { ExpertStatusesBar } from './ExpertStatusesBar';
import { ProtectedDocumentViewer } from './ProtectedDocumentViewer';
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

type ModalTab = 'overview' | 'commission' | 'review' | 'manage' | 'conclusion';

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
  const [activeTab, setActiveTab] = useState<ModalTab>('overview');
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    danger?: boolean;
    onConfirm: () => Promise<void>;
  } | null>(null);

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
      setSelectedDirection(data.direction);
      setEditTitle(data.title);
      setEditPubDate(data.publication_date);
      setEditPubPlace(data.publication_place);
      setEditCoauthors(data.coauthors.join(', '));
      setReviewDeadline(data.review_deadline || '');
      setSelectedExpertIds(data.commission.map((c) => c.expert_id));
      const myRev = data.reviews.find((r) => r.expert_id === user.id);
      if (myRev) {
        setCheckboxes(myRev.checkboxes);
        setMotivatedOpinion(myRev.motivated_opinion);
        setDecision(myRev.decision);
      } else {
        setCheckboxes(['А', 'Б']);
        setMotivatedOpinion('');
        setDecision('approve');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки карточки');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setActiveTab('overview');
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
      const isProtected = Boolean(res.protected || isExpertManuscript);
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
        selectedDirection || undefined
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

  const toggleCheckbox = (code: string) => {
    setCheckboxes((prev) => {
      const exists = prev.includes(code);
      let next = exists ? prev.filter((c) => c !== code) : [...prev, code];

      // Взаимоисключающие формулировки по ТЗ
      if (!exists) {
        if (code === 'А') next = next.filter((c) => c !== 'В');
        if (code === 'В') {
          next = next.filter((c) => c !== 'А');
          setDecision('reject');
        }
        if (code === 'Б') next = next.filter((c) => c !== 'Г' && c !== 'Д');
        if (code === 'Г' || code === 'Д') next = next.filter((c) => c !== 'Б');
        if (code === 'Д') setDecision('extra_review');
        if (code === 'Ж') setDecision('return_to_author');
      }
      return next;
    });
  };

  const isSecretary = user.role === 'secretary';
  const isChair = user.role === 'chair';
  const isOwnApplication = Boolean(app && app.author_id === user.id);
  const isExpertOrChair = (user.role === 'expert' || isChair) && !isOwnApplication;

  const hasCommissionTab = Boolean(app && (app.commission.length > 0 || app.reviews.length > 0));
  const hasReviewTab = Boolean(
    app &&
      ((isExpertOrChair && ['in_review', 'extra_review', 'reviews_collected'].includes(app.status)) ||
        (isChair && !isOwnApplication && app.status === 'on_signing'))
  );
  const hasManageTab = Boolean(app && isSecretary);
  const hasConclusionTab = Boolean(app && app.conclusion_text && app.status !== 'on_signing');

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
          <button type="button" className="btn btn--secondary btn--sm" onClick={onClose}>
            Закрыть
          </button>
        </div>

        {loading && <div className="app-state">Загрузка данных заявки…</div>}
        {error && <div className="alert alert--error">{error}</div>}
        {infoMsg && <div className="alert alert--ok">{infoMsg}</div>}

        {app && (
          <div className="modal-card__body">
            <div className="tabs" role="tablist">
              <button
                type="button"
                className={`tab${activeTab === 'overview' ? ' tab--active' : ''}`}
                onClick={() => setActiveTab('overview')}
              >
                Обзор и файлы ({app.files.length})
              </button>
              {hasCommissionTab && (
                <button
                  type="button"
                  className={`tab${activeTab === 'commission' ? ' tab--active' : ''}`}
                  onClick={() => setActiveTab('commission')}
                >
                  Комиссия и мнения ({app.reviews.length}/{Math.max(3, app.commission.length)})
                </button>
              )}
              {hasReviewTab && (
                <button
                  type="button"
                  className={`tab${activeTab === 'review' ? ' tab--active' : ''}`}
                  onClick={() => setActiveTab('review')}
                >
                  {isChair && app.status === 'on_signing' ? 'Утверждение' : 'Экспертиза (А–Ж)'}
                </button>
              )}
              {hasManageTab && (
                <button
                  type="button"
                  className={`tab${activeTab === 'manage' ? ' tab--active' : ''}`}
                  onClick={() => setActiveTab('manage')}
                >
                  Управление КВЭК
                </button>
              )}
              {hasConclusionTab && (
                <button
                  type="button"
                  className={`tab${activeTab === 'conclusion' ? ' tab--active' : ''}`}
                  onClick={() => setActiveTab('conclusion')}
                >
                  Заключение
                </button>
              )}
            </div>

            {activeTab === 'overview' && (
              <>
                {isOwnApplication && (user.role === 'expert' || user.role === 'chair') && (
                  <div className="alert alert--ok" style={{ marginTop: 0 }}>
                    Это ваша собственная заявка как автора. Автоматическое назначение вас экспертом и самоэкспертиза <strong>заблокированы системой</strong>.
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

            {app.expert_statuses && app.expert_statuses.length > 0 && (
              <div style={{ marginTop: '0.65rem' }}>
                <ExpertStatusesBar statuses={app.expert_statuses} />
              </div>
            )}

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

            {/* Действия Автора (включая совмещение ролей эксперта/председателя/секретаря) */}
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
                </div>
                <div className="panel__actions" style={{ marginTop: 0, marginBottom: '0.75rem' }}>
                  <button
                    type="button"
                    className="btn btn--primary btn--sm"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () =>
                          updateApplication(app.id, {
                            title: editTitle,
                            publication_date: editPubDate,
                            publication_place: editPubPlace,
                            coauthors: editCoauthors.split(',').map((s) => s.trim()).filter(Boolean),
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
                    accept=".docx,.pdf,.doc,.txt"
                    onChange={(e) => setExtraFile(e.target.files?.[0] || null)}
                  />
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    disabled={!extraFile || busy}
                    onClick={() => {
                      if (!extraFile) return;
                      void runAction(async () => {
                        await uploadApplicationFile(app.id, extraFileKind, extraFile, {
                          autoRename: true,
                        });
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
                  <button
                    type="button"
                    className="btn btn--secondary"
                    disabled={busy}
                    onClick={() =>
                      setConfirmState({
                        title: 'Отозвать заявку?',
                        message: 'Заявка будет переведена в статус «Отозвана» и снята с рассмотрения.',
                        confirmLabel: 'Отозвать заявку',
                        danger: true,
                        onConfirm: () => runAction(() => withdrawApplication(app.id), 'Заявка отозвана.'),
                      })
                    }
                  >
                    Отозвать заявку
                  </button>
                  <button
                    type="button"
                    className="btn btn--primary"
                    disabled={busy}
                    onClick={() =>
                      setConfirmState({
                        title: 'Отправить заявку на проверку?',
                        message: 'После отправки заявка поступит секретарю КВЭК для проверки комплектности и назначения комиссии.',
                        confirmLabel: 'Отправить на проверку',
                        onConfirm: () =>
                          runAction(
                            () => submitApplication(app.id),
                            'Заявка направлена секретарю КВЭК.'
                          ),
                      })
                    }
                  >
                    Отправить на проверку
                  </button>
                </div>
              </section>
            )}

            {isOwnApplication && app.status === 'pending' && (
              <div className="panel__actions">
                <button
                  type="button"
                  className="btn btn--secondary"
                  disabled={busy}
                  onClick={() =>
                    setConfirmState({
                      title: 'Отозвать заявку?',
                      message: 'Заявка будет отозвана до приёма секретарём КВЭК.',
                      confirmLabel: 'Отозвать заявку',
                      danger: true,
                      onConfirm: () => runAction(() => withdrawApplication(app.id), 'Заявка отозвана.'),
                    })
                  }
                >
                  Отозвать заявку до приема секретарем
                </button>
              </div>
            )}
              </>
            )}

            {/* Действия Секретаря */}
            {activeTab === 'manage' && isSecretary && (
              <section className="detail-section" style={{ borderTop: 'none', paddingTop: 0 }}>
                <h3>Управление заявкой (Секретарь КВЭК)</h3>

                {app.status === 'pending' && (
                  <div className="secretary-block">
                    <div className="detail-section__head" style={{ marginBottom: 0 }}>
                      <span className="muted-sm">
                        Сначала примите заявку (присвоение номера ЭК), после чего откроется назначение комиссии КВЭК.
                      </span>
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            title: 'Принять заявку и присвоить номер?',
                            message: 'Заявка перейдёт в статус «Принята», будет присвоен регистрационный номер ЭК и открыто формирование комиссии.',
                            confirmLabel: 'Принять заявку',
                            onConfirm: () =>
                              runAction(
                                () => acceptApplication(app.id),
                                'Заявка принята и зарегистрирована.'
                              ),
                          })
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
                      className="btn btn--danger btn--sm"
                      style={{ marginTop: '0.5rem' }}
                      disabled={busy}
                      onClick={() =>
                        setConfirmState({
                          title: 'Вернуть заявку автору?',
                          message: `Заявка будет переведена в статус «Возвращена на доработку» с причиной: «${returnReason}».`,
                          confirmLabel: 'Вернуть автору',
                          danger: true,
                          onConfirm: () =>
                            runAction(
                              () => returnApplication(app.id, returnReason, returnComment),
                              'Заявка возвращена автору.'
                            ),
                        })
                      }
                    >
                      Вернуть автору
                    </button>
                  </div>
                )}

                {['accepted', 'in_review', 'extra_review'].includes(app.status) && (
                  <div className="secretary-block">
                    <div className="detail-section__head">
                      <strong>Направление и состав комиссии КВЭК (Маршрут {app.route})</strong>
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
                          onClick={() =>
                            setConfirmState({
                              title: 'Запустить экспертизу по автоподбору?',
                              message: 'Будет автоматически сформирована комиссия КВЭК с учётом отпусков/больничных и конфликта интересов, а заявка перейдёт в статус «На экспертизе».',
                              confirmLabel: 'Запустить экспертизу',
                              onConfirm: () => handleAutoRoutePreview(true),
                            })
                          }
                        >
                          Автоподбор и запуск экспертизы
                        </button>
                      </div>
                    </div>

                    <div className="inline-upload" style={{ marginBottom: '0.65rem' }}>
                      <label className="field-label">Направление (определяет секретарь):</label>
                      <select
                        className="input"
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
                        className="btn btn--primary btn--sm"
                        disabled={busy || !selectedDirection}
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
                            checked={selectedExpertIds.includes(exp.user_id)}
                            onChange={() => toggleExpert(exp.user_id)}
                          />
                          <span>
                            {exp.full_name} (Маршрут {exp.routes.replace(/A/g, 'А').replace(/B/g, 'Б')} · {EXPERT_STATUS_LABELS[exp.status] || exp.status} · заявок: {exp.active_load})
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
                        className="btn btn--primary btn--sm"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            title: 'Сохранить выбранный состав комиссии?',
                            message: 'Выбранные эксперты будут назначены на заявку; мнения исключённых ранее экспертов будут сброшены.',
                            confirmLabel: 'Сохранить состав',
                            onConfirm: () =>
                              runAction(
                                () =>
                                  setCommission(
                                    app.id,
                                    selectedExpertIds,
                                    reviewDeadline || undefined,
                                    selectedDirection || undefined
                                  ),
                                'Состав комиссии сохранен.'
                              ),
                          })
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
                        setConfirmState({
                          title: 'Сформировать и зарегистрировать заключение?',
                          message: 'Будут сгенерированы документы заключения (PDF и DOCX), а заявка перейдёт на утверждение Председателю КВЭК.',
                          confirmLabel: 'Сформировать заключение',
                          onConfirm: () =>
                            runAction(
                              () => generateConclusion(app.id),
                              'Экспертное заключение (PDF и DOCX) сформировано и передано на подписание Председателю.'
                            ),
                        })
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
                        setConfirmState({
                          title: 'Передать заявку в архив?',
                          message: 'Заявка перейдёт в статус «Архив» и попадёт в реестр завершённых материалов.',
                          confirmLabel: 'Передать в архив',
                          onConfirm: () =>
                            runAction(
                              () => archiveApplication(app.id),
                              'Заявка передана в архив и реестр.'
                            ),
                        })
                      }
                    >
                      Передать в архив
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* Назначенная комиссия и мнения экспертов */}
            {activeTab === 'commission' && (
              <>
                {app.commission.length > 0 && (
                  <section className="detail-section" style={{ borderTop: 'none', paddingTop: 0 }}>
                    <h3>Состав комиссии КВЭК</h3>
                    <ul className="file-list">
                      {app.commission.map((c) => {
                        const review = app.reviews.find((r) => r.expert_id === c.expert_id);
                        const statusLabel = !review
                          ? 'Не подтвердил'
                          : review.decision === 'approve'
                            ? 'Подтвердил'
                            : review.decision === 'reject'
                              ? 'Отклонил'
                              : review.decision === 'extra_review'
                                ? 'Доп. экспертиза'
                                : 'На доработку';
                        const statusCls = !review
                          ? 'expert-chip expert-chip--pending'
                          : review.decision === 'approve'
                            ? 'expert-chip expert-chip--approved'
                            : review.decision === 'reject'
                              ? 'expert-chip expert-chip--rejected'
                              : 'expert-chip expert-chip--warn';
                        return (
                          <li key={c.id} className="file-list__item">
                            <div className="file-list__info">
                              <strong>{c.expert_name}</strong>{' '}
                              <span className="muted-sm">
                                ({c.role_in_commission === 'chair' ? 'Председатель КВЭК' : 'Член КВЭК'})
                              </span>
                              {(c.expert_position || c.expert_department || c.expert_login) && (
                                <div className="muted-sm">
                                  {[c.expert_position, c.expert_department].filter(Boolean).join(' · ')}
                                  {c.expert_login ? (
                                    <>
                                      {' '}·{' '}
                                      <a href={`mailto:${c.expert_login}`}>{c.expert_login}</a>
                                    </>
                                  ) : null}
                                </div>
                              )}
                              <div className="muted-sm">{c.assignment_reason}</div>
                            </div>
                            <span className={statusCls}>{statusLabel}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                )}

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
              </>
            )}

            {/* Вкладка экспертизы и утверждения */}
            {activeTab === 'review' && (
              <>
                {isExpertOrChair && (
                  <section className="detail-section" style={{ borderTop: 'none', paddingTop: 0 }}>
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
                  <label className="field-label">Предпросмотр автоформируемого текста заключения</label>
                  <pre className="preview-box__text">
                    {checkboxes.length === 0
                      ? 'Выберите хотя бы один пункт А–Ж.'
                      : CHECKBOX_OPTIONS.filter((o) => checkboxes.includes(o.code))
                          .map((o) => o.label)
                          .join('\n') +
                        (motivatedOpinion.trim()
                          ? `\n\nМотивированное мнение: ${motivatedOpinion.trim()}`
                          : '')}
                  </pre>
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
                      setConfirmState({
                        title: 'Подписать экспертное мнение?',
                        message: `Выбраны пункты: ${checkboxes.join(', ') || 'нет'}. После подписания мнение будет учтено в кворуме комиссии КВЭК.`,
                        confirmLabel: 'Подписать мнение',
                        danger: decision === 'reject',
                        onConfirm: async () => {
                          setBusy(true);
                          setError(null);
                          try {
                            await submitReview(app.id, checkboxes, motivatedOpinion, decision);
                            onUpdated();
                            onClose();
                          } finally {
                            setBusy(false);
                          }
                        },
                      })
                    }
                  >
                    Подписать экспертное мнение
                  </button>
                </div>
              </section>
            )}

                {isChair && !isOwnApplication && app.status === 'on_signing' && (
                  <section className="detail-section">
                    <h3>Утверждение итогового заключения (Председатель КВЭК)</h3>
                    <pre className="preview-box__text">{app.conclusion_text}</pre>
                    <div className="panel__actions">
                      <button
                        type="button"
                        className="btn btn--primary"
                        disabled={busy}
                        onClick={() =>
                          setConfirmState({
                            title: 'Утвердить итоговое экспертное заключение?',
                            message: 'Будет зафиксирована подпись Председателя КВЭК и сформированы итоговые PDF/DOCX с грифом «УТВЕРЖДАЮ».',
                            confirmLabel: 'Утвердить заключение',
                            onConfirm: () =>
                              runAction(
                                () => approveConclusion(app.id),
                                'Итоговое экспертное заключение утверждено.'
                              ),
                          })
                        }
                      >
                        Утвердить итоговое заключение
                      </button>
                    </div>
                  </section>
                )}
              </>
            )}

            {activeTab === 'conclusion' && app.conclusion_text && app.status !== 'on_signing' && (
              <section className="detail-section" style={{ borderTop: 'none', paddingTop: 0 }}>
                <h3>Экспертное заключение {app.conclusion_reg_number}</h3>
                <pre className="preview-box__text">{app.conclusion_text}</pre>
              </section>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Подтвердить'}
        danger={confirmState?.danger}
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirmState(null);
        }}
        onConfirm={() => {
          if (!confirmState) return;
          void confirmState
            .onConfirm()
            .then(() => setConfirmState(null))
            .catch((err) => {
              setError(err instanceof Error ? err.message : 'Ошибка выполнения операции');
              setConfirmState(null);
            });
        }}
      />
    </div>
  );
}
