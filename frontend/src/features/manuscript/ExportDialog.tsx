import { useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui';
import { useCurrentProject } from '../../app/projectContext';
import { useRows } from '../../services/rows';
import { logExport } from '../../services/projects';
import { friendlyError } from '../../services/errors';
import { downloadBlob } from '../../lib/format';
import { heading, hasUnsupportedPdfCharacters, renderExport, toMarkdown, type ExportFormat, type Manuscript } from '../../lib/manuscriptExport';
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
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<ExportFormat>('docx');
  const [busy, setBusy] = useState(false);

  const all = (chapters.data ?? []) as unknown as Chapter[];
  const manuscript: Manuscript = { title: project.title, chapters: all.filter((c) => !excluded.has(c.id)).map((c) => ({ number: c.number, title: c.title, doc: c.content_doc })) };
  const preview = toMarkdown(manuscript);

  const download = async () => {
    setBusy(true);
    try {
      await flushAllChapters();
      const fresh = (await chapters.refetch()).data as unknown as Chapter[];
      const result = await renderExport({ title: project.title, chapters: fresh.filter((c) => !excluded.has(c.id)).map((c) => ({ number: c.number, title: c.title, doc: c.content_doc })) }, format);
      downloadBlob(result.blob, result.filename);
      await logExport(project.id, format);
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
        <fieldset className="m-0 max-h-56 overflow-y-auto border-0 p-0">
          <legend className="label">Chapters</legend>
          {all.map((chapter) => (
            <label key={chapter.id} className="flex items-center gap-2 py-0.5 text-sm">
              <input type="checkbox" checked={!excluded.has(chapter.id)} onChange={(e) => setExcluded((set) => { const next = new Set(set); if (e.target.checked) next.delete(chapter.id); else next.add(chapter.id); return next; })} />
              <span className="truncate">{chapter.number}. {heading({ number: chapter.number, title: chapter.title, doc: chapter.content_doc })}</span>
            </label>
          ))}
        </fieldset>
        <div>
          <p className="label">Preview</p>
          <pre className="paper m-0 h-52 overflow-auto whitespace-pre-wrap p-3 font-reading text-xs" data-testid="export-preview">{preview.slice(0, 4000)}{preview.length > 4000 ? '\n…' : ''}</pre>
        </div>
      </div>
      <fieldset className="m-0 flex flex-wrap items-center gap-4 border-0 p-0">
        <legend className="label">Format</legend>
        {([['docx', 'Word (.docx)'], ['pdf', 'PDF'], ['markdown', 'Markdown']] as [ExportFormat, string][]).map(([value, label]) => (
          <label key={value} className="flex items-center gap-1.5 text-sm"><input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} />{label}</label>
        ))}
      </fieldset>
      {format === 'pdf' && hasUnsupportedPdfCharacters(manuscript) ? <p role="alert" className="border border-oxblood p-2 text-xs text-danger">Some characters in this text cannot be shown by the PDF font and would be garbled. Choose Word or Markdown to keep them.</p> : null}
      <div className="flex justify-end"><button type="button" className="btn btn-primary" disabled={busy || !manuscript.chapters.length} onClick={download}>{busy ? 'Preparing…' : 'Download'}</button></div>
    </div>
  );
}
