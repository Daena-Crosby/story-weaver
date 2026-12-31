// Page layout for PDF export: wraps and paginates text without knowing how it is drawn.

export type FontStyle = 'normal' | 'bold' | 'italic' | 'bolditalic';
export type Span = { text: string; style: FontStyle; underline?: boolean };
export type Piece = Span & { width: number };
export type Line = { pieces: Piece[]; width: number };

export type Block = {
  spans: Span[];
  size: number;
  indent?: number;
  center?: boolean;
  /** Space after the block. */
  gap: number;
  /** Headings stay with the text they introduce. */
  keepWithNext?: boolean;
  pageBreakBefore?: boolean;
};

export type Measure = (text: string, style: FontStyle, size: number) => number;
export type PlacedLine = Line & { x: number; y: number; size: number; center: boolean };

export const LEADING = 1.5;

export function wrap(block: Block, maxWidth: number, measure: Measure): Line[] {
  const lines: Line[] = [];
  let line: Line = { pieces: [], width: 0 };
  const emit = () => { lines.push(line); line = { pieces: [], width: 0 }; };
  const add = (span: Span, text: string, width: number) => { line.pieces.push({ ...span, text, width }); line.width += width; };

  for (const span of block.spans) {
    for (const token of span.text.split(/(\n|[ \t]+)/)) {
      if (!token) continue;
      if (token === '\n') { emit(); continue; }
      const width = measure(token, span.style, block.size);
      const space = /^[ \t]+$/.test(token);
      if (line.pieces.length && line.width + width > maxWidth) emit();
      if (space && !line.pieces.length) continue;
      if (width <= maxWidth) { add(span, token, width); continue; }
      // A single word longer than the line is broken between characters.
      let part = '';
      for (const character of token) {
        if (part && measure(part + character, span.style, block.size) > maxWidth) {
          add(span, part, measure(part, span.style, block.size));
          emit();
          part = '';
        }
        part += character;
      }
      add(span, part, measure(part, span.style, block.size));
    }
  }
  if (line.pieces.length || !lines.length) emit();
  return lines;
}

/**
 * Places wrapped blocks on pages. A paragraph never leaves a single line alone at the foot or top of
 * a page, and a heading moves with the two lines that follow it.
 */
export function paginate(blocks: Block[], size: { width: number; height: number; margin: number }, measure: Measure): PlacedLine[][] {
  const bottom = size.height - size.margin;
  const wrapped = blocks.map((block) => ({ block, lines: wrap(block, size.width - size.margin * 2 - (block.indent ?? 0), measure) }));
  const pages: PlacedLine[][] = [[]];
  let y = size.margin;
  const newPage = () => { pages.push([]); y = size.margin; };

  wrapped.forEach(({ block, lines }, index) => {
    const leading = block.size * LEADING;
    if (block.pageBreakBefore && pages.at(-1)!.length) newPage();

    if (block.keepWithNext) {
      const next = wrapped[index + 1];
      const following = next ? Math.min(2, next.lines.length) * next.block.size * LEADING : 0;
      if (y + lines.length * leading + block.gap + following > bottom && pages.at(-1)!.length) newPage();
    }

    let start = 0;
    while (start < lines.length) {
      const remaining = lines.length - start;
      let fits = Math.floor((bottom - y + 0.01) / leading);
      if (fits < remaining) {
        if (remaining - fits === 1) fits -= 1;
        if (fits < 2 && pages.at(-1)!.length) { newPage(); continue; }
        fits = Math.max(1, fits);
      }
      for (const line of lines.slice(start, start + fits)) {
        pages.at(-1)!.push({ ...line, x: size.margin + (block.indent ?? 0), y, size: block.size, center: Boolean(block.center) });
        y += leading;
      }
      start += fits;
      if (start < lines.length) newPage();
    }
    y += block.gap;
  });

  return pages.filter((page, index) => page.length || index === 0);
}
