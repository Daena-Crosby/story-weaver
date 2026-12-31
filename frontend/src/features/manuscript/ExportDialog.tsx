import { useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui';
import { useCurrentProject } from '../../app/projectContext';
import { useRows } from '../../services/rows';
import { logExport } from '../../services/projects';
import { friendlyError } from '../../services/errors';
import { downloadBlob } from '../../lib/format';
import { toMarkdown } from '../../lib/export/markdown';
import { chapterSections, type ExportDocument } from '../../lib/export/model';
import { hasUnsupportedPdfCharacters } from '../../lib/export/pdf';
import { renderExport } from '../../lib/export/render';
import { ExportFields, PdfCharacterWarning, useExportSettings } from '../export/ExportFields';
import { flushAllChapters, type Chapter } from './chapterSavers';

export function ExportDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Export manuscript" description="Choose chapters and a format, check the preview, then download." wide>
      {open ? <ExportForm onDone={() => onOpenChange(false)} /> : null}
    </Modal>
  );
}

function ExportForm({ onDone }: { onDone: () => void }) {
  const project = useCurrentProject();
  const chapters = useRows('chapters', project.id);
  const settings = useExportSettings(project.title);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const all = (chapters.data ?? []) as unknown as Chapter[];
  const documentFrom = (source: Chapter[]): ExportDocument => ({
    title: settings.documentTitle,
    author: settings.author.trim() || undefined,
    sections: chapterSections(source.filter((c) => !excluded.has(c.id))),
  });
  const current = documentFrom(all);
  const preview = toMarkdown(current);

  const download = async () => {
    setBusy(true);
    try {
      await flushAllChapters();
      const fresh = (await chapters.refetch()).data as unknown as Chapter[];
      const result = await renderExport(documentFrom(fresh), settings.format, settings.options);
      downloadBlob(result.blob, result.filename);
      await logExport(project.id, settings.format);
      toast.success(`Downloaded ${result.filename}`);
      onDone();
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setBusy(false);
    }
  };

  if (chapters.isPending) return <p className="text-sm text-muted">Gathering chapters…</p>;
  if (!all.length) return <p className="text-sm text-muted">There are no chapters to export yet.</p>;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <fieldset className="max-h-56 overflow-y-auto border-0 p-0">
          <legend className="label">Chapters</legend>
          {chapterSections(all).map((section, index) => {
            const chapter = [...all].sort((a, b) => a.number - b.number)[index]!;
            return (
              <label key={chapter.id} className="flex items-center gap-2 py-0.5 text-sm">
                <input type="checkbox" checked={!excluded.has(chapter.id)} onChange={(e) => setExcluded((set) => { const next = new Set(set); if (e.target.checked) next.delete(chapter.id); else next.add(chapter.id); return next; })} />
                <span className="truncate">{chapter.number}. {section.title}</span>
              </label>
            );
          })}
        </fieldset>
        <div className="min-w-0">
          <p className="label">Preview</p>
          <pre className="paper m-0 h-52 overflow-auto whitespace-pre-wrap p-3 font-reading text-xs" data-testid="export-preview">{preview.slice(0, 4000)}{preview.length > 4000 ? '\n…' : ''}</pre>
        </div>
      </div>
      <ExportFields settings={settings} />
      {settings.format === 'pdf' && hasUnsupportedPdfCharacters(`${current.title} ${current.author ?? ''} ${preview}`) ? <PdfCharacterWarning /> : null}
      <div className="flex justify-end"><button type="button" className="btn btn-primary" disabled={busy || !current.sections.length} onClick={download}>{busy ? 'Preparing…' : 'Download'}</button></div>
    </div>
  );
}
