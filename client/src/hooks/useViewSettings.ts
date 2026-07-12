import { useState } from 'react';
import type { GroupDimension, SortKey, ViewMode } from '@cube/shared';

export type BoardScope = 'all' | 'main' | 'maybe';

export interface ViewSettings {
  view: ViewMode;
  sort: SortKey;
  group: GroupDimension;
  board: BoardScope;
}

const DEFAULTS: ViewSettings = { view: 'table', sort: 'name', group: 'none', board: 'all' };

export function useViewSettings(cubeId: number) {
  const key = `cube-view-${cubeId}`;
  const [settings, setSettings] = useState<ViewSettings>(() => {
    try {
      return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(key) ?? '{}') };
    } catch {
      return DEFAULTS;
    }
  });
  const update = (patch: Partial<ViewSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  };
  return { settings, update };
}
