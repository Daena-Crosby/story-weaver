import type { Chapter } from '../types';

function plainText(content: string) {
  return new DOMParser().parseFromString(content, 'text/html').body.textContent?.trim() ?? '';
}

function filename(chapter: Chapter, extension: string) {
  return `${String(chapter.number).padStart(2, '0')}-${chapter.title.replace(/[^a-z0-9]+/gi, '-').replace(/(^-|-$)/g, '').toLowerCase() || 'chapter'}.${extension}`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function exportMarkdown(chapter: Chapter) {
  const markdown = `# ${chapter.title}\n\n${plainText(chapter.content)}\n`;
  download(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }), filename(chapter, 'md'));
}

export async function exportPdf(chapter: Chapter) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF();
  pdf.setFontSize(18);
  pdf.text(chapter.title, 20, 20);
  pdf.setFontSize(11);
  const lines = pdf.splitTextToSize(plainText(chapter.content), 170);
  pdf.text(lines, 20, 34);
  pdf.save(filename(chapter, 'pdf'));
}

export async function exportDocx(chapter: Chapter) {
  const { Document, Packer, Paragraph } = await import('docx');
  const document = new Document({ sections: [{ children: [new Paragraph({ text: chapter.title, heading: 'Heading1' }), ...plainText(chapter.content).split(/\n+/).map(text => new Paragraph(text))] }] });
  download(await Packer.toBlob(document), filename(chapter, 'docx'));
}
