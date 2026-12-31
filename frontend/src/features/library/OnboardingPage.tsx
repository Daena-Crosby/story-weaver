import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Loading } from '../../components/ui';
import { Wordmark } from '../../components/layout/Wordmark';
import { DEFAULT_PREFERENCES, preferencesOf, useProfile, useUpdateProfile } from '../../services/profile';
import { createProject, GENRES } from '../../services/projects';
import { friendlyError } from '../../services/errors';
import { useUser } from '../auth/AuthProvider';

const TYPES = [['novel', 'Novel'], ['series', 'Series'], ['short-fiction', 'Short fiction'], ['screenplay', 'Screenplay'], ['other', 'Something else']] as const;

export function OnboardingPage() {
  const user = useUser();
  const profile = useProfile(user.id);
  const update = useUpdateProfile(user.id);
  const navigate = useNavigate();
  const [genres, setGenres] = useState<string[]>(() => preferencesOf(profile.data).genres);
  const [type, setType] = useState<string>('novel');
  const [title, setTitle] = useState('');
  const [goal, setGoal] = useState(String(DEFAULT_PREFERENCES.dailyGoal));
  const [size, setSize] = useState(DEFAULT_PREFERENCES.editorSize);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  if (profile.isPending) return <Loading />;

  const finish = async (save: boolean) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await update.mutateAsync({
        onboarded: true,
        ...(save ? { preferences: { genres, editorSize: size, dailyGoal: Math.max(0, Number(goal) || 0) } } : {}),
      });
      if (save && title.trim()) {
        const project = await createProject({ title: title.trim(), genre: genres[0] ?? 'Other', project_type: type });
        navigate(`/projects/${project.id}/overview`, { replace: true });
      } else {
        navigate('/library', { replace: true });
      }
    } catch (error) {
      setProblem(friendlyError(error).message);
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-5 py-10">
      <Wordmark to="/welcome" />
      <div className="page-enter mt-10">
        <p className="eyebrow">Welcome</p>
        <h1 className="page-title mt-1">Arrange your study</h1>
        <p className="mt-2 text-sm text-muted">Everything here is optional and can be changed later.</p>
        <form className="mt-8 space-y-7" onSubmit={(e) => { e.preventDefault(); void finish(true); }}>
          <fieldset className="m-0 border-0 p-0">
            <legend className="label">What do you write?</legend>
            <div className="flex flex-wrap gap-2">
              {GENRES.map((genre) => (
                <button key={genre} type="button" className="btn btn-sm" aria-pressed={genres.includes(genre)}
                  onClick={() => setGenres((list) => list.includes(genre) ? list.filter((g) => g !== genre) : [...list, genre])}>{genre}</button>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <label><span className="label">Kind of project</span><select className="field" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label><span className="label">Daily word goal</span><input className="field" type="number" min={0} max={100000} value={goal} onChange={(e) => setGoal(e.target.value)} /></label>
          </div>
          <label className="block"><span className="label">Manuscript text size: {size}px</span><input type="range" min={16} max={22} value={size} onChange={(e) => setSize(Number(e.target.value))} className="w-full accent-[var(--brass)]" /></label>
          <label className="block"><span className="label">First project title</span><input className="field" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Leave blank to start with an empty library" /></label>
          {problem ? <p className="error-text" role="alert">{problem}</p> : null}
          <div className="flex flex-wrap gap-3">
            <button type="submit" className="btn btn-primary" disabled={busy}>{title.trim() ? 'Create my first project' : 'Continue'}</button>
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void finish(false)}>Skip for now</button>
          </div>
        </form>
      </div>
    </main>
  );
}
