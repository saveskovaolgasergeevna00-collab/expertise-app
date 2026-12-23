import { APPLICATION_STATUS_LABELS, ApplicationStatus } from '../types/domain';

export function StatusBadge({
  status,
  isCritical = false,
  daysLeft,
}: {
  status: ApplicationStatus;
  isCritical?: boolean;
  daysLeft?: number;
}) {
  return (
    <span className="status-group">
      <span className={`badge badge--${status}`}>
        {APPLICATION_STATUS_LABELS[status] || status}
      </span>
      {isCritical && (
        <span
          className="badge badge--critical"
          title="До планируемой даты публикации осталось менее 15 рабочих дней"
        >
          Срок: {daysLeft ?? 0} р.д.
        </span>
      )}
    </span>
  );
}
