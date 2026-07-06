import { describe, expect, it } from 'vitest';
import { detectFormat, parseCubeCobraCsv, parseDek, parseImport, parsePlainText } from './import';

describe('detectFormat', () => {
  it('detects dek, csv, and text', () => {
    expect(detectFormat('<?xml version="1.0"?><Deck>')).toBe('dek');
    expect(detectFormat('name,CMC,Type\n"Bolt",1,Instant')).toBe('csv');
    expect(detectFormat('2x Lightning Bolt')).toBe('text');
  });
});

describe('parsePlainText', () => {
  it('parses counts, set codes, comments, collector numbers', () => {
    const input = [
      '2x Lightning Bolt',
      '1 Black Lotus (lea) 232',
      'Ancestral Recall (lea)',
      '# a comment',
      '// another',
      '',
      'Brainstorm'
    ].join('\n');
    expect(parsePlainText(input)).toEqual([
      { name: 'Lightning Bolt', count: 2, set: undefined, tags: [], maybeboard: false },
      { name: 'Black Lotus', count: 1, set: 'lea', tags: [], maybeboard: false },
      { name: 'Ancestral Recall', count: 1, set: 'lea', tags: [], maybeboard: false },
      { name: 'Brainstorm', count: 1, set: undefined, tags: [], maybeboard: false }
    ]);
  });
});

describe('parseCubeCobraCsv', () => {
  it('reads name, set, tags, maybeboard with quoted fields', () => {
    const input = [
      'name,CMC,Type,Color,Set,Collector Number,Rarity,Color Category,status,Finish,maybeboard,image URL,image Back URL,tags,Notes,MTGO ID',
      '"Fire // Ice",2,Instant,UR,apc,,uncommon,multi,Owned,Non-foil,false,,,"burn;draw",note here,',
      'Brainstorm,1,Instant,U,ice,,common,U,Owned,Non-foil,true,,,card draw,,'
    ].join('\n');
    expect(parseCubeCobraCsv(input)).toEqual([
      { name: 'Fire // Ice', count: 1, set: 'apc', tags: ['burn', 'draw'], maybeboard: false },
      { name: 'Brainstorm', count: 1, set: 'ice', tags: ['card draw'], maybeboard: true }
    ]);
  });

  it('returns empty for missing name column', () => {
    expect(parseCubeCobraCsv('foo,bar\n1,2')).toEqual([]);
  });
});

describe('parseDek', () => {
  it('reads quantity, sideboard, and decodes entities', () => {
    const input = `<?xml version="1.0" encoding="utf-8"?>
<Deck xmlns:xsd="http://www.w3.org/2001/XMLSchema">
  <Cards CatID="12345" Quantity="2" Sideboard="false" Name="Lightning Bolt" />
  <Cards CatID="678" Quantity="1" Sideboard="true" Name="Sword of Fire &amp; Ice" />
</Deck>`;
    expect(parseDek(input)).toEqual([
      { name: 'Lightning Bolt', count: 2, tags: [], maybeboard: false },
      { name: 'Sword of Fire & Ice', count: 1, tags: [], maybeboard: true }
    ]);
  });
});

describe('parseImport', () => {
  it('dispatches on detected format', () => {
    expect(parseImport('3 Brainstorm')).toEqual([
      { name: 'Brainstorm', count: 3, set: undefined, tags: [], maybeboard: false }
    ]);
  });
});
