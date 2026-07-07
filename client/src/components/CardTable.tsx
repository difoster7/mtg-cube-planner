import { Fragment } from 'react';
import type { CardGroup, CubeCard } from '@cube/shared';
import { agentBus } from '../agentBus';
import { TagChip } from './TagChip';

export function CardTable({
  groups,
  onSelect,
  onRemove
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
  onRemove: (id: number) => void;
}) {
  const showHeaders = groups.length > 1 || groups[0]?.key !== 'All';
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left">
          <th className="py-2">Name</th>
          <th>Cost</th>
          <th>Type</th>
          <th>MV</th>
          <th>Tags</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {groups.map((group) => (
          <Fragment key={group.key}>
            {showHeaders && (
              <tr className="border-b bg-gray-100">
                <td colSpan={6} className="py-1.5 font-semibold">
                  {group.key}{' '}
                  <span className="font-normal text-gray-500">({group.rows.length})</span>
                </td>
              </tr>
            )}
            {group.rows.map((row) => (
              <tr
                key={`${group.key}-${row.id}`}
                className="cursor-pointer border-b hover:bg-gray-50"
                onClick={() => onSelect(row)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  agentBus.discuss(`Let's discuss ${row.card.name}.`);
                }}
              >
                <td className="py-1.5">
                  {row.card.name}
                  {row.board === 'maybe' && (
                    <span className="ml-2 rounded bg-amber-100 px-1 text-xs text-amber-800">
                      maybe
                    </span>
                  )}
                </td>
                <td>{row.card.manaCost}</td>
                <td>{row.card.typeLine}</td>
                <td>{row.card.manaValue}</td>
                <td>
                  <span className="flex flex-wrap gap-1">
                    {row.tags.map((tag) => (
                      <TagChip key={tag.id} tag={tag} />
                    ))}
                  </span>
                </td>
                <td className="text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(row.id);
                    }}
                    className="px-2 text-red-600 hover:text-red-800"
                    title="Remove"
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </Fragment>
        ))}
      </tbody>
    </table>
  );
}
