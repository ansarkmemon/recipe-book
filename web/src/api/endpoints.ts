import { request } from './client';
import type { Page, RecipeDetail, RecipeSummary, RecipeUpdate, UploadView } from './types';

export const RECIPE_PAGE_SIZE = 20;

function query(params: Record<string, string | number | undefined>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

export function listRecipes(p: { q?: string; cursor?: string; limit?: number }): Promise<Page<RecipeSummary>> {
  const q = p.q?.trim() ? p.q.trim() : undefined;
  return request(`/v1/recipes${query({ q, cursor: p.cursor, limit: p.limit ?? RECIPE_PAGE_SIZE })}`);
}

export const getRecipe = (id: string): Promise<RecipeDetail> => request(`/v1/recipes/${encodeURIComponent(id)}`);

export const updateRecipe = (id: string, body: RecipeUpdate): Promise<RecipeDetail> =>
  request(`/v1/recipes/${encodeURIComponent(id)}`, json('PUT', body));

export const deleteRecipe = (id: string): Promise<void> =>
  request(`/v1/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' });

export function setCover(id: string, image: Blob): Promise<RecipeDetail> {
  const form = new FormData();
  form.append('file', image, 'cover.jpg');
  return request(`/v1/recipes/${encodeURIComponent(id)}/cover`, { method: 'PUT', body: form });
}

export const removeCover = (id: string): Promise<RecipeDetail> =>
  request(`/v1/recipes/${encodeURIComponent(id)}/cover`, { method: 'DELETE' });

export function createUpload(files: File[]): Promise<UploadView> {
  const form = new FormData();
  for (const f of files) form.append('files', f, f.name);
  return request('/v1/uploads', { method: 'POST', body: form });
}

export const listUploads = (p: { cursor?: string; limit?: number }): Promise<Page<UploadView>> =>
  request(`/v1/uploads${query({ cursor: p.cursor, limit: p.limit })}`);

export const getUpload = (id: string): Promise<UploadView> => request(`/v1/uploads/${encodeURIComponent(id)}`);

export const retryUpload = (id: string): Promise<UploadView> =>
  request(`/v1/uploads/${encodeURIComponent(id)}/retry`, { method: 'POST' });
