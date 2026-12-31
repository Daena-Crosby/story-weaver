import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { generateJSON } from '@tiptap/core';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { docToText, type Doc } from '../../src/lib/doc';
import { editorExtensions } from '../../src/lib/editorSchema';
import { toDocx } from '../../src/lib/export/docx';
import type { FontSet } from '../../src/lib/export/fonts';
import { paginate, type Block } from '../../src/lib/export/layout';
import { toMarkdown } from '../../src/lib/export/markdown';
import { chapterSections, DEFAULT_EXPORT_OPTIONS, type ExportDocument } from '../../src/lib/export/model';
import { hasUnsupportedPdfCharacters, toPdf } from '../../src/lib/export/pdf';
import { markdownToHtml, splitChapters } from '../../src/lib/manuscriptImport';

const parse = (html: string) => generateJSON(html, editorExtensions()) as Doc;
const rich = parse('<h2>Arrival</h2><p>The <strong>tide</strong> was <em>late</em>.</p><blockquote><p>So it goes.</p></blockquote><ul><li><p>slate</p></li><li><p>chalk</p></li></ul><hr><p><a href="https://example.com">A link</a> * not italic *</p>');
const manuscript: ExportDocument = {
  title: 'The Salt Road', author: 'Ada Quist',
  sections: chapterSections([{ number: 2, title: 'Second', content_doc: parse('<p>Later.</p>') }, { number: 1, title: 'First', content_doc: rich }]),
};

const font = (name: string) => readFileSync(`node_modules/@expo-google-fonts/literata/${name}`).toString('base64');
const fonts = async (): Promise<FontSet> => ({
  normal: font('400Regular/Literata_400Regular.ttf'), italic: font('400Regular_Italic/Literata_400Regular_Italic.ttf'),
  bold: font('700Bold/Literata_700Bold.ttf'), bolditalic: font('700Bold_Italic/Literata_700Bold_Italic.ttf'),
});

async function pdfPages(blob: Blob) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const file = await getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
  const pages: { text: string; width: number; height: number }[] = [];
  for (let number = 1; number <= file.numPages; number += 1) {
    const page = await file.getPage(number);
    const content = await page.getTextContent();
    const [, , width, height] = page.view;
    pages.push({ text: content.items.map((item) => 'str' in item ? item.str : '').join(''), width: width!, height: height! });
  }
  return pages;
}

describe('manuscript export', () => {
  it('keeps order, structure and scene breaks in Markdown, and round-trips on import', () => {
    const markdown = toMarkdown(manuscript);
    expect(markdown.indexOf('# First')).toBeLessThan(markdown.indexOf('# Second'));
    expect(markdown).toContain('### Arrival');
    expect(markdown).toContain('The **tide** was *late*.');
    expect(markdown).toContain('> So it goes.');
    expect(markdown).toContain('- slate\n- chalk');
    expect(markdown).toContain('* * *');

    const back = splitChapters(parse(markdownToHtml(markdown).html), 'x');
    expect(back.map((c) => c.title)).toEqual(['First', 'Second']);
    expect(docToText(back[0]!.doc)).toContain('* not italic *');
    expect(JSON.stringify(back[0]!.doc)).toContain('horizontalRule');
    expect(JSON.stringify(back[0]!.doc)).toContain('https://example.com');
  });

  it('writes a readable PDF with a title page, chapters on new pages and page numbers', async () => {
    const long = parse(Array.from({ length: 60 }, (_, i) => `<p>Paragraph ${i} of a long chapter with enough words to wrap across the page width more than once.</p>`).join(''));
    const doc: ExportDocument = { ...manuscript, sections: [{ title: 'Ελλάδα и море', doc: long }, ...manuscript.sections] };
    const pages = await pdfPages(await toPdf(doc, { ...DEFAULT_EXPORT_OPTIONS, pageSize: 'letter' }, fonts));
    expect(pages[0]!.text).toContain('The Salt Road');
    expect(pages[0]!.text).toContain('Ada Quist');
    expect([pages[0]!.width, pages[0]!.height]).toEqual([612, 792]);
    expect(pages[1]!.text).toContain('Ελλάδα и море');
    expect(pages[1]!.text.endsWith('1')).toBe(true);
    expect(pages.map((p) => p.text).join(' ')).toContain('Paragraph 59');
    expect(pages.at(-2)!.text.startsWith('First')).toBe(true);
    expect(pages.at(-1)!.text.startsWith('Second')).toBe(true);

    const bare = await pdfPages(await toPdf(manuscript, { ...DEFAULT_EXPORT_OPTIONS, titlePage: false, pageNumbers: false }, fonts));
    expect(bare).toHaveLength(2);
    expect(bare[1]!.text).toBe('SecondLater.');
  });

  it('writes a Word document with the chosen page, footer and styling', async () => {
    const blob = await toDocx(manuscript, { ...DEFAULT_EXPORT_OPTIONS, pageSize: 'a5', fontSize: 11 });
    const buffer = Buffer.from(await blob.arrayBuffer());
    const { value } = await mammoth.convertToHtml({ buffer });
    expect(value).toContain('<h1>First</h1>');
    expect(value).toContain('<strong>tide</strong>');
    const zip = await JSZip.loadAsync(buffer);
    const body = await zip.file('word/document.xml')!.async('string');
    expect(body).toMatch(/w:pgSz w:w="8391" w:h="11906"/);
    expect(body).toContain('w:pageBreakBefore');
    expect(Object.keys(zip.files).some((name) => /word\/footer\d\.xml/.test(name))).toBe(true);
  });

  it('warns only about characters the embedded font lacks', () => {
    expect(hasUnsupportedPdfCharacters('Ελλάδа — “quoted” © café ⁂')).toBe(false);
    expect(hasUnsupportedPdfCharacters('日本')).toBe(true);
    expect(hasUnsupportedPdfCharacters('a quill 🪶')).toBe(true);
  });
});

describe('page layout', () => {
  const measure = (text: string) => text.length * 10;
  const paragraph = (lines: number): Block => ({ spans: [{ text: Array.from({ length: lines }, () => 'word').join('\n'), style: 'normal' }], size: 10, gap: 0 });
  // A page holds exactly ten lines.
  const page = { width: 200, height: 170, margin: 10 };
  const counts = (blocks: Block[]) => paginate(blocks, page, measure).map((lines) => lines.length);

  it('never strands a single line at the foot or head of a page', () => {
    expect(counts([paragraph(9), paragraph(4)])).toEqual([9, 4]);
    expect(counts([paragraph(8), paragraph(3)])).toEqual([8, 3]);
    expect(counts([paragraph(6), paragraph(5)])).toEqual([9, 2]);
  });

  it('moves a heading along with the text it introduces', () => {
    const heading: Block = { ...paragraph(1), keepWithNext: true };
    expect(counts([paragraph(8), heading, paragraph(5)])).toEqual([8, 6]);
  });
});

describe('untrusted rich text', () => {
  it('drops scripts, handlers and unsafe link schemes through the editor schema', () => {
    const doc = JSON.stringify(parse('<p onclick="x()">hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a></p>'));
    expect(doc).not.toMatch(/script|onclick|onerror|javascript:|alert\(1\)/);
    expect(markdownToHtml('[x](javascript:alert(1)) <img src=x>').html).not.toMatch(/<a |<img/);
  });
});
