import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  advanceBots,
  applyPick,
  colorCategory,
  emptyLands,
  type CardData,
  type DraftState
} from '@cube/shared';
import { createDeck, getDraft, listCubeCards, listDecks, updateDraft } from '../api';
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';

function PackGrid({
  cardIds,
  cardsById,
  onPick
}: {
  cardIds: string[];
  cardsById: Map<string, CardData>;
  onPick: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
      {cardIds.map((id) => {
        const card = cardsById.get(id);
        return (
          <button key={id} type="button" onClick={() => onPick(id)} className="group" title={card?.name ?? id}>
            {card?.imageNormal ? (
              <img
                src={card.imageNormal}
                alt={card.name}
                className="w-full rounded-xl transition duration-150 group-hover:scale-[1.02] group-hover:shadow-lg group-hover:shadow-black/50 group-hover:ring-2 group-hover:ring-accent"
              />
            ) : (
              <span className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border border-edge bg-surface p-2 text-center text-xs text-ink-muted group-hover:ring-2 group-hover:ring-accent">
                {card?.name ?? id}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const COLOR_LABELS: Record<string, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multicolor',
  colorless: 'Colorless'
};

function PoolPanel({ cardIds, cardsById }: { cardIds: string[]; cardsById: Map<string, CardData> }) {
  const groups = new Map<string, CardData[]>();
  for (const id of cardIds) {
    const card = cardsById.get(id);
    if (!card) continue;
    const key = colorCategory(card.colors);
    const list = groups.get(key) ?? [];
    list.push(card);
    groups.set(key, list);
  }
  const order = ['W', 'U', 'B', 'R', 'G', 'multi', 'colorless'];
  return (
    <aside className="w-64 shrink-0 self-start rounded-xl border border-edge bg-surface p-4 text-sm">
      <h2 className="mb-2 font-semibold">Your picks ({cardIds.length})</h2>
      {order
        .filter((key) => groups.has(key))
        .map((key) => {
          const list = groups
            .get(key)!
            .sort((a, b) => a.manaValue - b.manaValue || a.name.localeCompare(b.name));
          return (
            <div key={key} className="mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                {COLOR_LABELS[key]} ({list.length})
              </h3>
              <ul>
                {list.map((card, i) => (
                  <li key={`${card.scryfallId}-${i}`}>
                    {card.name} <span className="text-ink-muted/70">({card.manaValue})</span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
    </aside>
  );
}

export function DraftPage() {
  const draftId = Number(useParams().id);
  const navigate = useNavigate();
  const [state, setState] = useState<DraftState | null>(null);
  const [reviewRound, setReviewRound] = useState(0);
  const [reviewSeat, setReviewSeat] = useState(0);

  const { data: draft } = useQuery({ queryKey: ['draft', draftId], queryFn: () => getDraft(draftId) });
  const cubeId = draft?.cubeId;
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId!),
    enabled: !!cubeId
  });
  const complete = state?.complete ?? false;
  const { data: decks } = useQuery({
    queryKey: ['decks', draftId],
    queryFn: () => listDecks(draftId),
    enabled: complete
  });

  useEffect(() => {
    if (draft && !state) setState(draft.state);
  }, [draft, state]);

  const cardsById = useMemo(
    () => new Map((cards ?? []).map((row) => [row.card.scryfallId, row.card])),
    [cards]
  );

  const persist = useMutation({ mutationFn: (s: DraftState) => updateDraft(draftId, s) });
  const buildDeck = useMutation({
    mutationFn: () =>
      createDeck(draftId, {
        name: `Draft #${draftId} deck`,
        side: state?.pools[0] ?? [],
        lands: emptyLands()
      }),
    onSuccess: (deck) => navigate(`/decks/${deck.id}`)
  });

  const pick = (cardId: string) => {
    if (!state || state.complete || !cardsById.size) return;
    const next = advanceBots(applyPick(state, 0, cardId), 0, cardsById);
    setState(next);
    persist.mutate(next);
  };

  if (!state) return <p className="text-sm text-ink-muted">Loading…</p>;

  const name = (id: string) => cardsById.get(id)?.name ?? id;
  const userPicksThisRound = state.history.filter(
    (p) => p.seat === 0 && p.round === state.round
  ).length;
  const reviewPicks = state.history.filter(
    (p) => p.seat === reviewSeat && p.round === reviewRound
  );

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Draft #{draftId}</h1>
        <Link to={`/cubes/${draft?.cubeId}`} className="text-sm font-medium text-accent hover:underline">
          Back to cube
        </Link>
      </div>

      {!complete ? (
        <div className="flex gap-6">
          <div className="flex-1">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              Pack {state.round + 1} · Pick {userPicksThisRound + 1} · {state.hands[0].length} cards
            </h2>
            <PackGrid cardIds={state.hands[0]} cardsById={cardsById} onPick={pick} />
          </div>
          <PoolPanel cardIds={state.pools[0]} cardsById={cardsById} />
        </div>
      ) : (
        <div>
          <p className="mb-3 text-sm font-semibold text-emerald-400">
            Draft complete — {state.pools[0].length} cards in your pool.
          </p>
          <Button
            variant="primary"
            className="mb-6 px-4"
            onClick={() => (decks?.length ? navigate(`/decks/${decks[0].id}`) : buildDeck.mutate())}
            disabled={buildDeck.isPending}
          >
            Build deck
          </Button>

          <div className="flex gap-6">
            <div className="flex-1">
              <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Pick history
              </h2>
              <div className="mb-2 flex gap-2 text-sm">
                <label className="flex items-center gap-1">
                  Pack
                  <Select
                    value={reviewRound}
                    onChange={(e) => setReviewRound(Number(e.target.value))}
                  >
                    {Array.from({ length: state.config.packsPerPlayer }, (_, i) => (
                      <option key={i} value={i}>
                        {i + 1}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="flex items-center gap-1">
                  Seat
                  <Select
                    value={reviewSeat}
                    onChange={(e) => setReviewSeat(Number(e.target.value))}
                  >
                    {Array.from({ length: state.config.players }, (_, i) => (
                      <option key={i} value={i}>
                        {i === 0 ? 'You' : `Bot ${i}`}
                      </option>
                    ))}
                  </Select>
                </label>
              </div>
              <ol className="list-decimal pl-6 text-sm">
                {reviewPicks.map((p) => (
                  <li key={`${p.seat}-${p.round}-${p.pickInRound}`}>{name(p.cardId)}</li>
                ))}
              </ol>
            </div>
            <PoolPanel cardIds={state.pools[0]} cardsById={cardsById} />
          </div>
        </div>
      )}
    </div>
  );
}
