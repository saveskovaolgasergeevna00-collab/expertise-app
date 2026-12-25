import { FormEvent, useMemo, useState } from 'react';
import {
  createApplication,
  generateAuthorRef,
  submitApplication,
  uploadApplicationFile,
} from '../api/applications';
import { ApplicationDetail, DirectoryItemInfo, UserInfo } from '../types/domain';
import { ConfirmDialog } from './ConfirmDialog';

const RU_HOLIDAYS = new Set([
  '2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04', '2026-01-05',
  '2026-01-06', '2026-01-07', '2026-01-08', '2026-02-23', '2026-03-08',
  '2026-03-09', '2026-05-01', '2026-05-09', '2026-05-11', '2026-06-12',
  '2026-11-04', '2026-12-31',
  '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05',
  '2027-01-06', '2027-01-07', '2027-01-08', '2027-02-23', '2027-03-08',
  '2027-05-01', '2027-05-03', '2027-05-09', '2027-05-10', '2027-06-12',
  '2027-06-14', '2027-11-04',
]);

function countWorkingDays(targetIso: string): number {
  if (!targetIso) return 0;
  const target = new Date(targetIso + 'T00:00:00');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (target <= today) return 0;
  let count = 0;
  const cur = new Date(today);
  cur.setDate(cur.getDate() + 1);
  while (cur <= target) {
    const day = cur.getDay();
    const iso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`;
    if (day !== 0 && day !== 6 && !RU_HOLIDAYS.has(iso)) {
      count++;
    }
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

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
  const [useMeaningfulNames, setUseMeaningfulNames] = useState(true);
  const [materialDisplayName, setMaterialDisplayName] = useState('');
  const [abstractDisplayName, setAbstractDisplayName] = useState('');

  const buildSuggestedName = (file: File, kindLabel: string): string => {
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '.docx';
    const surname = (user.full_name.trim().split(/\s+/)[0] || 'Автор').replace(/[^0-9A-Za-zА-Яа-яЁё-]+/g, '_');
    const shortTitle = title
      .trim()
      .split(/\s+/)
      .slice(0, 3)
      .join('_')
      .replace(/[^0-9A-Za-zА-Яа-яЁё_-]+/g, '_')
      .slice(0, 36);
    return [kindLabel, surname, shortTitle || null].filter(Boolean).join('_') + `_v1${ext}`;
  };

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const workingDays = useMemo(
    () => countWorkingDays(publicationDate),
    [publicationDate]
  );
  const dateTooSoon = Boolean(publicationDate) && workingDays < 15;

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

    setBusy(true);
    try {
      let app = await createApplication({
        title: title.trim(),
        title_ru: titleRu.trim() || undefined,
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
        submit: false,
      });

      if (materialFile) {
        await uploadApplicationFile(app.id, 'material', materialFile, {
          displayName: useMeaningfulNames ? materialDisplayName : undefined,
          autoRename: useMeaningfulNames && !materialDisplayName.trim(),
        });
      }
      if (abstractFile) {
        await uploadApplicationFile(app.id, 'abstract_ru', abstractFile, {
          displayName: useMeaningfulNames ? abstractDisplayName : undefined,
          autoRename: useMeaningfulNames && !abstractDisplayName.trim(),
        });
      }
      if (signedRefFile) {
        await uploadApplicationFile(app.id, 'author_ref_signed', signedRefFile, {
          autoRename: useMeaningfulNames,
        });
      }
      if (signAuthorRef) {
        app = await generateAuthorRef(app.id);
      }
      if (submitNow) {
        app = await submitApplication(app.id);
      }

      onCreated(app);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка при сохранении заявки');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      goNext();
    } else {
      setConfirmOpen(true);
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
          <button type="button" className="btn btn--secondary btn--sm" onClick={onCancel}>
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
              Название материала <span className="required-star">*</span>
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
              Планируемая дата публикации <span className="required-star">*</span> (не менее 15 рабочих дней)
            </label>
            <input
              id="w-date"
              type="date"
              className={`input${dateTooSoon ? ' input--error' : ''}`}
              value={publicationDate}
              onChange={(e) => setPublicationDate(e.target.value)}
            />
            {publicationDate && (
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
          <div className="field field--full checkbox-row">
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={useMeaningfulNames}
                onChange={(e) => setUseMeaningfulNames(e.target.checked)}
              />
              Автоматически присваивать осмысленные имена файлам (по типу, фамилии автора и названию)
            </label>
          </div>

          <div className="field field--full">
            <label className="field-label" htmlFor="w-file-mat">
              Файл материала к открытому опубликованию (DOCX, PDF, TXT) <span className="required-star">*</span>
            </label>
            <input
              id="w-file-mat"
              type="file"
              className="input"
              accept=".docx,.pdf,.doc,.txt"
              onChange={(e) => {
                const f = e.target.files?.[0] || null;
                setMaterialFile(f);
                setMaterialDisplayName(f ? buildSuggestedName(f, 'Материал') : '');
              }}
            />
            {materialFile && useMeaningfulNames && (
              <input
                className="input"
                aria-label="Итоговое имя файла материала"
                value={materialDisplayName}
                onChange={(e) => setMaterialDisplayName(e.target.value)}
                placeholder="Осмысленное имя файла"
              />
            )}
            {materialFile && !useMeaningfulNames && (
              <span className="muted-sm">Будет сохранено исходное имя: {materialFile.name}</span>
            )}
          </div>

          {language !== 'ru' && (
            <div className="field field--full">
              <label className="field-label" htmlFor="w-file-abs">
                Реферат / тезисы на русском языке (обязательно для иностранного языка) <span className="required-star">*</span>
              </label>
              <input
                id="w-file-abs"
                type="file"
                className="input"
                accept=".docx,.pdf,.doc,.txt"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setAbstractFile(f);
                  setAbstractDisplayName(f ? buildSuggestedName(f, 'Реферат_RU') : '');
                }}
              />
              {abstractFile && useMeaningfulNames && (
                <input
                  className="input"
                  aria-label="Итоговое имя файла реферата"
                  value={abstractDisplayName}
                  onChange={(e) => setAbstractDisplayName(e.target.value)}
                  placeholder="Осмысленное имя файла реферата"
                />
              )}
              {abstractFile && !useMeaningfulNames && (
                <span className="muted-sm">Будет сохранено исходное имя: {abstractFile.name}</span>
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

      {step === 3 && (
        <div className="wizard-summary">
          <div className="detail-meta">
            <div><span className="muted-sm">Название:</span> {title || '—'}</div>
            <div><span className="muted-sm">Вид материала:</span> {materialType}</div>
            <div><span className="muted-sm">Направление:</span> {direction}</div>
            <div><span className="muted-sm">Место публикации:</span> {publicationPlace || '—'}</div>
            <div>
              <span className="muted-sm">Дата публикации:</span> {publicationDate || '—'} ({workingDays} р.д.)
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
          <button type="submit" className="btn btn--primary" disabled={busy || dateTooSoon}>
            {busy ? 'Отправка…' : 'Подписать и отправить на проверку'}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmOpen}
        title="Отправить заявку на проверку?"
        message="Материалы и подписанная авторская справка будут направлены секретарю КВЭК."
        confirmLabel="Подписать и отправить"
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirmOpen(false);
        }}
        onConfirm={() => {
          setConfirmOpen(false);
          void handleSave(true);
        }}
      />
    </form>
  );
}
