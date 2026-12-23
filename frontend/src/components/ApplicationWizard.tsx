import { FormEvent, useMemo, useState } from 'react';
import {
  createApplication,
  generateAuthorRef,
  submitApplication,
  uploadApplicationFile,
} from '../api/applications';
import { ApplicationDetail, DirectoryItemInfo, UserInfo } from '../types/domain';

function countWorkingDaysRough(targetIso: string): number {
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
    if (day !== 0 && day !== 6) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
}

export function ApplicationWizard({
  user,
  directions,
  materialTypes,
  onCreated,
}: {
  user: UserInfo;
  directions: DirectoryItemInfo[];
  materialTypes: DirectoryItemInfo[];
  onCreated: (app: ApplicationDetail) => void;
}) {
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

  const workingDays = useMemo(
    () => countWorkingDaysRough(publicationDate),
    [publicationDate]
  );
  const dateTooSoon = Boolean(publicationDate) && workingDays < 15;

  const parseNames = (raw: string): string[] =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

  const handleSave = async (submitNow: boolean) => {
    setError(null);
    if (!title.trim()) {
      setError('Укажите название материала.');
      return;
    }
    if (!publicationDate) {
      setError('Укажите планируемую дату публикации.');
      return;
    }
    if (submitNow && !materialFile) {
      setError('Для отправки на проверку необходимо прикрепить файл материала (DOCX, PDF или TXT).');
      return;
    }
    if (submitNow && language !== 'ru' && !abstractFile) {
      setError('Для материала на иностранном языке обязателен файл реферата/тезисов на русском языке.');
      return;
    }
    if (submitNow && !signAuthorRef && !signedRefFile) {
      setError('Подпишите авторскую справку в системе или приложите подписанный PDF.');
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
        await uploadApplicationFile(app.id, 'material', materialFile);
      }
      if (abstractFile) {
        await uploadApplicationFile(app.id, 'abstract_ru', abstractFile);
      }
      if (signedRefFile) {
        await uploadApplicationFile(app.id, 'author_ref_signed', signedRefFile);
      }
      if (signAuthorRef) {
        app = await generateAuthorRef(app.id);
      }
      if (submitNow) {
        app = await submitApplication(app.id);
      }

      setTitle('');
      setTitleRu('');
      setPublicationPlace('');
      setPublicationDate('');
      setEditorsText('');
      setMaterialFile(null);
      setAbstractFile(null);
      setSignedRefFile(null);
      onCreated(app);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка при сохранении заявки');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitForm = (e: FormEvent) => {
    e.preventDefault();
    void handleSave(true);
  };

  return (
    <form className="panel" onSubmit={handleSubmitForm}>
      <h2 className="panel__title">Подача новой заявки на экспертизу</h2>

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
            placeholder="Например: Алгоритм планирования траекторий роя учебных роботов"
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
            Направление (определяет маршрут А / Б)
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
            Место публикации (журнал / конференция)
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
            Планируемая дата публикации *
          </label>
          <input
            id="w-date"
            type="date"
            className={`input${dateTooSoon ? ' input--error' : ''}`}
            value={publicationDate}
            onChange={(e) => setPublicationDate(e.target.value)}
          />
          {dateTooSoon && (
            <span className="field-error">
              До публикации ~{workingDays} раб. дн. (по Положению требуется не менее 15 рабочих дней — отправка будет заблокирована).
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
            <option value="en">Английский (en) — требуется реферат на русском</option>
            <option value="other">Другой иностранный — требуется реферат на русском</option>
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
            Редакторы (через запятую, если есть)
          </label>
          <input
            id="w-editors"
            className="input"
            value={editorsText}
            onChange={(e) => setEditorsText(e.target.value)}
            placeholder="Для проверки конфликта интересов"
          />
        </div>

        <div className="field field--full checkbox-row">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={isStudentWork}
              onChange={(e) => setIsStudentWork(e.target.checked)}
            />
            Автор является обучающимся (включить блок научного руководителя в авторскую справку)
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

        <div className="field">
          <label className="field-label" htmlFor="w-file-mat">
            Файл материала (DOCX / PDF / TXT) *
          </label>
          <input
            id="w-file-mat"
            type="file"
            accept=".docx,.pdf,.doc,.txt"
            onChange={(e) => setMaterialFile(e.target.files?.[0] || null)}
          />
        </div>

        {language !== 'ru' && (
          <div className="field">
            <label className="field-label" htmlFor="w-file-abs">
              Реферат / тезисы на русском языке *
            </label>
            <input
              id="w-file-abs"
              type="file"
              accept=".docx,.pdf,.doc,.txt"
              onChange={(e) => setAbstractFile(e.target.files?.[0] || null)}
            />
          </div>
        )}

        <div className="field">
          <label className="field-label" htmlFor="w-file-ref">
            Скан подписанной авторской справки (опционально)
          </label>
          <input
            id="w-file-ref"
            type="file"
            accept=".pdf,.docx"
            onChange={(e) => setSignedRefFile(e.target.files?.[0] || null)}
          />
        </div>

        <div className="field field--full checkbox-row">
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={signAuthorRef}
              onChange={(e) => setSignAuthorRef(e.target.checked)}
            />
            Сформировать авторскую справку (Приложение № 1) и подписать электронной подписью в системе
          </label>
        </div>
      </div>

      {error && <div className="alert alert--error">{error}</div>}

      <div className="panel__actions">
        <button
          type="button"
          className="btn btn--secondary"
          disabled={busy}
          onClick={() => void handleSave(false)}
        >
          Сохранить черновик
        </button>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {busy ? 'Отправка…' : 'Подписать справку и отправить'}
        </button>
      </div>
    </form>
  );
}
