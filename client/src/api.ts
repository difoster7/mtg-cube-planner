import type {
  AgentProposal,
  Board,
  CardData,
  ChangelogEntry,
  Cube,
  CubeCard,
  Deck,
  DeckLands,
  DraftRecord,
  DraftState,
  Tag
} from '@cube/shared';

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
export const deleteCube = (id: number) =>
  req<void>(`/api/cubes/${id}`, { method: 'DELETE' });
export const updateCube = (
  id: number,
  patch: { notes?: string; agentInstructions?: string }
) => req<Cube>(`/api/cubes/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
export const updateCubeNotes = (id: number, notes: string) => updateCube(id, { notes });
export const listCubeCards = (cubeId: number) => req<CubeCard[]>(`/api/cubes/${cubeId}/cards`);
export const addCardByName = (cubeId: number, name: string) =>
  req<CubeCard>(`/api/cubes/${cubeId}/cards`, { method: 'POST', body: JSON.stringify({ name }) });
export const removeCubeCard = (cubeId: number, rowId: number) =>
  req<void>(`/api/cubes/${cubeId}/cards/${rowId}`, { method: 'DELETE' });
export const autocomplete = (q: string) =>
  req<string[]>(`/api/scryfall/autocomplete?q=${encodeURIComponent(q)}`);
export const getCardRulings = (scryfallId: string) =>
  req<{ publishedAt: string; comment: string }[]>(
    `/api/scryfall/rulings/${encodeURIComponent(scryfallId)}`
  );
export const getCardPreview = (name: string) =>
  req<{ name: string; imageNormal: string }>(
    `/api/scryfall/card?name=${encodeURIComponent(name)}`
  );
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
export const saveDraft = (cubeId: number, state: DraftState) =>
  req<DraftRecord>(`/api/cubes/${cubeId}/drafts`, { method: 'POST', body: JSON.stringify({ state }) });
export const listDrafts = (cubeId: number) => req<DraftRecord[]>(`/api/cubes/${cubeId}/drafts`);
export const getDraft = (draftId: number) => req<DraftRecord>(`/api/drafts/${draftId}`);
export const updateDraft = (draftId: number, state: DraftState) =>
  req<DraftRecord>(`/api/drafts/${draftId}`, { method: 'PATCH', body: JSON.stringify({ state }) });
export const createDeck = (
  draftId: number,
  payload: { name?: string; main?: string[]; side?: string[]; lands?: DeckLands }
) => req<Deck>(`/api/drafts/${draftId}/decks`, { method: 'POST', body: JSON.stringify(payload) });
export const listDecks = (draftId: number) => req<Deck[]>(`/api/drafts/${draftId}/decks`);
export const getDeck = (deckId: number) => req<Deck>(`/api/decks/${deckId}`);
export const updateDeck = (
  deckId: number,
  patch: { name?: string; main?: string[]; side?: string[]; lands?: DeckLands }
) => req<Deck>(`/api/decks/${deckId}`, { method: 'PATCH', body: JSON.stringify(patch) });
export const getAgentSettings = () => req<{ hasToken: boolean }>('/api/settings/agent');
export const setAgentToken = (token: string) =>
  req<{ hasToken: boolean }>('/api/settings/agent', {
    method: 'PUT',
    body: JSON.stringify({ token })
  });
export interface AgentStreamHandlers {
  onThinking?: (text: string) => void;
  onText?: (text: string) => void;
  onTool?: (name: string) => void;
}

export interface AgentTurnResult {
  reply: string;
  proposals: AgentProposal[];
  sessionId: string | null;
}

export async function agentChat(
  cubeId: number,
  message: string,
  sessionId: string | null,
  handlers: AgentStreamHandlers = {}
): Promise<AgentTurnResult> {
  const res = await fetch(`/api/cubes/${cubeId}/agent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message, sessionId: sessionId ?? undefined })
  });
  if (!res.ok || !res.body) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error ?? `request failed (${res.status})`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: AgentTurnResult | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });
    let sep: number;
    while ((sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      const event = /^event: (.+)$/m.exec(frame)?.[1];
      const dataLine = /^data: (.+)$/m.exec(frame)?.[1];
      if (!dataLine) continue;
      const data = JSON.parse(dataLine);
      if (event === 'thinking') handlers.onThinking?.(data.text);
      else if (event === 'text') handlers.onText?.(data.text);
      else if (event === 'tool') handlers.onTool?.(data.name);
      else if (event === 'done') result = data as AgentTurnResult;
      else if (event === 'error') throw new Error(String(data.error ?? 'agent error'));
    }
    if (done) break;
  }
  if (!result) throw new Error('stream ended without a result');
  return result;
}
