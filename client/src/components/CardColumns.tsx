import type { CardGroup, CubeCard } from '@cube/shared';

export function CardColumns({
  groups,
  onSelect
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
}) {
  return (
    <div className="isolate flex items-start gap-3 overflow-x-auto pb-4">
      {groups.map((group) => (
        <div key={group.key} className="w-56 shrink-0">
          <h2 className="mb-2 text-center text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {group.key}{' '}
            <span className="font-normal text-ink-muted/70">({group.rows.length})</span>
          </h2>
          <div>
            {group.rows.map((row, i) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className={`group relative block w-full ${i > 0 ? '-mt-[121%]' : ''}`}
                style={{ zIndex: i }}
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-lg shadow transition duration-150 group-hover:ring-2 group-hover:ring-accent ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-lg border border-edge bg-surface p-2 text-center text-xs text-ink-muted">
                    {row.card.name}
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
