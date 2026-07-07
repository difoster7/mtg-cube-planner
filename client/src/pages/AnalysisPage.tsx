import { useQuery } from '@tanstack/react-query';
import { useMemo, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  archetypeCoverage,
  colorBalance,
  colorPairSupport,
  creatureRatioByColor,
  duplicateCards,
  manaCurve,
  manaFixing,
  typeBreakdown,
  untaggedCards,
  type AnalysisRow
} from '@cube/shared';
import { listCubeCards } from '../api';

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
  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });

  const rows: AnalysisRow[] = useMemo(
    () =>
      (cards ?? [])
        .filter((r) => r.board === 'main')
        .map((r) => ({ card: r.card, tags: r.tags.map((t) => t.name) })),
    [cards]
  );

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
    </div>
  );
}
