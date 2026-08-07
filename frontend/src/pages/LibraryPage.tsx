import { useMemo, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import { toast } from 'sonner';
import { useRouter } from '../state/RouterContext';
import { BookOpen, Feather, Library, Plus, Search, Sparkles } from 'lucide-react';

const genres = ['Fantasy', 'Science Fiction', 'Mystery', 'Thriller', 'Romance', 'Historical Fiction', 'Horror', 'Literary Fiction', 'Young Adult', 'Adventure', 'Other'];

export function LibraryPage() {
  const { books, createBook, updateBook, setCurrentBookId, deleteBook, duplicateBook } = useLibrary();
  const [q, setQ] = useState('');
  const [genre, setGenre] = useState('All Genres');
  const [title, setTitle] = useState('');
  const [bookGenre, setBookGenre] = useState('Fantasy');
  const [synopsis, setSynopsis] = useState('');
  const [sort, setSort] = useState<'updatedAt' | 'createdAt' | 'title'>('updatedAt');
  const [editingId, setEditingId] = useState<string | null>(null);
  const { navigate: nav } = useRouter();

  const totalBooks = books.length;
  const totalWords = books.reduce((sum, b) => sum + b.currentWordCount, 0);

  const shown = useMemo(() => books.filter(b => {
    const hay = `${b.title} ${b.synopsis} ${b.genre} ${b.characters.map(c => c.name).join(' ')} ${b.worldElements.map(w => w.name).join(' ')}`.toLowerCase();
    const matchesQ = hay.includes(q.toLowerCase());
    const matchesG = genre === 'All Genres' || b.genre === genre;
    return matchesQ && matchesG;
  }).sort((left, right) => sort === 'title'
    ? left.title.localeCompare(right.title)
    : new Date(right[sort]).getTime() - new Date(left[sort]).getTime()), [books, q, genre, sort]);

  const handleCreate = () => {
    if (!title.trim()) return;
    if (editingId) {
      updateBook(editingId, { title: title.trim(), genre: bookGenre, synopsis });
      toast.success('Book details saved.');
    } else {
      createBook({ title: title.trim(), genre: bookGenre, synopsis });
      toast.success('Book created.');
    }
    setTitle('');
    setSynopsis('');
    setEditingId(null);
    if (!editingId) nav('/dashboard');
  };

  return (
    <div className="library-page page">
      <header className="library-hero">
        <div className="hero-mark"><Feather aria-hidden="true" size={22} /></div>
        <p className="eyebrow">The private library of</p>
        <h1>Story Weavers</h1>
        <p className="hero-copy">A midnight study for stories not yet told.</p>
        <div className="library-stats" aria-label="Library statistics">
          <div><Library size={18} aria-hidden="true" /><strong>{totalBooks}</strong><span>Volumes</span></div>
          <div><BookOpen size={18} aria-hidden="true" /><strong>{totalWords.toLocaleString()}</strong><span>Words written</span></div>
        </div>
      </header>
      <div className="library-controls">
        <label className="search-control"><Search size={17} aria-hidden="true" /><input aria-label="Search library" placeholder="Search books, characters, world..." value={q} onChange={e => setQ(e.target.value)} /></label>
        <select value={genre} onChange={e => setGenre(e.target.value)}>
          <option>All Genres</option>
          {[...new Set(books.map(b => b.genre)), ...genres].filter((v, i, a) => a.indexOf(v) === i).map(g => <option key={g}>{g}</option>)}
        </select>
        <select aria-label="Sort books" value={sort} onChange={e => setSort(e.target.value as typeof sort)}>
          <option value="updatedAt">Last Updated</option>
          <option value="createdAt">Date Created</option>
          <option value="title">Title</option>
        </select>
      </div>
      <section className="new-book parchment-panel">
        <div className="panel-heading"><div><p className="eyebrow">A fresh folio</p><h2>{editingId ? 'Amend this volume' : 'Begin a new volume'}</h2></div><Sparkles aria-hidden="true" size={20} /></div>
        <input placeholder="Book title" value={title} onChange={e => setTitle(e.target.value)} />
        <select value={bookGenre} onChange={e => setBookGenre(e.target.value)}>
          {genres.map(g => <option key={g}>{g}</option>)}
        </select>
        <textarea placeholder="Synopsis" value={synopsis} onChange={e => setSynopsis(e.target.value)} rows={2} />
        <button className="wax-button" onClick={handleCreate}><Plus size={16} />{editingId ? 'Save Changes' : 'Create Book'}</button>
        {editingId && <button className="text-button" onClick={() => { setEditingId(null); setTitle(''); setSynopsis(''); }}>Cancel</button>}
      </section>
      {shown.length === 0 && books.length === 0 ? (
        <div className="empty-library parchment-panel"><BookOpen size={34} aria-hidden="true" /><h3>The shelves await.</h3><p>Create your first volume and give its world a place to begin.</p></div>
      ) : (
        <section className="book-grid">
          {shown.map(b => (
            <article className="book-card parchment-panel" key={b.id}>
              <div className="book-card-top"><p className="badge badge-primary">{b.genre}</p><span>Vol. {b.chapters.length || 'I'}</span></div>
              <h3>{b.title}</h3>
              <p className="book-synopsis">{b.synopsis || 'A blank folio, waiting for its first line.'}</p>
              <p className="book-meta">{b.characters.length} characters <i /> {b.chapters.length} chapters <i /> {b.worldElements.length} world elements</p>
              <div className="progress">
                <div className="progress-bar" style={{ width: `${Math.min(100, (b.currentWordCount / Math.max(1, b.targetWordCount)) * 100)}%` }}></div>
              </div>
              <p className="progress-copy">{b.currentWordCount.toLocaleString()} of {b.targetWordCount.toLocaleString()} words</p>
              <footer>
                <span>Revised {new Date(b.updatedAt).toLocaleDateString()}</span>
                <button className="wax-button compact" onClick={() => { setCurrentBookId(b.id); nav('/dashboard'); }}>Enter</button>
              </footer>
              <div className="book-actions">
                <button className="text-button" onClick={() => { setEditingId(b.id); setTitle(b.title); setBookGenre(b.genre); setSynopsis(b.synopsis); }}>Edit</button>
                <button className="text-button" onClick={() => { duplicateBook(b.id); toast.success('Book duplicated.'); }}>Duplicate</button>
                <button className="text-button danger" onClick={() => { if (window.confirm(`Delete “${b.title}” and all associated data? This cannot be undone.`)) { deleteBook(b.id); toast.success('Book deleted.'); } }}>Delete</button>
              </div>
            </article>
          ))}
        </section>
      )}
    </div>
  );
}
