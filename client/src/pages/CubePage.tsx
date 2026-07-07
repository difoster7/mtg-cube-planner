import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  exportCubeCobraCsv,
  exportPlainText,
  groupCards,
  matchesFilter,
  parseFilter,
  sortCards,
  type GroupDimension,
  type SortKey,
  type ViewMode
} from '@cube/shared';
import { addCardByName, getCube, listCubeCards, listTags, removeCubeCard } from '../api';
import { CardColumns } from '../components/CardColumns';
import { CardDetail } from '../components/CardDetail';
import { CardGrid } from '../components/CardGrid';
import { CardTable } from '../components/CardTable';
import { FilterBar } from '../components/FilterBar';
import { QuickAdd } from '../components/QuickAdd';
import { download } from '../download';
import { useViewSettings } from '../hooks/useViewSettings';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'table', label: 'Table' },
  { id: 'grid', label: 'Grid' },
  { id: 'columns', label: 'Columns' }
];
const SORTS: SortKey[] = ['name', 'mv', 'color', 'type', 'rarity', 'set'];
const GROUPS: GroupDimension[] = ['none', 'color', 'type', 'mv', 'tag', 'rarity', 'set'];

export function CubePage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const cardsKey = ['cube-cards', cubeId];
  const { settings, update } = useViewSettings(cubeId);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [filterText, setFilterText] = useState('');

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const { data: cards } = useQuery({ queryKey: cardsKey, queryFn: () => listCubeCards(cubeId) });
  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
  });

  const add = useMutation({
    mutationFn: (name: string) => addCardByName(cubeId, name),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: cardsKey })
  });
  const remove = useMutation({
    mutationFn: (rowId: number) => removeCubeCard(cubeId, rowId),
    onSuccess: (_data, rowId) => {
      if (rowId === selectedId) setSelectedId(null);
      queryClient.invalidateQueries({ queryKey: cardsKey });
    }
  });

  const filtered = useMemo(() => {
    const clauses = parseFilter(filterText);
    if (!clauses.length) return cards ?? [];
    return (cards ?? []).filter((r) =>
      matchesFilter(r.card, r.tags.map((t) => t.name), clauses)
    );
  }, [cards, filterText]);

  const groups = useMemo(
    () => groupCards(sortCards(filtered, settings.sort), settings.group),
    [filtered, settings.sort, settings.group]
  );
  const selected = cards?.find((r) => r.id === selectedId) ?? null;

  return (
    <div className={selected ? 'pr-80' : ''}>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">{cube?.name ?? '...'}</h1>
        <div className="flex items-baseline gap-4">
          <span className="text-sm text-gray-600">
            {filterText.trim()
              ? `${filtered.length} / ${cards?.length ?? 0} cards`
              : `${cards?.length ?? 0} cards`}
          </span>
          <button
            type="button"
            onClick={() => download(`${cube?.name ?? 'cube'}.txt`, exportPlainText(cards ?? []), 'text/plain')}
            className="text-sm text-blue-700 underline"
          >
            Export .txt
          </button>
          <button
            type="button"
            onClick={() => download(`${cube?.name ?? 'cube'}.csv`, exportCubeCobraCsv(cards ?? []), 'text/csv')}
            className="text-sm text-blue-700 underline"
          >
            Export .csv
          </button>
          <Link to={`/cubes/${cubeId}/analysis`} className="text-sm text-blue-700 underline">
            Analysis
          </Link>
          <Link to={`/cubes/${cubeId}/draft`} className="text-sm text-blue-700 underline">
            Draft
          </Link>
          <Link to={`/cubes/${cubeId}/import`} className="text-sm text-blue-700 underline">
            Import
          </Link>
          <Link to={`/cubes/${cubeId}/history`} className="text-sm text-blue-700 underline">
            History
          </Link>
          <Link to={`/cubes/${cubeId}/print`} className="text-sm text-blue-700 underline">
            Print
          </Link>
          <Link to="/" className="text-sm text-blue-700 underline">
            All cubes
          </Link>
        </div>
      </div>
      <div className="mb-4">
        <QuickAdd onAdd={(name) => add.mutateAsync(name)} />
        {add.isError && <p className="mt-1 text-sm text-red-600">{add.error.message}</p>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <div className="flex rounded border">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => update({ view: v.id })}
              className={`px-3 py-1 ${settings.view === v.id ? 'bg-blue-600 text-white' : ''}`}
            >
              {v.label}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1">
          Sort
          <select
            value={settings.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
            className="rounded border px-1 py-0.5"
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          Group
          <select
            value={settings.group}
            onChange={(e) => update({ group: e.target.value as GroupDimension })}
            className="rounded border px-1 py-0.5"
          >
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
      </div>
      <FilterBar query={filterText} onChange={setFilterText} tags={cubeTags ?? []} />
      {settings.view === 'grid' ? (
        <CardGrid groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : settings.view === 'columns' ? (
        <CardColumns groups={groups} onSelect={(row) => setSelectedId(row.id)} />
      ) : (
        <CardTable
          groups={groups}
          onSelect={(row) => setSelectedId(row.id)}
          onRemove={(id) => remove.mutate(id)}
        />
      )}
      {selected && (
        <CardDetail key={selected.id} row={selected} onClose={() => setSelectedId(null)} />
      )}
    </div>
  );
}
