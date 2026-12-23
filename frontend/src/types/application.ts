export type ApplicationStatus = 'pending' | 'approved' | 'rejected';

export interface Application {
  id: number;
  author_id: number;
  title: string;
  publication_date: string; // YYYY-MM-DD
  status: ApplicationStatus;
}

/** Данные, которые отправляются с формы создания (без серверных полей id, author_id, status) */
export type ApplicationCreatePayload = Pick<
  Application,
  'title' | 'publication_date'
>;

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  pending: 'На рассмотрении',
  approved: 'Одобрена',
  rejected: 'Отклонена',
};
