import type { JSONContent } from '@tiptap/core';
import type { Doc } from './doc';
import { slugify } from './format';

export type ExportChapter = { number: number; title: string; doc: Doc };
export type Manuscript = { title: string; chapters: ExportChapter[] };
export type ExportFormat = 'markdown' | 'docx' | 'pdf';

export const heading = (chapter: ExportChapter) => chapter.title.trim() || `Chapter ${chapter.number}`;
export const exportFilename = (manuscript: Manuscript, extension: string) => `${slugify(manuscript.title) || 'manuscript'}.${extension}`;

const ordered = (manuscript: Manuscript) => [...manuscript.chapters].sort((a, b) => a.number - b.number);

/** Only web and mail links survive into exported files. */
export const safeHref = (href: unknown) => typeof href === 'string' && /^(https?:|mailto:)/i.test(href) ? href : null;

/* ---------------------------------------------------------------- Markdown */

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]<>])/g, '\\$1');

function inlineMarkdown(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\\\n';
  if (node.type !== 'text') return (node.content ?? []).map(inlineMarkdown).join('');
  const raw = node.text ?? '';
  const [, lead = '', body = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? [];
  if (!body) return raw;
  let text = escapeMarkdown(body);
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') text = `**${text}**`;
    if (mark.type === 'italic') text = `*${text}*`;
    if (mark.type === 'strike') text = `~~${text}~~`;
    if (mark.type === 'code') text = `\`${body}\``;
    if (mark.type === 'underline') text = `<u>${text}</u>`;
    if (mark.type === 'link' && safeHref(mark.attrs?.href)) text = `[${text}](${String(mark.attrs?.href).replace(/\)/g, '%29')})`;
  }
  return lead + text + trail;
}

function blockMarkdown(node: JSONContent, indent = ''): string {
  const children = node.content ?? [];
  switch (node.type) {
    case 'paragraph': return indent + children.map(inlineMarkdown).join('').replace(/^([#>+-]|\d+\.)(\s)/, '\\$1$2');
    case 'heading': return `${'#'.repeat(Math.min(6, Number(node.attrs?.level ?? 1) + 1))} ${children.map(inlineMarkdown).join('')}`;
    case 'horizontalRule': return '* * *';
    case 'codeBlock': return `\`\`\`\n${children.map((c) => c.text ?? '').join('')}\n\`\`\``;
    case 'blockquote': return children.map((c) => blockMarkdown(c)).join('\n\n').split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
    case 'bulletList':
    case 'orderedList':
      return children.map((item, index) => {
        const marker = node.type === 'bulletList' ? '- ' : `${index + Number(node.attrs?.start ?? 1)}. `;
        const body = (item.content ?? []).map((c) => blockMarkdown(c)).join('\n');
        return indent + marker + body.split('\n').join(`\n${indent}${' '.repeat(marker.length)}`);
      }).join('\n');
    default: return children.map((c) => blockMarkdown(c, indent)).join('\n\n');
  }
}

export function toMarkdown(manuscript: Manuscript): string {
  const chapters = ordered(manuscript).map((chapter) => {
    const body = (chapter.doc.content ?? []).map((node) => blockMarkdown(node)).filter((block) => block !== '').join('\n\n');
    return `# ${escapeMarkdown(heading(chapter))}\n\n${body}`.trim();
  });
  return `${chapters.join('\n\n')}\n`;
}

/* ---------------------------------------------------------------- DOCX */

export async function toDocx(manuscript: Manuscript): Promise<Blob> {
  const docx = await import('docx');
  const { AlignmentType, Document, ExternalHyperlink, HeadingLevel, Packer, PageBreak, Paragraph, TextRun } = docx;
  const levels = [HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4];
  let lists = 0;

  const runs = (node: JSONContent): InstanceType<typeof TextRun | typeof ExternalHyperlink>[] => (node.content ?? []).map((child) => {
    if (child.type === 'hardBreak') return new TextRun({ break: 1 });
    const marks = new Set((child.marks ?? []).map((m) => m.type));
    const run = new TextRun({
      text: child.text ?? '', bold: marks.has('bold'), italics: marks.has('italic'), strike: marks.has('strike'),
      underline: marks.has('underline') ? {} : undefined, font: marks.has('code') ? 'Consolas' : undefined,
    });
    const href = safeHref(child.marks?.find((m) => m.type === 'link')?.attrs?.href);
    return href ? new ExternalHyperlink({ link: href, children: [run] }) : run;
  });

  type Block = InstanceType<typeof Paragraph>;
  const block = (node: JSONContent, context: { quote?: boolean; list?: { ordered: boolean; level: number; instance: number } } = {}): Block[] => {
    const children = node.content ?? [];
    const layout = {
      ...(context.quote ? { indent: { left: 720, right: 720 } } : {}),
      ...(context.list ? (context.list.ordered ? { numbering: { reference: 'ordered', level: context.list.level, instance: context.list.instance } } : { bullet: { level: context.list.level } }) : {}),
    };
    switch (node.type) {
      case 'paragraph': return [new Paragraph({ children: runs(node), spacing: { after: 160, line: 360 }, ...layout })];
      case 'heading': return [new Paragraph({ children: runs(node), heading: levels[Math.min(2, Number(node.attrs?.level ?? 1) - 1)], ...layout })];
      case 'horizontalRule': return [new Paragraph({ text: '* * *', alignment: AlignmentType.CENTER, spacing: { before: 240, after: 240 } })];
      case 'codeBlock': return [new Paragraph({ children: [new TextRun({ text: children.map((c) => c.text ?? '').join(''), font: 'Consolas' })], ...layout })];
      case 'blockquote': return children.flatMap((c) => block(c, { ...context, quote: true }));
      case 'bulletList':
      case 'orderedList': {
        const list = { ordered: node.type === 'orderedList', level: context.list ? context.list.level + 1 : 0, instance: lists += 1 };
        return children.flatMap((item) => (item.content ?? []).flatMap((c) => block(c, { ...context, list })));
      }
      default: return children.flatMap((c) => block(c, context));
    }
  };

  const body = ordered(manuscript).flatMap((chapter, index) => [
    ...(index ? [new Paragraph({ children: [new PageBreak()] })] : []),
    new Paragraph({ text: heading(chapter), heading: HeadingLevel.HEADING_1, spacing: { after: 360 } }),
    ...(chapter.doc.content ?? []).flatMap((node) => block(node)),
  ]);

  const document = new Document({
    title: manuscript.title,
    styles: { default: { document: { run: { font: 'Georgia', size: 24 } } } },
    numbering: { config: [{ reference: 'ordered', levels: [0, 1, 2].map((level) => ({ level, format: 'decimal' as const, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{ children: body }],
  });
  return Packer.toBlob(document);
}

/* ---------------------------------------------------------------- PDF */

/** jsPDF's built-in fonts cover Western European characters only. */
export const hasUnsupportedPdfCharacters = (manuscript: Manuscript) =>
  // eslint-disable-next-line no-control-regex
  /[^\u0000-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/.test(toMarkdown(manuscript));

type Span = { text: string; style: 'normal' | 'bold' | 'italic' | 'bolditalic'; underline?: boolean };

export async function toPdf(manuscript: Manuscript): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 72;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const bottom = pdf.internal.pageSize.getHeight() - margin;
  let y = margin;

  const newPage = () => { pdf.addPage(); y = margin; };

  const write = (spans: Span[], options: { size?: number; indent?: number; center?: boolean; gap?: number } = {}) => {
    const size = options.size ?? 11.5;
    const leading = size * 1.55;
    const indent = options.indent ?? 0;
    pdf.setFontSize(size);
    let line: (Span & { width: number })[] = [];
    let lineWidth = 0;

    const emit = () => {
      if (y + leading > bottom) newPage();
      let x = margin + indent + (options.center ? (width - indent - lineWidth) / 2 : 0);
      for (const piece of line) {
        pdf.setFont('times', piece.style);
        pdf.text(piece.text, x, y + size);
        if (piece.underline) pdf.line(x, y + size + 1.5, x + piece.width, y + size + 1.5);
        x += piece.width;
      }
      y += leading;
      line = [];
      lineWidth = 0;
    };

    for (const span of spans) {
      for (const token of span.text.split(/(\n|[ \t]+)/)) {
        if (!token) continue;
        if (token === '\n') { emit(); continue; }
        pdf.setFont('times', span.style);
        const fragments: string[] = pdf.getTextWidth(token) > width - indent ? pdf.splitTextToSize(token, width - indent) : [token];
        for (const fragment of fragments) {
          const fragmentWidth = pdf.getTextWidth(fragment);
          if (lineWidth + fragmentWidth > width - indent && line.length) emit();
          if (!line.length && /^[ \t]+$/.test(fragment)) continue;
          line.push({ ...span, text: fragment, width: fragmentWidth });
          lineWidth += fragmentWidth;
        }
      }
    }
    if (line.length || !spans.length) emit();
    y += options.gap ?? size * 0.6;
  };

  const spans = (node: JSONContent, base: Span['style'] = 'normal'): Span[] => (node.content ?? []).map((child) => {
    if (child.type === 'hardBreak') return { text: '\n', style: base };
    const marks = new Set((child.marks ?? []).map((m) => m.type));
    const bold = marks.has('bold') || base === 'bold';
    const italic = marks.has('italic') || base === 'italic';
    return { text: child.text ?? '', underline: marks.has('underline'), style: bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'normal' };
  });

  const block = (node: JSONContent, indent = 0, base: Span['style'] = 'normal', marker = '') => {
    const children = node.content ?? [];
    switch (node.type) {
      case 'paragraph': write([...(marker ? [{ text: marker, style: base }] : []), ...spans(node, base)], { indent }); break;
      case 'heading': write(spans(node, 'bold'), { size: 17 - Number(node.attrs?.level ?? 1) * 1.5, indent }); break;
      case 'horizontalRule': write([{ text: '* * *', style: 'normal' }], { center: true, gap: 14 }); break;
      case 'codeBlock': write([{ text: children.map((c) => c.text ?? '').join(''), style: 'normal' }], { indent }); break;
      case 'blockquote': children.forEach((c) => block(c, indent + 28, 'italic')); break;
      case 'bulletList':
      case 'orderedList':
        children.forEach((item, i) => (item.content ?? []).forEach((c, j) => block(c, indent + 18, base,
          j ? '' : node.type === 'bulletList' ? '•  ' : `${i + Number(node.attrs?.start ?? 1)}.  `)));
        break;
      default: children.forEach((c) => block(c, indent, base));
    }
  };

  ordered(manuscript).forEach((chapter, index) => {
    if (index) newPage();
    write([{ text: heading(chapter), style: 'bold' }], { size: 20, center: true, gap: 26 });
    (chapter.doc.content ?? []).forEach((node) => block(node));
  });

  const pages = pdf.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    pdf.setPage(page);
    pdf.setFont('times', 'normal');
    pdf.setFontSize(9);
    pdf.text(String(page), pdf.internal.pageSize.getWidth() / 2, pdf.internal.pageSize.getHeight() - 36, { align: 'center' });
  }
  return pdf.output('blob');
}

export async function renderExport(manuscript: Manuscript, format: ExportFormat): Promise<{ blob: Blob; filename: string }> {
  if (format === 'markdown') return { blob: new Blob([toMarkdown(manuscript)], { type: 'text/markdown;charset=utf-8' }), filename: exportFilename(manuscript, 'md') };
  if (format === 'docx') return { blob: await toDocx(manuscript), filename: exportFilename(manuscript, 'docx') };
  return { blob: await toPdf(manuscript), filename: exportFilename(manuscript, 'pdf') };
}
