import { useEffect, useState } from 'react';
import { autocomplete } from '../api';

export function QuickAdd({ onAdd }: { onAdd: (name: string) => Promise<unknown> }) {
  const [value, setValue] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [highlight, setHighlight] = useState(0);

  useEffect(() => {
    if (value.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      autocomplete(value.trim())
        .then(setSuggestions)
        .catch(() => setSuggestions([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [value]);

  async function submit(name: string) {
    if (!name) return;
    await onAdd(name);
    setValue('');
    setSuggestions([]);
    setHighlight(0);
  }

  return (
    <div className="relative">
      <input
        value={value}
        placeholder="Add a card..."
        className="w-full rounded-lg border border-edge bg-surface px-3 py-2 text-ink transition-colors duration-150 placeholder:text-ink-muted/60 focus:border-accent focus:outline-none"
        onChange={(e) => {
          setValue(e.target.value);
          setHighlight(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setHighlight((h) => Math.max(h - 1, 0));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            void submit(suggestions[highlight] ?? value.trim());
          } else if (e.key === 'Escape') {
            setSuggestions([]);
          }
        }}
      />
      {suggestions.length > 0 && (
        <ul className="absolute z-10 mt-1 w-full overflow-hidden rounded-lg border border-edge bg-raised shadow-xl shadow-black/50">
          {suggestions.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                className={`block w-full px-3 py-1.5 text-left ${
                  i === highlight ? 'bg-accent/20' : ''
                }`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  void submit(s);
                }}
                onMouseEnter={() => setHighlight(i)}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
