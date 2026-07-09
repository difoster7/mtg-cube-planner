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
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-ink-muted">
              {group.key}{' '}
              <span className="font-normal text-ink-muted/70">({group.rows.length})</span>
            </h2>
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {group.rows.map((row) => (
              <button
                key={`${group.key}-${row.id}`}
                type="button"
                onClick={() => onSelect(row)}
                className="group text-left"
                title={row.card.name}
              >
                {row.card.imageNormal ? (
                  <img
                    src={row.card.imageNormal}
                    alt={row.card.name}
                    loading="lazy"
                    className={`w-full rounded-xl transition duration-150 group-hover:scale-[1.02] group-hover:shadow-lg group-hover:shadow-black/50 group-hover:ring-2 group-hover:ring-accent ${row.board === 'maybe' ? 'opacity-50' : ''}`}
                  />
                ) : (
                  <div className="flex aspect-[63/88] w-full items-center justify-center rounded-xl border border-edge bg-surface p-2 text-center text-xs text-ink-muted">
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
