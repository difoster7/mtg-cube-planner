export interface CardData {
  scryfallId: string;
  name: string;
  manaCost: string;
  manaValue: number;
  colors: string[];
  colorIdentity: string[];
  typeLine: string;
  oracleText: string;
  rarity: string;
  set: string;
  imageSmall: string;
  imageNormal: string;
  priceUsd: string | null;
}

export type Board = 'main' | 'maybe';

export interface Cube {
  id: number;
  name: string;
  description: string;
  notes: string;
  agentInstructions: string;
  createdAt: string;
}

export interface Tag {
  id: number;
  cubeId: number;
  name: string;
  color: string;
}

export interface CubeCard {
  id: number;
  cubeId: number;
  board: Board;
  notes: string;
  addedAt: string;
  tags: Tag[];
  card: CardData;
}
