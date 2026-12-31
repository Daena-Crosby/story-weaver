import { useState } from 'react';
import { toast } from 'sonner';
import { Modal } from '../../components/ui';
import { useCurrentProject } from '../../app/projectContext';
import { collectStoryBible } from '../../services/exportData';
import { logExport } from '../../services/projects';
import { friendlyError } from '../../services/errors';
import { downloadBlob } from '../../lib/format';
import { toMarkdown } from '../../lib/export/markdown';
import { hasUnsupportedPdfCharacters } from '../../lib/export/pdf';
import { renderExport } from '../../lib/export/render';
import { buildStoryBible, STORY_BIBLE_PARTS, type StoryBiblePart } from '../../lib/storyBible';
import { ExportFields, useExportSettings } from './ExportFields';

export function StoryBibleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Export story bible" description="A readable document of your characters, world and plot. Choose what to include." wide>
      {open ? <StoryBibleForm onDone={() => onOpenChange(false)} /> : null}
    </Modal>
  );
}

function StoryBibleForm({ onDone }: { onDone: () => void }) {
  const project = useCurrentProject();
  const settings = useExportSettings(`${project.title}: story bible`);
  const [parts, setParts] = useState<StoryBiblePart[]>(STORY_BIBLE_PARTS.map(([id]) => id));
  const [busy, setBusy] = useState(false);

  const download = async () => {
    setBusy(true);
    try {
      const data = await collectStoryBible(project.id);
      const source = { ...buildStoryBible(data, parts, settings.author.trim() || undefined), title: settings.documentTitle };
      if (settings.format === 'pdf' && hasUnsupportedPdfCharacters(toMarkdown(source))) {
        toast.error('Some characters are missing from the PDF font. Choose Word or Markdown to keep them.');
        return;
      }
      const result = await renderExport(source, settings.format, settings.options);
      downloadBlob(result.blob, result.filename);
      await logExport(project.id, `bible ${settings.format}`);
      toast.success(`Downloaded ${result.filename}`);
      onDone();
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <fieldset className="grid gap-1 border-0 p-0 sm:grid-cols-2">
        <legend className="label">Include</legend>
        {STORY_BIBLE_PARTS.map(([id, label]) => (
          <label key={id} className="flex items-center gap-2 py-0.5 text-sm">
            <input type="checkbox" checked={parts.includes(id)} onChange={(e) => setParts((current) => e.target.checked ? [...current, id] : current.filter((p) => p !== id))} />{label}
          </label>
        ))}
      </fieldset>
      <ExportFields settings={settings} />
      <div className="flex justify-end"><button type="button" className="btn btn-primary" disabled={busy || !parts.length} onClick={download}>{busy ? 'Preparing…' : 'Download'}</button></div>
    </div>
  );
}
