import { PDFDocument, PDFFont, PDFImage, PDFPage, StandardFonts, rgb } from 'pdf-lib';

const MM = 2.83465;
const CARD_W = 63 * MM;
const CARD_H = 88 * MM;
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;
const MARGIN_X = (PAGE_W - 3 * CARD_W) / 2;
const MARGIN_Y = (PAGE_H - 3 * CARD_H) / 2;

export interface ProxyCard {
  name: string;
  manaCost: string;
  typeLine: string;
  oracleText: string;
  imageNormal: string;
}

export type ImageFetcher = (url: string) => Promise<Uint8Array | null>;

export const defaultImageFetcher: ImageFetcher = async (url) => {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'mtg-cube-planner/0.1', Accept: 'image/*' }
    });
    if (!res.ok) return null;
    const bytes = new Uint8Array(await res.arrayBuffer());
    return res.headers.get('content-type')?.startsWith('image/') ? bytes : null;
  } catch {
    return null;
  }
};

const REPLACEMENTS: Record<string, string> = {
  '—': '-',
  '–': '-',
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
  '•': '*',
  'Æ': 'AE',
  'æ': 'ae'
};

function sanitize(text: string): string {
  return text.replace(/[^\x20-\x7E\n]/g, (ch) => REPLACEMENTS[ch] ?? '?');
}

function wrap(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if ((line ? line + ' ' + word : word).length > maxChars) {
        if (line) lines.push(line);
        line = word;
      } else {
        line = line ? `${line} ${word}` : word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

function drawTextProxy(
  page: PDFPage,
  card: ProxyCard,
  x: number,
  y: number,
  font: PDFFont,
  bold: PDFFont
) {
  page.drawRectangle({
    x,
    y,
    width: CARD_W,
    height: CARD_H,
    borderColor: rgb(0, 0, 0),
    borderWidth: 1
  });
  const pad = 8;
  page.drawText(sanitize(card.name), {
    x: x + pad,
    y: y + CARD_H - 18,
    size: 10,
    font: bold,
    maxWidth: CARD_W - 2 * pad
  });
  page.drawText(sanitize(card.manaCost), {
    x: x + pad,
    y: y + CARD_H - 32,
    size: 8,
    font
  });
  page.drawText(sanitize(card.typeLine), {
    x: x + pad,
    y: y + CARD_H - 46,
    size: 8,
    font,
    maxWidth: CARD_W - 2 * pad
  });
  const lines = wrap(sanitize(card.oracleText), 42).slice(0, 20);
  lines.forEach((line, i) => {
    page.drawText(line, { x: x + pad, y: y + CARD_H - 64 - i * 9, size: 7, font });
  });
}

export async function buildProxyPdf(
  cards: ProxyCard[],
  fetchImage: ImageFetcher = defaultImageFetcher
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const imageCache = new Map<string, PDFImage | null>();

  for (let i = 0; i < cards.length; i++) {
    const slot = i % 9;
    const page = slot === 0 ? doc.addPage([PAGE_W, PAGE_H]) : doc.getPage(Math.floor(i / 9));
    const col = slot % 3;
    const rowIdx = Math.floor(slot / 3);
    const x = MARGIN_X + col * CARD_W;
    const y = PAGE_H - MARGIN_Y - (rowIdx + 1) * CARD_H;
    const card = cards[i];

    let image: PDFImage | null = null;
    if (card.imageNormal) {
      if (!imageCache.has(card.imageNormal)) {
        const bytes = await fetchImage(card.imageNormal);
        let embedded: PDFImage | null = null;
        if (bytes) {
          try {
            embedded = await doc.embedJpg(bytes);
          } catch {
            try {
              embedded = await doc.embedPng(bytes);
            } catch {
              embedded = null;
            }
          }
        }
        imageCache.set(card.imageNormal, embedded);
      }
      image = imageCache.get(card.imageNormal) ?? null;
    }

    if (image) {
      page.drawImage(image, { x, y, width: CARD_W, height: CARD_H });
    } else {
      drawTextProxy(page, card, x, y, font, bold);
    }
  }
  return doc.save();
}
