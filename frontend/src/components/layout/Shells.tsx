import { useEffect, useRef, useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { BookOpen, ChevronDown, CircleHelp, Feather, Globe2, LayoutDashboard, Library, Map as MapIcon, Menu as MenuIcon, ScrollText, Search, Settings, UserRound, Users, WifiOff } from 'lucide-react';
import { useAuth, useUser } from '../../features/auth/AuthProvider';
import { SearchDialog } from '../../features/search/SearchDialog';
import { updateProject, projectKey, useProject, useProjects } from '../../services/projects';
import { useProfile } from '../../services/profile';
import { ProjectContext } from '../../app/projectContext';
import { ErrorBoundary } from '../../app/ErrorBoundary';
import { EmptyState, ErrorState, Loading, Menu, Modal } from '../ui';
import { useOnline } from '../ui/hooks';
import { Wordmark } from './Wordmark';

const GROUPS = [
  { label: 'Volume', items: [{ path: 'overview', label: 'Overview', icon: LayoutDashboard }, { path: 'write', label: 'Manuscript', icon: Feather }] },
  { label: 'Planning', items: [{ path: 'characters', label: 'Characters', icon: Users }, { path: 'plot', label: 'Plot Studio', icon: ScrollText }] },
  { label: 'Canon', items: [{ path: 'world', label: 'World Archive', icon: Globe2 }, { path: 'maps', label: 'Map Room', icon: MapIcon }] },
];
const ALL = [...GROUPS.flatMap((g) => g.items), { path: 'settings', label: 'Project Settings', icon: Settings }];

const SHORTCUTS = [
  ['Ctrl / ⌘ + K', 'Search'], ['Ctrl / ⌘ + S', 'Save the chapter now'], ['Ctrl / ⌘ + F', 'Find and replace in the editor'],
  ['Ctrl / ⌘ + Shift + F', 'Focus mode'], ['Ctrl / ⌘ + Z', 'Undo (editor and map)'], ['Delete', 'Remove the selected map element'], ['Arrow keys', 'Nudge the selected map element'],
];

function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <div role="alert" className="flex items-center justify-center gap-2 border-b border-oxblood bg-oxblood/30 px-4 py-1.5 text-xs"><WifiOff size={13} />You are offline. Manuscript changes are kept on this device until the connection returns.</div>;
}

function AccountMenu() {
  const { signOut } = useAuth();
  const user = useUser();
  const profile = useProfile(user.id);
  const navigate = useNavigate();
  return (
    <Menu label="Account menu" trigger={<><UserRound size={15} /><span className="hidden max-w-32 truncate sm:inline">{profile.data?.display_name || user.email}</span></>}
      items={[
        { label: 'Your library', onSelect: () => navigate('/library') },
        { label: 'Account settings', onSelect: () => navigate('/account') },
        { label: 'Sign out', onSelect: () => { void signOut().then(() => navigate('/auth/sign-in')); } },
      ]} />
  );
}

function TopBar({ projectId, crumbs, quiet, onMenu }: { projectId?: string; crumbs: ReactNode; quiet?: boolean; onMenu?: () => void }) {
  const [search, setSearch] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearch(true); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, []);
  return (
    <header className={`sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-line bg-bg/95 px-3 sm:px-6 ${quiet ? 'opacity-90' : ''}`}>
      {onMenu ? <button type="button" className="btn btn-quiet btn-icon md:hidden" aria-label="Open navigation" onClick={onMenu}><MenuIcon size={18} /></button> : null}
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-1 items-center gap-2 text-[13px]">{crumbs}</nav>
      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setSearch(true)}><Search size={15} aria-hidden="true" /><span className="sr-only lg:not-sr-only">Search</span><kbd className="hidden text-[10px] text-muted lg:inline">Ctrl K</kbd></button>
      <button type="button" className="btn btn-quiet btn-sm btn-icon" onClick={() => setHelp(true)} aria-label="Help and keyboard shortcuts"><CircleHelp size={15} /></button>
      <AccountMenu />
      <SearchDialog open={search} onOpenChange={setSearch} projectId={projectId} />
      <Modal open={help} onOpenChange={setHelp} title="Keyboard shortcuts">
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          {SHORTCUTS.map(([key, text]) => <div key={key} className="contents"><dt><kbd className="meta">{key}</kbd></dt><dd className="m-0">{text}</dd></div>)}
        </dl>
      </Modal>
    </header>
  );
}

const SkipLink = () => <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-raised focus:p-3">Skip to content</a>;

/** Shell for the library and account pages. */
export function LibraryShell() {
  const location = useLocation();
  return (
    <div className="min-h-screen">
      <SkipLink />
      <OfflineBanner />
      <TopBar crumbs={<Wordmark to="/library" />} />
      <main id="main" className="mx-auto max-w-[1360px] px-4 py-6 sm:px-8">
        <ErrorBoundary resetKey={location.pathname}><Outlet /></ErrorBoundary>
      </main>
    </div>
  );
}

function ProjectNav({ base, compact, onNavigate }: { base: string; compact?: boolean; onNavigate?: () => void }) {
  return (
    <nav aria-label="Project" className="flex flex-col gap-4">
      {[...GROUPS, { label: 'Administration', items: [ALL.at(-1)!] }].map((group) => (
        <div key={group.label}>
          {compact ? <hr className="rule mx-3 mb-1" /> : <p className="meta mb-1 px-3 text-[10px]">{group.label}</p>}
          {group.items.map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={`${base}/${path}`} onClick={onNavigate} title={compact ? label : undefined}
              className={({ isActive }) => `flex items-center gap-3 border-l-2 px-3 py-2 text-[13px] no-underline transition-colors duration-200 ${compact ? 'justify-center' : ''} ${isActive ? 'border-brass bg-brass/15 text-fg' : 'border-transparent text-muted hover:bg-brass/10 hover:text-fg'}`}>
              <Icon size={16} aria-hidden="true" /><span className={compact ? 'sr-only' : ''}>{label}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function ProjectShell() {
  const { projectId = '' } = useParams();
  const query = useProject(projectId);
  const projects = useProjects();
  const location = useLocation();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [drawer, setDrawer] = useState(false);
  const section = location.pathname.split('/')[3] ?? 'overview';
  const writing = section === 'write';
  const opened = useRef<string>('');
  const project = query.data;

  useEffect(() => {
    if (!project || opened.current === project.id) return;
    opened.current = project.id;
    void updateProject(project.id, { last_opened_at: new Date().toISOString() })
      .then((updated) => client.setQueryData(projectKey(project.id), updated))
      .catch(() => undefined);
  }, [project, client]);

  useEffect(() => { document.title = project ? `${ALL.find((i) => i.path === section)?.label ?? 'Project'} · ${project.title} · Story Weavers` : 'Story Weavers'; }, [project, section]);

  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!project) {
    return <div className="p-8"><EmptyState title="This volume is not on your shelves" action={<Link className="btn btn-primary" to="/library">Return to the library</Link>}>It may have been deleted, or it belongs to another account.</EmptyState></div>;
  }

  const base = `/projects/${project.id}`;
  const identity = (
    <div className="border-y border-line-strong px-3 py-3">
      <p className="meta text-[10px]">Current volume</p>
      <p className="mt-0.5 break-words font-display text-xl leading-tight">{project.title}</p>
      <p className="meta mt-1 text-[10px]">{project.genre}</p>
    </div>
  );

  return (
    <ProjectContext.Provider value={project}>
      <SkipLink />
      <div className={`min-h-screen md:grid ${writing ? 'md:grid-cols-[64px_minmax(0,1fr)]' : 'md:grid-cols-[64px_minmax(0,1fr)] lg:grid-cols-[256px_minmax(0,1fr)]'}`}>
        <aside className="sticky top-0 hidden h-screen flex-col gap-4 overflow-y-auto border-r border-line-strong bg-surface py-4 md:flex">
          {writing ? <div className="grid place-items-center"><Wordmark to="/library" compact /></div> : (
            <>
              <div className="hidden px-4 lg:block"><Wordmark to="/library" /></div>
              <div className="grid place-items-center lg:hidden"><Wordmark to="/library" compact /></div>
              <Link to="/library" className="hidden items-center gap-2 px-4 text-[12px] text-muted no-underline hover:text-fg lg:flex"><Library size={14} />Return to library</Link>
              <div className="hidden lg:block">{identity}</div>
            </>
          )}
          {writing ? <ProjectNav base={base} compact /> : (<><div className="lg:hidden"><ProjectNav base={base} compact /></div><div className="hidden lg:block"><ProjectNav base={base} /></div></>)}
        </aside>

        <div className="flex min-w-0 flex-col">
          <OfflineBanner />
          <TopBar projectId={project.id} quiet={writing} onMenu={() => setDrawer(true)} crumbs={<>
            <Link to="/library" className="hidden text-muted no-underline hover:text-fg sm:inline">Library</Link>
            <span className="hidden text-muted sm:inline" aria-hidden="true">/</span>
            <Menu label="Switch project" trigger={<><BookOpen size={13} className="shrink-0" /><span className="min-w-0 max-w-40 truncate sm:max-w-64">{project.title}</span><ChevronDown size={12} className="shrink-0" /></>}
              items={(projects.data ?? []).slice(0, 15).map((p) => ({ label: p.title, onSelect: () => navigate(`/projects/${p.id}/${section}`), disabled: p.id === project.id }))} />
            <span className="hidden text-muted sm:inline" aria-hidden="true">/</span>
            <span className="hidden truncate sm:inline" aria-current="page">{ALL.find((i) => i.path === section)?.label}</span>
          </>} />
          <main id="main" className={writing ? 'min-w-0 flex-1' : 'mx-auto w-full max-w-[1420px] min-w-0 flex-1 px-4 py-6 pb-24 sm:px-8 md:pb-10'}>
            <ErrorBoundary resetKey={location.pathname}><Outlet key={project.id} /></ErrorBoundary>
          </main>
        </div>
      </div>

      {writing ? null : (
        <nav aria-label="Quick navigation" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line-strong bg-surface md:hidden">
          {ALL.slice(0, 4).map(({ path, label, icon: Icon }) => (
            <NavLink key={path} to={`${base}/${path}`} className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-1 text-[10px] no-underline ${isActive ? 'text-accent' : 'text-muted'}`}>
              <Icon size={17} aria-hidden="true" />{label.split(' ')[0]}
            </NavLink>
          ))}
          <button type="button" className="flex min-h-14 flex-col items-center justify-center gap-1 text-[10px] text-muted" onClick={() => setDrawer(true)}><MenuIcon size={17} />More</button>
        </nav>
      )}

      <Dialog.Root open={drawer} onOpenChange={setDrawer}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
          <Dialog.Content aria-describedby={undefined} className="page-enter fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col gap-4 overflow-y-auto border-r border-line-strong bg-surface py-4">
            <Dialog.Title className="sr-only">Navigation</Dialog.Title>
            <div className="px-4"><Wordmark to="/library" /></div>
            <Link to="/library" className="flex items-center gap-2 px-4 text-[13px] text-muted no-underline"><Library size={14} />Return to library</Link>
            {identity}
            <ProjectNav base={base} onNavigate={() => setDrawer(false)} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </ProjectContext.Provider>
  );
}
