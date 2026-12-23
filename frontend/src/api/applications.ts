import { apiFetch, getApiUrl } from './client';
import {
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

export async function loginSSO(login: string): Promise<{ user: UserInfo }> {
  return apiFetch<{ user: UserInfo }>('/auth/sso/login', {
    method: 'POST',
    body: JSON.stringify({ login }),
  });
}

export async function fetchCurrentUser(): Promise<UserInfo> {
  return apiFetch<UserInfo>('/auth/me');
}

export async function logoutSSO(): Promise<void> {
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
}): Promise<ApplicationSummary[]> {
  const sp = new URLSearchParams();
  if (params?.status) sp.set('status', params.status);
  if (params?.route) sp.set('route', params.route);
  if (params?.search) sp.set('search', params.search);
  if (params?.critical_only) sp.set('critical_only', 'true');
  if (params?.archived_only) sp.set('archived_only', 'true');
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
  file: File
): Promise<{ id: number; original_filename: string; version: number }> {
  const form = new FormData();
  form.append('file_kind', fileKind);
  form.append('file', file);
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
  reviewDeadline?: string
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
      review_deadline: reviewDeadline || null,
    }),
  });
}

export async function setCommission(
  appId: number,
  expertIds: number[],
  reviewDeadline?: string
): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/commission`, {
    method: 'PUT',
    body: JSON.stringify({
      expert_ids: expertIds,
      review_deadline: reviewDeadline || null,
      start_review: true,
    }),
  });
}

export async function runAiAnalyze(appId: number): Promise<ApplicationDetail> {
  return apiFetch<ApplicationDetail>(`/applications/${appId}/ai-analyze`, {
    method: 'POST',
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
  original_filename: string;
  mime_type: string;
  extracted_text: string;
  inline_url: string | null;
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

export async function updateExpertStatus(
  userId: number,
  status: string,
  deputyUserId?: number | null
): Promise<void> {
  await apiFetch(`/admin/experts/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify({
      status,
      deputy_user_id: deputyUserId,
    }),
  });
}

export async function fetchAdminUsers(): Promise<UserInfo[]> {
  return apiFetch<UserInfo[]>('/admin/users');
}

export async function createAdminUser(payload: {
  login: string;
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
  payload: { role?: string; is_active?: boolean }
): Promise<void> {
  await apiFetch(`/admin/users/${userId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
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

export async function toggleDirectoryEntry(
  id: number,
  is_active: boolean
): Promise<void> {
  await apiFetch(`/admin/directories/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active }),
  });
}

export async function fetchAuditLog(params?: {
  role?: string;
  action?: string;
}): Promise<{ chain_valid: boolean; items: AuditLogEntry[] }> {
  const sp = new URLSearchParams();
  if (params?.role) sp.set('role', params.role);
  if (params?.action) sp.set('action', params.action);
  const q = sp.toString() ? `?${sp.toString()}` : '';
  return apiFetch(`/admin/audit${q}`);
}

export function getAuditExportUrl(): string {
  return getApiUrl('/admin/audit/export');
}
