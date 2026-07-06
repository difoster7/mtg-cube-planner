import type { CubeCard } from '@cube/shared';
import { colorCategory } from '@cube/shared';

export function CardTable({
  rows,
  onRemove
}: {
  rows: CubeCard[];
  onRemove: (id: number) => void;
}) {
  const sorted = [...rows].sort((a, b) => a.card.name.localeCompare(b.card.name));
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left">
          <th className="py-2">Name</th>
          <th>Cost</th>
          <th>Type</th>
          <th>MV</th>
          <th>Color</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {sorted.map((row) => (
          <tr key={row.id} className="border-b hover:bg-gray-50">
            <td className="py-1.5">{row.card.name}</td>
            <td>{row.card.manaCost}</td>
            <td>{row.card.typeLine}</td>
            <td>{row.card.manaValue}</td>
            <td>{colorCategory(row.card.colors)}</td>
            <td className="text-right">
              <button
                type="button"
                onClick={() => onRemove(row.id)}
                className="px-2 text-red-600 hover:text-red-800"
                title="Remove"
              >
                ✕
              </button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
