import type { JSONContent } from '@tiptap/core';
import type { FontSet } from './fonts';
import { paginate, type Block, type FontStyle, type Span } from './layout';
import { DEFAULT_EXPORT_OPTIONS, MARGINS, PAGE_SIZES, type ExportDocument, type ExportOptions } from './model';

const FONT = 'Literata';

function inline(node: JSONContent, base: FontStyle = 'normal'): Span[] {
  return (node.content ?? []).map((child) => {
    if (child.type === 'hardBreak') return { text: '\n', style: base };
    const marks = new Set((child.marks ?? []).map((m) => m.type));
    const bold = marks.has('bold') || base === 'bold' || base === 'bolditalic';
    const italic = marks.has('italic') || base === 'italic' || base === 'bolditalic';
    return { text: child.text ?? '', underline: marks.has('underline'), style: bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal' };
  });
}

function toBlocks(source: ExportDocument, fontSize: number): Block[] {
  const blocks: Block[] = [];
  const add = (spans: Span[], extra: Partial<Block> = {}) => blocks.push({ spans, size: fontSize, gap: fontSize * 0.6, ...extra });

  const visit = (node: JSONContent, indent = 0, base: FontStyle = 'normal', marker = '') => {
    const children = node.content ?? [];
    switch (node.type) {
      case 'paragraph': add([...(marker ? [{ text: marker, style: base }] : []), ...inline(node, base)], { indent }); break;
      case 'heading': add(inline(node, 'bold'), { size: fontSize * (1.55 - Number(node.attrs?.level ?? 1) * 0.15), indent, keepWithNext: true }); break;
      case 'horizontalRule': add([{ text: '* * *', style: 'normal' }], { center: true, gap: fontSize }); break;
      case 'codeBlock': add([{ text: children.map((c) => c.text ?? '').join(''), style: 'normal' }], { indent }); break;
      case 'blockquote': children.forEach((c) => visit(c, indent + 28, 'italic')); break;
      case 'bulletList':
      case 'orderedList':
        children.forEach((item, i) => (item.content ?? []).forEach((c, j) => visit(c, indent + 18, base,
          j ? '' : node.type === 'bulletList' ? '•  ' : `${i + Number(node.attrs?.start ?? 1)}.  `)));
        break;
      default: children.forEach((c) => visit(c, indent, base));
    }
  };

  for (const section of source.sections) {
    add([{ text: section.title, style: 'bold' }], { size: fontSize * 1.7, center: true, gap: fontSize * 2.2, keepWithNext: true, pageBreakBefore: true });
    (section.doc.content ?? []).forEach((node) => visit(node));
  }
  return blocks;
}

/** The embedded font lacks scripts such as Arabic, Hebrew and CJK, and emoji. */
export const hasUnsupportedPdfCharacters = (text: string) =>
  /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]|[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(text);

export async function toPdf(source: ExportDocument, options: ExportOptions = DEFAULT_EXPORT_OPTIONS, fonts?: () => Promise<FontSet>): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const data = await (fonts ?? (await import('./fonts')).loadFonts)();
  const page = PAGE_SIZES[options.pageSize];
  const margin = MARGINS[options.margins].points;
  const pdf = new jsPDF({ unit: 'pt', format: [page.width, page.height] });
  for (const [style, content] of Object.entries(data)) {
    pdf.addFileToVFS(`${FONT}-${style}.ttf`, content);
    pdf.addFont(`${FONT}-${style}.ttf`, FONT, style);
  }
  pdf.setProperties({ title: source.title, author: source.author ?? '' });

  const use = (style: FontStyle, size: number) => { pdf.setFont(FONT, style); pdf.setFontSize(size); };
  const pages = paginate(toBlocks(source, options.fontSize), { width: page.width, height: page.height, margin },
    (text, style, size) => { use(style, size); return pdf.getTextWidth(text); });

  const centred = (text: string, y: number) => pdf.text(text, page.width / 2, y, { align: 'center' });
  if (options.titlePage) {
    use('bold', options.fontSize * 2.2);
    const title = pdf.splitTextToSize(source.title, page.width - margin * 2) as string[];
    title.forEach((line, i) => centred(line, page.height * 0.36 + i * options.fontSize * 2.8));
    if (source.author) {
      use('italic', options.fontSize * 1.2);
      centred(source.author, page.height * 0.36 + title.length * options.fontSize * 2.8 + options.fontSize);
    }
  }

  pages.forEach((lines, index) => {
    if (index || options.titlePage) pdf.addPage();
    for (const line of lines) {
      let x = line.center ? (page.width - line.width) / 2 : line.x;
      for (const piece of line.pieces) {
        use(piece.style, line.size);
        pdf.text(piece.text, x, line.y + line.size);
        if (piece.underline) pdf.line(x, line.y + line.size + 1.5, x + piece.width, line.y + line.size + 1.5);
        x += piece.width;
      }
    }
    if (options.pageNumbers) {
      use('normal', 9);
      centred(String(index + 1), page.height - Math.max(24, margin / 2));
    }
  });
  return pdf.output('blob');
}
