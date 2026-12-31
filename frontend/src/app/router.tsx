import { lazy, Suspense, useEffect } from 'react';
import { createBrowserRouter, Link, Navigate, Outlet, RouterProvider, useLocation } from 'react-router';
import { EmptyState, ErrorState, Loading } from '../components/ui';
import { LibraryShell, ProjectShell } from '../components/layout/Shells';
import { useAuth } from '../features/auth/AuthProvider';
import { CallbackPage } from '../features/auth/CallbackPage';
import { MfaPage } from '../features/auth/MfaPage';
import { ForgotPasswordPage, ResetPasswordPage } from '../features/auth/PasswordPages';
import { SignInPage } from '../features/auth/SignInPage';
import { SignUpPage } from '../features/auth/SignUpPage';
import { preferencesOf, useProfile, useTheme } from '../services/profile';
import { restorePush } from '../services/push';
import { useSyncTimeZone } from '../services/reminders';

const page = <K extends string>(load: () => Promise<Record<K, React.ComponentType>>, name: K) => lazy(async () => ({ default: (await load())[name] }));

const LandingPage = page(() => import('../features/landing/LandingPage'), 'LandingPage');
const PrivacyPage = page(() => import('../features/landing/LegalPages'), 'PrivacyPage');
const TermsPage = page(() => import('../features/landing/LegalPages'), 'TermsPage');
const OnboardingPage = page(() => import('../features/library/OnboardingPage'), 'OnboardingPage');
const LibraryPage = page(() => import('../features/library/LibraryPage'), 'LibraryPage');
const AccountPage = page(() => import('../features/settings/AccountPage'), 'AccountPage');
const ProjectSettingsPage = page(() => import('../features/settings/ProjectSettingsPage'), 'ProjectSettingsPage');
const OverviewPage = page(() => import('../features/overview/OverviewPage'), 'OverviewPage');
const WritingPage = page(() => import('../features/manuscript/WritingPage'), 'WritingPage');
const CharactersPage = page(() => import('../features/characters/CharactersPage'), 'CharactersPage');
const PlotPage = page(() => import('../features/plot/PlotPage'), 'PlotPage');
const WorldPage = page(() => import('../features/world/WorldPage'), 'WorldPage');
const MapsPage = page(() => import('../features/maps/MapsPage'), 'MapsPage');

function RequireAuth() {
  const { loading, session, mfaRequired } = useAuth();
  const location = useLocation();
  const profile = useProfile(session?.user.id);
  useTheme(session && profile.data ? preferencesOf(profile.data).theme : undefined);
  useSyncTimeZone(profile.data);
  const userId = session?.user.id;
  useEffect(() => { if (userId) void restorePush(userId).catch(() => undefined); }, [userId]);
  const from = location.pathname + location.search;

  if (loading) return <Loading label="Opening your study" />;
  if (!session) return <Navigate to="/auth/sign-in" replace state={{ from }} />;
  if (mfaRequired) return <Navigate to="/auth/mfa" replace state={{ from }} />;
  if (profile.isPending) return <Loading label="Opening your study" />;
  if (profile.error) return <ErrorState error={profile.error} onRetry={() => void profile.refetch()} />;
  if (!profile.data?.onboarded_at && location.pathname !== '/welcome') return <Navigate to="/welcome" replace />;
  return <Outlet />;
}

function PublicTheme() {
  const { session } = useAuth();
  useTheme(session ? undefined : 'walnut');
  return <Outlet />;
}

const NotFound = () => <div className="p-10"><EmptyState title="No such room" action={<Link className="btn" to="/">Return home</Link>}>The page you asked for does not exist.</EmptyState></div>;

/** Email links fall back to the site root when their destination is not an allowed redirect. */
function Home() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (!params.has('token_hash')) return <LandingPage />;
  return <Navigate to={`/auth/${params.get('type') === 'recovery' ? 'reset-password' : 'callback'}${search}`} replace />;
}
const Root = () => <Suspense fallback={<Loading />}><Outlet /></Suspense>;

const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <ErrorState error={new Error('render')} onRetry={() => window.location.reload()} />,
    children: [
      {
        element: <PublicTheme />,
        children: [
          { path: '/', element: <Home /> },
          { path: '/privacy', element: <PrivacyPage /> },
          { path: '/terms', element: <TermsPage /> },
          { path: '/auth/sign-in', element: <SignInPage /> },
          { path: '/auth/sign-up', element: <SignUpPage /> },
          { path: '/auth/forgot-password', element: <ForgotPasswordPage /> },
          { path: '/auth/reset-password', element: <ResetPasswordPage /> },
          { path: '/auth/callback', element: <CallbackPage /> },
          { path: '/auth/mfa', element: <MfaPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/welcome', element: <OnboardingPage /> },
          { element: <LibraryShell />, children: [{ path: '/library', element: <LibraryPage /> }, { path: '/account', element: <AccountPage /> }] },
          {
            path: '/projects/:projectId',
            element: <ProjectShell />,
            children: [
              { index: true, element: <Navigate to="overview" replace /> },
              { path: 'overview', element: <OverviewPage /> },
              { path: 'write/:chapterId?', element: <WritingPage /> },
              { path: 'characters', element: <CharactersPage /> },
              { path: 'plot', element: <PlotPage /> },
              { path: 'world', element: <WorldPage /> },
              { path: 'maps/:mapId?', element: <MapsPage /> },
              { path: 'settings', element: <ProjectSettingsPage /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

export function AppRouter() {
  return <RouterProvider router={router} />;
}
