import { toDocx } from './docx';
import { toMarkdown } from './markdown';
import { exportFilename, type ExportDocument, type ExportFormat, type ExportOptions } from './model';
import { toPdf } from './pdf';

const RENDERERS: Record<ExportFormat, { extension: string; render: (document: ExportDocument, options: ExportOptions) => Promise<Blob> | Blob }> = {
  markdown: { extension: 'md', render: (document) => new Blob([toMarkdown(document)], { type: 'text/markdown;charset=utf-8' }) },
  docx: { extension: 'docx', render: toDocx },
  pdf: { extension: 'pdf', render: (document, options) => toPdf(document, options) },
};

export async function renderExport(document: ExportDocument, format: ExportFormat, options: ExportOptions): Promise<{ blob: Blob; filename: string }> {
  const { extension, render } = RENDERERS[format];
  return { blob: await render(document, options), filename: exportFilename(document, extension) };
}
