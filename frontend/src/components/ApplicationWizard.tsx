import { FormEvent, useEffect, useRef, useState } from 'react';
import {
  createApplication,
  fetchPublicationDeadline,
  generateAuthorRef,
  submitApplication,
  updateApplication,
  uploadApplicationFile,
} from '../api/applications';
import { ApplicationDetail, DirectoryItemInfo, UserInfo } from '../types/domain';

export function ApplicationWizard({
  user,
  directions,
  materialTypes,
  onCreated,
  onCancel,
}: {
  user: UserInfo;
  directions: DirectoryItemInfo[];
  materialTypes: DirectoryItemInfo[];
  onCreated: (app: ApplicationDetail) => void;
  onCancel?: () => void;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [title, setTitle] = useState('');
  const [titleRu, setTitleRu] = useState('');
  const [materialType, setMaterialType] = useState('статья');
  const [coauthorsText, setCoauthorsText] = useState(user.full_name);
  const [editorsText, setEditorsText] = useState('');
  const [publicationPlace, setPublicationPlace] = useState('');
  const [publicationDate, setPublicationDate] = useState('');
  const [language, setLanguage] = useState('ru');
  const [direction, setDirection] = useState(
    directions[0]?.name || 'Математическая робототехника'
  );
  const [pagesCount, setPagesCount] = useState(2);
  const [isStudentWork, setIsStudentWork] = useState(user.is_student);
  const [supervisorName, setSupervisorName] = useState(user.supervisor_name || '');
  const [signAuthorRef, setSignAuthorRef] = useState(true);

  const [materialFile, setMaterialFile] = useState<File | null>(null);
  const [abstractFile, setAbstractFile] = useState<File | null>(null);
  const [signedRefFile, setSignedRefFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft = useRef<{ app: ApplicationDetail; data: string } | null>(null);
  const uploaded = useRef<Record<string, File>>({});
  const [deadline, setDeadline] = useState<Awaited<ReturnType<typeof fetchPublicationDeadline>> | null>(null);
  const [deadlineError, setDeadlineError] = useState(false);
  const workingDays = deadline?.working_days_left;
  const dateTooSoon = deadline?.allowed === false;

  useEffect(() => {
    setDeadline(null);
    setDeadlineError(false);
    if (!publicationDate) return;
    const controller = new AbortController();
    fetchPublicationDeadline(publicationDate, controller.signal)
      .then(setDeadline)
      .catch(() => {
        if (!controller.signal.aborted) setDeadlineError(true);
      });
    return () => controller.abort();
  }, [publicationDate]);

  const parseNames = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const goNext = () => {
    setError(null);
    if (step === 1) {
      if (!title.trim()) {
        setError('Укажите название материала.');
        return;
      }
      if (!publicationDate) {
        setError('Укажите планируемую дату публикации.');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    }
  };

  const handleSave = async (submitNow: boolean) => {
    setError(null);
    if (!title.trim()) {
      setError('Укажите название материала.');
      setStep(1);
      return;
    }
    if (!publicationDate) {
      setError('Укажите планируемую дату публикации.');
      setStep(1);
      return;
    }
    if (submitNow && dateTooSoon) {
      setError(
        `До даты публикации осталось ${workingDays} рабочих дней (требуется не менее 15 рабочих дней). Отправка заблокирована; можно сохранить черновик.`
      );
      return;
    }
    if (submitNow && isStudentWork && !supervisorName.trim()) {
      setError('Укажите ФИО научного руководителя.');
      setStep(1);
      return;
    }
    if (submitNow && !materialFile) {
      setError('Для отправки на проверку прикрепите файл материала (DOCX, PDF или TXT).');
      setStep(2);
      return;
    }
    if (submitNow && language !== 'ru' && !abstractFile) {
      setError('Для материала на иностранном языке обязателен реферат/тезисы на русском языке.');
      setStep(2);
      return;
    }
    if (submitNow && !signAuthorRef && !signedRefFile) {
      setError('Подпишите авторскую справку в системе или приложите подписанный скан.');
      setStep(2);
      return;
    }

    const files = [
      { kind: 'material', file: materialFile },
      { kind: 'abstract_ru', file: language !== 'ru' ? abstractFile : null },
      { kind: 'author_ref_signed', file: signedRefFile },
    ];
    for (const { file } of files) {
      if (!file) continue;
      if (!file.size) {
        setError('Файл «' + file.name + '» пуст.');
        setStep(2);
        return;
      }
      if (deadline && file.size > deadline.max_upload_bytes) {
        setError('Размер файла «' + file.name + '» превышает ' + (deadline.max_upload_bytes / 1048576) + ' МБ.');
        setStep(2);
        return;
      }
    }

    setBusy(true);
    try {
      const data = {
        title: title.trim(),
        title_ru: language === 'ru' ? '' : titleRu.trim(),
        material_type: materialType,
        coauthors: parseNames(coauthorsText),
        editors: parseNames(editorsText),
        publication_place: publicationPlace.trim(),
        publication_date: publicationDate,
        language,
        direction,
        pages_count: Number(pagesCount) || 1,
        is_student_work: isStudentWork,
        supervisor_name: supervisorName.trim() || undefined,
      };
      const serialized = JSON.stringify(data);
      let app = draft.current?.app;
      if (!app) {
        app = await createApplication({ ...data, submit: false });
      } else if (draft.current?.data !== serialized) {
        app = await updateApplication(app.id, data);
        delete uploaded.current.author_ref_signed;
      }
      draft.current = { app, data: serialized };

      for (const { kind, file } of files) {
        if (file && uploaded.current[kind] !== file) {
          await uploadApplicationFile(app.id, kind, file);
          uploaded.current[kind] = file;
          if (kind !== 'author_ref_signed') {
            delete uploaded.current.author_ref_signed;
            app = { ...app, author_ref_signed_at: null };
          }
        }
      }
      if (signAuthorRef && !app.author_ref_signed_at) {
        app = await generateAuthorRef(app.id);
      }
      draft.current = { app, data: serialized };
      if (submitNow) {
        app = await submitApplication(app.id);
      }

      onCreated(app);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка при сохранении заявки';
      setError(draft.current ? message + ' Черновик сохранён. Повторная попытка обновит его.' : message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (step < 3) {
      goNext();
    } else {
      void handleSave(true);
    }
  };

  return (
    <form className="panel" onSubmit={handleSubmitForm}>
      <div className="panel__head">
        <div>
          <h2 className="panel__title">Мастер подачи заявки на экспертизу</h2>
          <p className="muted-sm" style={{ margin: '0.2rem 0 0' }}>
            Заполните данные, приложите файлы и проверьте комплектность перед отправкой секретарю КВЭК
          </p>
        </div>
        {onCancel && (
          <button type="button" className="btn btn--secondary btn--sm" disabled={busy} onClick={onCancel}>
            Вернуться к списку
          </button>
        )}
      </div>

      <div className="wizard-steps">
        <button
          type="button"
          className={`wizard-step${step === 1 ? ' wizard-step--active' : step > 1 ? ' wizard-step--done' : ''}`}
          onClick={() => setStep(1)}
        >
          <span className="wizard-step__num">1</span>
          <span>Данные материала</span>
        </button>
        <button
          type="button"
          className={`wizard-step${step === 2 ? ' wizard-step--active' : step > 2 ? ' wizard-step--done' : ''}`}
          onClick={() => setStep(2)}
        >
          <span className="wizard-step__num">2</span>
          <span>Файлы и справка</span>
        </button>
        <button
          type="button"
          className={`wizard-step${step === 3 ? ' wizard-step--active' : ''}`}
          onClick={() => setStep(3)}
        >
          <span className="wizard-step__num">3</span>
          <span>Проверка и отправка</span>
        </button>
      </div>

      {step === 1 && (
        <div className="form-grid">
          <div className="field field--full">
            <label className="field-label" htmlFor="w-title">
              Название материала *
            </label>
            <input
              id="w-title"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Тестовый алгоритм планирования траекторий роя учебных роботов"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-type">
              Вид материала
            </label>
            <select
              id="w-type"
              className="input"
              value={materialType}
              onChange={(e) => setMaterialType(e.target.value)}
            >
              {(materialTypes.length ? materialTypes : [{ code: 'article', name: 'статья' }]).map((m) => (
                <option key={m.code} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-dir">
              Предварительное направление (уточняется секретарем КВЭК)
            </label>
            <select
              id="w-dir"
              className="input"
              value={direction}
              onChange={(e) => setDirection(e.target.value)}
            >
              {(directions.length
                ? directions
                : [{ code: 'DIR_ROB', name: 'Математическая робототехника' }]
              ).map((d) => (
                <option key={d.code} value={d.name}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-place">
              Место публикации (журнал / конференция / диссовет)
            </label>
            <input
              id="w-place"
              className="input"
              value={publicationPlace}
              onChange={(e) => setPublicationPlace(e.target.value)}
              placeholder="Журнал «Вестник учебной робототехники»"
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-date">
              Планируемая дата публикации * (не менее 15 рабочих дней)
            </label>
            <input
              id="w-date"
              type="date"
              className={`input${dateTooSoon ? ' input--error' : ''}`}
              value={publicationDate}
              onChange={(e) => setPublicationDate(e.target.value)}
            />
            {publicationDate && deadlineError && (
              <span className="field-error">Срок будет проверен при отправке заявки.</span>
            )}
            {publicationDate && deadline && (
              <span className={dateTooSoon ? 'field-error' : 'muted-sm'}>
                {dateTooSoon
                  ? `Осталось ${workingDays} раб. дн. (требуется >= 15 раб. дн.) — отправка будет заблокирована.`
                  : `Осталось ${workingDays} рабочих дней (срок соответствует Положению).`}
              </span>
            )}
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-lang">
              Язык материала
            </label>
            <select
              id="w-lang"
              className="input"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="ru">Русский (ru)</option>
              <option value="en">Английский (en) — потребуется реферат на русском</option>
              <option value="other">Другой иностранный — потребуется реферат на русском</option>
            </select>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-pages">
              Количество листов
            </label>
            <input
              id="w-pages"
              type="number"
              min={1}
              className="input"
              value={pagesCount}
              onChange={(e) => setPagesCount(Number(e.target.value))}
            />
          </div>

          {language !== 'ru' && (
            <div className="field field--full">
              <label className="field-label" htmlFor="w-title-ru">
                Перевод названия на русский язык
              </label>
              <input
                id="w-title-ru"
                className="input"
                value={titleRu}
                onChange={(e) => setTitleRu(e.target.value)}
                placeholder="Название материала на русском языке"
              />
            </div>
          )}

          <div className="field">
            <label className="field-label" htmlFor="w-coauthors">
              Автор и соавторы (через запятую)
            </label>
            <input
              id="w-coauthors"
              className="input"
              value={coauthorsText}
              onChange={(e) => setCoauthorsText(e.target.value)}
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="w-editors">
              Редакторы материала (для проверки конфликта интересов)
            </label>
            <input
              id="w-editors"
              className="input"
              value={editorsText}
              onChange={(e) => setEditorsText(e.target.value)}
              placeholder="Если применимо"
            />
          </div>

          <div className="field field--full checkbox-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={isStudentWork}
                disabled={user.is_student}
                onChange={(e) => setIsStudentWork(e.target.checked)}
              />
              Автор является обучающимся (добавить подпись научного руководителя в авторскую справку)
            </label>
          </div>

          {isStudentWork && (
            <div className="field field--full">
              <label className="field-label" htmlFor="w-sup">
                ФИО научного руководителя
              </label>
              <input
                id="w-sup"
                className="input"
                value={supervisorName}
                onChange={(e) => setSupervisorName(e.target.value)}
                placeholder="Например: Петров П.П."
              />
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="form-grid">
          <div className="field field--full">
            <label className="field-label" htmlFor="w-file-mat">
              Файл материала к открытому опубликованию (DOCX, PDF, TXT) *
            </label>
            <input
              id="w-file-mat"
              type="file"
              className="input"
              accept=".docx,.pdf,.doc,.txt"
              onChange={(e) => setMaterialFile(e.target.files?.[0] || null)}
            />
            {materialFile && (
              <span className="muted-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                Выбран файл: {materialFile.name}
                <button type="button" onClick={() => setMaterialFile(null)} style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 800, cursor: 'pointer', fontSize: 15 }} title="Убрать файл">✕</button>
              </span>
            )}
          </div>

          {language !== 'ru' && (
            <div className="field field--full">
              <label className="field-label" htmlFor="w-file-abs">
                Реферат / тезисы на русском языке (обязательно для иностранного языка) *
              </label>
              <input
                id="w-file-abs"
                type="file"
                className="input"
                accept=".docx,.pdf,.doc,.txt"
                onChange={(e) => setAbstractFile(e.target.files?.[0] || null)}
              />
              {abstractFile && (
                <span className="muted-sm" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                  Выбран файл: {abstractFile.name}
                  <button type="button" onClick={() => setAbstractFile(null)} style={{ background: 'none', border: 'none', color: '#dc2626', fontWeight: 800, cursor: 'pointer', fontSize: 15 }} title="Убрать файл">✕</button>
                </span>
              )}
            </div>
          )}

          <div className="field field--full">
            <label className="field-label" htmlFor="w-file-ref">
              Скан авторской справки с подписью научного руководителя (PDF / DOCX, опционально)
            </label>
            <input
              id="w-file-ref"
              type="file"
              className="input"
              accept=".pdf,.docx"
              onChange={(e) => setSignedRefFile(e.target.files?.[0] || null)}
            />
            {signedRefFile && <span className="muted-sm">Выбран файл: {signedRefFile.name}</span>}
          </div>

          <div className="field field--full checkbox-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={signAuthorRef}
                onChange={(e) => setSignAuthorRef(e.target.checked)}
              />
              Автоматически сформировать Авторскую справку (Приложение № 1 в PDF и DOCX) и зафиксировать электронную подпись в журнале аудита
            </label>
          </div>
        </div>
      )}


          <div className="field field--full" style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 10, padding: 12, fontSize: 12.5 }}>
            <strong>Памятка по Инструкции КВЭК (сноска *):</strong>
            <ul style={{ margin: '6px 0 8px 18px', padding: 0, lineHeight: 1.45 }}>
              <li>Контактный адрес электронной почты работника Университета указывается в домене <b>@sirius.ru</b>.</li>
              <li>В реферате указывается перевод наименования и ФИО с инициалами всех авторов.</li>
              <li>Обязательная строка аффилиации в материалах:</li>
            </ul>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button type="button" className="btn btn--secondary btn--sm" style={{ textAlign: 'left', whiteSpace: 'normal' }}
                onClick={() => { void navigator.clipboard?.writeText('Автономная некоммерческая образовательная организация высшего образования «Научно-технологический университет «Сириус» (АНОО ВО «Университет «Сириус»»), Российская Федерация, Краснодарский край, федеральная территория «Сириус»'); alert('Русская строка аффилиации скопирована!'); }}>
                📋 Скопировать (RU): АНОО ВО «Университет «Сириус»», Российская Федерация, Краснодарский край, федеральная территория «Сириус»
              </button>
              <button type="button" className="btn btn--secondary btn--sm" style={{ textAlign: 'left', whiteSpace: 'normal' }}
                onClick={() => { void navigator.clipboard?.writeText('Sirius University of Science and Technology, Sirius Federal Territory, Russia'); alert('Английская строка аффилиации скопирована!'); }}>
                📋 Скопировать (EN): Sirius University of Science and Technology, Sirius Federal Territory, Russia
              </button>
            </div>
          </div>

      {step === 3 && (
        <div className="wizard-summary">
          <div className="detail-meta">
            <div><span className="muted-sm">Название:</span> {title || '—'}</div>
            <div><span className="muted-sm">Вид материала:</span> {materialType}</div>
            <div><span className="muted-sm">Направление:</span> {direction}</div>
            <div><span className="muted-sm">Место публикации:</span> {publicationPlace || '—'}</div>
            <div>
              <span className="muted-sm">Дата публикации:</span> {publicationDate || '—'} {deadline && '(' + workingDays + ' р.д.)'}
            </div>
            <div><span className="muted-sm">Язык / Объем:</span> {language.toUpperCase()} / {pagesCount} л.</div>
            <div><span className="muted-sm">Авторы:</span> {coauthorsText || '—'}</div>
            <div><span className="muted-sm">Редакторы:</span> {editorsText || '—'}</div>
            <div><span className="muted-sm">Файл материала:</span> {materialFile ? materialFile.name : 'Не прикреплен'}</div>
            {language !== 'ru' && (
              <div><span className="muted-sm">Реферат (RU):</span> {abstractFile ? abstractFile.name : 'Не прикреплен'}</div>
            )}
            <div>
              <span className="muted-sm">Авторская справка:</span>{' '}
              {signAuthorRef ? 'Сформировать и подписать в системе' : signedRefFile ? signedRefFile.name : 'Не указана'}
            </div>
          </div>
          {dateTooSoon && (
            <div className="alert alert--warn">
              Срок до публикации менее 15 рабочих дней — вы можете сохранить заявку как черновик, отправка на проверку заблокирована Положением.
            </div>
          )}
        </div>
      )}

      {error && <div className="alert alert--error">{error}</div>}

      <div className="panel__actions">
        {step > 1 && (
          <button
            type="button"
            className="btn btn--secondary"
            disabled={busy}
            onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
          >
            Назад
          </button>
        )}
        <button
          type="button"
          className="btn btn--secondary"
          disabled={busy}
          onClick={() => void handleSave(false)}
        >
          Сохранить черновик
        </button>
        {step < 3 ? (
          <button type="submit" className="btn btn--primary">
            Далее →
          </button>
        ) : (
          <button type="submit" className="btn btn--primary" disabled={busy || dateTooSoon || (!deadline && !deadlineError)}>
            {busy ? 'Отправка…' : 'Подписать и отправить на проверку'}
          </button>
        )}
      </div>
    </form>
  );
}
