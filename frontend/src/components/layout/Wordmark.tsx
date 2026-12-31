import { Feather } from 'lucide-react';
import { Link } from 'react-router';

export function Wordmark({ to = '/', compact = false }: { to?: string; compact?: boolean }) {
  return (
    <Link to={to} className="inline-flex items-center gap-2.5 no-underline" aria-label="Story Weavers home">
      <span className="grid h-8 w-8 place-items-center rounded-full border border-line-strong text-accent"><Feather size={15} aria-hidden="true" /></span>
      {compact ? null : <span className="font-display text-xl font-semibold uppercase leading-none tracking-[0.14em]">Story Weavers</span>}
    </Link>
  );
}
