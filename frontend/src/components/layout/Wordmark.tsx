import { Feather } from 'lucide-react';
import { Link } from 'react-router';

export function Wordmark({ to = '/', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="inline-flex min-h-11 items-center gap-2.5 no-underline" aria-label="Story Weavers home">
      <span className="grid h-8 w-8 place-items-center rounded-full border border-line-strong text-accent"><Feather size={15} aria-hidden="true" /></span>
      {compact ? null : <span className="whitespace-nowrap font-display text-xl font-semibold uppercase leading-none tracking-[0.14em] max-[420px]:text-base">Story Weavers</span>}
    </Link>
  );
}
