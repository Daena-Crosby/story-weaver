import { useEffect, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Wordmark } from '../../components/layout/Wordmark';
import { useAuth } from '../auth/AuthProvider';
import { Vignette } from './Vignette';

function Showcase({ eyebrow, title, text, children, paper, flip }: { eyebrow: string; title: string; text: string; children: ReactNode; paper?: boolean; flip?: boolean }) {
  return (
    <section className={paper ? 'paper' : 'border-t border-line bg-surface/70'}>
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 md:grid-cols-[1fr_1.35fr] md:py-24">
        <div className={flip ? 'md:order-2' : ''}>
          <p className="eyebrow mb-2">{eyebrow}</p>
          <h2 className="text-4xl">{title}</h2>
          <p className={`mt-4 max-w-md text-[15px] ${paper ? 'text-ink/75' : 'text-muted'}`}>{text}</p>
        </div>
        <figure className={`m-0 ${flip ? 'md:order-1' : ''}`}>
          {children}
          <figcaption className="meta mt-3 text-right text-[10px]">Illustration of the {eyebrow.toLowerCase()}</figcaption>
        </figure>
      </div>
    </section>
  );
}

const Frame = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <div aria-hidden="true" className={`border border-line-strong p-5 shadow-2xl ${className}`}>{children}</div>
);

export function LandingPage() {
  const { session } = useAuth();
  useEffect(() => { document.title = 'Story Weavers · The writer’s private society'; }, []);
  const cta = session ? { to: '/library', label: 'Enter your library' } : { to: '/auth/sign-up', label: 'Begin your library' };

  return (
    <div className="marble">
      <header className="relative isolate overflow-hidden">
        <div aria-hidden="true" className="absolute inset-0 -z-10" style={{ background: 'radial-gradient(38% 55% at 78% 58%, rgb(231 194 125 / 0.13), transparent 70%), linear-gradient(180deg, transparent 70%, rgb(0 0 0 / 0.25))' }} />
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <Wordmark />
          <nav aria-label="Account" className="flex gap-2">
            {session ? <Link className="btn btn-sm" to="/library">Library</Link> : <Link className="btn btn-sm" to="/auth/sign-in">Sign in</Link>}
          </nav>
        </div>
        <div className="mx-auto grid max-w-6xl items-center gap-8 px-5 pb-16 pt-8 md:grid-cols-[1.15fr_1fr] md:pb-24 md:pt-14">
          <div className="page-enter">
            <p className="eyebrow mb-4">The writer’s private society</p>
            <h1 className="text-[clamp(40px,7vw,72px)] leading-[0.98]">A quiet house for every story you are building.</h1>
            <p className="mt-6 max-w-lg text-base text-muted">Draft your manuscript, keep your characters and canon in order, plan the plot and chart the country. One private study, for fiction of every kind.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link className="btn btn-primary min-h-11 px-6" to={cta.to}>{cta.label}</Link>
              <a className="btn min-h-11 px-6" href="#rooms">Look inside</a>
            </div>
          </div>
          <Vignette className="mx-auto w-full max-w-md" />
        </div>
      </header>

      <main id="rooms">
        <Showcase paper eyebrow="Writing room" title="A page worth returning to" text="A warm, readable manuscript with chapters at your side, focus mode when you want silence, and saving that tells you plainly where your words are.">
          <Frame className="bg-[#f7f1e5] text-ink">
            <div className="flex justify-between border-b border-line-paper pb-2 text-[11px] uppercase tracking-widest text-[#6e5124]"><span>Chapter III</span><span>Saved</span></div>
            <p className="mt-5 font-reading text-[15px] leading-8">The tide had taken the lower step again. Mallory counted the slates above the waterline twice, because the first count was one she did not care for, and only then went in to light the lamp.</p>
            <p className="mt-3 text-center text-[#806641]">⁂</p>
          </Frame>
        </Showcase>
        <Showcase flip eyebrow="Character dossier" title="Know who is in the room" text="Portraits, motives, secrets, voice and arc, with relationships drawn as they really are: mutual, one-sided, or not yet discovered.">
          <Frame className="bg-raised">
            <div className="flex gap-4">
              <div className="h-28 w-22 shrink-0 border border-line-strong bg-ink/40 p-1"><div className="h-full border border-line" /></div>
              <div><p className="eyebrow">Protagonist</p><p className="font-display text-3xl">Mallory Quist</p><p className="text-sm italic text-muted">Keeps the tide ledger. Falsified one page of it.</p></div>
            </div>
            <div className="mt-5 flex items-center gap-2 text-[11px] uppercase tracking-widest text-muted"><span>Certain</span><span className="h-px flex-1 bg-line-strong" /><span>Doubting</span><span className="h-px flex-1 bg-line-strong" /><span>Honest</span></div>
          </Frame>
        </Showcase>
        <Showcase paper eyebrow="Plot studio" title="Arrange the evidence" text="Scenes as index cards, a chronology separate from the order of telling, and a structure of your own choosing. Track clues and loose threads when you need to.">
          <Frame className="grid gap-3 bg-[#e6d9c2] text-ink sm:grid-cols-3">
            {[['I', 'The page is missed'], ['II', 'A second ledger'], ['III', 'High water']].map(([act, title]) => (
              <div key={act} className="border border-line-paper bg-[#f7f1e5] p-3"><p className="text-[10px] uppercase tracking-widest text-[#6e5124]">Act {act}</p><p className="mt-6 font-display text-xl leading-tight">{title}</p></div>
            ))}
          </Frame>
        </Showcase>
        <Showcase flip eyebrow="Map room" title="Draw the country" text="Regions, rivers, roads and named places on layers you can move and edit, each able to open its entry in your world archive.">
          <Frame className="bg-[#d9c9a6] p-2">
            <svg viewBox="0 0 400 220" className="block w-full">
              <path d="M30 40Q120 10 190 45T370 50L350 180Q240 210 150 175T40 160Z" fill="#e9dcbc" stroke="#6e5124" />
              <path d="M20 120C110 90 160 160 230 120S330 120 390 150" fill="none" stroke="#4f6b73" strokeWidth="3" />
              <path d="M90 70L180 110L300 90" fill="none" stroke="#633b43" strokeDasharray="6 5" />
              {[[90, 70, 'Harrowgate'], [180, 110, 'The Bell'], [300, 90, 'Wick']].map(([x, y, name]) => (
                <g key={name}><circle cx={x} cy={y} r="4" fill="#28231f" /><text x={Number(x) + 8} y={Number(y) - 6} fontFamily="Cormorant Garamond, serif" fontSize="15" fill="#191a18">{name}</text></g>
              ))}
            </svg>
          </Frame>
        </Showcase>
      </main>

      <section className="border-t border-line-strong px-5 py-20 text-center">
        <h2 className="text-4xl">Your manuscripts stay yours.</h2>
        <p className="mx-auto mt-3 max-w-xl text-muted">Projects are private to your account. AI assistance is optional, asks before sending anything, and never edits your work.</p>
        <Link className="btn btn-primary mt-7" to={cta.to}>{cta.label}</Link>
      </section>
      <footer className="border-t border-line px-5 py-6">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 text-xs text-muted">
          <span>Story Weavers</span>
          <span className="flex gap-4"><Link to="/privacy">Privacy</Link><Link to="/terms">Terms</Link><a href="/THIRD_PARTY_NOTICES.txt">Licences</a></span>
        </div>
      </footer>
    </div>
  );
}
