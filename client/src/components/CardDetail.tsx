import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Board, CubeCard } from '@cube/shared';
import { addCardTag, getCardRulings, listTags, removeCardTag, updateCubeCard } from '../api';
import { agentBus } from '../agentBus';
import { TagChip } from './TagChip';

export function CardDetail({ row, onClose, onRemove }: { row: CubeCard; onClose: () => void; onRemove?: () => void }) {
  const queryClient = useQueryClient();
  const cubeId = row.cubeId;
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState(row.notes);

  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
  });
  const { data: rulings } = useQuery({
    queryKey: ['rulings', row.card.scryfallId],
    queryFn: () => getCardRulings(row.card.scryfallId),
    staleTime: Infinity
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['cube-cards', cubeId] });
    queryClient.invalidateQueries({ queryKey: ['tags', cubeId] });
  };
  const addTag = useMutation({
    mutationFn: (name: string) => addCardTag(cubeId, row.id, name),
    onSuccess: invalidate
  });
  const removeTag = useMutation({
    mutationFn: (tagId: number) => removeCardTag(cubeId, row.id, tagId),
    onSuccess: invalidate
  });
  const patch = useMutation({
    mutationFn: (p: { notes?: string; board?: Board }) => updateCubeCard(cubeId, row.id, p),
    onSuccess: invalidate
  });

  return (
    <aside className="fixed left-0 top-0 z-40 h-full w-96 overflow-y-auto border-r border-edge bg-surface p-4 shadow-xl shadow-black/50">
      <div className="mb-2 flex items-start justify-between gap-2">
        <h2 className="text-lg font-bold">{row.card.name}</h2>
        <button
          type="button"
          onClick={onClose}
          className="px-2 text-ink-muted transition-colors duration-150 hover:text-ink"
          title="Close"
        >
          ✕
        </button>
      </div>
      {row.card.imageNormal && (
        <img src={row.card.imageNormal} alt={row.card.name} className="mb-3 w-full rounded-xl" />
      )}
      <p className="text-sm text-ink-muted">
        {row.card.typeLine}
        {row.card.manaCost && ` · ${row.card.manaCost}`}
      </p>
      <p className="mt-2 whitespace-pre-line text-sm">{row.card.oracleText}</p>
      {row.card.priceUsd && <p className="mt-2 text-sm text-ink-muted">${row.card.priceUsd}</p>}

      <div className="mt-4 flex gap-2">
        {(['main', 'maybe'] as const).map((board) => (
          <button
            key={board}
            type="button"
            onClick={() => patch.mutate({ board })}
            className={`rounded-lg border px-3 py-1 text-sm capitalize transition-colors duration-150 ${
              row.board === board
                ? 'border-accent bg-accent/10 font-semibold text-accent'
                : 'border-edge text-ink-muted hover:text-ink'
            }`}
          >
            {board}
          </button>
        ))}
      </div>

      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="mt-2 block text-sm font-medium text-red-400 transition-colors duration-150 hover:text-red-300"
        >
          Remove from cube
        </button>
      )}

      <button
        type="button"
        onClick={() => agentBus.discuss(`Let's discuss ${row.card.name}.`)}
        className="mt-2 text-sm font-medium text-accent hover:underline"
      >
        Discuss with agent
      </button>

      <div className="mt-4">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted">Tags</h3>
        <div className="flex flex-wrap gap-1">
          {row.tags.map((tag) => (
            <TagChip key={tag.id} tag={tag} onRemove={() => removeTag.mutate(tag.id)} />
          ))}
        </div>
        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const name = tagInput.trim();
            if (name) {
              addTag.mutate(name);
              setTagInput('');
            }
          }}
        >
          <input
            value={tagInput}
            onChange={(e) => {
              const value = e.target.value;
              // Picking a datalist option never submits the form, so apply the tag
              // right away. Chrome fires a plain Event with no inputType on a pick
              // (typing always carries one, e.g. 'insertText'); Firefox reports
              // 'insertReplacementText'.
              const inputType = (e.nativeEvent as InputEvent).inputType;
              if ((!inputType || inputType === 'insertReplacementText') && value.trim()) {
                addTag.mutate(value.trim());
                setTagInput('');
              } else {
                setTagInput(value);
              }
            }}
            list="tag-options"
            placeholder="Add tag"
            className="w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
          />
          <datalist id="tag-options">
            {cubeTags?.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
        </form>
      </div>

      {!!rulings?.length && (
        <div className="mt-4">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted">
            Rulings
          </h3>
          <ul className="space-y-2">
            {rulings.map((r, i) => (
              <li key={i} className="text-sm">
                {r.comment}
                <span className="ml-1 text-xs italic text-ink-muted">{r.publishedAt}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4">
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-muted">Notes</h3>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== row.notes) patch.mutate({ notes });
          }}
          rows={3}
          className="w-full rounded-lg border border-edge bg-base px-2 py-1 text-sm text-ink focus:border-accent focus:outline-none"
        />
      </div>
    </aside>
  );
}
