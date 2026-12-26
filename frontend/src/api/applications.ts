import { apiFetch, getApiUrl } from './client';
import {
  AdminApplicationItem,
  ApplicationDetail,
  ApplicationSummary,
  AuditLogEntry,
  DemoAccount,
  DirectoryItemInfo,
  ExpertRegistryItem,
  UserInfo,
} from '../types/domain';

export async function fetchDemoAccounts(): Promise<DemoAccount[]> {
  return apiFetch<DemoAccount[]>('/auth/demo-accounts');
}

export async function loginWithPassword(
  login: string,
  password: string
): Promise<{ user: UserInfo }> {
  return apiFetch<{ user: UserInfo }>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ login, password }),
  });
}

export async function registerAuthor(payload: {
  login: string;
  password: string;
  full_name: string;
  department: string;
  position: string;
  is_student: boolean;
  supervisor_name?: string;
}): Promise<{ user: UserInfo }> {
  return apiFetch<{ user: UserInfo }>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateMyProfile(payload: {
  full_name: string;
  department: string;
  position: string;
  is_student: boolean;
  supervisor_name?: string;
  expert_status?: string;
}): Promise<UserInfo> {
  return apiFetch<UserInfo>('/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function changeMyPassword(
  current_password: string,
  new_password: string
): Promise<void> {
  await apiFetch('/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ current_password, new_password }),
  });
}

export async function fetchCurrentUser(): Promise<UserInfo> {
  return apiFetch<UserInfo>('/auth/me');
}

export async function logoutSession(): Promise<void> {
  await apiFetch('/auth/logout', { method: 'POST' });
}

export async function fetchDirectories(category?: string): Promise<DirectoryItemInfo[]> {
  const q = category ? `?category=${encodeURIComponent(category)}` : '';
  return apiFetch<DirectoryItemInfo[]>(`/directories${q}`);
}

export async function fetchApplications(params?: {
  status?: string;
  route?: string;
  search?: string;
  critical_only?: boolean;
  archived_only?: boolean;
  my_own?: boolean;
  scope?: 'mine' | 'assigned';
}): Promise<ApplicationSummary[]> {
  const sp = new URLSearchParams();
  if (params?.status) sp.set('status', params.status);
  if (params?.route) sp.set('route', params.route);
  if (params?.search) sp.set('search', params.search);
  if (params?.critical_only) sp.set('critical_only', 'true');
  if (params?.archived_only) sp.set('archived_only', 'true');
  if (params?.scope) sp.set('scope', params.scope);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<ApplicationSummary[]>(`/applications${q}`);
}

export async function fetchApplicationDetail(id: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${id}`);
}

export interface CreateApplicationInput {
  title: string;
  title_ru?: string;
  material_type: string;
  coauthors: string[];
  editors: string[];
  publication_place: string;
  publication_date: string;
  language: string;
  direction: string;
  pages_count: number;
  is_student_work: boolean;
  supervisor_name?: string;
  submit?: boolean;
}

export function fetchPublicationDeadline(publicationDate: string, signal: AbortSignal) {
  return apiFetch<{ allowed: boolean; working_days_left: number; max_upload_bytes: number }>(
    '/applications/publication-deadline?publication_date=' + encodeURIComponent(publicationDate),
    { signal }
  );
}

export async function createApplication(
  payload: CreateApplicationInput
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>('/applications', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function uploadApplicationFile(
  appId: number,
  fileKind: string,
  file: File,
  options?: { displayName?: string; autoRename?: boolean }
): Promise<{ id: number; original_filename: string; version: number }> {
  const form = new FormData();
  form.append('file_kind', fileKind);
  form.append('file', file);
  if (options?.displayName && options.displayName.trim()) {
    form.append('display_name', options.displayName.trim());
  }
  if (options?.autoRename) {
    form.append('auto_rename', 'true');
  }
  return apiFetch(`/applications/${appId}/files`, {
    method: 'POST',
    body: form,
  });
}

export async function generateAuthorRef(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/generate-author-ref`, {
    method: 'POST',
  });
}

export async function submitApplication(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/submit`, {
    method: 'POST',
  });
}

export async function withdrawApplication(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/withdraw`, {
    method: 'POST',
  });
}

export async function acceptApplication(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/accept`, {
    method: 'POST',
  });
}

export async function returnApplication(
  appId: number,
  reason: string,
  comment: string
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/return`, {
    method: 'POST',
    body: JSON.stringify({ reason, comment }),
  });
}

export async function autoRouteApplication(
  appId: number,
  apply: boolean,
  reviewDeadline?: string,
  direction?: string
): Promise<{
  suggestion: {
    route: string;
    notes: string[];
    members: Array<{
      expert_id: number;
      full_name: string;
      role_in_commission: string;
      replaced_expert_name: string | null;
      assignment_reason: string;
    }>;
  };
  application: ApplicationDetail | null;
}> {
  return apiFetch(`/applications/${appId}/auto-route`, {
    method: 'POST',
    body: JSON.stringify({
      apply,
      direction: direction || null,
      review_deadline: reviewDeadline || null,
    }),
  });
}

export async function updateApplicationDirection(
  appId: number,
  direction: string
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/direction`, {
    method: 'PATCH',
    body: JSON.stringify({ direction }),
  });
}

export async function updateApplication(
  appId: number,
  payload: Partial<CreateApplicationInput>
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });
}

export async function setCommission(
  appId: number,
  expertIds: number[],
  reviewDeadline?: string,
  direction?: string
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/commission`, {
    method: 'PUT',
    body: JSON.stringify({
      expert_ids: expertIds,
      direction: direction || null,
      review_deadline: reviewDeadline || null,
      start_review: true,
    }),
  });
}

export async function submitReview(
  appId: number,
  checkboxes: string[],
  motivatedOpinion: string,
  decision: string
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/reviews`, {
    method: 'POST',
    body: JSON.stringify({
      checkboxes,
      motivated_opinion: motivatedOpinion,
      decision,
    }),
  });
}

export async function generateConclusion(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/conclusion`, {
    method: 'POST',
  });
}

export async function approveConclusion(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/approve`, {
    method: 'POST',
  });
}

export async function archiveApplication(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/archive`, {
    method: 'POST',
  });
}

export async function previewFile(
  appId: number,
  fileId: number
): Promise<{
  id: number;
  file_kind: string;
  original_filename: string;
  mime_type: string;
  version: number;
  extracted_text: string;
  inline_url: string | null;
  protected?: boolean;
  watermark?: string | null;
}> {
  return apiFetch(`/applications/${appId}/files/${fileId}/preview`);
}

export function getFileDownloadUrl(appId: number, fileId: number): string {
  return getApiUrl(`/applications/${appId}/files/${fileId}/download`);
}

export function getFileInlineUrl(appId: number, fileId: number): string {
  return getApiUrl(`/applications/${appId}/files/${fileId}/inline`);
}

export function getRegistryExportUrl(): string {
  return getApiUrl('/applications/export/csv');
}

export async function fetchExperts(): Promise<ExpertRegistryItem[]> {
  return apiFetch<ExpertRegistryItem[]>('/admin/experts');
}

export async function updateExpertProfile(
  userId: number,
  changes: Partial<Pick<ExpertRegistryItem, 'status' | 'routes' | 'deputy_user_id'>>
): Promise<void> {
  await apiFetch('/admin/experts/' + userId, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
}

export async function fetchAdminUsers(
  search?: string,
  role?: string
): Promise<UserInfo[]> {
  const sp = new URLSearchParams();
  if (search) sp.set('search', search);
  if (role) sp.set('role', role);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<UserInfo[]>(`/admin/users${q}`);
}

export async function createAdminUser(payload: {
  login: string;
  password: string;
  full_name: string;
  role: string;
  position: string;
  department: string;
}): Promise<void> {
  await apiFetch('/admin/users', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateAdminUser(
  userId: number,
  payload: { role?: string; is_active?: boolean; new_password?: string }
): Promise<void> {
  await apiFetch(`/admin/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminUser(userId: number): Promise<void> {
  await apiFetch(`/admin/users/${userId}`, {
    method: 'DELETE',
  });
}

export async function createDirectoryEntry(payload: {
  category: string;
  code: string;
  name: string;
}): Promise<void> {
  await apiFetch('/admin/directories', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateDirectoryEntry(
  id: number,
  changes: Partial<Pick<DirectoryItemInfo, 'is_active' | 'name' | 'meta_json'>>
): Promise<void> {
  await apiFetch(`/admin/directories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  });
}

export async function fetchAuditLog(params?: {
  role?: string;
  action?: string;
  user_login?: string;
}): Promise<{ chain_valid: boolean; items: AuditLogEntry[] }> {
  const sp = new URLSearchParams();
  if (params?.role) sp.set('role', params.role);
  if (params?.action) sp.set('action', params.action);
  if (params?.user_login) sp.set('user_login', params.user_login);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch(`/admin/audit${q}`);
}

export function getAuditExportUrl(): string {
  return getApiUrl('/admin/audit/export');
}

export async function fetchAdminApplications(params?: {
  search?: string;
  status?: string;
}): Promise<AdminApplicationItem[]> {
  const sp = new URLSearchParams();
  if (params?.search) sp.set('search', params.search);
  if (params?.status) sp.set('status', params.status);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch<AdminApplicationItem[]>(`/admin/applications${q}`);
}

export async function deleteAdminApplication(
  appId: number
): Promise<{ status: string; id: number }> {
  return apiFetch<{ status: string; id: number }>(`/admin/applications/${appId}`, {
    method: 'DELETE',
  });
}
