import { useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui';
import { previewImport, type ImportPreview } from '../../lib/manuscriptImport';
import { countWords } from '../../lib/wordCount';
import { docToText } from '../../lib/doc';
import { formatNumber } from '../../lib/format';
import { insertRow, useProjectMutation } from '../../services/rows';

export function ImportDialog({ projectId, open, onOpenChange, onImported }: { projectId: string; open: boolean; onOpenChange: (open: boolean) => void; onImported: (firstId: string) => void }) {
  const [preview, setPreview] = useState<ImportPreview>();
  const [problem, setProblem] = useState<string>();
  const [reading, setReading] = useState(false);

  const close = () => { setPreview(undefined); setProblem(undefined); onOpenChange(false); };

  const create = useProjectMutation(projectId, async (result: ImportPreview) => {
    let first = '';
    for (const chapter of result.chapters) {
      const row = await insertRow('chapters', { project_id: projectId, title: chapter.title.slice(0, 300), content_doc: chapter.doc as never });
      first ||= row.id;
    }
    return first;
  });

  const read = async (file: File) => {
    setReading(true);
    setProblem(undefined);
    setPreview(undefined);
    try {
      setPreview(await previewImport(file));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'That file could not be read.');
    } finally {
      setReading(false);
    }
  };

  return (
    <Modal open={open} onOpenChange={(value) => { if (!value) close(); }} title="Import a manuscript" description="Word (.docx) or Markdown. Level-one headings start new chapters. Imported chapters are added after your existing ones." wide>
      <input type="file" className="field" aria-label="Manuscript file" accept=".docx,.md,.markdown,.txt" onChange={(e) => { const file = e.target.files?.[0]; if (file) void read(file); }} />
      {reading ? <p className="mt-3 text-sm text-muted">Reading…</p> : null}
      {problem ? <p role="alert" className="error-text mt-3">{problem}</p> : null}
      {preview ? (
        <div className="mt-4 space-y-3">
          {preview.warnings.length ? <ul className="m-0 border border-oxblood p-3 pl-7 text-xs text-danger">{preview.warnings.map((w) => <li key={w}>{w}</li>)}</ul> : null}
          <ol className="m-0 max-h-56 list-none overflow-y-auto p-0">
            {preview.chapters.map((chapter, index) => (
              <li key={index} className="border-b border-line py-2">
                <p className="m-0 flex justify-between gap-3 text-sm"><strong>{chapter.title || 'Untitled chapter'}</strong><span className="meta text-[10px]">{formatNumber(countWords(docToText(chapter.doc)))} words</span></p>
                <p className="m-0 line-clamp-2 text-xs text-muted">{docToText(chapter.doc).slice(0, 240)}</p>
              </li>
            ))}
          </ol>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={close}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={create.isPending || !preview.chapters.length}
              onClick={() => create.mutate(preview, { onSuccess: (first) => { toast.success(`Imported ${preview.chapters.length} chapter${preview.chapters.length === 1 ? '' : 's'}.`); close(); onImported(first); } })}>
              {create.isPending ? 'Importing…' : `Import ${preview.chapters.length} chapter${preview.chapters.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
