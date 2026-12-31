import { describe, expect, it } from 'vitest';
import { generateJSON } from '@tiptap/core';
import { docToText, type Doc } from '../../src/lib/doc';
import { editorExtensions } from '../../src/lib/editorSchema';
import { toDocx, toMarkdown, toPdf, hasUnsupportedPdfCharacters, type Manuscript } from '../../src/lib/manuscriptExport';
import { markdownToHtml, splitChapters } from '../../src/lib/manuscriptImport';

const parse = (html: string) => generateJSON(html, editorExtensions()) as Doc;
const rich = parse('<h2>Arrival</h2><p>The <strong>tide</strong> was <em>late</em>.</p><blockquote><p>So it goes.</p></blockquote><ul><li><p>slate</p></li><li><p>chalk</p></li></ul><hr><p><a href="https://example.com">A link</a> * not italic *</p>');
const manuscript: Manuscript = { title: 'The Salt Road', chapters: [{ number: 2, title: 'Second', doc: parse('<p>Later.</p>') }, { number: 1, title: 'First', doc: rich }] };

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

  it('paginates long chapters instead of dropping text', async () => {
    const long = parse(Array.from({ length: 150 }, (_, i) => `<p>Paragraph ${i} of a long chapter with enough words to wrap across the page width more than once.</p>`).join(''));
    const pdf = await (await toPdf({ title: 't', chapters: [{ number: 1, title: 'Long', doc: long }] })).text();
    expect(pdf.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(3);
    expect(pdf).toContain('149');
  });

  it('produces a Word document and warns about characters the PDF font lacks', async () => {
    const blob = await toDocx(manuscript);
    expect(new Uint8Array(await blob.arrayBuffer()).subarray(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
    expect(hasUnsupportedPdfCharacters(manuscript)).toBe(false);
    expect(hasUnsupportedPdfCharacters({ title: 't', chapters: [{ number: 1, title: 'Ω', doc: parse('<p>Ελλάδα</p>') }] })).toBe(true);
  });
});

describe('untrusted rich text', () => {
  it('drops scripts, handlers and unsafe link schemes through the editor schema', () => {
    const doc = JSON.stringify(parse('<p onclick="x()">hi<script>alert(1)</script><img src=x onerror=alert(1)><a href="javascript:alert(1)">bad</a></p>'));
    expect(doc).not.toMatch(/script|onclick|onerror|javascript:|alert\(1\)/);
    expect(markdownToHtml('[x](javascript:alert(1)) <img src=x>').html).not.toMatch(/<a |<img/);
  });
});
