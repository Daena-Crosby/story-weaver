// Best-effort DOCX and Markdown import. Parsing goes through the editor schema, so only supported
// formatting survives and no script or unsafe link can be introduced.
import { generateJSON } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { editorExtensions } from './editorSchema';
import type { Doc } from './doc';

export type ImportedChapter = { title: string; doc: Doc };
export type ImportPreview = { chapters: ImportedChapter[]; warnings: string[] };

export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inlineToHtml(text: string): string {
  return escapeHtml(text)
    .replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, '<u>$1</u>')
    .replace(/\[((?:\\.|[^\]\\])+)\]\((https?:[^)\s]+|mailto:[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/(?<!\\)\*\*(.+?)(?<!\\)\*\*/g, '<strong>$1</strong>')
    .replace(/(?<![\\*])\*(?!\s)(.+?)(?<![\\\s])\*/g, '<em>$1</em>')
    .replace(/(?<![\\\w])_(?!\s)(.+?)(?<![\\\s])_(?!\w)/g, '<em>$1</em>')
    .replace(/(?<!\\)~~(.+?)~~/g, '<s>$1</s>')
    .replace(/\\([\\`*_[\]<>#+.-])/g, '$1');
}

/** A small Markdown subset matching what the editor supports (and what our export writes). */
export function markdownToHtml(markdown: string): { html: string; warnings: string[] } {
  const warnings = new Set<string>();
  const out: string[] = [];
  let paragraph: string[] = [];
  let list: 'ul' | 'ol' | null = null;
  let quote: string[] = [];

  const closeParagraph = () => { if (paragraph.length) out.push(`<p>${paragraph.map(inlineToHtml).join(' ')}</p>`); paragraph = []; };
  const closeList = () => { if (list) out.push(`</${list}>`); list = null; };
  const closeQuote = () => { if (quote.length) out.push(`<blockquote>${markdownToHtml(quote.join('\n')).html}</blockquote>`); quote = []; };
  const closeAll = () => { closeParagraph(); closeList(); closeQuote(); };

  for (const line of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const quoted = /^>\s?(.*)$/.exec(line);
    if (quoted) { closeParagraph(); closeList(); quote.push(quoted[1]!); continue; }
    closeQuote();
    const headed = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:([-+*])|(\d+)\.)\s+(.*)$/.exec(line);
    if (/^\s*([*_-])(\s*\1){2,}\s*$/.test(line)) { closeAll(); out.push('<hr>'); }
    else if (headed) { closeAll(); const level = Math.min(3, headed[1]!.length); out.push(`<h${level}>${inlineToHtml(headed[2]!)}</h${level}>`); }
    else if (item) {
      closeParagraph();
      const kind = item[2] ? 'ol' : 'ul';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li><p>${inlineToHtml(item[3]!)}</p></li>`);
    } else if (!line.trim()) { closeAll(); }
    else {
      if (/^\s*\|.*\|\s*$/.test(line)) warnings.add('Tables are not supported and were kept as plain text.');
      if (/!\[[^\]]*\]\(/.test(line)) warnings.add('Images were not imported.');
      closeList();
      paragraph.push(line.replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\\$/, ''));
    }
  }
  closeAll();
  return { html: out.join(''), warnings: [...warnings] };
}

/** Splits at level-one headings, which become chapter titles. */
export function splitChapters(doc: JSONContent, fallbackTitle: string): ImportedChapter[] {
  const chapters: { title: string; nodes: JSONContent[] }[] = [];
  for (const node of doc.content ?? []) {
    if (node.type === 'heading' && node.attrs?.level === 1) {
      chapters.push({ title: (node.content ?? []).map((c) => c.text ?? '').join('').slice(0, 300), nodes: [] });
    } else {
      if (!chapters.length) chapters.push({ title: fallbackTitle, nodes: [] });
      chapters.at(-1)!.nodes.push(node);
    }
  }
  return chapters.map(({ title, nodes }) => ({ title, doc: { type: 'doc', content: nodes.length ? nodes : [{ type: 'paragraph' }] } }));
}

export async function previewImport(file: File): Promise<ImportPreview> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('Files up to 8 MB can be imported.');
  const name = file.name.replace(/\.[^.]+$/, '');
  let html: string;
  const warnings: string[] = [];
  if (/\.docx$/i.test(file.name)) {
    const mammoth = await import('mammoth');
    const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, {
      convertImage: mammoth.images.imgElement(async () => ({ src: '' })),
    });
    html = result.value;
    if (/<img\b/.test(html)) warnings.push('Images were not imported.');
    if (/<table\b/.test(html)) warnings.push('Tables were flattened into paragraphs.');
    if (/<sup\b|footnote/.test(html)) warnings.push('Footnotes may not be preserved.');
    if (result.messages.length) warnings.push('Some styles in the document are not supported and were simplified.');
  } else if (/\.(md|markdown|txt)$/i.test(file.name)) {
    const result = markdownToHtml(await file.text());
    html = result.html;
    warnings.push(...result.warnings);
  } else {
    throw new Error('Choose a .docx, .md or .txt file.');
  }
  const doc = generateJSON(html, editorExtensions()) as Doc;
  return { chapters: splitChapters(doc, name), warnings };
}
