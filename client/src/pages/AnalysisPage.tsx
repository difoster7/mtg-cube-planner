import { useQuery } from '@tanstack/react-query';
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  archetypeCoverage,
  colorBalance,
  colorPairSupport,
  creatureRatioByColor,
  draftStats,
  duplicateCards,
  manaCurve,
  manaFixing,
  replayChangelog,
  replayTags,
  typeBreakdown,
  untaggedCards,
  versionsIn,
  type AnalysisRow,
  type CardData
} from '@cube/shared';
import { listChangelog, listCubeCards, listDrafts, resolveCards } from '../api';

const CAT_LABEL: Record<string, string> = {
  W: 'White',
  U: 'Blue',
  B: 'Black',
  R: 'Red',
  G: 'Green',
  multi: 'Multi',
  colorless: 'Colorless'
};

const CAT_BG: Record<string, string> = {
  W: 'bg-yellow-200',
  U: 'bg-blue-400',
  B: 'bg-gray-600',
  R: 'bg-red-500',
  G: 'bg-green-500',
  multi: 'bg-amber-400',
  colorless: 'bg-gray-300'
};

function CurveBars({ counts }: { counts: number[] }) {
  const max = Math.max(...counts, 1);
  return (
    <div className="flex h-28 items-end gap-1">
      {counts.map((count, mv) => (
        <div key={mv} className="flex h-full w-9 flex-col items-center justify-end">
          <span className="text-xs text-gray-600">{count || ''}</span>
          <div className="w-full rounded-t bg-blue-500" style={{ height: `${(count / max) * 75}%` }} />
          <span className="text-xs text-gray-500">{mv === 7 ? '7+' : mv}</span>
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="mb-2 text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export function AnalysisPage() {
  const cubeId = Number(useParams().id);
  const [versionId, setVersionId] = useState<number | undefined>(undefined);
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);
  const historical = versionId !== undefined;

  const { data: drafts } = useQuery({
    queryKey: ['drafts', cubeId],
    queryFn: () => listDrafts(cubeId)
  });
  const pickStats = useMemo(
    () => draftStats((drafts ?? []).filter((d) => d.status === 'complete').map((d) => d.state)),
    [drafts]
  );

  const currentByScryfallId = useMemo(
    () => new Map((cards ?? []).map((r) => [r.card.scryfallId, r.card])),
    [cards]
  );

  const versionState = useMemo(
    () => (historical ? replayChangelog(entries ?? [], versionId) : null),
    [historical, entries, versionId]
  );

  const missingNames = useMemo(() => {
    if (!versionState) return [] as string[];
    const names: string[] = [];
    for (const key of versionState.counts.keys()) {
      const [scryfallId, board] = key.split('|');
      if (board !== 'main' || currentByScryfallId.has(scryfallId)) continue;
      names.push(versionState.names.get(scryfallId) ?? scryfallId);
    }
    return [...new Set(names)];
  }, [versionState, currentByScryfallId]);

  const { data: resolvedMissing } = useQuery({
    queryKey: ['analysis-resolve', cubeId, versionId],
    queryFn: () => resolveCards(missingNames),
    enabled: historical && missingNames.length > 0
  });

  const rows: AnalysisRow[] = useMemo(() => {
    if (!historical) {
      return (cards ?? [])
        .filter((r) => r.board === 'main')
        .map((r) => ({ card: r.card, tags: r.tags.map((t) => t.name) }));
    }
    if (!versionState) return [];
    const tagsAt = replayTags(entries ?? [], versionId);
    const byName: Record<string, CardData> = resolvedMissing?.resolved ?? {};
    const out: AnalysisRow[] = [];
    for (const [key, count] of versionState.counts) {
      const [scryfallId, board] = key.split('|');
      if (board !== 'main') continue;
      const name = versionState.names.get(scryfallId) ?? scryfallId;
      const cardData = currentByScryfallId.get(scryfallId) ?? byName[name];
      if (!cardData) continue;
      const tagNames = tagsAt.get(scryfallId) ?? [];
      for (let i = 0; i < count; i++) out.push({ card: cardData, tags: tagNames });
    }
    return out;
  }, [historical, cards, versionState, entries, versionId, resolvedMissing, currentByScryfallId]);

  const curve = manaCurve(rows);
  const balance = colorBalance(rows);
  const types = typeBreakdown(rows);
  const creatures = creatureRatioByColor(rows);
  const coverage = archetypeCoverage(rows);
  const pairs = colorPairSupport(rows);
  const dupes = duplicateCards(rows);
  const untagged = untaggedCards(rows);
  const fixing = manaFixing(rows);
  const total = rows.length;

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Analysis</h1>
        <div className="flex items-baseline gap-4">
          <label className="flex items-center gap-1 text-sm">
            As of
            <select
              value={versionId ?? ''}
              onChange={(e) =>
                setVersionId(e.target.value === '' ? undefined : Number(e.target.value))
              }
              className="rounded border px-1 py-0.5"
            >
              <option value="">Now</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <span className="text-sm text-gray-600">{total} cards</span>
          <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
            Back to cube
          </Link>
        </div>
      </div>

      <Section title="Mana curve">
        <CurveBars counts={curve.overall} />
        <table className="mt-3 text-xs">
          <tbody>
            {Object.entries(curve.byColor).map(([cat, counts]) => (
              <tr key={cat}>
                <td className="pr-2 font-semibold">{CAT_LABEL[cat]}</td>
                {counts.map((c, mv) => (
                  <td key={mv} className="w-8 text-center text-gray-600">
                    {c || '·'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Color balance">
        <div className="space-y-1 text-sm">
          {balance.map(({ category, count }) => (
            <div key={category} className="flex items-center gap-2">
              <span className="w-20">{CAT_LABEL[category]}</span>
              <div
                className={`h-4 rounded ${CAT_BG[category]}`}
                style={{ width: `${(count / Math.max(total, 1)) * 300}px` }}
              />
              <span className="text-gray-600">{count}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Types">
        <ul className="text-sm">
          {types.map(({ type, count }) => (
            <li key={type}>
              {type}: {count}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Creature ratio by color">
        <ul className="text-sm">
          {creatures.map(({ category, creatures: c, total: t }) => (
            <li key={category}>
              {CAT_LABEL[category]}: {c}/{t} creatures
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Archetype coverage">
        {coverage.length === 0 && <p className="text-sm text-gray-600">No tags yet.</p>}
        <div className="flex flex-wrap gap-1 text-sm">
          {coverage.map(({ name, count, starved }) => (
            <span
              key={name}
              className={`rounded-full border px-2 py-0.5 ${
                starved ? 'border-red-400 text-red-700' : 'border-gray-300 text-gray-800'
              }`}
              title={starved ? 'Starved archetype' : undefined}
            >
              {name} ({count})
            </span>
          ))}
        </div>
        <table className="mt-3 text-xs">
          <thead>
            <tr className="text-left">
              <th className="pr-3">Pair</th>
              <th className="pr-3">Gold</th>
              <th>Playable</th>
            </tr>
          </thead>
          <tbody>
            {pairs.map(({ pair, exact, playable }) => (
              <tr key={pair} className={exact === 0 ? 'text-red-700' : ''}>
                <td className="pr-3 font-semibold">{pair}</td>
                <td className="pr-3">{exact}</td>
                <td>{playable}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="Composition checks">
        <ul className="space-y-1 text-sm">
          <li>
            {dupes.length === 0
              ? 'No duplicates.'
              : dupes.map((d) => `${d.name} ×${d.count}`).join(', ')}
          </li>
          <li>
            {untagged.length} untagged
            {untagged.length > 0 && (
              <span className="text-gray-600">
                {' '}
                — {untagged.slice(0, 10).join(', ')}
                {untagged.length > 10 ? '…' : ''}
              </span>
            )}
          </li>
          <li>
            Mana fixing: {fixing.count} / {fixing.recommended} recommended
            {fixing.names.length > 0 && (
              <span className="text-gray-600"> — {fixing.names.slice(0, 10).join(', ')}</span>
            )}
          </li>
        </ul>
      </Section>

      <Section title="Draft stats">
        {pickStats.length === 0 ? (
          <p className="text-sm text-gray-600">No completed drafts yet.</p>
        ) : (
          <table className="text-sm">
            <thead>
              <tr className="text-left">
                <th className="pr-4">Card</th>
                <th className="pr-4">Drafted</th>
                <th className="pr-4">1st pick</th>
                <th className="pr-4">Avg pick</th>
                <th>Wheeled</th>
              </tr>
            </thead>
            <tbody>
              {pickStats.slice(0, 30).map((s) => (
                <tr key={s.scryfallId}>
                  <td className="pr-4">
                    {currentByScryfallId.get(s.scryfallId)?.name ?? s.scryfallId}
                  </td>
                  <td className="pr-4">{s.timesDrafted}</td>
                  <td className="pr-4">{Math.round(s.firstPickRate * 100)}%</td>
                  <td className="pr-4">{s.avgPickPosition.toFixed(1)}</td>
                  <td>{Math.round(s.wheelRate * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </div>
  );
}
