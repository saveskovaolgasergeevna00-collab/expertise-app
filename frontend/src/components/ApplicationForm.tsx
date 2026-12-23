import { FormEvent, useState } from 'react';
import { ApplicationCreatePayload } from '../types/application';
import './ApplicationForm.css';

export interface ApplicationFormProps {
  onSubmit: (payload: ApplicationCreatePayload) => void;
}

interface FormErrors {
  title?: string;
  publication_date?: string;
}

export function ApplicationForm({ onSubmit }: ApplicationFormProps) {
  const [title, setTitle] = useState('');
  const [publicationDate, setPublicationDate] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();

    const nextErrors: FormErrors = {};
    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      nextErrors.title = 'Укажите название материала';
    }
    if (!publicationDate) {
      nextErrors.publication_date = 'Укажите дату публикации';
    }

    if (nextErrors.title || nextErrors.publication_date) {
      setErrors(nextErrors);
      return;
    }

    onSubmit({
      title: trimmedTitle,
      publication_date: publicationDate,
    });

    setTitle('');
    setPublicationDate('');
    setErrors({});
  };

  return (
    <form
      className="application-form"
      aria-label="Форма подачи заявки"
      onSubmit={handleSubmit}
      noValidate
    >
      <h2 className="application-form__title">Подача новой заявки</h2>

      <div className="application-form__fields">
        <div className="application-form__field">
          <label className="application-form__label" htmlFor="application-title">
            Название материала
          </label>
          <input
            id="application-title"
            name="title"
            type="text"
            className={`application-form__input${
              errors.title ? ' application-form__input--error' : ''
            }`}
            placeholder="Введите название материала"
            value={title}
            aria-invalid={Boolean(errors.title)}
            onChange={(e) => {
              setTitle(e.target.value);
              if (errors.title) {
                setErrors((prev) => ({ ...prev, title: undefined }));
              }
            }}
          />
          {errors.title && (
            <span className="application-form__error" role="alert">
              {errors.title}
            </span>
          )}
        </div>

        <div className="application-form__field">
          <label
            className="application-form__label"
            htmlFor="application-publication-date"
          >
            Дата публикации
          </label>
          <input
            id="application-publication-date"
            name="publication_date"
            type="date"
            className={`application-form__input${
              errors.publication_date ? ' application-form__input--error' : ''
            }`}
            value={publicationDate}
            aria-invalid={Boolean(errors.publication_date)}
            onChange={(e) => {
              setPublicationDate(e.target.value);
              if (errors.publication_date) {
                setErrors((prev) => ({ ...prev, publication_date: undefined }));
              }
            }}
          />
          {errors.publication_date && (
            <span className="application-form__error" role="alert">
              {errors.publication_date}
            </span>
          )}
        </div>
      </div>

      <div className="application-form__actions">
        <button type="submit" className="application-form__submit">
          Сохранить
        </button>
      </div>
    </form>
  );
}
