import { useLibrary } from '../state/LibraryContext';
import { useRouter } from '../state/RouterContext';

export function DashboardPage() {
  const { books, currentBookId } = useLibrary();
  const b = books.find(x => x.id === currentBookId)!;
  const totalWords = b.chapters.reduce((sum, ch) => sum + ch.wordCount, 0);
  const progress = Math.min(100, Math.round((totalWords / Math.max(1, b.targetWordCount)) * 100));
  const today = new Date().toDateString();
  const sessionWords = b.chapters.filter(chapter => new Date(chapter.lastModified).toDateString() === today).reduce((sum, chapter) => sum + chapter.wordCount, 0);
  const dailyGoal = 1000;
  const { navigate: nav } = useRouter();

  return (
    <div className="page">
      <h2>{b.title} Dashboard</h2>
      <div className="card">
        <h3>Writing Progress</h3>
        <p>{totalWords.toLocaleString()} / {b.targetWordCount.toLocaleString()} words</p>
        <div className="progress">
          <div className="progress-bar" style={{ width: `${progress}%` }}></div>
        </div>
        <p>{progress}% complete</p>
        <p>Today's session: {sessionWords.toLocaleString()} / {dailyGoal.toLocaleString()} words</p>
      </div>
      <div className="grid">
        <button className="card" onClick={() => nav('/characters')}>
          <h3>Characters</h3>
          <p>{b.characters.length}</p>
        </button>
        <button className="card" onClick={() => nav('/plot')}>
          <h3>Scenes</h3>
          <p>{b.scenes.length}</p>
        </button>
        <button className="card" onClick={() => nav('/world')}>
          <h3>World Elements</h3>
          <p>{b.worldElements.length}</p>
        </button>
        <button className="card" onClick={() => nav('/writing')}>
          <h3>Chapters</h3>
          <p>{b.chapters.length}</p>
        </button>
      </div>
      <div className="card">
        <h3>Quick Actions</h3>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button onClick={() => nav('/characters')}>Add Character</button>
          <button onClick={() => nav('/plot')}>Create Scene</button>
          <button onClick={() => nav('/world')}>Build World</button>
          <button onClick={() => nav('/writing')}>Write Chapter</button>
        </div>
      </div>
      <div className="card">
        <h3>Recent Activity</h3>
        {(b.activity?.length ?? 0) > 0 ? <ul>
          {b.activity?.slice(0, 6).map(item => <li key={item.id}>{item.message} · {new Date(item.createdAt).toLocaleString()}</li>)}
        </ul> : <><p>Last updated: {new Date(b.updatedAt).toLocaleString()}</p><p>Created: {new Date(b.createdAt).toLocaleDateString()}</p></>}
      </div>
    </div>
  );
}
