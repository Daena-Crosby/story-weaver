import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Feather } from 'lucide-react';
import { useCurrentProject } from '../../app/projectContext';
import { useRows } from '../../services/rows';
import { useActivity } from '../../services/projects';
import { preferencesOf, useProfile } from '../../services/profile';
import { supabase } from '../../services/supabase';
import { unwrap } from '../../services/errors';
import { formatAgo, formatNumber, percent } from '../../lib/format';
import { ErrorState, Loading } from '../../components/ui';
import { useUser } from '../auth/AuthProvider';

const EVENT_NOUNS: Record<string, string> = { project: 'the project', chapter: 'chapter', character: 'character', scene: 'scene', plot_point: 'plot point', world_entry: 'world entry', map: 'map' };

export function OverviewPage() {
  const project = useCurrentProject();
  const user = useUser();
  const base = `/projects/${project.id}`;
  const chapters = useRows('chapters', project.id);
  const scenes = useRows('scenes', project.id);
  const characters = useRows('characters', project.id);
  const entries = useRows('world_entries', project.id);
  const activity = useActivity(project.id);
  const profile = useProfile(user.id);
  const today = useQuery({
    queryKey: ['rows', project.id, 'writing-today'],
    queryFn: async () => {
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      return unwrap(await supabase.from('writing_sessions').select('words_added').eq('project_id', project.id).gte('ended_at', midnight.toISOString()))
        .reduce((sum, s) => sum + s.words_added, 0);
    },
  });

  if (chapters.isPending || scenes.isPending || characters.isPending || entries.isPending) return <Loading />;
  const failed = chapters.error ?? scenes.error ?? characters.error ?? entries.error;
  if (failed) return <ErrorState error={failed} onRetry={() => void chapters.refetch()} />;

  const list = chapters.data!;
  const words = list.reduce((sum, c) => sum + c.word_count, 0);
  const progress = percent(words, project.target_word_count);
  const goal = preferencesOf(profile.data).dailyGoal;
  const resume = list.find((c) => c.id === project.last_chapter_id) ?? [...list].sort((a, b) => b.last_modified_at.localeCompare(a.last_modified_at))[0];
  const todayWords = Math.max(0, today.data ?? 0);

  const next = [
    !list.length && { to: `${base}/write`, text: 'Open the manuscript and start the first chapter' },
    !characters.data!.length && { to: `${base}/characters`, text: 'Introduce your first character' },
    !scenes.data!.length && { to: `${base}/plot`, text: 'Sketch a scene' },
    !entries.data!.length && { to: `${base}/world`, text: 'Record a place or custom in the world archive' },
    !project.synopsis && { to: `${base}/settings`, text: 'Write a short synopsis' },
  ].filter(Boolean) as { to: string; text: string }[];

  return (
    <div className="page-enter">
      <header className="grid gap-8 border-b border-line-strong pb-8 lg:grid-cols-[1.5fr_1fr]">
        <div>
          <p className="eyebrow">{project.genre} · <span className="capitalize">{project.status}</span></p>
          <h1 className="mt-2 text-[clamp(36px,5vw,56px)] leading-none break-words">{project.title}</h1>
          <p className="mt-4 max-w-2xl font-display text-xl italic leading-snug text-muted">{project.synopsis || 'No synopsis yet.'}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link className="btn btn-primary" to={resume ? `${base}/write/${resume.id}` : `${base}/write`}><Feather size={15} />{resume ? 'Continue writing' : 'Start writing'}</Link>
            {resume ? <span className="meta self-center">Chapter {resume.number}{resume.title ? ` · ${resume.title}` : ''} · {formatAgo(resume.last_modified_at)}</span> : null}
          </div>
        </div>
        <div className="bookplate p-6">
          <p className="meta text-[10px]">Manuscript</p>
          <p className="font-display text-5xl" data-testid="overview-words">{formatNumber(words)}</p>
          <p className="text-sm text-muted">of {formatNumber(project.target_word_count)} words · {progress}%</p>
          <div className="mt-4 flex h-3 gap-px" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress toward word target">
            {Array.from({ length: 40 }, (_, i) => <span key={i} className={`flex-1 ${i < Math.round(progress * 0.4) ? 'bg-brass' : 'bg-line'}`} />)}
          </div>
          <p className="meta mt-5 text-[10px]">Today</p>
          <p className="text-sm">{formatNumber(todayWords)} of {formatNumber(goal)} words</p>
        </div>
      </header>

      <dl className="flex flex-wrap border-b border-line">
        {[['Chapters', list.length, 'write'], ['Scenes', scenes.data!.length, 'plot'], ['Characters', characters.data!.length, 'characters'], ['World entries', entries.data!.length, 'world']].map(([label, value, path]) => (
          <div key={label} className="relative flex-1 basis-1/2 border-r border-line px-4 py-4 last:border-r-0 hover:bg-brass/10 sm:basis-0">
            <dt className="meta text-[10px]"><Link to={`${base}/${path}`} className="no-underline after:absolute after:inset-0">{label}</Link></dt>
            <dd className="m-0 font-display text-3xl">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_1fr]">
        <section aria-labelledby="index-heading">
          <h2 id="index-heading" className="section-title mb-3">Chapter index</h2>
          {list.length ? (
            <ol className="m-0 max-h-96 list-none overflow-y-auto p-0">
              {list.map((chapter) => (
                <li key={chapter.id}>
                  <Link to={`${base}/write/${chapter.id}`} className="flex items-baseline gap-3 py-1.5 no-underline hover:text-accent">
                    <span className="w-6 text-right font-display text-lg text-accent">{chapter.number}</span>
                    <span className="truncate">{chapter.title || 'Untitled chapter'}</span>
                    <span className="flex-1 border-b border-dotted border-line-strong" />
                    <span className="meta text-[10px]">{formatNumber(chapter.word_count)}</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted">The index fills as you add chapters.</p>}
        </section>
        <div className="space-y-10">
          {next.length ? (
            <section aria-labelledby="next-heading">
              <h2 id="next-heading" className="section-title mb-3">Next steps</h2>
              <ul className="m-0 list-none space-y-1 p-0">{next.slice(0, 3).map((item) => <li key={item.text}><Link className="block border-l-2 border-brass-muted py-1 pl-3 text-sm no-underline hover:border-brass" to={item.to}>{item.text}</Link></li>)}</ul>
            </section>
          ) : null}
          <section aria-labelledby="activity-heading">
            <h2 id="activity-heading" className="section-title mb-3">Recent activity</h2>
            {activity.data?.length ? (
              <ul className="m-0 list-none space-y-2 p-0">
                {activity.data.slice(0, 8).map((event) => {
                  const name = (event.metadata as { name?: string; format?: string }).name;
                  const format = (event.metadata as { format?: string }).format;
                  return (
                    <li key={event.id} className="flex justify-between gap-3 border-b border-line pb-2 text-sm">
                      <span><span className="capitalize">{event.event_type}</span> {event.event_type === 'exported' ? `the project${format ? ` (${format})` : ''}` : EVENT_NOUNS[event.entity_type] ?? event.entity_type}{name && event.entity_type !== 'project' ? ` “${name}”` : ''}</span>
                      <time className="meta shrink-0 text-[10px]" dateTime={event.created_at}>{formatAgo(event.created_at)}</time>
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-sm text-muted">{activity.error ? 'The activity log could not be loaded.' : 'Nothing recorded yet.'}</p>}
          </section>
        </div>
      </div>
    </div>
  );
}
