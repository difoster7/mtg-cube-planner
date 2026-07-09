import type { Tag } from '@cube/shared';

export function TagChip({
  tag,
  onRemove,
  onClick,
  active
}: {
  tag: Tag;
  onRemove?: () => void;
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <span
      onClick={onClick}
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium text-white ${
        onClick ? 'cursor-pointer' : ''
      } ${active ? 'ring-2 ring-accent ring-offset-1 ring-offset-base' : ''}`}
      style={{ backgroundColor: tag.color }}
    >
      {tag.name}
      {onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          className="leading-none hover:opacity-70"
          title={`Remove ${tag.name}`}
        >
          ×
        </button>
      )}
    </span>
  );
}
