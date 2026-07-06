import { describe, expect, it } from 'vitest';
import type { CardData } from './card';
import { emptyLands } from './deck';
import { exportDeckArena, exportDeckCod, exportDeckDek } from './deckExport';

function card(name: string): CardData {
  return {
    scryfallId: name,
    name,
    manaCost: '{R}',
    manaValue: 1,
    colors: ['R'],
    colorIdentity: ['R'],
    typeLine: 'Instant',
    oracleText: '',
    rarity: 'common',
    set: 'lea',
    imageSmall: '',
    imageNormal: '',
    priceUsd: null
  };
}

const main = [card('Lightning Bolt'), card('Lightning Bolt'), card('Brainstorm')];
const side = [card('Pyroblast')];
const lands = { ...emptyLands(), R: 8, U: 7 };

describe('exportDeckArena', () => {
  it('collapses counts, includes lands, sections the sideboard', () => {
    expect(exportDeckArena(main, side, lands)).toBe(
      'Deck\n1 Brainstorm\n2 Lightning Bolt\n7 Island\n8 Mountain\n\nSideboard\n1 Pyroblast\n'
    );
  });
});

describe('exportDeckDek', () => {
  it('writes MTGO XML with quantities and sideboard flags', () => {
    const dek = exportDeckDek([card('Sword of Fire & Ice')], side, emptyLands());
    expect(dek).toContain('<Cards CatID="0" Quantity="1" Sideboard="false" Name="Sword of Fire &amp; Ice" />');
    expect(dek).toContain('<Cards CatID="0" Quantity="1" Sideboard="true" Name="Pyroblast" />');
  });
});

describe('exportDeckCod', () => {
  it('writes Cockatrice zones with the deck name', () => {
    const cod = exportDeckCod('My Deck', main, side, lands);
    expect(cod).toContain('<deckname>My Deck</deckname>');
    expect(cod).toContain('<zone name="main">');
    expect(cod).toContain('<card number="2" name="Lightning Bolt"/>');
    expect(cod).toContain('<card number="8" name="Mountain"/>');
    expect(cod).toContain('<zone name="side">');
  });
});
