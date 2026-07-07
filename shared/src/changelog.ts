import type { Board } from './card';

export type ChangelogEvent =
  | { kind: 'add'; scryfallId: string; name: string; board: Board }
  | { kind: 'cut'; scryfallId: string; name: string; board: Board }
  | { kind: 'move'; scryfallId: string; name: string; from: Board; to: Board }
  | { kind: 'tag'; scryfallId: string; name: string; tag: string; action: 'add' | 'remove' }
  | { kind: 'version'; name: string };

export interface ChangelogEntry {
  id: number;
  cubeId: number;
  createdAt: string;
  event: ChangelogEvent;
}

export interface CubeState {
  counts: Map<string, number>;
  names: Map<string, string>;
}

export const stateKey = (scryfallId: string, board: Board) => `${scryfallId}|${board}`;

export function replayChangelog(entries: ChangelogEntry[], uptoId?: number): CubeState {
  const counts = new Map<string, number>();
  const names = new Map<string, string>();
  const bump = (key: string, delta: number) => {
    const next = (counts.get(key) ?? 0) + delta;
    if (next <= 0) counts.delete(key);
    else counts.set(key, next);
  };
  for (const entry of entries) {
    if (uptoId !== undefined && entry.id > uptoId) break;
    const ev = entry.event;
    if (ev.kind === 'version') continue;
    names.set(ev.scryfallId, ev.name);
    if (ev.kind === 'add') bump(stateKey(ev.scryfallId, ev.board), 1);
    else if (ev.kind === 'cut') bump(stateKey(ev.scryfallId, ev.board), -1);
    else if (ev.kind === 'move') {
      bump(stateKey(ev.scryfallId, ev.from), -1);
      bump(stateKey(ev.scryfallId, ev.to), 1);
    }
  }
  return { counts, names };
}

export interface DiffLine {
  scryfallId: string;
  name: string;
  board: Board;
  count: number;
}

export interface ChangelogDiff {
  added: DiffLine[];
  cut: DiffLine[];
}

export function diffChangelog(
  entries: ChangelogEntry[],
  fromId: number | undefined,
  toId: number | undefined
): ChangelogDiff {
  const from = replayChangelog(entries, fromId);
  const to = replayChangelog(entries, toId);
  const added: DiffLine[] = [];
  const cut: DiffLine[] = [];
  const keys = new Set([...from.counts.keys(), ...to.counts.keys()]);
  for (const key of keys) {
    const delta = (to.counts.get(key) ?? 0) - (from.counts.get(key) ?? 0);
    if (!delta) continue;
    const [scryfallId, board] = key.split('|') as [string, Board];
    const name = to.names.get(scryfallId) ?? from.names.get(scryfallId) ?? scryfallId;
    (delta > 0 ? added : cut).push({ scryfallId, name, board, count: Math.abs(delta) });
  }
  const byName = (a: DiffLine, b: DiffLine) => a.name.localeCompare(b.name);
  return { added: added.sort(byName), cut: cut.sort(byName) };
}

export function replayTags(entries: ChangelogEntry[], uptoId?: number): Map<string, string[]> {
  const sets = new Map<string, Set<string>>();
  for (const entry of entries) {
    if (uptoId !== undefined && entry.id > uptoId) break;
    const ev = entry.event;
    if (ev.kind !== 'tag') continue;
    const set = sets.get(ev.scryfallId) ?? new Set<string>();
    if (ev.action === 'add') set.add(ev.tag);
    else set.delete(ev.tag);
    sets.set(ev.scryfallId, set);
  }
  return new Map([...sets.entries()].map(([id, set]) => [id, [...set]]));
}

export function versionsIn(
  entries: ChangelogEntry[]
): { id: number; name: string; createdAt: string }[] {
  return entries.flatMap((entry) =>
    entry.event.kind === 'version'
      ? [{ id: entry.id, name: entry.event.name, createdAt: entry.createdAt }]
      : []
  );
}
