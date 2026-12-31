import { useState, type DragEvent } from 'react';
import { ArrowDown, ArrowUp, FileUp, Plus } from 'lucide-react';
import { Menu } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import type { Chapter } from './chapterSavers';

type Props = {
  chapters: Chapter[];
  activeId?: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onImport: () => void;
  onReorder: (ids: string[]) => void;
  onRename: (chapter: Chapter) => void;
  onDuplicate: (chapter: Chapter) => void;
  onDelete: (chapter: Chapter) => void;
};

const STATUS: Record<string, string> = { draft: 'Draft', revision: 'In revision', final: 'Final' };

export function ChapterNavigator({ chapters, activeId, onSelect, onCreate, onImport, onReorder, onRename, onDuplicate, onDelete }: Props) {
  const [dragging, setDragging] = useState<string>();
  const ids = chapters.map((c) => c.id);
  const total = chapters.reduce((sum, c) => sum + c.word_count, 0);

  const move = (id: string, to: number) => {
    if (to < 0 || to >= ids.length) return;
    const next = ids.filter((other) => other !== id);
    next.splice(to, 0, id);
    onReorder(next);
  };
  const drop = (event: DragEvent, index: number) => {
    event.preventDefault();
    if (dragging) move(dragging, index);
    setDragging(undefined);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line-strong px-3 py-2">
        <div><h2 className="text-xl">Chapters</h2><p className="meta text-[10px]">{formatNumber(total)} words</p></div>
        <div className="flex gap-1">
          <button type="button" className="btn btn-sm btn-icon" aria-label="Import a manuscript" title="Import DOCX or Markdown" onClick={onImport}><FileUp size={14} /></button>
          <button type="button" className="btn btn-sm" onClick={onCreate}><Plus size={14} />New</button>
        </div>
      </div>
      <ol className="m-0 min-h-0 flex-1 list-none overflow-y-auto p-0" aria-label="Chapters in order">
        {chapters.map((chapter, index) => (
          <li key={chapter.id} draggable onDragStart={() => setDragging(chapter.id)} onDragEnd={() => setDragging(undefined)}
            onDragOver={(e) => e.preventDefault()} onDrop={(e) => drop(e, index)} className={`group flex items-center ${dragging === chapter.id ? 'opacity-50' : ''}`}>
            <button type="button" className="index-row min-w-0 flex-1 !border-b-0" aria-current={chapter.id === activeId} onClick={() => onSelect(chapter.id)}>
              <span className="w-5 shrink-0 text-right font-display text-lg text-accent">{chapter.number}</span>
              <span className="min-w-0">
                <span className="block truncate text-[13px]">{chapter.title || 'Untitled chapter'}</span>
                <span className="meta block text-[9.5px]">{STATUS[chapter.status]} · {formatNumber(chapter.word_count)} words</span>
              </span>
            </button>
            <div className="hidden group-focus-within:flex group-hover:flex">
              <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0.5" aria-label={`Move chapter ${chapter.number} up`} disabled={index === 0} onClick={() => move(chapter.id, index - 1)}><ArrowUp size={12} /></button>
              <button type="button" className="btn btn-quiet btn-sm !min-w-6 !px-0.5" aria-label={`Move chapter ${chapter.number} down`} disabled={index === chapters.length - 1} onClick={() => move(chapter.id, index + 1)}><ArrowDown size={12} /></button>
            </div>
            <Menu label={`Chapter ${chapter.number} actions`} items={[
              { label: 'Rename', onSelect: () => onRename(chapter) },
              { label: 'Duplicate', onSelect: () => onDuplicate(chapter) },
              { label: 'Move up', onSelect: () => move(chapter.id, index - 1), disabled: index === 0 },
              { label: 'Move down', onSelect: () => move(chapter.id, index + 1), disabled: index === chapters.length - 1 },
              { label: 'Delete', danger: true, onSelect: () => onDelete(chapter) },
            ]} />
          </li>
        ))}
      </ol>
    </div>
  );
}
