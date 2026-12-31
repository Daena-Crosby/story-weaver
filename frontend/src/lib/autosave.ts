export type SaveOutcome<T> =
  | { status: 'saved'; revision: number; savedAt: string }
  | { status: 'conflict'; revision: number; remote: T; savedAt: string };

export type SavePhase = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'offline' | 'conflict';

export type SaveState<T> = { phase: SavePhase; savedAt?: string; message?: string; remote?: T };

export type AutosaveOptions<T> = {
  save: (value: T, revision: number) => Promise<SaveOutcome<T>>;
  revision: number;
  delay?: number;
  retryDelays?: number[];
  isOnline?: () => boolean;
  /** Persists the latest unsaved value for crash recovery, or clears it with null. */
  onDraft?: (value: T | null, revision: number) => void;
};

/**
 * Debounced, strictly serialized saving. Only one request is ever in flight, so an older
 * request can never overtake a newer one, and unsaved text is kept until the server accepts it.
 */
export class Autosaver<T> {
  private options: Required<Omit<AutosaveOptions<T>, 'onDraft'>> & Pick<AutosaveOptions<T>, 'onDraft'>;
  private value: T | undefined;
  private edit = 0;
  private savedEdit = 0;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | null = null;
  private listeners = new Set<(state: SaveState<T>) => void>();
  private disposed = false;
  state: SaveState<T> = { phase: 'idle' };
  revision: number;

  constructor(options: AutosaveOptions<T>) {
    this.options = {
      delay: 700,
      retryDelays: [1000, 2000, 5000, 15000, 30000],
      isOnline: () => typeof navigator === 'undefined' || navigator.onLine,
      ...options,
    };
    this.revision = options.revision;
  }

  get hasUnsavedChanges() { return this.edit > this.savedEdit; }
  get pending(): T | undefined { return this.hasUnsavedChanges ? this.value : undefined; }

  subscribe(listener: (state: SaveState<T>) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => { this.listeners.delete(listener); };
  }

  change(value: T): void {
    this.value = value;
    this.edit += 1;
    this.options.onDraft?.(value, this.revision);
    if (this.state.phase === 'conflict') return;
    if (this.state.phase !== 'saving') this.publish({ ...this.state, phase: 'pending', message: undefined });
    this.schedule(this.options.delay);
  }

  /** Saves immediately, resolving once nothing is left to send or a save has failed. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    while (this.inFlight) await this.inFlight;
    if (this.hasUnsavedChanges && this.state.phase !== 'conflict') await this.run();
  }

  retry(): void {
    this.failures = 0;
    void this.flush();
  }

  /** The author chose their own text over the server's. */
  async keepMine(): Promise<void> {
    if (this.state.phase !== 'conflict') return;
    this.publish({ phase: 'pending' });
    await this.flush();
  }

  /** The author chose the server's text. Callers must preserve the local text first. */
  adoptRemote(): T | undefined {
    const remote = this.state.remote;
    if (this.state.phase !== 'conflict') return undefined;
    this.value = remote;
    this.savedEdit = this.edit;
    this.options.onDraft?.(null, this.revision);
    this.publish({ phase: 'saved', savedAt: this.state.savedAt });
    return remote;
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.listeners.clear();
  }

  private schedule(delay: number) {
    clearTimeout(this.timer);
    if (this.disposed) return;
    this.timer = setTimeout(() => { void this.run(); }, delay);
  }

  private publish(state: SaveState<T>) {
    this.state = state;
    this.listeners.forEach((listener) => listener(state));
  }

  private run(): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (!this.hasUnsavedChanges || this.state.phase === 'conflict') return Promise.resolve();
    if (!this.options.isOnline()) {
      this.publish({ ...this.state, phase: 'offline', message: 'You are offline. Your changes are kept on this device.' });
      this.schedule(5000);
      return Promise.resolve();
    }
    const sending = this.edit;
    const value = this.value as T;
    this.publish({ phase: 'saving', savedAt: this.state.savedAt });

    this.inFlight = this.options.save(value, this.revision).then(
      (outcome) => {
        this.inFlight = null;
        this.failures = 0;
        this.revision = outcome.revision;
        if (outcome.status === 'conflict') {
          this.publish({ phase: 'conflict', remote: outcome.remote, savedAt: outcome.savedAt });
          return;
        }
        this.savedEdit = sending;
        if (this.hasUnsavedChanges) {
          this.options.onDraft?.(this.value as T, this.revision);
          this.publish({ phase: 'pending', savedAt: outcome.savedAt });
          this.schedule(this.options.delay);
        } else {
          this.options.onDraft?.(null, this.revision);
          this.publish({ phase: 'saved', savedAt: outcome.savedAt });
        }
      },
      (error: unknown) => {
        this.inFlight = null;
        const delays = this.options.retryDelays;
        const delay = delays[Math.min(this.failures, delays.length - 1)]!;
        this.failures += 1;
        this.publish({
          phase: this.options.isOnline() ? 'error' : 'offline',
          savedAt: this.state.savedAt,
          message: error instanceof Error ? error.message : 'Saving failed.',
        });
        this.schedule(delay);
      },
    );
    return this.inFlight;
  }
}
