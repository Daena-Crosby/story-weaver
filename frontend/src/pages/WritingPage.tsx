import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import { RichTextEditor } from '../components/RichTextEditor';
import { toast } from 'sonner';
import { exportDocx, exportMarkdown, exportPdf } from '../lib/chapterExport';

export function WritingPage() {
  const { books, currentBookId, addChapter, updateChapterContent, saveChapterVersion } = useLibrary();
  const b = books.find(x => x.id === currentBookId)!;
  const [active, setActive] = useState<string | null>(b.chapters[0]?.id ?? null);
  const chapter = b.chapters.find(c => c.id === active) ?? b.chapters[0];
  const total = useMemo(() => b.chapters.reduce((s, ch) => s + ch.wordCount, 0), [b.chapters]);
  const avgChapter = b.chapters.length > 0 ? Math.round(total / b.chapters.length) : 0;
  const completedChapters = b.chapters.filter(ch => ch.status === 'final').length;

  return (
    <div className="page two-col">
      <section>
        <h2>Writing</h2>
        <div className="card">
          <h4>Writing Statistics</h4>
          <p>Total Words: {total}</p>
          <p>Chapters: {b.chapters.length} ({completedChapters} completed)</p>
          <p>Average Chapter Length: {avgChapter} words</p>
        </div>
        <button onClick={() => addChapter({
          number: b.chapters.length + 1,
          title: `Chapter ${b.chapters.length + 1}`,
          status: 'draft',
          scenes: []
        })}>Add Chapter</button>
        {b.chapters.map(ch => (
          <div key={ch.id} className="card" onClick={() => setActive(ch.id)}>
            <strong>{ch.number}. {ch.title}</strong>
            <p><span className={`badge ${ch.status === 'draft' ? 'badge' : ch.status === 'revision' ? 'badge-primary' : 'badge-sage'}`}>{ch.status}</span></p>
            <p>{ch.wordCount} words</p>
            <p>Scenes: {ch.scenes.length}</p>
          </div>
        ))}
      </section>
      <section>
        {chapter ? (
          <div className="card">
            <h3>{chapter.number}. {chapter.title}</h3>
            <p>Status: <span className={`badge ${chapter.status === 'draft' ? 'badge' : chapter.status === 'revision' ? 'badge-primary' : 'badge-sage'}`}>{chapter.status}</span></p>
            <RichTextEditor content={chapter.content} onChange={content => updateChapterContent(chapter.id, content)} />
            <div style={{ display: 'flex', gap: '8px' }}>
              <button onClick={() => { saveChapterVersion(chapter.id); toast.success('Chapter snapshot saved.'); }}>Save Version</button>
              <button onClick={() => exportMarkdown(chapter)}>Markdown</button>
              <button onClick={() => void exportPdf(chapter)}>PDF</button>
              <button onClick={() => void exportDocx(chapter)}>DOCX</button>
              <span className="badge">{chapter.versions?.length ?? 0} saved versions</span>
            </div>
            <p>Chapter words: {chapter.wordCount}</p>
            <p>Total words: {total}</p>
            <p>Scenes in this chapter: {chapter.scenes.length}</p>
          </div>
        ) : (
          <div className="card">
            <p>No chapters yet. Add a chapter to start writing.</p>
          </div>
        )}
      </section>
    </div>
  );
}
