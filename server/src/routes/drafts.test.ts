import { describe, expect, it, vi } from 'vitest';
import { createDraft } from '@cube/shared';
import { createApp } from '../app';
import { createDb } from '../db/index';

function setup() {
  return createApp(createDb(':memory:'), { fetchCard: vi.fn(), autocomplete: vi.fn() });
}

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body)
});

const state = createDraft(
  { players: 2, packsPerPlayer: 1, cardsPerPack: 2, picksPerRound: 1, seed: 1 },
  ['a', 'b', 'c', 'd']
);

async function seedDraft(app: ReturnType<typeof setup>) {
  const cube = await (await app.request('/api/cubes', json({ name: 'T' }))).json();
  const draft = await (
    await app.request(`/api/cubes/${cube.id}/drafts`, json({ state }))
  ).json();
  return { cubeId: cube.id as number, draftId: draft.id as number };
}

describe('draft routes', () => {
  it('creates, lists, gets, and patches a draft with derived status', async () => {
    const app = setup();
    const { cubeId, draftId } = await seedDraft(app);

    const list = await (await app.request(`/api/cubes/${cubeId}/drafts`)).json();
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe('active');
    expect(list[0].state.hands).toEqual(state.hands);

    const done = { ...state, complete: true };
    const patched = await (
      await app.request(`/api/drafts/${draftId}`, json({ state: done }, 'PATCH'))
    ).json();
    expect(patched.status).toBe('complete');

    const got = await (await app.request(`/api/drafts/${draftId}`)).json();
    expect(got.state.complete).toBe(true);
  });

  it('404s on unknown cube or draft', async () => {
    const app = setup();
    expect((await app.request('/api/cubes/9/drafts', json({ state }))).status).toBe(404);
    expect((await app.request('/api/drafts/9')).status).toBe(404);
    expect((await app.request('/api/drafts/9', json({ state }, 'PATCH'))).status).toBe(404);
  });
});

describe('deck routes', () => {
  it('creates, gets, and patches a deck', async () => {
    const app = setup();
    const { draftId } = await seedDraft(app);

    const created = await (
      await app.request(`/api/drafts/${draftId}/decks`, json({ side: ['a', 'b'] }))
    ).json();
    expect(created.name).toBe('Draft deck');
    expect(created.side).toEqual(['a', 'b']);
    expect(created.lands).toEqual({ W: 0, U: 0, B: 0, R: 0, G: 0 });

    const list = await (await app.request(`/api/drafts/${draftId}/decks`)).json();
    expect(list).toHaveLength(1);

    const patched = await (
      await app.request(
        `/api/decks/${created.id}`,
        json({ name: 'Izzet', main: ['a'], side: ['b'], lands: { W: 0, U: 9, B: 0, R: 8, G: 0 } }, 'PATCH')
      )
    ).json();
    expect(patched.name).toBe('Izzet');
    expect(patched.main).toEqual(['a']);
    expect(patched.lands.U).toBe(9);

    const got = await (await app.request(`/api/decks/${created.id}`)).json();
    expect(got.main).toEqual(['a']);
  });

  it('404s on unknown draft or deck', async () => {
    const app = setup();
    expect((await app.request('/api/drafts/9/decks', json({}))).status).toBe(404);
    expect((await app.request('/api/decks/9')).status).toBe(404);
    expect((await app.request('/api/decks/9', json({ name: 'x' }, 'PATCH'))).status).toBe(404);
  });
});
