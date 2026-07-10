import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { getCube, updateCubeNotes } from '../api';
import { Markdown } from '../components/Markdown';
import { Button } from '../components/ui/Button';

export function NotesPage() {
  const cubeId = Number(useParams().id);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);

  const { data: cube } = useQuery({ queryKey: ['cube', cubeId], queryFn: () => getCube(cubeId) });
  const save = useMutation({
    mutationFn: (notes: string) => updateCubeNotes(cubeId, notes),
    onSuccess: (updated) => {
      queryClient.setQueryData(['cube', cubeId], updated);
      setDraft(null);
    }
  });

  const editing = draft !== null;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="mb-4 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight">{cube ? `${cube.name} — Notes` : '...'}</h1>
        {cube && !editing && (
          <Button variant="ghost" onClick={() => setDraft(cube.notes)}>
            Edit
          </Button>
        )}
      </div>
      {!cube ? null : editing ? (
        <div>
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={'# Primer\n\nWrite your primer, draft rules, design goals… (markdown supported)'}
            className="h-[60vh] w-full resize-y rounded-xl border border-edge bg-surface p-4 font-mono text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
          />
          <div className="mt-3 flex gap-2">
            <Button variant="primary" onClick={() => save.mutate(draft)} disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            <Button variant="ghost" onClick={() => setDraft(null)}>
              Cancel
            </Button>
          </div>
          {save.isError && <p className="mt-2 text-sm text-red-400">{save.error.message}</p>}
        </div>
      ) : cube.notes ? (
        <div className="rounded-xl border border-edge bg-surface p-6">
          <Markdown text={cube.notes} />
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-edge p-10 text-center text-sm text-ink-muted">
          <p>No notes yet. Use this space for a primer, draft rules, or design goals.</p>
          <Button variant="primary" className="mt-4" onClick={() => setDraft('')}>
            Write notes
          </Button>
        </div>
      )}
    </div>
  );
}
