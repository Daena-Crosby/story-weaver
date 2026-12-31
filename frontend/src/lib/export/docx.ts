import type { JSONContent } from '@tiptap/core';
import { DEFAULT_EXPORT_OPTIONS, MARGINS, PAGE_SIZES, safeHref, type ExportDocument, type ExportOptions } from './model';

const TWIPS_PER_POINT = 20;

export async function toDocx(source: ExportDocument, options: ExportOptions = DEFAULT_EXPORT_OPTIONS): Promise<Blob> {
  const docx = await import('docx');
  const { AlignmentType, Document, ExternalHyperlink, Footer, HeadingLevel, Packer, PageNumber, Paragraph, TextRun } = docx;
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
      case 'paragraph': return [new Paragraph({ children: runs(node), spacing: { after: 160, line: 360 }, widowControl: true, ...layout })];
      case 'heading': return [new Paragraph({ children: runs(node), heading: levels[Math.min(2, Number(node.attrs?.level ?? 1) - 1)], keepNext: true, spacing: { before: 240, after: 120 }, ...layout })];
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

  const titlePage = options.titlePage ? [
    new Paragraph({ text: source.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER, spacing: { before: 4000, after: 400 } }),
    ...(source.author ? [new Paragraph({ children: [new TextRun({ text: source.author, italics: true })], alignment: AlignmentType.CENTER })] : []),
  ] : [];

  const body = source.sections.flatMap((section, index) => [
    new Paragraph({ text: section.title, heading: HeadingLevel.HEADING_1, pageBreakBefore: index > 0 || options.titlePage, keepNext: true, spacing: { after: 360 } }),
    ...(section.doc.content ?? []).flatMap((node) => block(node)),
  ]);

  const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ children: [PageNumber.CURRENT] })] })] });
  const page = PAGE_SIZES[options.pageSize];
  const margin = MARGINS[options.margins].points * TWIPS_PER_POINT;

  const file = new Document({
    title: source.title,
    creator: source.author || 'Story Weavers',
    styles: { default: { document: { run: { font: 'Georgia', size: options.fontSize * 2 } } } },
    numbering: { config: [{ reference: 'ordered', levels: [0, 1, 2].map((level) => ({ level, format: 'decimal' as const, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })) }] },
    sections: [{
      properties: {
        titlePage: options.titlePage,
        page: {
          size: { width: Math.round(page.width * TWIPS_PER_POINT), height: Math.round(page.height * TWIPS_PER_POINT) },
          margin: { top: margin, right: margin, bottom: margin, left: margin },
        },
      },
      // With `titlePage` set, the first page uses its own (empty) footer.
      footers: options.pageNumbers ? { default: footer, ...(options.titlePage ? { first: new Footer({ children: [new Paragraph('')] }) } : {}) } : undefined,
      children: [...titlePage, ...body],
    }],
  });
  return Packer.toBlob(file);
}
