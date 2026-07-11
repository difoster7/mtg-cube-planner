import type { Tag } from '@cube/shared';
import { splitFilterTokens } from '@cube/shared';
import { TagChip } from './TagChip';
import { Input } from './ui/Input';

export function toggleToken(query: string, token: string): string {
  const tokens = splitFilterTokens(query);
  const next = tokens.includes(token)
    ? tokens.filter((t) => t !== token)
    : [...tokens, token];
  return next.join(' ');
}

const COLOR_CHIPS = [
  { token: 'c:w', label: 'W', className: 'bg-amber-100 text-amber-900' },
  { token: 'c:u', label: 'U', className: 'bg-blue-200 text-blue-900' },
  { token: 'c:b', label: 'B', className: 'bg-gray-300 text-gray-900' },
  { token: 'c:r', label: 'R', className: 'bg-red-200 text-red-900' },
  { token: 'c:g', label: 'G', className: 'bg-green-200 text-green-900' },
  { token: 'c:multi', label: 'M', className: 'bg-yellow-200 text-yellow-900' },
  { token: 'c:colorless', label: 'C', className: 'bg-gray-100 text-gray-700' }
];

const TYPE_CHIPS = [
  'creature',
  'instant',
  'sorcery',
  'artifact',
  'enchantment',
  'planeswalker',
  'land'
];

export function FilterBar({
  query,
  onChange,
  tags
}: {
  query: string;
  onChange: (q: string) => void;
  tags: Tag[];
}) {
  const tokens = splitFilterTokens(query);
  const tagToken = (name: string) => (/\s/.test(name) ? `tag:"${name}"` : `tag:${name}`);
  return (
    <div className="mb-4 space-y-2">
      <Input
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter: t:creature mv<=2 c:w tag:removal o:myriad"
        className="w-full"
      />
      <div className="flex flex-wrap items-center gap-1">
        {COLOR_CHIPS.map(({ token, label, className }) => (
          <button
            key={token}
            type="button"
            onClick={() => onChange(toggleToken(query, token))}
            className={`h-6 w-6 rounded-full text-xs font-bold ${className} ${
              tokens.includes(token) ? 'ring-2 ring-accent' : ''
            }`}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 text-edge">|</span>
        {TYPE_CHIPS.map((type) => {
          const token = `t:${type}`;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onChange(toggleToken(query, token))}
              className={`rounded border px-2 py-0.5 text-xs capitalize transition-colors duration-150 ${
                tokens.includes(token)
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-edge text-ink-muted hover:text-ink'
              }`}
            >
              {type}
            </button>
          );
        })}
        {tags.length > 0 && <span className="mx-1 text-edge">|</span>}
        {tags.map((tag) => (
          <TagChip
            key={tag.id}
            tag={tag}
            active={tokens.includes(tagToken(tag.name))}
            onClick={() => onChange(toggleToken(query, tagToken(tag.name)))}
          />
        ))}
      </div>
    </div>
  );
}
