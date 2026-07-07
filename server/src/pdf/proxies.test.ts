import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { buildProxyPdf, type ProxyCard } from './proxies';

const card = (name: string): ProxyCard => ({
  name,
  manaCost: '{1}{R}',
  typeLine: 'Instant',
  oracleText: 'Deal 3 damage to any target. Storm — cast a copy.',
  imageNormal: `http://img.local/${name}.jpg`
});

describe('buildProxyPdf', () => {
  it('lays out 9 cards per A4 page with text fallback', async () => {
    const cards = Array.from({ length: 10 }, (_, i) => card(`Card ${i}`));
    const bytes = await buildProxyPdf(cards, async () => null);
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(2);
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()];
    expect(Math.round(w)).toBe(Math.round(210 * 2.83465));
    expect(Math.round(h)).toBe(Math.round(297 * 2.83465));
  });

  it('fetches each unique image URL once', async () => {
    const fetchImage = vi.fn(async () => null);
    const one = card('Same');
    await buildProxyPdf([one, one, one], fetchImage);
    expect(fetchImage).toHaveBeenCalledTimes(1);
  });

  it('handles cards with unicode text without throwing', async () => {
    const weird = { ...card('Æther — “Test”'), oracleText: '—•’ 変' };
    await expect(buildProxyPdf([weird], async () => null)).resolves.toBeTruthy();
  });
});
