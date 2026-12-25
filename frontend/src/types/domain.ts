export type UserRole = 'author' | 'secretary' | 'expert' | 'chair' | 'admin';

export type ApplicationStatus =
  | 'draft'
  | 'pending'
  | 'returned'
  | 'withdrawn'
  | 'accepted'
  | 'in_review'
  | 'reviews_collected'
  | 'extra_review'
  | 'on_signing'
  | 'approved'
  | 'rejected'
  | 'archived';

export const ROLE_LABELS: Record<UserRole, string> = {
  author: 'Автор',
  secretary: 'Секретарь КВЭК',
  expert: 'Эксперт',
  chair: 'Председатель КВЭК',
  admin: 'Администратор',
};

export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Черновик',
  pending: 'На проверке',
  returned: 'Возвращена на доработку',
  withdrawn: 'Отозвана',
  accepted: 'Принята',
  in_review: 'На экспертизе',
  reviews_collected: 'Заключения собраны',
  extra_review: 'Дополнительная экспертиза',
  on_signing: 'На подписании',
  approved: 'Завершена (одобрена)',
  rejected: 'Отклонена',
  archived: 'Архив',
};

export const EXPERT_STATUS_LABELS: Record<string, string> = {
  available: 'Доступен',
  vacation: 'Отпуск',
  business_trip: 'Командировка',
  sick_leave: 'Больничный',
  inactive: 'Неактивен',
};

export const CHECKBOX_OPTIONS: Array<{ code: string; label: string }> = [
  { code: 'А', label: 'А — Нет гостайны, материалы не подлежат засекречиванию' },
  { code: 'Б', label: 'Б — Нет сведений из списков контролируемых товаров и технологий, лицензия ФСТЭК не требуется' },
  { code: 'В', label: 'В — Есть государственная, служебная или коммерческая тайна, публикация запрещена' },
  { code: 'Г', label: 'Г — Есть сведения из списка Б, нужна лицензия ФСТЭК или разрешение КЭК' },
  { code: 'Д', label: 'Д — Нужна дополнительная экспертиза во внешней организации или во ФСТЭК России' },
  { code: 'Е', label: 'Е — Возможен объект интеллектуальной собственности, нужна предварительная патентная заявка' },
  { code: 'Ж', label: 'Ж — Недостаточно сведений, нужна дополнительная информация или возврат автору' },
];

export interface ExpertProfileInfo {
  routes: string;
  is_chair: boolean;
  is_primary: boolean;
  status: string;
  deputy_user_id: number | null;
  deputy_name?: string | null;
}

export interface UserInfo {
  id: number;
  login: string;
  full_name: string;
  role: UserRole;
  position: string;
  department: string;
  is_active: boolean;
  is_student: boolean;
  supervisor_name: string | null;
  expert_profile?: ExpertProfileInfo | null;
}

export interface DemoAccount {
  login: string;
  full_name: string;
  role: UserRole;
  position: string;
  department: string;
}

export interface ApplicationFileInfo {
  id: number;
  file_kind: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  version: number;
  signed_by: string | null;
  signed_at: string | null;
  has_text: boolean;
  created_at: string;
}

export interface CommissionMemberInfo {
  id: number;
  expert_id: number;
  expert_name: string;
  expert_login?: string;
  expert_position: string;
  expert_department?: string;
  role_in_commission: string;
  replaced_expert_id: number | null;
  replaced_expert_name: string | null;
  assignment_reason: string;
}

export interface ExpertReviewInfo {
  id: number;
  expert_id: number;
  expert_name: string;
  checkboxes: string[];
  motivated_opinion: string;
  decision: string;
  signed_at: string;
}

export interface ExpertReviewStatusInfo {
  expert_id: number;
  expert_name: string;
  role_in_commission: string;
  reviewed: boolean;
  decision: string | null;
  signed_at: string | null;
}

export interface ApplicationSummary {
  id: number;
  reg_number: string | null;
  author_id: number;
  author_name: string | null;
  title: string;
  title_ru: string | null;
  material_type: string;
  coauthors: string[];
  publication_place: string;
  publication_date: string;
  language: string;
  direction: string;
  route: string;
  pages_count: number;
  status: ApplicationStatus;
  working_days_left: number;
  is_deadline_critical: boolean;
  submitted_at: string | null;
  review_deadline: string | null;
  return_reason: string | null;
  secretary_comment: string | null;
  conclusion_reg_number: string | null;
  created_at: string;
  expert_statuses?: ExpertReviewStatusInfo[];
  my_reviewed?: boolean;
}

export interface ApplicationDetail extends ApplicationSummary {
  editors: string[];
  is_student_work: boolean;
  supervisor_name: string | null;
  return_reason: string | null;
  secretary_comment: string | null;
  accepted_at: string | null;
  author_ref_signed_at: string | null;
  conclusion_reg_date: string | null;
  conclusion_decision: string | null;
  conclusion_text: string | null;
  chair_signed_at: string | null;
  chair_signed_by: string | null;
  files: ApplicationFileInfo[];
  commission: CommissionMemberInfo[];
  reviews: ExpertReviewInfo[];
}

export interface DirectoryItemInfo {
  id: number;
  category: string;
  code: string;
  name: string;
  meta_json: string;
  is_active: boolean;
}

export interface ExpertRegistryItem {
  user_id: number;
  login: string;
  full_name: string;
  position: string;
  department: string;
  is_active: boolean;
  routes: string;
  is_chair: boolean;
  is_primary: boolean;
  status: string;
  deputy_user_id: number | null;
  deputy_name: string | null;
  active_load: number;
}

export interface AuditLogEntry {
  id: number;
  timestamp: string;
  user_login: string;
  user_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  ip_address: string;
  entry_hash: string;
}

export interface AdminApplicationItem {
  id: number;
  reg_number: string | null;
  title: string;
  author_name: string | null;
  direction: string;
  route: string;
  status: ApplicationStatus;
  publication_date: string;
  created_at: string;
}
