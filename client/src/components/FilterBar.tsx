import type { Tag } from '@cube/shared';
import { splitFilterTokens } from '@cube/shared';
import { TagChip } from './TagChip';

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
      <input
        value={query}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Filter: t:creature mv<=2 c:w tag:removal"
        className="w-full rounded border px-3 py-1.5 text-sm"
      />
      <div className="flex flex-wrap items-center gap-1">
        {COLOR_CHIPS.map(({ token, label, className }) => (
          <button
            key={token}
            type="button"
            onClick={() => onChange(toggleToken(query, token))}
            className={`h-6 w-6 rounded-full text-xs font-bold ${className} ${
              tokens.includes(token) ? 'ring-2 ring-blue-600' : ''
            }`}
          >
            {label}
          </button>
        ))}
        <span className="mx-1 text-gray-300">|</span>
        {TYPE_CHIPS.map((type) => {
          const token = `t:${type}`;
          return (
            <button
              key={type}
              type="button"
              onClick={() => onChange(toggleToken(query, token))}
              className={`rounded border px-2 py-0.5 text-xs capitalize ${
                tokens.includes(token) ? 'border-blue-600 bg-blue-50' : 'border-gray-300'
              }`}
            >
              {type}
            </button>
          );
        })}
        {tags.length > 0 && <span className="mx-1 text-gray-300">|</span>}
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
