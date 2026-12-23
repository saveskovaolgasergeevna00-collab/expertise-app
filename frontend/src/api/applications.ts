import {
  Application,
  ApplicationCreatePayload,
} from '../types/application';

declare const process: { env: Record<string, string | undefined> };

export const API_BASE_URL =
  process.env.API_BASE_URL || 'http://localhost:8000';

export async function checkHealth(): Promise<boolean> {
  const response = await fetch(`${API_BASE_URL}/health`);
  return response.ok;
}

export async function fetchApplications(
  authorId?: number
): Promise<Application[]> {
  const query =
    authorId !== undefined ? `?author_id=${encodeURIComponent(authorId)}` : '';
  const response = await fetch(`${API_BASE_URL}/applications${query}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Ошибка загрузки заявок: HTTP ${response.status}`);
  }

  return response.json() as Promise<Application[]>;
}

export async function createApplication(
  payload: ApplicationCreatePayload
): Promise<Application> {
  const response = await fetch(`${API_BASE_URL}/applications`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      title: payload.title,
      publication_date: payload.publication_date,
    }),
  });

  if (!response.ok) {
    throw new Error(`Ошибка сохранения заявки: HTTP ${response.status}`);
  }

  return response.json() as Promise<Application>;
}
