import { useRef, useState } from 'react';
import { Copy, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import type { AiFeature, AiOutput, AiResponse, ContextType } from '@shared/aiSchemas';
import { Modal } from '../../components/ui';
import { invokeFunction } from '../../services/assets';
import { friendlyError, type AppError } from '../../services/errors';
import { preferencesOf, useProfile } from '../../services/profile';
import { useUser } from '../auth/AuthProvider';

export type ContextOption = { type: ContextType; id: string; name: string };

const TITLES: Record<AiFeature, string> = {
  worldbuilding: 'Worldbuilding suggestions', names: 'Name ideas', character: 'Character development', plot: 'Plot brainstorming',
  map_plan: 'Draft a map', map_image: 'Paint a background',
};
const PLACEHOLDERS: Record<AiFeature, string> = {
  worldbuilding: 'What would you like to explore? e.g. customs around the spring tides',
  names: 'Who or what needs a name? Note any culture or language cues.',
  character: 'What are you unsure about for this character?',
  plot: 'Where is the story stuck?',
  map_plan: 'Describe the region: coastlines, terrain, settlements, borders, anything to avoid.',
  map_image: 'Describe the artwork: terrain, mood, palette.',
};

export function useAiEnabled() {
  const user = useUser();
  const profile = useProfile(user.id);
  return preferencesOf(profile.data).aiEnabled;
}

type Props<F extends AiFeature> = {
  feature: F;
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: ContextOption[];
  preselected?: string[];
  /** Renders the validated result. Nothing is saved unless a control here is used. */
  children: (result: AiResponse<F>, close: () => void, request: string) => React.ReactNode;
  onDiscard?: (result: AiResponse<F>) => void;
};

export function AiDialog<F extends AiFeature>({ open, onOpenChange, ...props }: Props<F>) {
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={TITLES[props.feature]} description="Optional assistance. You decide what is shared and what is kept." wide>
      {open ? <AiForm {...props} close={() => onOpenChange(false)} /> : null}
    </Modal>
  );
}

function AiForm<F extends AiFeature>({ feature, projectId, options, preselected = [], children, close, onDiscard }: Omit<Props<F>, 'open' | 'onOpenChange'> & { close: () => void }) {
  const [prompt, setPrompt] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set(preselected));
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AppError>();
  const [result, setResult] = useState<AiResponse<F>>();
  const requestKey = useRef<string>(undefined);

  const generate = async () => {
    setBusy(true);
    setProblem(undefined);
    // A double submission of the same request carries the same key and is rejected server-side.
    requestKey.current ??= crypto.randomUUID();
    try {
      const context = options.filter((o) => selected.has(o.id)).map(({ type, id }) => ({ type, id }));
      setResult(await invokeFunction<AiResponse<F>>('ai-generate', { feature, projectId, prompt, context, consent, idempotencyKey: requestKey.current }));
    } catch (error) {
      setProblem(friendlyError(error));
    } finally {
      requestKey.current = undefined;
      setBusy(false);
    }
  };

  if (result) {
    const p = result.provenance;
    return (
      <div className="space-y-4">
        <p className="meta text-[10px]" data-testid="ai-provenance">
          {p.provider === 'development-fixture' ? 'Development fixture (not model output)' : `${p.provider} · ${p.model}`} · {new Date(p.generatedAt).toLocaleString()} · shared: {p.context.length ? p.context.map((c) => c.name).join(', ') : 'your request only'}
        </p>
        <p className="text-xs text-muted">These are suggestions, not canon. Nothing has been saved.</p>
        {children(result, close, prompt)}
        <div className="flex justify-end gap-2 border-t border-line pt-3">
          <button type="button" className="btn" onClick={() => { onDiscard?.(result); setResult(undefined); }}>Discard and ask again</button>
          <button type="button" className="btn btn-quiet" onClick={close}>Done</button>
        </div>
      </div>
    );
  }

  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void generate(); }}>
      <label className="block"><span className="label">Your request</span><textarea className="field" rows={3} maxLength={4000} placeholder={PLACEHOLDERS[feature]} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
      {options.length ? (
        <fieldset className="border-0 p-0">
          <legend className="label">Share these records (optional)</legend>
          <div className="max-h-36 overflow-y-auto border border-line p-2">
            {options.map((option) => (
              <label key={option.id} className="flex items-center gap-2 py-0.5 text-sm">
                <input type="checkbox" checked={selected.has(option.id)} disabled={!selected.has(option.id) && selected.size >= 20}
                  onChange={(e) => setSelected((set) => { const next = new Set(set); if (e.target.checked) next.add(option.id); else next.delete(option.id); return next; })} />
                <span className="meta w-20 text-[9.5px]">{option.type.replace('_', ' ')}</span><span className="truncate">{option.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <label className="flex items-start gap-2 border border-line-strong p-3 text-xs">
        <input type="checkbox" className="mt-0.5" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>I agree to send my request{selected.size ? ` and ${selected.size} selected record${selected.size === 1 ? '' : 's'}` : ''} and the project genre to the configured AI provider (Hugging Face). Its retention and licence terms apply.</span>
      </label>
      {problem ? (
        <p role="alert" className="border border-oxblood p-3 text-sm text-danger">
          {problem.message}{problem.code === 'ai_not_configured' ? ' See the Hugging Face section of README.md.' : ''}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={busy || !consent || !prompt.trim()}><Sparkles size={14} />{busy ? 'Asking…' : 'Generate'}</button>
    </form>
  );
}

export function CopyButton({ text }: { text: string }) {
  return <button type="button" className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success('Copied.'), () => toast.error('Copying is not available.'))}><Copy size={12} />Copy</button>;
}

export function Suggestion({ title, meta, body, actions }: { title: string; meta?: string; body: string; actions: React.ReactNode }) {
  return (
    <article className="border border-line p-3">
      {meta ? <p className="meta text-[9.5px]">{meta}</p> : null}
      <h3 className="text-xl">{title}</h3>
      <p className="mt-1 whitespace-pre-wrap text-sm">{body}</p>
      <div className="mt-2 flex flex-wrap gap-2">{actions}</div>
    </article>
  );
}

export type { AiOutput };
