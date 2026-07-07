import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { Board, CubeCard } from '@cube/shared';
import { addCardTag, listTags, removeCardTag, updateCubeCard } from '../api';
import { agentBus } from '../agentBus';
import { TagChip } from './TagChip';

export function CardDetail({ row, onClose }: { row: CubeCard; onClose: () => void }) {
  const queryClient = useQueryClient();
  const cubeId = row.cubeId;
  const [tagInput, setTagInput] = useState('');
  const [notes, setNotes] = useState(row.notes);

  const { data: cubeTags } = useQuery({
    queryKey: ['tags', cubeId],
    queryFn: () => listTags(cubeId)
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
    <aside className="fixed right-0 top-0 z-10 h-full w-80 overflow-y-auto border-l bg-white p-4 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-2">
        <h2 className="text-lg font-bold">{row.card.name}</h2>
        <button
          type="button"
          onClick={onClose}
          className="px-2 text-gray-500 hover:text-black"
          title="Close"
        >
          ✕
        </button>
      </div>
      {row.card.imageNormal && (
        <img src={row.card.imageNormal} alt={row.card.name} className="mb-3 w-full rounded-xl" />
      )}
      <p className="text-sm text-gray-700">
        {row.card.typeLine}
        {row.card.manaCost && ` · ${row.card.manaCost}`}
      </p>
      <p className="mt-2 whitespace-pre-line text-sm">{row.card.oracleText}</p>
      {row.card.priceUsd && <p className="mt-2 text-sm text-gray-600">${row.card.priceUsd}</p>}

      <div className="mt-4 flex gap-2">
        {(['main', 'maybe'] as const).map((board) => (
          <button
            key={board}
            type="button"
            onClick={() => patch.mutate({ board })}
            className={`rounded border px-3 py-1 text-sm capitalize ${
              row.board === board ? 'border-blue-600 bg-blue-50 font-semibold' : 'border-gray-300'
            }`}
          >
            {board}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => agentBus.discuss(`Let's discuss ${row.card.name}.`)}
        className="mt-2 text-sm text-blue-700 underline"
      >
        Discuss with agent
      </button>

      <div className="mt-4">
        <h3 className="mb-1 text-sm font-semibold">Tags</h3>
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
            onChange={(e) => setTagInput(e.target.value)}
            list="tag-options"
            placeholder="Add tag"
            className="w-full rounded border px-2 py-1 text-sm"
          />
          <datalist id="tag-options">
            {cubeTags?.map((t) => (
              <option key={t.id} value={t.name} />
            ))}
          </datalist>
        </form>
      </div>

      <div className="mt-4">
        <h3 className="mb-1 text-sm font-semibold">Notes</h3>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== row.notes) patch.mutate({ notes });
          }}
          rows={3}
          className="w-full rounded border px-2 py-1 text-sm"
        />
      </div>
    </aside>
  );
}
