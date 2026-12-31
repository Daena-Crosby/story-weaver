import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Autosaver, type SaveState } from '../../lib/autosave';

export function useOnline() {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => { window.removeEventListener('online', notify); window.removeEventListener('offline', notify); };
    },
    () => navigator.onLine,
    () => true,
  );
}

export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (notify) => {
      const media = window.matchMedia(query);
      media.addEventListener('change', notify);
      return () => media.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * Autosaving form state for a single record. Key the owning component by record id so each
 * record gets its own saver; pending edits are flushed when it unmounts.
 */
export function useAutosaveRecord<T extends object>(record: T, save: (patch: Partial<T>) => Promise<unknown>) {
  const [values, setValues] = useState<T>(record);
  const [state, setState] = useState<SaveState<Partial<T>>>({ phase: 'idle' });
  const saveRef = useRef(save);
  saveRef.current = save;
  const changes = useRef<Partial<T>>({});
  const saver = useRef<Autosaver<Partial<T>> | null>(null);

  const createSaver = useCallback(() => new Autosaver<Partial<T>>({
    revision: 0,
    save: async (patch, revision) => {
      await saveRef.current(patch);
      // Keys edited again while this request was away stay queued.
      for (const key of Object.keys(patch) as (keyof T)[]) if (changes.current[key] === patch[key]) delete changes.current[key];
      return { status: 'saved', revision: revision + 1, savedAt: new Date().toISOString() };
    },
  }), []);

  useEffect(() => {
    const instance = createSaver();
    saver.current = instance;
    const unsubscribe = instance.subscribe(setState);
    const warn = (event: BeforeUnloadEvent) => { if (instance.hasUnsavedChanges) event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      unsubscribe();
      void instance.flush().finally(() => instance.dispose());
    };
  }, [createSaver]);

  const update = useCallback((patch: Partial<T>) => {
    setValues((current) => ({ ...current, ...patch }));
    changes.current = { ...changes.current, ...patch };
    saver.current?.change({ ...changes.current });
  }, []);

  return { values, update, state, retry: () => saver.current?.retry() };
}
