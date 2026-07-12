import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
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
import { Button } from '../components/ui/Button';
import { Select } from '../components/ui/Select';
import { SegmentedControl } from '../components/ui/SegmentedControl';
import { download } from '../download';
import { useViewSettings, type BoardScope } from '../hooks/useViewSettings';

const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'table', label: 'Table' },
  { id: 'grid', label: 'Grid' },
  { id: 'columns', label: 'Columns' }
];
const BOARDS: { id: BoardScope; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'main', label: 'Main' },
  { id: 'maybe', label: 'Maybe' }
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

  const scoped = useMemo(
    () =>
      settings.board === 'all'
        ? cards ?? []
        : (cards ?? []).filter((r) => r.board === settings.board),
    [cards, settings.board]
  );

  const filtered = useMemo(() => {
    const clauses = parseFilter(filterText);
    if (!clauses.length) return scoped;
    return scoped.filter((r) =>
      matchesFilter(r.card, r.tags.map((t) => t.name), clauses)
    );
  }, [scoped, filterText]);

  const groups = useMemo(
    () => groupCards(sortCards(filtered, settings.sort), settings.group),
    [filtered, settings.sort, settings.group]
  );
  const selected = cards?.find((r) => r.id === selectedId) ?? null;

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">{cube?.name ?? '...'}</h1>
        <div className="flex items-baseline gap-2">
          <span className="text-sm text-ink-muted">
            {filterText.trim()
              ? `${filtered.length} / ${scoped.length} cards`
              : `${scoped.length} cards`}
          </span>
          <Button
            variant="ghost"
            onClick={() =>
              download(`${cube?.name ?? 'cube'}.txt`, exportPlainText(cards ?? []), 'text/plain')
            }
          >
            Export .txt
          </Button>
          <Button
            variant="ghost"
            onClick={() =>
              download(`${cube?.name ?? 'cube'}.csv`, exportCubeCobraCsv(cards ?? []), 'text/csv')
            }
          >
            Export .csv
          </Button>
        </div>
      </div>
      <div className="mb-4">
        <QuickAdd onAdd={(name) => add.mutateAsync(name)} />
        {add.isError && <p className="mt-1 text-sm text-red-400">{add.error.message}</p>}
      </div>
      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <SegmentedControl
          options={VIEWS}
          value={settings.view}
          onChange={(view) => update({ view })}
        />
        <span className="flex items-center gap-1.5 text-ink-muted">
          Board
          <SegmentedControl
            options={BOARDS}
            value={settings.board}
            onChange={(board) => update({ board })}
          />
        </span>
        <label className="flex items-center gap-1.5 text-ink-muted">
          Sort
          <Select
            value={settings.sort}
            onChange={(e) => update({ sort: e.target.value as SortKey })}
          >
            {SORTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-ink-muted">
          Group
          <Select
            value={settings.group}
            onChange={(e) => update({ group: e.target.value as GroupDimension })}
          >
            {GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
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
        <CardDetail
          key={selected.id}
          row={selected}
          onClose={() => setSelectedId(null)}
          onRemove={() => remove.mutate(selected.id)}
        />
      )}
    </div>
  );
}
