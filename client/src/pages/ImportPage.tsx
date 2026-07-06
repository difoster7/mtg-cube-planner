import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { parseImport, type CardData } from '@cube/shared';
import { importCards, resolveCards } from '../api';

type Resolution = { resolved: Record<string, CardData>; unresolved: string[] };

export function ImportPage() {
  const cubeId = Number(useParams().id);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [resolution, setResolution] = useState<Resolution | null>(null);

  const entries = useMemo(() => parseImport(text), [text]);

  const preview = useMutation({
    mutationFn: () => resolveCards(entries.map((entry) => entry.name)),
    onSuccess: setResolution
  });

  const resolvedEntries = resolution
    ? entries.filter((entry) => resolution.resolved[entry.name])
    : [];

  const doImport = useMutation({
    mutationFn: () =>
      importCards(cubeId, {
        entries: resolvedEntries.map((entry) => ({
          scryfallId: resolution!.resolved[entry.name].scryfallId,
          count: entry.count,
          maybeboard: entry.maybeboard,
          tags: entry.tags
        })),
        tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean)
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
      queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
      queryClient.invalidateQueries({ queryKey: ['changelog', cubeId] });
      navigate(`/cubes/${cubeId}`);
    }
  });

  return (
    <div>
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">Import cards</h1>
        <Link to={`/cubes/${cubeId}`} className="text-sm text-blue-700 underline">
          Back to cube
        </Link>
      </div>
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setResolution(null);
        }}
        rows={10}
        aria-label="Card list"
        placeholder={'Paste a list:\n2x Lightning Bolt\nAncestral Recall (lea)\n…or CubeCobra CSV / MTGO .dek'}
        className="w-full rounded border p-2 font-mono text-sm"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => preview.mutate()}
          disabled={!entries.length || preview.isPending}
          className="rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
        >
          {preview.isPending ? 'Resolving…' : `Preview (${entries.length})`}
        </button>
        <label className="flex items-center gap-1 text-sm">
          Tags for all:
          <input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="theme, package"
            className="rounded border px-2 py-1 text-sm"
          />
        </label>
      </div>
      {preview.isError && <p className="mt-2 text-sm text-red-600">{preview.error.message}</p>}
      {resolution && (
        <div className="mt-4">
          {resolution.unresolved.length > 0 && (
            <p className="mb-2 text-sm text-red-600">
              {resolution.unresolved.length} not found: {resolution.unresolved.join(', ')} — fix
              the list and preview again.
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="py-1">Card</th>
                <th>Count</th>
                <th>Board</th>
                <th>Tags</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry, i) => {
                const hit = resolution.resolved[entry.name];
                return (
                  <tr key={`${entry.name}-${i}`} className="border-b">
                    <td className="py-1">{hit?.name ?? entry.name}</td>
                    <td>{entry.count}</td>
                    <td>{entry.maybeboard ? 'maybe' : 'main'}</td>
                    <td>{entry.tags.join(', ')}</td>
                    <td>
                      {hit ? (
                        <span className="text-green-700">ok</span>
                      ) : (
                        <span className="text-red-600">not found</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            type="button"
            onClick={() => doImport.mutate()}
            disabled={!resolvedEntries.length || doImport.isPending}
            className="mt-3 rounded bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-50"
          >
            {doImport.isPending
              ? 'Importing…'
              : `Import ${resolvedEntries.length} entr${resolvedEntries.length === 1 ? 'y' : 'ies'}`}
          </button>
          {doImport.isError && (
            <p className="mt-1 text-sm text-red-600">{doImport.error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
