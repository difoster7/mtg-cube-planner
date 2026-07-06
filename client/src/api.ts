import type { Board, CardData, ChangelogEntry, Cube, CubeCard, Tag } from '@cube/shared';

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'content-type': 'application/json' },
    ...init
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.error ?? `Request failed: ${res.status}`);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const listCubes = () => req<Cube[]>('/api/cubes');
export const createCube = (name: string) =>
  req<Cube>('/api/cubes', { method: 'POST', body: JSON.stringify({ name }) });
export const getCube = (id: number) => req<Cube>(`/api/cubes/${id}`);
export const listCubeCards = (cubeId: number) => req<CubeCard[]>(`/api/cubes/${cubeId}/cards`);
export const addCardByName = (cubeId: number, name: string) =>
  req<CubeCard>(`/api/cubes/${cubeId}/cards`, { method: 'POST', body: JSON.stringify({ name }) });
export const removeCubeCard = (cubeId: number, rowId: number) =>
  req<void>(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });
export const autocomplete = (q: string) =>
  req<string[]>(`/api/scryfall/autocomplete?q=${encodeURIComponent(q)}`);
export const listTags = (cubeId: number) => req<Tag[]>(`/api/cubes/${cubeId}/tags`);
export const addCardTag = (cubeId: number, rowId: number, name: string) =>
  req<Tag>(`/api/cubes/${cubeId}/cards/${rowId}/tags`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
export const removeCardTag = (cubeId: number, rowId: number, tagId: number) =>
  req<void>(`/api/cubes/${cubeId}/cards/${rowId}/tags/${tagId}`, { method: 'DELETE' });
export const updateCubeCard = (
  cubeId: number,
  rowId: number,
  patch: { notes?: string; board?: Board }
) =>
  req<CubeCard>(`/api/cubes/${cubeId}/cards/${rowId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch)
  });
export const resolveCards = (names: string[]) =>
  req<{ resolved: Record<string, CardData>; unresolved: string[] }>('/api/cards/resolve', {
    method: 'POST',
    body: JSON.stringify({ names })
  });
export const importCards = (
  cubeId: number,
  payload: {
    entries: { scryfallId: string; count: number; maybeboard: boolean; tags: string[] }[];
    tags: string[];
  }
) => req<{ added: number }>(`/api/cubes/${cubeId}/import`, { method: 'POST', body: JSON.stringify(payload) });
export const listChangelog = (cubeId: number) =>
  req<ChangelogEntry[]>(`/api/cubes/${cubeId}/changelog`);
export const createVersion = (cubeId: number, name: string) =>
  req<ChangelogEntry>(`/api/cubes/${cubeId}/versions`, {
    method: 'POST',
    body: JSON.stringify({ name })
  });
export const revertTo = (cubeId: number, eventId: number) =>
  req<{ added: number; cut: number }>(`/api/cubes/${cubeId}/revert`, {
    method: 'POST',
    body: JSON.stringify({ eventId })
  });
