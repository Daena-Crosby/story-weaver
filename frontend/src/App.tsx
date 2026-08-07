import { useEffect } from 'react';
import { AppShell } from './components/AppShell';
import { LibraryPage } from './pages/LibraryPage';
import { DashboardPage } from './pages/DashboardPage';
import { CharactersPage } from './pages/CharactersPage';
import { PlotPage } from './pages/PlotPage';
import { WorldPage } from './pages/WorldPage';
import { WritingPage } from './pages/WritingPage';
import { MapsPage } from './pages/MapsPage';
import { Toaster } from 'sonner';
import { useLibrary } from './state/LibraryContext';
import { useRouter } from './state/RouterContext';
import candlelightFilm from './assets/textures/candlelight.mp4';

// Story Weavers visual direction: layer local parchment, leather, ink, and candlelight media
// behind the existing React workspace while keeping transitions subtle and reduced-motion safe.
export function App() {
  const { books, currentBookId } = useLibrary();
  const { path, navigate } = useRouter();
  const hasCurrentBook = books.some(book => book.id === currentBookId);

  useEffect(() => {
    if (path !== '/' && !hasCurrentBook) navigate('/', true);
  }, [hasCurrentBook, navigate, path]);

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reducedMotion.matches) return;

    let frameId: number | null = null;
    const updateSections = () => {
      frameId = null;
      document.querySelectorAll<HTMLElement>('.page, .library-page').forEach(section => {
        const offset = section.getBoundingClientRect().top / window.innerHeight;
        const distance = Math.min(Math.abs(offset), 1);
        section.style.opacity = String(1 - distance * 0.18);
        section.style.transform = `translateY(${offset * 18}px)`;
      });
    };
    const requestUpdate = () => {
      if (frameId === null) frameId = window.requestAnimationFrame(updateSections);
    };

    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate);
    requestUpdate();
    return () => {
      window.removeEventListener('scroll', requestUpdate);
      window.removeEventListener('resize', requestUpdate);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [path]);

  const pages = {
    '/dashboard': <DashboardPage />,
    '/characters': <CharactersPage />,
    '/plot': <PlotPage />,
    '/world': <WorldPage />,
    '/writing': <WritingPage />,
    '/maps': <MapsPage />,
  };

  return (
    <>
      <video className="candlelight-film" autoPlay loop muted playsInline aria-hidden="true">
        <source src={candlelightFilm} type="video/mp4" />
      </video>
      <div className="app-frame">
        {path === '/' ? <LibraryPage /> : hasCurrentBook ? <AppShell>{pages[path]}</AppShell> : null}
      </div>
      <Toaster theme="dark" richColors position="bottom-right" />
    </>
  );
}
