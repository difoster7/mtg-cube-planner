import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { advanceBots, createDraft, requiredCubeSize, type DraftConfig } from '@cube/shared';
import { listCubeCards, listDrafts, saveDraft } from '../api';

function NumField({
  label,
  value,
  onChange
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      {label}
      <input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20 rounded border px-2 py-1"
      />
    </label>
  );
}

export function DraftSetupPage() {
  const cubeId = Number(useParams().id);
  const navigate = useNavigate();
  const [players, setPlayers] = useState(8);
  const [packsPerPlayer, setPacksPerPlayer] = useState(3);
  const [cardsPerPack, setCardsPerPack] = useState(15);
  const [picksPerRound, setPicksPerRound] = useState(1);
  const [seedText, setSeedText] = useState('');

  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const { data: drafts } = useQuery({
    queryKey: ['drafts', cubeId],
    queryFn: () => listDrafts(cubeId)
  });

  const mainCards = useMemo(
    () => (cards ?? []).filter((row) => row.board === 'main'),
    [cards]
  );
  const cardsById = useMemo(
    () => new Map(mainCards.map((row) => [row.card.scryfallId, row.card])),
    [mainCards]
  );

  const config: DraftConfig = {
    players,
    packsPerPlayer,
    cardsPerPack,
    picksPerRound,
    seed: seedText.trim() ? Number(seedText.trim()) : Math.floor(Math.random() * 2 ** 31)
  };
  const required = requiredCubeSize(config);
  const valid =
    players >= 2 &&
    packsPerPlayer >= 1 &&
    cardsPerPack >= 1 &&
    picksPerRound >= 1 &&
    mainCards.length >= required;

  const start = useMutation({
    mutationFn: () => {
      const initial = createDraft(config, mainCards.map((row) => row.card.scryfallId));
      return saveDraft(cubeId, advanceBots(initial, 0, cardsById));
    },
    onSuccess: (draft) => navigate(`/drafts/${draft.id}`)
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Playtest draft</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>
      <div className="max-w-xs space-y-2">
        <NumField label="Players" value={players} onChange={setPlayers} />
        <NumField label="Packs per player" value={packsPerPlayer} onChange={setPacksPerPlayer} />
        <NumField label="Cards per pack" value={cardsPerPack} onChange={setCardsPerPack} />
        <NumField label="Picks per round" value={picksPerRound} onChange={setPicksPerRound} />
        <label className="flex items-center justify-between gap-2 text-sm">
          Seed (optional)
          <input
            value={seedText}
            onChange={(e) => setSeedText(e.target.value)}
            className="w-20 rounded border px-2 py-1"
          />
        </label>
        <p className="text-sm text-gray-600">
          Needs {required} cards — {mainCards.length} main-board cards available.
        </p>
        <button
          type="button"
          onClick={() => start.mutate()}
          disabled={!valid || start.isPending}
          className="rounded bg-blue-600 px-4 py-1.5 text-sm text-white disabled:opacity-50"
        >
          Start draft
        </button>
        {start.isError && <p className="text-sm text-red-600">{start.error.message}</p>}
      </div>

      {(drafts ?? []).length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 text-sm font-semibold">Past drafts</h2>
          <ul className="space-y-1 text-sm">
            {(drafts ?? []).map((d) => (
              <li key={d.id}>
                <Link to={`/drafts/${d.id}`} className="text-blue-700 underline">
                  Draft #{d.id}
                </Link>{' '}
                — {d.status} — {d.createdAt}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
