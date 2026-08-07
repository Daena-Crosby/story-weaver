import { createContext, useContext, useEffect, useState } from 'react';

export type AppPath = '/' | '/dashboard' | '/characters' | '/plot' | '/world' | '/writing' | '/maps';

type RouterContextValue = {
  path: AppPath;
  navigate: (path: AppPath, replace?: boolean) => void;
};

const validPaths = new Set<AppPath>(['/', '/dashboard', '/characters', '/plot', '/world', '/writing', '/maps']);
const RouterContext = createContext<RouterContextValue | null>(null);

function resolvePath(pathname: string): AppPath {
  return validPaths.has(pathname as AppPath) ? pathname as AppPath : '/';
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [path, setPath] = useState<AppPath>(() => resolvePath(window.location.pathname));

  useEffect(() => {
    const onPopState = () => setPath(resolvePath(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (nextPath: AppPath, replace = false) => {
    if (nextPath === path) return;
    window.history[replace ? 'replaceState' : 'pushState']({}, '', nextPath);
    setPath(nextPath);
  };

  return <RouterContext.Provider value={{ path, navigate }}>{children}</RouterContext.Provider>;
}

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) throw new Error('useRouter must be used within RouterProvider');
  return context;
}
