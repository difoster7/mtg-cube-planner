import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  diffChangelog,
  matchesFilter,
  parseFilter,
  versionsIn,
  type CubeCard
} from '@cube/shared';
import { listChangelog, listCubeCards } from '../api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Select } from '../components/ui/Select';
import { downloadBlob } from '../download';

async function fetchProxyPdf(cubeId: number, scryfallIds: string[]): Promise<Blob> {
  const res = await fetch(`/api/cubes/${cubeId}/proxies`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ scryfallIds })
  });
  if (!res.ok) throw new Error(`PDF generation failed: ${res.status}`);
  return res.blob();
}

export function PrintPage() {
  const cubeId = Number(useParams().id);
  const [filterText, setFilterText] = useState('');
  const [sinceId, setSinceId] = useState<number | undefined>(undefined);
  const [deselected, setDeselected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const { data: cards } = useQuery({
    queryKey: ['cube-cards', cubeId],
    queryFn: () => listCubeCards(cubeId)
  });
  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);

  const candidates: CubeCard[] = useMemo(() => {
    let rows = (cards ?? []).filter((r) => r.board === 'main');
    if (sinceId !== undefined) {
      const added = new Set(
        diffChangelog(entries ?? [], sinceId, undefined)
          .added.filter((l) => l.board === 'main')
          .map((l) => l.scryfallId)
      );
      rows = rows.filter((r) => added.has(r.card.scryfallId));
    }
    const clauses = parseFilter(filterText);
    if (clauses.length) {
      rows = rows.filter((r) => matchesFilter(r.card, r.tags.map((t) => t.name), clauses));
    }
    return rows;
  }, [cards, entries, sinceId, filterText]);

  const selectedRows = candidates.filter((r) => !deselected.has(r.id));

  const toggle = (rowId: number) => {
    setDeselected((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const generate = async () => {
    setBusy(true);
    setError('');
    try {
      const blob = await fetchProxyPdf(cubeId, selectedRows.map((r) => r.card.scryfallId));
      downloadBlob('proxies.pdf', blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">Print proxies</h1>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <Input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter: t:creature c:w tag:new"
          className="w-64"
        />
        <label className="flex items-center gap-1.5 text-ink-muted">
          Added since
          <Select
            value={sinceId ?? ''}
            onChange={(e) => setSinceId(e.target.value === '' ? undefined : Number(e.target.value))}
          >
            <option value="">(any time)</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </Select>
        </label>
        <span className="text-ink-muted">
          {selectedRows.length} of {candidates.length} selected
        </span>
        <Button variant="ghost" onClick={() => setDeselected(new Set())}>
          All
        </Button>
        <Button variant="ghost" onClick={() => setDeselected(new Set(candidates.map((r) => r.id)))}>
          None
        </Button>
        <Button
          variant="primary"
          className="px-4"
          onClick={generate}
          disabled={!selectedRows.length || busy}
        >
          {busy ? 'Generating…' : 'Generate PDF'}
        </Button>
      </div>
      {error && <p className="mb-2 text-sm text-red-400">{error}</p>}

      <ul className="columns-2 text-sm sm:columns-3">
        {candidates.map((row) => (
          <li key={row.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!deselected.has(row.id)}
                onChange={() => toggle(row.id)}
                className="accent-amber-400"
              />
              {row.card.name}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
