import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { diffChangelog, versionsIn, type ChangelogEntry, type DiffLine } from '@cube/shared';
import { createVersion, listChangelog, revertTo } from '../api';

function describe(entry: ChangelogEntry): string {
  const ev = entry.event;
  switch (ev.kind) {
    case 'add':
      return `Added ${ev.name}${ev.board === 'maybe' ? ' (maybe)' : ''}`;
    case 'cut':
      return `Cut ${ev.name}${ev.board === 'maybe' ? ' (maybe)' : ''}`;
    case 'move':
      return `Moved ${ev.name}: ${ev.from} → ${ev.to}`;
    case 'tag':
      return ev.action === 'add' ? `Tagged ${ev.name} "${ev.tag}"` : `Untagged ${ev.name} "${ev.tag}"`;
    case 'version':
      return `Version: ${ev.name}`;
  }
}

function DiffColumn({ title, lines, color }: { title: string; lines: DiffLine[]; color: string }) {
  return (
    <div>
      <h3 className={`font-semibold ${color}`}>
        {title} ({lines.length})
      </h3>
      <ul>
        {lines.map((line) => (
          <li key={`${line.scryfallId}-${line.board}`}>
            {line.count > 1 ? `${line.count}x ` : ''}
            {line.name}
            {line.board === 'maybe' ? ' (maybe)' : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function HistoryPage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const [versionName, setVersionName] = useState('');
  const [fromId, setFromId] = useState(0);
  const [toId, setToId] = useState<number | undefined>(undefined);

  const { data: entries } = useQuery({
    queryKey: ['changelog', cubeId],
    queryFn: () => listChangelog(cubeId)
  });
  const versions = useMemo(() => versionsIn(entries ?? []), [entries]);
  const diff = useMemo(() => diffChangelog(entries ?? [], fromId, toId), [entries, fromId, toId]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
  };
  const saveVersion = useMutation({
    mutationFn: (name: string) => createVersion(cubeId, name),
    onSuccess: invalidate
  });
  const revert = useMutation({
    mutationFn: (eventId: number) => revertTo(cubeId, eventId),
    onSuccess: invalidate
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">History</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>

      <form
        className="mb-6 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const name = versionName.trim();
          if (name) {
            saveVersion.mutate(name);
            setVersionName('');
          }
        }}
      >
        <input
          value={versionName}
          onChange={(e) => setVersionName(e.target.value)}
          placeholder="Version name (e.g. v1)"
          className="rounded border px-2 py-1 text-sm"
        />
        <button type="submit" className="rounded bg-blue-600 px-3 py-1 text-sm text-white">
          Save version
        </button>
      </form>

      <div className="mb-6">
        <h2 className="mb-2 text-sm font-semibold">Compare</h2>
        <div className="flex items-center gap-2 text-sm">
          <label className="flex items-center gap-1">
            From
            <select
              value={fromId}
              onChange={(e) => setFromId(Number(e.target.value))}
              className="rounded border px-1 py-0.5"
            >
              <option value={0}>Start</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-1">
            To
            <select
              value={toId ?? ''}
              onChange={(e) => setToId(e.target.value === '' ? undefined : Number(e.target.value))}
              className="rounded border px-1 py-0.5"
            >
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
              <option value="">Now</option>
            </select>
          </label>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-4 text-sm">
          <DiffColumn title="Added" lines={diff.added} color="text-green-700" />
          <DiffColumn title="Cut" lines={diff.cut} color="text-red-700" />
        </div>
      </div>

      <h2 className="mb-2 text-sm font-semibold">Timeline</h2>
      {(entries ?? []).length === 0 && (
        <p className="text-sm text-gray-600">No changes recorded yet.</p>
      )}
      <ul className="space-y-1 text-sm">
        {[...(entries ?? [])].reverse().map((entry) => {
          const ev = entry.event;
          return (
            <li
              key={entry.id}
              className={`flex items-center justify-between rounded px-2 py-1 ${
                ev.kind === 'version' ? 'bg-blue-50 font-semibold' : ''
              }`}
            >
              <span>{describe(entry)}</span>
              <span className="flex items-center gap-3">
                <span className="text-xs font-normal text-gray-500">{entry.createdAt}</span>
                {ev.kind === 'version' && (
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`Revert cube to "${ev.name}"?`)) revert.mutate(entry.id);
                    }}
                    className="text-xs text-blue-700 underline"
                  >
                    Revert to here
                  </button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
