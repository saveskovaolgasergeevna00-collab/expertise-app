import { APPLICATION_STATUS_LABELS, ApplicationStatus } from '../types/domain';

const PIPELINE: { num: string; label: string; statuses: ApplicationStatus[] }[] = [
  { num: '01', label: 'Заполнение', statuses: ['draft', 'returned'] },
  { num: '02', label: 'Проверка', statuses: ['pending'] },
  { num: '03', label: 'Принята', statuses: ['accepted'] },
  { num: '04', label: 'Экспертиза', statuses: ['in_review', 'extra_review', 'reviews_collected'] },
  { num: '05', label: 'Подпись', statuses: ['on_signing'] },
  { num: '06', label: 'Завершено', statuses: ['approved', 'rejected', 'archived', 'withdrawn'] },
];

export function StatusBadge({
  status,
  isCritical = false,
  daysLeft,
}: {
  status: ApplicationStatus;
  isCritical?: boolean;
  daysLeft?: number;
}) {
  const activeIdx = PIPELINE.findIndex((s) => s.statuses.includes(status));

  return (
    <div style={{ display: 'inline-flex', flexDirection: 'column', gap: 6 }}>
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
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {PIPELINE.map((step, idx) => {
          const isCurrent = idx === activeIdx;
          const isDone = activeIdx > idx;
          return (
            <span
              key={step.num}
              style={{
                fontSize: 10.5,
                fontWeight: 700,
                padding: '2px 7px',
                borderRadius: 12,
                background: isCurrent ? '#00b4d8' : isDone ? '#d1fae5' : '#edf2f7',
                color: isCurrent ? '#ffffff' : isDone ? '#065f46' : '#64748b',
              }}
            >
              {step.num} {step.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}
