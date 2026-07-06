import type { CardGroup, CubeCard } from '@cube/shared';

export function CardGrid({
  groups,
  onSelect
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
}) {
  const showHeaders = groups.length > 1 || groups[0]?.key !== 'All';
  return (
    <div className="space-y-6">
      {groups.map((group) => (
        <section key={group.key}>
          {showHeaders && (
            <h2 className="mb-2 text-sm font-semibold text-gray-700">
              {group.key} <span className="font-normal text-gray-500">({group.rows.length})</span>
            </h2>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {group.rows.map((row) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className="text-left"
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-xl ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border p-2 text-center text-xs">
                    {row.card.name}
                  </div>
                )}
              </button>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
