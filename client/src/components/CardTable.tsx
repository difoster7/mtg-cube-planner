import { Fragment, useEffect, useRef, useState } from 'react';
import type { CardGroup, CubeCard } from '@cube/shared';
import { agentBus } from '../agentBus';
import { TagChip } from './TagChip';

const PREVIEW_WIDTH = 240;
const PREVIEW_HEIGHT = Math.round((PREVIEW_WIDTH * 88) / 63);
const CURSOR_OFFSET = 16;
const SHOW_DELAY_MS = 150;

export function CardTable({
  groups,
  onSelect,
  onRemove
}: {
  groups: CardGroup[];
  onSelect: (row: CubeCard) => void;
  onRemove: (id: number) => void;
}) {
  const [preview, setPreview] = useState<{ url: string; x: number; y: number } | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const showTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (showTimer.current !== null) window.clearTimeout(showTimer.current);
    };
  }, []);

  const handleRowHover = (row: CubeCard, e: React.MouseEvent) => {
    const url = row.card.imageNormal;
    if (!url) {
      setPreview(null);
      return;
    }
    setPreview({ url, x: e.clientX, y: e.clientY });
    if (!previewVisible && showTimer.current === null) {
      showTimer.current = window.setTimeout(() => {
        showTimer.current = null;
        setPreviewVisible(true);
      }, SHOW_DELAY_MS);
    }
  };

  const clearPreview = () => {
    if (showTimer.current !== null) {
      window.clearTimeout(showTimer.current);
      showTimer.current = null;
    }
    setPreview(null);
    setPreviewVisible(false);
  };

  const previewLeft =
    preview && preview.x + CURSOR_OFFSET + PREVIEW_WIDTH > window.innerWidth
      ? preview.x - CURSOR_OFFSET - PREVIEW_WIDTH
      : (preview?.x ?? 0) + CURSOR_OFFSET;
  const previewTop = preview
    ? Math.max(8, Math.min(preview.y + CURSOR_OFFSET, window.innerHeight - PREVIEW_HEIGHT - 8))
    : 0;

  const showHeaders = groups.length > 1 || groups[0]?.key !== 'All';
  return (
    <>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-edge text-left text-xs uppercase tracking-wider text-ink-muted">
            <th className="py-2">Name</th>
            <th>Cost</th>
            <th>Type</th>
            <th>MV</th>
            <th>Tags</th>
            <th />
          </tr>
        </thead>
        <tbody onMouseLeave={clearPreview}>
          {groups.map((group) => (
            <Fragment key={group.key}>
              {showHeaders && (
                <tr className="border-b border-edge bg-surface" onMouseEnter={() => setPreview(null)}>
                  <td colSpan={6} className="py-1.5 font-semibold">
                    {group.key}{' '}
                    <span className="font-normal text-ink-muted">({group.rows.length})</span>
                  </td>
                </tr>
              )}
              {group.rows.map((row) => (
                <tr
                  key={`${group.key}-${row.id}`}
                  className="cursor-pointer border-b border-edge/60 transition-colors duration-150 hover:bg-raised/60"
                  onClick={() => onSelect(row)}
                  onMouseEnter={(e) => handleRowHover(row, e)}
                  onMouseMove={(e) => handleRowHover(row, e)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    agentBus.discuss(`Let's discuss ${row.card.name}.`);
                  }}
                >
                  <td className="py-1.5">
                    {row.card.name}
                    {row.board === 'maybe' && (
                      <span className="ml-2 rounded bg-accent/15 px-1.5 text-xs text-accent">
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
                      className="px-2 text-ink-muted transition-colors duration-150 hover:text-red-400"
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
      {preview && previewVisible && (
        <div
          className="pointer-events-none fixed z-50"
          style={{ left: previewLeft, top: previewTop, width: PREVIEW_WIDTH }}
        >
          <img
            src={preview.url}
            alt=""
            className="w-full rounded-xl shadow-2xl shadow-black/60"
          />
        </div>
      )}
    </>
  );
}
