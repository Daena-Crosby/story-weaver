import { useEffect, useState } from 'react';
import { useLibrary } from '../state/LibraryContext';
import { type AppPath, useRouter } from '../state/RouterContext';
import { BookOpen, Crown, Feather, FilePenLine, Globe2, LayoutDashboard, Map, ScrollText, Sparkles } from 'lucide-react';

const navigation: { label: string; path: AppPath; icon: typeof LayoutDashboard }[] = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Characters', path: '/characters', icon: Crown },
  { label: 'Plot', path: '/plot', icon: ScrollText },
  { label: 'World', path: '/world', icon: Globe2 },
  { label: 'Writing', path: '/writing', icon: FilePenLine },
  { label: 'Maps', path: '/maps', icon: Map },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { books, currentBookId, setCurrentBookId } = useLibrary();
  const { path, navigate } = useRouter();
  const current = books.find(b => b.id === currentBookId) ?? null;
  const [lightTheme, setLightTheme] = useState(() => localStorage.getItem('story-weavers.theme') === 'light');
  useEffect(() => {
    document.documentElement.classList.toggle('light-theme', lightTheme);
    localStorage.setItem('story-weavers.theme', lightTheme ? 'light' : 'dark');
  }, [lightTheme]);
  if (!current) return null;
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="spine-brand"><Sparkles size={18} aria-hidden="true" /><h1>Story<br />Weavers</h1></div>
        <button className="back-library" onClick={() => { setCurrentBookId(null); navigate('/'); }}><BookOpen size={16} /> Library</button>
        <div className="current-volume"><p>Current volume</p><strong>{current.title}</strong><span>{current.genre}</span></div>
        <nav>
          {navigation.map(item => { const Icon = item.icon; return <button className={path === item.path ? 'active' : ''} key={item.path} onClick={() => navigate(item.path)}><Icon size={17} aria-hidden="true" />{item.label}</button>; })}
        </nav>
        <button className="theme-toggle" onClick={() => setLightTheme(value => !value)}><Feather size={16} />{lightTheme ? 'Midnight ink' : 'Morning parchment'}</button>
      </aside>
      <main className="main">
        {children}
      </main>
    </div>
  );
}
