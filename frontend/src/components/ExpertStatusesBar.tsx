import { ExpertReviewStatusInfo } from '../types/domain';

function formatExpertChip(st: ExpertReviewStatusInfo): {
  cls: string;
  label: string;
} {
  if (!st.reviewed) {
    return {
      cls: 'expert-chip expert-chip--pending',
      label: `○ ${st.expert_name} — не подтвердил`,
    };
  }
  if (st.decision === 'approve') {
    return {
      cls: 'expert-chip expert-chip--approved',
      label: `✓ ${st.expert_name} — подтвердил`,
    };
  }
  if (st.decision === 'reject') {
    return {
      cls: 'expert-chip expert-chip--rejected',
      label: `✕ ${st.expert_name} — отклонил`,
    };
  }
  if (st.decision === 'extra_review') {
    return {
      cls: 'expert-chip expert-chip--warn',
      label: `! ${st.expert_name} — доп. экспертиза`,
    };
  }
  return {
    cls: 'expert-chip expert-chip--warn',
    label: `↩ ${st.expert_name} — на доработку`,
  };
}

export function ExpertStatusesBar({
  statuses,
}: {
  statuses?: ExpertReviewStatusInfo[];
}) {
  if (!statuses || statuses.length === 0) return null;

  const reviewedCount = statuses.filter((s) => s.reviewed).length;

  return (
    <div className="expert-statuses">
      <span className="expert-statuses__label">
        Эксперты ({reviewedCount}/{statuses.length}):
      </span>
      {statuses.map((st) => {
        const chip = formatExpertChip(st);
        return (
          <span key={st.expert_id} className={chip.cls}>
            {chip.label}
          </span>
        );
      })}
    </div>
  );
}
