import type { Cube, CubeCard } from '@cube/shared';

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
