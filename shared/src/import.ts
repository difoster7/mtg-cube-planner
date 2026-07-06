export interface ImportEntry {
  name: string;
  count: number;
  set?: string;
  tags: string[];
  maybeboard: boolean;
}

export type ImportFormat = 'text' | 'csv' | 'dek';

export function detectFormat(input: string): ImportFormat {
  const trimmed = input.trimStart();
  if (trimmed.startsWith('<')) return 'dek';
  const firstLine = trimmed.split(/\r?\n/, 1)[0] ?? '';
  if (/^"?name"?,/i.test(firstLine)) return 'csv';
  return 'text';
}

export function parsePlainText(input: string): ImportEntry[] {
  const entries: ImportEntry[] = [];
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith('//')) continue;
    const m = /^(?:(\d+)x?\s+)?(.+?)(?:\s+\(([A-Za-z0-9]{2,6})\)(?:\s+[\w-]+)?)?$/.exec(line);
    if (!m) continue;
    entries.push({
      name: m[2],
      count: m[1] ? Number(m[1]) : 1,
      set: m[3]?.toLowerCase(),
      tags: [],
      maybeboard: false
    });
  }
  return entries;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseCubeCobraCsv(input: string): ImportEntry[] {
  const lines = input.split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const nameIdx = header.indexOf('name');
  if (nameIdx === -1) return [];
  const setIdx = header.indexOf('set');
  const tagsIdx = header.indexOf('tags');
  const maybeIdx = header.indexOf('maybeboard');
  const entries: ImportEntry[] = [];
  for (const line of lines.slice(1)) {
    const fields = splitCsvLine(line);
    const name = (fields[nameIdx] ?? '').trim();
    if (!name) continue;
    entries.push({
      name,
      count: 1,
      set: setIdx === -1 ? undefined : fields[setIdx]?.trim().toLowerCase() || undefined,
      tags:
        tagsIdx === -1
          ? []
          : (fields[tagsIdx] ?? '')
              .split(';')
              .map((t) => t.trim())
              .filter(Boolean),
      maybeboard: maybeIdx !== -1 && (fields[maybeIdx] ?? '').trim().toLowerCase() === 'true'
    });
  }
  return entries;
}

function decodeXml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

export function parseDek(input: string): ImportEntry[] {
  const entries: ImportEntry[] = [];
  for (const m of input.matchAll(/<Cards\b[^>]*>/g)) {
    const tag = m[0];
    const name = /Name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    const qty = Number(/Quantity="(\d+)"/.exec(tag)?.[1] ?? '1');
    entries.push({
      name: decodeXml(name),
      count: qty || 1,
      tags: [],
      maybeboard: /Sideboard="true"/i.test(tag)
    });
  }
  return entries;
}

export function parseImport(input: string): ImportEntry[] {
  const format = detectFormat(input);
  if (format === 'csv') return parseCubeCobraCsv(input);
  if (format === 'dek') return parseDek(input);
  return parsePlainText(input);
}
