export type BasicColor = 'W' | 'U' | 'B' | 'R' | 'G';

export type DeckLands = Record<BasicColor, number>;

export const BASIC_COLORS: BasicColor[] = ['W', 'U', 'B', 'R', 'G'];

export const BASIC_LAND_NAMES: Record<BasicColor, string> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest'
};

export const emptyLands = (): DeckLands => ({ W: 0, U: 0, B: 0, R: 0, G: 0 });

export interface Deck {
  id: number;
  draftId: number;
  name: string;
  main: string[];
  side: string[];
  lands: DeckLands;
  createdAt: string;
}
