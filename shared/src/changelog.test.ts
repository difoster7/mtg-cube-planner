import { describe, expect, it } from 'vitest';
import {
  diffChangelog,
  replayChangelog,
  replayTags,
  versionsIn,
  type ChangelogEntry,
  type ChangelogEvent
} from './changelog';

const e = (id: number, event: ChangelogEvent): ChangelogEntry => ({
  id,
  cubeId: 1,
  createdAt: '2026-07-06',
  event
});

const sample: ChangelogEntry[] = [
  e(1, { kind: 'add', scryfallId: 'a', name: 'A', board: 'main' }),
  e(2, { kind: 'add', scryfallId: 'a', name: 'A', board: 'main' }),
  e(3, { kind: 'version', name: 'v1' }),
  e(4, { kind: 'cut', scryfallId: 'a', name: 'A', board: 'main' }),
  e(5, { kind: 'add', scryfallId: 'b', name: 'B', board: 'main' }),
  e(6, { kind: 'move', scryfallId: 'b', name: 'B', from: 'main', to: 'maybe' }),
  e(7, { kind: 'tag', scryfallId: 'b', name: 'B', tag: 'burn', action: 'add' })
];

describe('replayChangelog', () => {
  it('accumulates adds, cuts, and moves', () => {
    const state = replayChangelog(sample);
    expect(state.counts.get('a|main')).toBe(1);
    expect(state.counts.get('b|main')).toBeUndefined();
    expect(state.counts.get('b|maybe')).toBe(1);
    expect(state.names.get('b')).toBe('B');
  });

  it('stops at uptoId (inclusive)', () => {
    const state = replayChangelog(sample, 2);
    expect(state.counts.get('a|main')).toBe(2);
    expect(state.counts.has('b|maybe')).toBe(false);
  });

  it('returns empty state for uptoId 0', () => {
    expect(replayChangelog(sample, 0).counts.size).toBe(0);
  });
});

describe('diffChangelog', () => {
  it('computes added and cut between a version and now', () => {
    const diff = diffChangelog(sample, 3, undefined);
    expect(diff.added).toEqual([{ scryfallId: 'b', name: 'B', board: 'maybe', count: 1 }]);
    expect(diff.cut).toEqual([{ scryfallId: 'a', name: 'A', board: 'main', count: 1 }]);
  });

  it('treats fromId 0 as an empty cube', () => {
    const diff = diffChangelog(sample, 0, 3);
    expect(diff.added).toEqual([{ scryfallId: 'a', name: 'A', board: 'main', count: 2 }]);
    expect(diff.cut).toEqual([]);
  });
});

describe('versionsIn', () => {
  it('extracts version markers', () => {
    expect(versionsIn(sample)).toEqual([{ id: 3, name: 'v1', createdAt: '2026-07-06' }]);
  });
});

describe('replayTags', () => {
  const tagged: ChangelogEntry[] = [
    e(1, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'burn', action: 'add' }),
    e(2, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'combo', action: 'add' }),
    e(3, { kind: 'version', name: 'v1' }),
    e(4, { kind: 'tag', scryfallId: 'a', name: 'A', tag: 'burn', action: 'remove' })
  ];

  it('applies adds and removes up to a point', () => {
    expect(replayTags(tagged, 3).get('a')?.sort()).toEqual(['burn', 'combo']);
    expect(replayTags(tagged).get('a')).toEqual(['combo']);
  });
});
