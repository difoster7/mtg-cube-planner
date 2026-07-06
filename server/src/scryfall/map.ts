// Minimal typing of the Scryfall card JSON we consume.
export interface ScryfallCardJson {
  id: string;
  name: string;
  cmc?: number;
  mana_cost?: string;
  colors?: string[];
  color_identity?: string[];
  type_line?: string;
  oracle_text?: string;
  rarity?: string;
  set?: string;
  image_uris?: { small?: string; normal?: string };
  prices?: { usd?: string | null };
  card_faces?: Array<{
    mana_cost?: string;
    colors?: string[];
    type_line?: string;
    oracle_text?: string;
    image_uris?: { small?: string; normal?: string };
  }>;
}

export interface CardRow {
  scryfallId: string;
  name: string;
  manaCost: string;
  manaValue: number;
  colors: string;
  colorIdentity: string;
  typeLine: string;
  oracleText: string;
  rarity: string;
  set: string;
  imageSmall: string;
  imageNormal: string;
  priceUsd: string | null;
  json: string;
}

export function mapScryfallCard(sf: ScryfallCardJson): CardRow {
  const face = sf.card_faces?.[0];
  const images = sf.image_uris ?? face?.image_uris ?? {};
  const oracle =
    sf.oracle_text ??
    sf.card_faces?.map((f) => f.oracle_text ?? '').join('\n//\n') ??
    '';
  return {
    scryfallId: sf.id,
    name: sf.name,
    manaCost: sf.mana_cost ?? face?.mana_cost ?? '',
    manaValue: sf.cmc ?? 0,
    colors: JSON.stringify(sf.colors ?? face?.colors ?? []),
    colorIdentity: JSON.stringify(sf.color_identity ?? []),
    typeLine: sf.type_line ?? face?.type_line ?? '',
    oracleText: oracle,
    rarity: sf.rarity ?? '',
    set: sf.set ?? '',
    imageSmall: images.small ?? '',
    imageNormal: images.normal ?? '',
    priceUsd: sf.prices?.usd ?? null,
    json: JSON.stringify(sf)
  };
}
