import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Modal } from './index';

export type ConfirmOptions = { title: string; message: string; confirmLabel?: string; danger?: boolean; typeToConfirm?: string };

const ConfirmContext = createContext<((options: ConfirmOptions) => Promise<boolean>) | null>(null);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [typed, setTyped] = useState('');
  const resolver = useRef<(value: boolean) => void>(undefined);

  const confirm = useCallback((next: ConfirmOptions) => {
    setTyped('');
    setOptions(next);
    return new Promise<boolean>((resolve) => { resolver.current = resolve; });
  }, []);

  const close = (value: boolean) => {
    resolver.current?.(value);
    setOptions(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!options?.typeToConfirm || typed === options.typeToConfirm) close(true);
  };

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <Modal open={Boolean(options)} onOpenChange={(open) => { if (!open) close(false); }} title={options?.title ?? ''} description={options?.message}>
        <form onSubmit={submit}>
          {options?.typeToConfirm ? (
            <label className="mb-4 block text-sm">
              Type <strong>{options.typeToConfirm}</strong> to confirm
              <input className="field mt-1" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            </label>
          ) : null}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn" onClick={() => close(false)}>Cancel</button>
            <button type="submit" className={`btn ${options?.danger ? 'btn-danger' : 'btn-primary'}`} disabled={Boolean(options?.typeToConfirm) && typed !== options?.typeToConfirm}>
              {options?.confirmLabel ?? 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error('useConfirm needs ConfirmProvider');
  return confirm;
}
