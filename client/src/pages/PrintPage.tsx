import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  diffChangelog,
  matchesFilter,
  parseFilter,
  versionsIn,
  type CubeCard
} from '@cube/shared';
import { listChangelog, listCubeCards } from '../api';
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
        <h1 className="text-2xl font-bold">Print proxies</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <input
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="Filter: t:creature c:w tag:new"
          className="w-64 rounded border px-2 py-1"
        />
        <label className="flex items-center gap-1">
          Added since
          <select
            value={sinceId ?? ''}
            onChange={(e) => setSinceId(e.target.value === '' ? undefined : Number(e.target.value))}
            className="rounded border px-1 py-0.5"
          >
            <option value="">(any time)</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <span className="text-gray-600">
          {selectedRows.length} of {candidates.length} selected
        </span>
        <button
          type="button"
          onClick={() => setDeselected(new Set())}
          className="text-blue-700 underline"
        >
          All
        </button>
        <button
          type="button"
          onClick={() => setDeselected(new Set(candidates.map((r) => r.id)))}
          className="text-blue-700 underline"
        >
          None
        </button>
        <button
          type="button"
          onClick={generate}
          disabled={!selectedRows.length || busy}
          className="rounded bg-blue-600 px-4 py-1 text-white disabled:opacity-50"
        >
          {busy ? 'Generating…' : 'Generate PDF'}
        </button>
      </div>
      {error && <p className="mb-2 text-sm text-red-600">{error}</p>}

      <ul className="columns-2 text-sm sm:columns-3">
        {candidates.map((row) => (
          <li key={row.id}>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!deselected.has(row.id)}
                onChange={() => toggle(row.id)}
              />
              {row.card.name}
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
