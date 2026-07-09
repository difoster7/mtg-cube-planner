import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { parseImport, type CardData } from '@cube/shared';
import { importCards, resolveCards } from '../api';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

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
        <h1 className="text-2xl font-bold tracking-tight">Import cards</h1>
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
        className="w-full rounded-lg border border-edge bg-surface p-3 font-mono text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
      />
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <Button
          variant="primary"
          onClick={() => preview.mutate()}
          disabled={!entries.length || preview.isPending}
        >
          {preview.isPending ? 'Resolving…' : `Preview (${entries.length})`}
        </Button>
        <label className="flex items-center gap-1.5 text-sm text-ink-muted">
          Tags for all:
          <Input
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="theme, package"
          />
        </label>
      </div>
      {preview.isError && <p className="mt-2 text-sm text-red-400">{preview.error.message}</p>}
      {resolution && (
        <div className="mt-4">
          {resolution.unresolved.length > 0 && (
            <p className="mb-2 text-sm text-red-400">
              {resolution.unresolved.length} not found: {resolution.unresolved.join(', ')} — fix
              the list and preview again.
            </p>
          )}
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-edge text-left text-xs uppercase tracking-wider text-ink-muted">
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
                  <tr key={`${entry.name}-${i}`} className="border-b border-edge/60">
                    <td className="py-1">{hit?.name ?? entry.name}</td>
                    <td>{entry.count}</td>
                    <td>{entry.maybeboard ? 'maybe' : 'main'}</td>
                    <td>{entry.tags.join(', ')}</td>
                    <td>
                      {hit ? (
                        <span className="text-emerald-400">ok</span>
                      ) : (
                        <span className="text-red-400">not found</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <Button
            variant="primary"
            className="mt-3"
            onClick={() => doImport.mutate()}
            disabled={!resolvedEntries.length || doImport.isPending}
          >
            {doImport.isPending
              ? 'Importing…'
              : `Import ${resolvedEntries.length} entr${resolvedEntries.length === 1 ? 'y' : 'ies'}`}
          </Button>
          {doImport.isError && (
            <p className="mt-1 text-sm text-red-400">{doImport.error.message}</p>
          )}
        </div>
      )}
    </div>
  );
}
