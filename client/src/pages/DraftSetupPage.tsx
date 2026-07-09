import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { advanceBots, createDraft, requiredCubeSize, type DraftConfig } from '@cube/shared';
import { listCubeCards, listDrafts, saveDraft } from '../api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Panel } from '../components/ui/Panel';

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
      <Input
        type="number"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-20"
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
        <h1 className="text-2xl font-bold tracking-tight">Playtest draft</h1>
      </div>
      <Panel className="max-w-sm space-y-3">
        <NumField label="Players" value={players} onChange={setPlayers} />
        <NumField label="Packs per player" value={packsPerPlayer} onChange={setPacksPerPlayer} />
        <NumField label="Cards per pack" value={cardsPerPack} onChange={setCardsPerPack} />
        <NumField label="Picks per round" value={picksPerRound} onChange={setPicksPerRound} />
        <label className="flex items-center justify-between gap-2 text-sm">
          Seed (optional)
          <Input value={seedText} onChange={(e) => setSeedText(e.target.value)} className="w-20" />
        </label>
        <p className="text-sm text-ink-muted">
          Needs {required} cards — {mainCards.length} main-board cards available.
        </p>
        <Button
          variant="primary"
          className="px-4"
          onClick={() => start.mutate()}
          disabled={!valid || start.isPending}
        >
          Start draft
        </Button>
        {start.isError && <p className="text-sm text-red-400">{start.error.message}</p>}
      </Panel>

      {(drafts ?? []).length > 0 && (
        <div className="mt-8">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Past drafts
          </h2>
          <ul className="space-y-1 text-sm">
            {(drafts ?? []).map((d) => (
              <li key={d.id}>
                <Link to={`/drafts/${d.id}`} className="font-medium text-accent hover:underline">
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
