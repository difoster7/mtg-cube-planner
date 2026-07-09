import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  BASIC_COLORS,
  BASIC_LAND_NAMES,
  emptyLands,
  exportDeckArena,
  exportDeckCod,
  exportDeckDek,
  type CardData,
  type DeckLands
} from '@cube/shared';
import { getDeck, getDraft, listCubeCards, updateDeck } from '../api';
import { download } from '../download';
import { Button } from '../components/ui/Button';

function CardList({
  ids,
  cardsById,
  onMove
}: {
  ids: string[];
  cardsById: Map<string, CardData>;
  onMove: (index: number) => void;
}) {
  const sorted = ids
    .map((id, index) => ({ id, index, card: cardsById.get(id) }))
    .sort(
      (a, b) =>
        (a.card?.manaValue ?? 0) - (b.card?.manaValue ?? 0) ||
        (a.card?.name ?? a.id).localeCompare(b.card?.name ?? b.id)
    );
  return (
    <ul className="space-y-0.5 text-sm">
      {sorted.map(({ id, index, card }) => (
        <li key={`${id}-${index}`}>
          <button
            type="button"
            onClick={() => onMove(index)}
            className="w-full rounded px-1 text-left transition-colors duration-150 hover:bg-raised"
          >
            {card?.name ?? id} <span className="text-ink-muted/70">({card?.manaValue ?? '?'})</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function DeckPage() {
  const deckId = Number(useParams().id);
  const [name, setName] = useState('');
  const [main, setMain] = useState<string[] | null>(null);
  const [lands, setLands] = useState<DeckLands>(emptyLands());

  const { data: deck } = useQuery({ queryKey: ['deck', deckId], queryFn: () => getDeck(deckId) });
  const draftId = deck?.draftId;
  const { data: draft } = useQuery({
    queryKey: ['draft', draftId],
    queryFn: () => getDraft(draftId!),
    enabled: !!draftId
  });
  const cubeId = draft?.cubeId;
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId!),
    enabled: !!cubeId
  });

  useEffect(() => {
    if (deck && main === null) {
      setName(deck.name);
      setMain(deck.main);
      setLands(deck.lands);
    }
  }, [deck, main]);

  const cardsById = useMemo(
    () => new Map((cards ?? []).map((row) => [row.card.scryfallId, row.card])),
    [cards]
  );

  const pool = draft?.state.pools[0] ?? [];
  const side = useMemo(() => {
    const remaining = [...pool];
    for (const id of main ?? []) {
      const i = remaining.indexOf(id);
      if (i !== -1) remaining.splice(i, 1);
    }
    return remaining;
  }, [pool, main]);

  const save = useMutation({
    mutationFn: () => updateDeck(deckId, { name, main: main ?? [], side, lands })
  });

  if (!deck || main === null) return <p className="text-sm text-ink-muted">Loading…</p>;

  const landTotal = BASIC_COLORS.reduce((sum, c) => sum + lands[c], 0);
  const resolve = (ids: string[]) =>
    ids.map((id) => cardsById.get(id)).filter((c): c is CardData => !!c);
  const mainCards = resolve(main);
  const curve = Array.from({ length: 8 }, (_, mv) =>
    mainCards.filter((c) => Math.min(c.manaValue, 7) === mv).length
  );
  const colorCounts = new Map<string, number>();
  for (const c of mainCards)
    for (const col of c.colors) colorCounts.set(col, (colorCounts.get(col) ?? 0) + 1);

  const exports: [string, () => string][] = [
    ['Arena .txt', () => exportDeckArena(mainCards, resolve(side), lands)],
    ['MTGO .dek', () => exportDeckDek(mainCards, resolve(side), lands)],
    ['Cockatrice .cod', () => exportDeckCod(name, mainCards, resolve(side), lands)]
  ];
  const extFor = (label: string) => label.split('.').pop() ?? 'txt';

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Deck name"
          className="rounded-lg border border-edge bg-surface px-2 py-1 text-lg font-bold text-ink focus:border-accent focus:outline-none"
        />
        <div className="flex items-baseline gap-3">
          <Link to={`/drafts/${deck.draftId}`} className="text-sm font-medium text-accent hover:underline">
            Back to draft
          </Link>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Button variant="primary" className="px-4" onClick={() => save.mutate()} disabled={save.isPending}>
          Save
        </Button>
        {save.isSuccess && <span className="text-emerald-400">Saved.</span>}
        {exports.map(([label, make]) => (
          <Button
            key={label}
            variant="ghost"
            onClick={() => download(`${name}.${extFor(label)}`, make(), 'text/plain')}
          >
            {label}
          </Button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-4 text-sm">
        {BASIC_COLORS.map((c) => (
          <span key={c} className="flex items-center gap-1">
            {BASIC_LAND_NAMES[c]}
            <button
              type="button"
              aria-label={`Remove ${BASIC_LAND_NAMES[c]}`}
              onClick={() => setLands({ ...lands, [c]: Math.max(0, lands[c] - 1) })}
              className="rounded border border-edge px-1.5 text-ink-muted transition-colors duration-150 hover:border-slate-500 hover:text-ink"
            >
              −
            </button>
            {lands[c]}
            <button
              type="button"
              aria-label={`Add ${BASIC_LAND_NAMES[c]}`}
              onClick={() => setLands({ ...lands, [c]: lands[c] + 1 })}
              className="rounded border border-edge px-1.5 text-ink-muted transition-colors duration-150 hover:border-slate-500 hover:text-ink"
            >
              +
            </button>
          </span>
        ))}
      </div>

      <div className="mb-4 text-sm text-ink-muted">
        Curve:{' '}
        {curve.map((n, mv) => (
          <span key={mv} className="mr-2">
            {mv === 7 ? '7+' : mv}:{n}
          </span>
        ))}
        · Colors:{' '}
        {[...colorCounts.entries()].map(([c, n]) => (
          <span key={c} className="mr-1">
            {c}:{n}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-6">
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Pool ({side.length})
          </h2>
          <CardList ids={side} cardsById={cardsById} onMove={(i) => setMain([...main, side[i]])} />
        </section>
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Deck ({main.length} + {landTotal} lands)
          </h2>
          <CardList
            ids={main}
            cardsById={cardsById}
            onMove={(i) => setMain(main.filter((_, j) => j !== i))}
          />
        </section>
      </div>
    </div>
  );
}
