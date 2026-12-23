import {
  Application,
  APPLICATION_STATUS_LABELS,
} from '../types/application';
import './ApplicationCard.css';

export interface ApplicationCardProps {
  application: Application;
  onSelect?: (application: Application) => void;
}

function formatDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('ru-RU');
}

export function ApplicationCard({ application, onSelect }: ApplicationCardProps) {
  const { title, publication_date, status } = application;

  return (
    <article
      className="app-card"
      onClick={() => onSelect?.(application)}
      role={onSelect ? 'button' : undefined}
      tabIndex={onSelect ? 0 : undefined}
      onKeyDown={(e) => {
        if (onSelect && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onSelect(application);
        }
      }}
    >
      <header className="app-card__header">
        <h3 className="app-card__title">{title}</h3>
        <span className={`app-card__status app-card__status--${status}`}>
          {APPLICATION_STATUS_LABELS[status]}
        </span>
      </header>

      <p className="app-card__date">
        Дата публикации: <span>{formatDate(publication_date)}</span>
      </p>
    </article>
  );
}
