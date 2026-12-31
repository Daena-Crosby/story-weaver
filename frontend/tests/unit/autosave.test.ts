import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Autosaver, type SaveOutcome } from '../../src/lib/autosave';

type Call = { value: string; revision: number; resolve: (outcome: SaveOutcome<string>) => void; reject: (error: Error) => void };

function setup(online = { value: true }) {
  const calls: Call[] = [];
  const drafts: (string | null)[] = [];
  const saver = new Autosaver<string>({
    revision: 1,
    delay: 700,
    retryDelays: [1000, 2000],
    isOnline: () => online.value,
    onDraft: (value) => drafts.push(value),
    save: (value, revision) => new Promise((resolve, reject) => { calls.push({ value, revision, resolve, reject }); }),
  });
  const saved = (revision: number): SaveOutcome<string> => ({ status: 'saved', revision, savedAt: '2026-01-01T00:00:00Z' });
  return { saver, calls, drafts, saved, online };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('Autosaver', () => {
  it('waits for a pause and batches rapid edits', async () => {
    const { saver, calls } = setup();
    saver.change('a');
    await vi.advanceTimersByTimeAsync(600);
    saver.change('ab');
    await vi.advanceTimersByTimeAsync(699);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls.map((c) => c.value)).toEqual(['ab']);
  });

  it('never lets a second request overtake the one in flight', async () => {
    const { saver, calls, saved, drafts } = setup();
    saver.change('first');
    await vi.advanceTimersByTimeAsync(700);
    saver.change('second');
    await vi.advanceTimersByTimeAsync(5000);
    expect(calls).toHaveLength(1);
    expect(saver.state.phase).toBe('saving');

    calls[0]!.resolve(saved(2));
    await vi.advanceTimersByTimeAsync(700);
    expect(calls[1]).toMatchObject({ value: 'second', revision: 2 });
    expect(drafts.at(-1)).toBe('second');
    calls[1]!.resolve(saved(3));
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state.phase).toBe('saved');
    expect(saver.hasUnsavedChanges).toBe(false);
    expect(drafts.at(-1)).toBeNull();
  });

  it('keeps the text and retries with backoff after a failure', async () => {
    const { saver, calls, saved, drafts } = setup();
    saver.change('precious');
    await vi.advanceTimersByTimeAsync(700);
    calls[0]!.reject(new Error('boom'));
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state.phase).toBe('error');
    expect(saver.pending).toBe('precious');
    expect(drafts).not.toContain(null);
    await vi.advanceTimersByTimeAsync(1000);
    expect(calls).toHaveLength(2);
    calls[1]!.resolve(saved(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state.phase).toBe('saved');
  });

  it('holds changes while offline instead of sending them', async () => {
    const { saver, calls, online } = setup({ value: false });
    saver.change('on a train');
    await vi.advanceTimersByTimeAsync(700);
    expect(saver.state.phase).toBe('offline');
    expect(calls).toHaveLength(0);
    online.value = true;
    saver.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[0]!.value).toBe('on a train');
  });

  it('stops on a conflict and does not overwrite until the author decides', async () => {
    const { saver, calls, saved } = setup();
    saver.change('mine');
    await vi.advanceTimersByTimeAsync(700);
    calls[0]!.resolve({ status: 'conflict', revision: 5, remote: 'theirs', savedAt: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    saver.change('mine, continued');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    expect(saver.state).toMatchObject({ phase: 'conflict', remote: 'theirs' });

    void saver.keepMine();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls[1]).toMatchObject({ value: 'mine, continued', revision: 5 });
    calls[1]!.resolve(saved(6));
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.state.phase).toBe('saved');
  });

  it('can adopt the other copy without sending anything', async () => {
    const { saver, calls } = setup();
    saver.change('mine');
    await vi.advanceTimersByTimeAsync(700);
    calls[0]!.resolve({ status: 'conflict', revision: 5, remote: 'theirs', savedAt: 'x' });
    await vi.advanceTimersByTimeAsync(0);
    expect(saver.adoptRemote()).toBe('theirs');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(1);
    expect(saver.hasUnsavedChanges).toBe(false);
  });
});
