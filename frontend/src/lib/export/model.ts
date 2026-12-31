// The shape every exporter reads. Manuscripts and story bibles both become one of these, so each
// file format is written once.
import type { Doc } from '../doc';
import { slugify } from '../format';

export type ExportSection = { title: string; doc: Doc };
export type ExportDocument = { title: string; author?: string; sections: ExportSection[] };
export type ExportFormat = 'markdown' | 'docx' | 'pdf';

/** Page sizes in points (1/72 inch). */
export const PAGE_SIZES = {
  a4: { label: 'A4', width: 595.28, height: 841.89 },
  letter: { label: 'US Letter', width: 612, height: 792 },
  a5: { label: 'A5', width: 419.53, height: 595.28 },
} as const;
export const MARGINS = {
  narrow: { label: 'Narrow', points: 42 },
  normal: { label: 'Normal', points: 72 },
  wide: { label: 'Wide', points: 96 },
} as const;
export const FONT_SIZES = [10, 11, 12, 13, 14] as const;

export type ExportOptions = {
  pageSize: keyof typeof PAGE_SIZES;
  margins: keyof typeof MARGINS;
  fontSize: number;
  titlePage: boolean;
  pageNumbers: boolean;
};

export const DEFAULT_EXPORT_OPTIONS: ExportOptions = { pageSize: 'a4', margins: 'normal', fontSize: 12, titlePage: true, pageNumbers: true };

export const chapterSections = (chapters: { number: number; title: string; content_doc: unknown }[]): ExportSection[] =>
  [...chapters].sort((a, b) => a.number - b.number)
    .map((chapter) => ({ title: chapter.title.trim() || `Chapter ${chapter.number}`, doc: chapter.content_doc as Doc }));

export const exportFilename = (document: Pick<ExportDocument, 'title'>, extension: string) => `${slugify(document.title) || 'manuscript'}.${extension}`;

/** Only web and mail links survive into exported files. */
export const safeHref = (href: unknown) => typeof href === 'string' && /^(https?:|mailto:)/i.test(href) ? href : null;
