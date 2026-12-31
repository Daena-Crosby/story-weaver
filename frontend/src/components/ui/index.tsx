import { cloneElement, useId, type ReactElement, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import { AlertTriangle, Check, CloudOff, Loader2, MoreHorizontal, RefreshCw, X } from 'lucide-react';
import type { SavePhase } from '../../lib/autosave';
import { formatTime } from '../../lib/format';
import { friendlyError } from '../../services/errors';

type Labelled = { id?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string };

export function Field({ label, error, hint, children, className }: { label: string; error?: string; hint?: string; children: ReactElement<Labelled>; className?: string }) {
  const id = useId();
  const described = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      {cloneElement(children, { id, 'aria-invalid': error ? true : undefined, 'aria-describedby': described })}
      {error ? <p className="error-text" id={`${id}-error`}>{error}</p> : hint ? <p className="hint" id={`${id}-hint`}>{hint}</p> : null}
    </div>
  );
}

export function Modal({ open, onOpenChange, title, description, children, wide }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: ReactNode; wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65" />
        <Dialog.Content
          {...(description ? {} : { 'aria-describedby': undefined })}
          className={`bookplate page-enter fixed left-1/2 top-[6vh] z-50 max-h-[88vh] w-[calc(100vw-24px)] -translate-x-1/2 overflow-y-auto p-6 shadow-2xl sm:p-8 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
        >
          <Dialog.Close className="btn btn-quiet btn-sm btn-icon absolute right-3 top-3 z-10" aria-label="Close"><X size={16} /></Dialog.Close>
          <Dialog.Title className="section-title mb-1 pr-8 font-display font-semibold">{title}</Dialog.Title>
          {description ? <Dialog.Description className="mb-4 text-sm text-muted">{description}</Dialog.Description> : null}
          <div className="relative z-[1] mt-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export type MenuItem = { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean; icon?: ReactNode };

export function Menu({ label, items, trigger }: { label: string; items: MenuItem[]; trigger?: ReactNode }) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className={trigger ? 'btn btn-quiet btn-sm min-w-0 max-w-full' : 'btn btn-quiet btn-sm btn-icon'} aria-label={trigger ? undefined : label}>
        {trigger ? <><span className="sr-only">{label}: </span>{trigger}</> : <MoreHorizontal size={16} />}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={4} className="z-50 min-w-44 border border-line-strong bg-raised p-1 text-fg shadow-xl">
          {items.map((item) => (
            <Dropdown.Item
              key={item.label} disabled={item.disabled} onSelect={item.onSelect}
              className={`flex cursor-pointer items-center gap-2 px-3 py-2 text-[13px] outline-none data-[disabled]:opacity-40 data-[highlighted]:bg-brass/20 ${item.danger ? 'text-danger' : ''}`}
            >
              {item.icon}{item.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow: string; title: string; description?: string; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line-strong pb-4">
      <div className="min-w-0">
        <p className="eyebrow mb-1">{eyebrow}</p>
        <h1 className="page-title break-words">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="bookplate mx-auto flex max-w-md flex-col items-center px-8 py-10 text-center">
      <svg width="54" height="22" viewBox="0 0 54 22" fill="none" stroke="currentColor" className="mb-3 text-brass" aria-hidden="true">
        <path d="M2 11h16M36 11h16M27 3l6 8-6 8-6-8z" /><circle cx="27" cy="11" r="1.5" />
      </svg>
      <h2 className="text-2xl">{title}</h2>
      {children ? <p className="mt-2 text-sm text-muted">{children}</p> : null}
      {action ? <div className="relative z-[1] mt-5 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export function Loading({ label = 'Opening…' }: { label?: string }) {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-8" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <div className="skeleton h-3 w-28" /><div className="skeleton h-9 w-2/3" />
      <div className="skeleton h-3 w-full" /><div className="skeleton h-3 w-5/6" /><div className="skeleton h-40 w-full" />
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="bookplate mx-auto my-10 max-w-md p-8 text-center" role="alert">
      <AlertTriangle className="mx-auto mb-3 text-danger" aria-hidden="true" />
      <h2 className="text-2xl">This page would not open</h2>
      <p className="mt-2 text-sm text-muted">{friendlyError(error).message}</p>
      {onRetry ? <button type="button" className="btn relative z-[1] mt-4" onClick={onRetry}><RefreshCw size={14} />Try again</button> : null}
    </div>
  );
}

/** Quiet, textual save feedback. Never relies on colour alone. */
export function SaveStatus({ phase, savedAt, onRetry }: { phase: SavePhase; savedAt?: string; onRetry?: () => void }) {
  const view = {
    idle: { icon: <Check size={13} />, text: savedAt ? `Saved ${formatTime(savedAt)}` : 'Saved', tone: 'text-muted' },
    saved: { icon: <Check size={13} />, text: savedAt ? `Saved ${formatTime(savedAt)}` : 'Saved', tone: 'text-muted' },
    pending: { icon: <span className="text-[10px]">●</span>, text: 'Unsaved changes', tone: 'text-muted' },
    saving: { icon: <Loader2 size={13} className="animate-spin" />, text: 'Saving…', tone: 'text-muted' },
    error: { icon: <AlertTriangle size={13} />, text: 'Not saved — retrying', tone: 'text-danger' },
    offline: { icon: <CloudOff size={13} />, text: 'Offline — kept on this device', tone: 'text-danger' },
    conflict: { icon: <AlertTriangle size={13} />, text: 'Conflict — choose a version', tone: 'text-danger' },
  }[phase];
  return (
    <span className="inline-flex items-center gap-2">
      <span className={`inline-flex items-center gap-1.5 text-xs ${view.tone}`} role="status" aria-live="polite" data-testid="save-status">
        {view.icon}{view.text}
      </span>
      {(phase === 'error' || phase === 'offline') && onRetry ? <button type="button" className="btn btn-sm" onClick={onRetry}>Retry now</button> : null}
    </span>
  );
}
