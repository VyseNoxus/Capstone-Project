/**
 * Layout-aware PDF extraction.
 *
 * Why this exists: `pdf-parse` returns one flat string and concatenates table cells
 * ("AI policy" + "The organization shall..." -> "AI policyThe organization shall...")
 * and inserts spurious spaces inside words ("b usiness"). Both defects are introduced by
 * the extractor, not by the source PDFs, so they must be fixed here - at the extraction
 * layer - rather than hidden later in CSS or display code.
 *
 * This module rebuilds text from glyph positions (pdfjs-dist) and emits:
 *   - "line" items: one visual line of ordinary text
 *   - "row"  items: one table row, already split into cells
 * Running headers/footers, page numbers and table-of-contents leader lines are removed.
 */

export interface PdfLineItem {
  kind: 'line';
  page: number;
  x0: number;
  top: number;
  fontSize: number;
  /** Vertical distance to the previous kept line on the same page (large for the first line on a page). */
  gapBefore: number;
  text: string;
}

export interface PdfRowItem {
  kind: 'row';
  page: number;
  top: number;
  fontSize: number;
  gapBefore: number;
  cells: string[];
}

export type PdfItem = PdfLineItem | PdfRowItem;

export interface PdfExtraction {
  numPages: number;
  items: PdfItem[];
}

interface RawFragment { str: string; x: number; y: number; width: number; fontSize: number; }
interface Segment { x0: number; x1: number; text: string; }
interface RawLine { page: number; top: number; fontSize: number; fragments: RawFragment[]; segments: Segment[]; }

const LIGATURES: Record<string, string> = { 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬀ': 'ff', 'ﬃ': 'ffi', 'ﬄ': 'ffl' };

export const normalizeExtractedText = (value: string): string => value
  // Licence watermarks ("--``,,,,``,`,`---") can sit in the same text run as real content.
  .replace(/[`,'\-]{12,}/g, '')
  .replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, '')
  .replace(/[\u00a0\u2007\u202f]/g, ' ')
  .replace(/[ﬁﬂﬀﬃﬄ]/g, ch => LIGATURES[ch] || ch);

let pdfjsModule: any;
const loadPdfjs = (): any => {
  if (pdfjsModule) return pdfjsModule;
  // pdfjs probes for the optional "canvas" package when it loads and logs a harmless warning in Node.
  // Silence console output for that one require so server logs stay clean.
  const original = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = () => undefined;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    pdfjsModule = require('pdfjs-dist/legacy/build/pdf.js');
  } finally {
    console.log = original.log;
    console.warn = original.warn;
    console.error = original.error;
  }
  return pdfjsModule;
};

const median = (values: number[]): number => {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};


/**
 * Join a line's fragments into segments. A new segment starts at a large horizontal gap or, when
 * `columnStarts` is given (known table columns), at any fragment that begins on a column edge -
 * wrapped titles can end within a few points of the next column, so gap size alone is not enough.
 */
const makeSegments = (group: RawFragment[], fontSize: number, columnStarts: number[] = []): Segment[] => {
  // Word gaps in these PDFs stay under ~8pt; table column gutters are 12pt or more.
  const splitGap = Math.max(11, fontSize * 1.15);
  const segments: Segment[] = [];
  let current: Segment | null = null;
  let previousEnd = 0;

  for (const fragment of group) {
    if (!fragment.str) continue;
    const gap = fragment.x - previousEnd;
    // A column edge only splits when there is real whitespace before it; two fragments that touch
    // (gap ~ 0) are the same word, even if the second happens to start on a learned column position.
    const onColumnEdge = fragment.str.trim() !== '' && gap >= 0.8
      && columnStarts.some(start => Math.abs(start - fragment.x) <= 1.5) && current !== null && fragment.x > current.x0 + 1.5;
    if (!current || gap > splitGap || onColumnEdge) {
      if (!fragment.str.trim()) { previousEnd = fragment.x + fragment.width; continue; }
      current = { x0: fragment.x, x1: fragment.x + fragment.width, text: fragment.str.trimStart() };
      segments.push(current);
    } else {
      const needsSpace = gap > fontSize * 0.12 && !/\s$/.test(current.text) && !/^\s/.test(fragment.str);
      current.text += `${needsSpace ? ' ' : ''}${fragment.str}`;
      current.x1 = fragment.x + fragment.width;
    }
    previousEnd = fragment.x + fragment.width;
  }

  return segments
    .map(segment => ({ ...segment, text: normalizeExtractedText(segment.text).replace(/\s+/g, ' ').trim() }))
    // Licence watermarks such as "--``,,,,``,`" carry no letters or digits; they are never content.
    .filter(segment => segment.text.length > 0 && (/[\p{L}\p{N}]/u.test(segment.text) || segment.text.length < 6));
};

/** Group fragments into visual lines, split each line into segments at large horizontal gaps. */
const buildRawLines = (page: number, fragments: RawFragment[]): RawLine[] => {
  const sorted = [...fragments].sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const groups: RawFragment[][] = [];
  for (const fragment of sorted) {
    const current = groups[groups.length - 1];
    const tolerance = Math.max(1.2, fragment.fontSize * 0.28);
    if (current && Math.abs(current[0].y - fragment.y) <= tolerance) current.push(fragment);
    else groups.push([fragment]);
  }

  return groups.map(rawGroup => {
    rawGroup.sort((a, b) => a.x - b.x);
    // Some PDFs print bold text twice at (almost) the same position; keep one copy.
    const group = rawGroup.filter((fragment, index) => !rawGroup.slice(0, index).some(
      earlier => earlier.str === fragment.str && fragment.str.trim() !== '' && Math.abs(earlier.x - fragment.x) <= 1.5
    ));
    const fontSize = median(group.filter(f => f.str.trim()).map(f => f.fontSize)) || 10;
    return { page, top: group[0].y, fontSize, fragments: group, segments: makeSegments(group, fontSize) };
  }).filter(line => line.segments.length > 0);
};

const clusterColumns = (positions: number[], tolerance = 4): number[] => {
  const sorted = [...positions].sort((a, b) => a - b);
  const clusters: number[][] = [];
  for (const value of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && value - last[last.length - 1] <= tolerance) last.push(value);
    else clusters.push([value]);
  }
  return clusters.map(cluster => median(cluster));
};

const columnIndex = (columns: number[], x: number, tolerance = 4): number => {
  let found = -1;
  columns.forEach((columnX, index) => { if (x >= columnX - tolerance) found = index; });
  return found;
};

type Region = { kind: 'text'; lines: RawLine[] } | { kind: 'table'; lines: RawLine[] };

/**
 * Split a page's lines into table and text regions. A table region is a run of lines that has at
 * least two multi-segment lines; single-segment lines that start at a known column belong to it
 * as wrapped cell content. Anything else is ordinary text.
 */
const splitRegions = (lines: RawLine[]): Region[] => {
  const regions: Region[] = [];
  let tableLines: RawLine[] = [];
  let tableColumns: number[] = [];

  const closeTable = () => {
    if (tableLines.length === 0) return;
    const multi = tableLines.filter(line => line.segments.length >= 2).length;
    const hasWideRow = tableLines.some(line => line.segments.length >= 3);
    regions.push({ kind: multi >= 2 || hasWideRow ? 'table' : 'text', lines: tableLines });
    tableLines = [];
    tableColumns = [];
  };
  const pushText = (line: RawLine) => {
    const last = regions[regions.length - 1];
    if (last && last.kind === 'text') last.lines.push(line);
    else regions.push({ kind: 'text', lines: [line] });
  };

  lines.forEach((line, index) => {
    const previous = lines[index - 1];
    const closeToPrevious = previous ? Math.abs(previous.top - line.top) <= line.fontSize * 2.6 : false;
    if (line.segments.length >= 2) {
      tableLines.push(line);
      tableColumns = clusterColumns(tableLines.filter(l => l.segments.length >= 2).flatMap(l => l.segments.map(s => s.x0)));
      return;
    }
    const segment = line.segments[0];
    const onColumn = tableColumns.some(columnX => Math.abs(columnX - segment.x0) <= 4);
    const col0 = tableColumns.length > 0 && Math.abs(tableColumns[0] - segment.x0) <= 4;
    // A lone segment on the first column is usually a heading or "Objective:" paragraph, not a wrapped cell.
    if (tableLines.length > 0 && onColumn && !col0 && closeToPrevious) {
      tableLines.push(line);
      return;
    }
    closeTable();
    pushText(line);
  });
  closeTable();
  return regions;
};


/** Column start positions (x) learned from confidently detected tables, used to split ambiguous rows. */
type ColumnSet = number[];

const mergeColumnSet = (sets: ColumnSet[], candidate: ColumnSet): void => {
  const same = sets.some(existing => existing.length === candidate.length && existing.every((x, index) => Math.abs(x - candidate[index]) <= 2));
  if (!same) sets.push(candidate);
};

/**
 * A line is a table row when its fragments start on at least two columns of a known column set,
 * one of which is the first column. This catches rows whose column gutters are narrower than a
 * normal word gap (for example a wrapped title ending right before the next column).
 */
const upgradeWithKnownColumns = (line: RawLine, columnSets: ColumnSet[]): RawLine => {
  if (columnSets.length === 0) return line;
  const starts = line.fragments.filter(f => f.str.trim()).map(f => f.x);
  for (const columns of columnSets) {
    const hits = columns.filter(columnX => starts.some(x => Math.abs(x - columnX) <= 1.5));
    // A line that already split into 2+ segments must line up with every column before it is re-split.
    const needed = line.segments.length >= 2 ? columns.length : 2;
    if (hits.length >= needed && hits.includes(columns[0])) {
      const segments = makeSegments(line.fragments, line.fontSize, columns);
      if (segments.length >= 2) return { ...line, segments };
    }
  }
  return line;
};

const tableToRows = (page: number, lines: RawLine[]): PdfRowItem[] => {
  const columns = clusterColumns(lines.filter(l => l.segments.length >= 2).flatMap(l => l.segments.map(s => s.x0)));
  const rows: Array<{ top: number; fontSize: number; cells: string[][] }> = [];

  for (const originalLine of lines) {
    const line = { ...originalLine, segments: makeSegments(originalLine.fragments, originalLine.fontSize, columns) };
    const hasFirstColumn = line.segments.some(segment => columnIndex(columns, segment.x0) === 0);
    if (hasFirstColumn || rows.length === 0) {
      rows.push({ top: line.top, fontSize: line.fontSize, cells: columns.map(() => []) });
    }
    const row = rows[rows.length - 1];
    for (const segment of line.segments) {
      const index = Math.max(0, columnIndex(columns, segment.x0));
      row.cells[index].push(segment.text);
    }
  }

  return rows.map(row => ({
    kind: 'row' as const,
    page,
    top: row.top,
    fontSize: row.fontSize,
    gapBefore: 999,
    cells: row.cells.map(cellLines => cellLines.join('\n'))
  }));
};

const isTocLeaderLine = (text: string): boolean => /\.{4,}\s*\d+\s*$/.test(text) || /(?:\.\s){6,}/.test(text);

const margins = { top: 0.09, bottom: 0.09 };

/**
 * Remove running headers/footers: text that repeats (digits ignored) near the top/bottom margin
 * on several pages, plus bare page numbers in those margins.
 */
const stripPageFurniture = (pages: Array<{ height: number; lines: RawLine[] }>): void => {
  const keyOf = (text: string) => text.toLowerCase().replace(/\d+/g, '#');
  const counts = new Map<string, Set<number>>();
  const inMargin = (page: { height: number }, line: RawLine) => line.top > page.height * (1 - margins.top) || line.top < page.height * margins.bottom;

  pages.forEach((page, pageIndex) => {
    for (const line of page.lines) {
      if (!inMargin(page, line)) continue;
      const key = keyOf(line.segments.map(s => s.text).join(' '));
      if (!counts.has(key)) counts.set(key, new Set());
      counts.get(key)!.add(pageIndex);
    }
  });

  const minPages = Math.max(3, Math.floor(pages.length * 0.15));
  pages.forEach(page => {
    page.lines = page.lines.filter(line => {
      if (!inMargin(page, line)) return true;
      const text = line.segments.map(s => s.text).join(' ');
      if (/^(?:page\s+)?[0-9ivxlc]{1,4}$/i.test(text)) return false;
      return (counts.get(keyOf(text))?.size || 0) < minPages;
    });
  });
};

/**
 * Join lines that were wrapped with a hyphen. ISO PDFs use soft hyphens heavily ("develop-" / "ment"),
 * but genuine compounds ("topic-" / "specific") can wrap too. The document's own vocabulary decides:
 * if the hyphenated compound appears elsewhere keep the hyphen, otherwise close the word.
 */
export const buildVocabulary = (texts: string[]): Set<string> => {
  const vocabulary = new Set<string>();
  for (const text of texts) {
    for (const token of text.toLowerCase().split(/[^a-z0-9'’-]+/)) {
      if (token.length > 1 && !token.endsWith('-') && !token.startsWith('-')) vocabulary.add(token);
    }
  }
  return vocabulary;
};

export const joinWrappedLines = (lines: string[], vocabulary: Set<string>): string[] => {
  const result: string[] = [];
  for (const line of lines) {
    const previous = result[result.length - 1];
    const wrapped = previous !== undefined && /[A-Za-z]-$/.test(previous) && /^[a-z]/.test(line);
    if (!wrapped) { result.push(line); continue; }

    const left = (previous.match(/([A-Za-z]+)-$/) || [])[1] || '';
    const rightMatch = line.match(/^([a-z]+)(.*)$/);
    const right = rightMatch ? rightMatch[1] : '';
    const closed = `${left}${right}`.toLowerCase();
    const hyphenated = `${left}-${right}`.toLowerCase();
    const keepHyphen = !vocabulary.has(closed) && vocabulary.has(hyphenated);
    result[result.length - 1] = `${previous.slice(0, -1)}${keepHyphen ? '-' : ''}${line}`;
  }
  return result;
};

export const extractPdf = async (buffer: Buffer | Uint8Array): Promise<PdfExtraction> => {
  const pdfjs = loadPdfjs();
  const data = new Uint8Array(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength));
  const document = await pdfjs.getDocument({ data, useSystemFonts: true, disableFontFace: true, isEvalSupported: false, verbosity: 0 }).promise;

  const pages: Array<{ height: number; lines: RawLine[] }> = [];
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
    const page = await document.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent({ disableCombineTextItems: true });
    const fragments: RawFragment[] = content.items
      .filter((item: any) => typeof item.str === 'string')
      .map((item: any) => ({
        str: item.str,
        x: item.transform[4],
        y: item.transform[5],
        width: item.width,
        fontSize: Math.hypot(item.transform[0], item.transform[1]) || item.height || 10
      }));
    pages.push({ height: viewport.height, lines: buildRawLines(pageNumber, fragments) });
    page.cleanup();
  }
  await document.destroy();

  stripPageFurniture(pages);

  // Pass 1: learn table column positions from tables that are unambiguous.
  const columnSets: ColumnSet[] = [];
  for (const page of pages) {
    for (const region of splitRegions(page.lines)) {
      if (region.kind !== 'table') continue;
      const columns = clusterColumns(region.lines.filter(l => l.segments.length >= 2).flatMap(l => l.segments.map(sg => sg.x0)));
      if (columns.length >= 3) mergeColumnSet(columnSets, columns);
    }
  }
  // Pass 2: re-evaluate lines that did not split on their own against what was learned.
  for (const page of pages) page.lines = page.lines.map(line => upgradeWithKnownColumns(line, columnSets));

  const rawTexts = pages.flatMap(page => page.lines.flatMap(line => line.segments.map(segment => segment.text)));
  const vocabulary = buildVocabulary(rawTexts);
  const items: PdfItem[] = [];

  pages.forEach((page, pageIndex) => {
    let previousTop: number | null = null;
    for (const region of splitRegions(page.lines)) {
      if (region.kind === 'table') {
        for (const row of tableToRows(pageIndex + 1, region.lines)) {
          row.cells = row.cells.map(cell => joinWrappedLines(cell.split('\n'), vocabulary).join(' ').replace(/\s+/g, ' ').trim());
          if (row.cells.some(cell => isTocLeaderLine(cell))) continue;
          items.push(row);
        }
        previousTop = region.lines[region.lines.length - 1].top;
        continue;
      }

      const texts = region.lines.map(line => line.segments.map(segment => segment.text).join(' '));
      const joined: Array<{ text: string; line: RawLine }> = [];
      region.lines.forEach((line, index) => {
        const text = texts[index];
        const prior = joined[joined.length - 1];
        if (prior && /[A-Za-z]-$/.test(prior.text) && /^[a-z]/.test(text)) {
          prior.text = joinWrappedLines([prior.text, text], vocabulary)[0];
        } else {
          joined.push({ text, line });
        }
      });
      for (const { text, line } of joined) {
        if (isTocLeaderLine(text)) continue;
        items.push({
          kind: 'line',
          page: pageIndex + 1,
          x0: line.segments[0].x0,
          top: line.top,
          fontSize: line.fontSize,
          gapBefore: previousTop === null ? 999 : previousTop - line.top,
          text
        });
        previousTop = line.top;
      }
    }
  });

  return { numPages: pages.length, items };
};

/**
 * Plain text in reading order for the generic regex parsers used on user uploads. Table rows are
 * emitted one cell per line, so an ID, its title and its requirement text never run together.
 */
export const itemsToPlainText = (items: PdfItem[]): string => items
  .map(item => (item.kind === 'line' ? item.text : item.cells.filter(Boolean).join('\n')))
  .join('\n');

export const extractPdfText = async (buffer: Buffer | Uint8Array): Promise<{ text: string; numPages: number }> => {
  const extraction = await extractPdf(buffer);
  return { text: itemsToPlainText(extraction.items), numPages: extraction.numPages };
};

/**
 * Assemble consecutive line items into text. Paragraph breaks become blank lines and list
 * markers ("a)", "1)", "-") start a new line, so lists survive as lists.
 */
export const assembleParagraphs = (lines: Array<{ text: string; gapBefore: number; fontSize: number }>): string => {
  const marker = /^(?:\(?[a-z]\)|\(?[ivx]+\)|\(?\d+\)|[•●■–—-])\s+/i;
  const out: string[] = [];
  lines.forEach((line, index) => {
    if (index === 0) { out.push(line.text); return; }
    const previous = out[out.length - 1];
    if (marker.test(line.text)) { out.push(line.text); return; }
    if (line.gapBefore >= 999) {
      // Page break: a lowercase continuation of an unfinished sentence belongs to the same paragraph.
      if (!/[.:;?!]$/.test(previous.trim()) && /^[a-z(]/.test(line.text)) out[out.length - 1] = `${previous} ${line.text}`;
      else out.push('', line.text);
      return;
    }
    if (line.gapBefore > line.fontSize * 1.55) out.push('', line.text);
    else out[out.length - 1] = `${previous} ${line.text}`;
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
