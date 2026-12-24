import { ApiError } from './access';
import type { Note, NoteCoreApi } from './model';
import type { Draft } from './paneState';
import { acceptSave, refuseSave } from './paneState';

/** `failed` repeats by itself; `refused` means that the right to write is gone. No entry: everything is saved. */
export type SaveState = 'saving' | 'failed' | 'refused';

export interface NoteSaverHost {
  api: Pick<NoteCoreApi, 'save' | 'note'>;
  draft: (id: string) => Draft | undefined;
  /** Changes a draft at once, not with the next rendering. */
  update: (id: string, change: (draft: Draft) => Draft) => void;
  /** The draft with the request to send. */
  prepare: (id: string) => Draft | undefined;
  canSave: (id: string) => boolean;
  /** Puts what others saved under the text on the screen; waits while a syllable is composed. */
  join: (id: string, note: Note) => Promise<void>;
  /** Milliseconds after the last letter; null while the user saves by hand. */
  delay: () => number | null;
  onState: (id: string, state: SaveState | undefined, failure?: Error) => void;
  /** A note that the server just created comes back under its own id; the draft goes on under that one. */
  onSaved: (id: string, note: Note) => void;
  onLost: (id: string) => void;
}

const SOON = 1_500;
const RETRIES = [2_000, 5_000, 15_000, 30_000, 60_000];
const DENIED = ['FORBIDDEN', 'ACCESS_DENIED', 'NOT_FOUND'];
const codeOf = (failure: unknown) => failure instanceof ApiError ? failure.code : '';

/**
 * Saves the notes of one pane. Every note has one request at a time. A request whose answer got lost is repeated with the same
 * key, so it counts once; letters typed meanwhile follow with the next request. When somebody else saved first, both texts are
 * joined and sent again.
 */
export class NoteSaver {
  #jobs = new Map<string, Promise<boolean>>();
  #again = new Set<string>();
  #idle = new Map<string, ReturnType<typeof setTimeout>>();
  #retry = new Map<string, { timer: ReturnType<typeof setTimeout>; count: number }>();
  #failed = new Set<string>();
  #soon = new Set<string>();
  #disposed = false;

  constructor(readonly host: NoteSaverHost) {}

  /** Call after every change. One that is not typing (a picture, a drawing, a tick) is complete and is saved `soon`. */
  edited(id: string, soon = false) {
    const delay = this.host.delay();
    if (delay === null || this.#disposed) { this.#still(id); return; }
    // The next letter does not put off what was about to be saved.
    if (!soon && this.#soon.has(id)) return;
    this.#still(id);
    if (soon) this.#soon.add(id);
    this.#idle.set(id, setTimeout(() => { void this.save(id); }, soon ? Math.min(SOON, delay) : delay));
  }
  #still(id: string) { clearTimeout(this.#idle.get(id)); this.#idle.delete(id); this.#soon.delete(id); }

  /** True when the server has the text of this moment, or a newer one. */
  save(id: string): Promise<boolean> {
    this.#still(id);
    clearTimeout(this.#retry.get(id)?.timer);
    const running = this.#jobs.get(id);
    if (running) {
      const { pending, version } = this.host.draft(id) ?? {};
      if (!pending || pending.version !== version) this.#again.add(id);
      return running;
    }
    if (this.#disposed || !this.host.draft(id)?.dirty || !this.host.canSave(id)) return Promise.resolve(false);
    const job = this.#run(id).finally(() => { for (const [key, value] of this.#jobs) if (value === job) { this.#jobs.delete(key); this.#again.delete(key); } });
    this.#jobs.set(id, job);
    return job;
  }

  busy(id: string) { return this.#jobs.has(id); }
  failed(id: string) { return this.#failed.has(id); }

  /** The connection is back. */
  retry() { for (const id of [...this.#failed]) void this.save(id); }

  forget(id: string) {
    this.#still(id);
    clearTimeout(this.#retry.get(id)?.timer); this.#retry.delete(id);
    this.#failed.delete(id);
  }

  dispose() {
    this.#disposed = true;
    for (const id of new Set([...this.#idle.keys(), ...this.#retry.keys()])) this.forget(id);
  }

  #state(id: string, state: SaveState | undefined, failure?: Error) {
    if (state !== 'saving') { if (state === 'failed') this.#failed.add(id); else this.#failed.delete(id); }
    if (!this.#disposed) this.host.onState(id, state, failure);
  }

  #fail(id: string, failure: unknown, again: boolean) {
    this.#state(id, 'failed', failure as Error);
    if (!again || this.#disposed || this.host.delay() === null) return false;
    const count = this.#retry.get(id)?.count ?? 0;
    this.#retry.set(id, { count: count + 1, timer: setTimeout(() => { void this.save(id); }, RETRIES[Math.min(count, RETRIES.length - 1)]) });
    return false;
  }

  async #run(id: string): Promise<boolean> {
    for (let conflicts = 0, stale = 0;;) {
      const draft = this.host.draft(id)?.dirty && this.host.canSave(id) ? this.host.prepare(id) : undefined;
      if (!draft?.dirty) { this.#state(id, undefined); return !this.host.draft(id)?.dirty; }
      const pending = draft.pending!, behind = pending.version !== draft.version;
      this.#again.delete(id);
      this.#state(id, 'saving');
      try {
        const note = await this.host.api.save(id, pending.input);
        if (this.#disposed) return true;
        this.#retry.delete(id);
        this.host.update(id, value => acceptSave(value, note, pending.version));
        if (note.id !== id) {
          this.#jobs.set(note.id, this.#jobs.get(id)!);
          if (this.#again.delete(id)) this.#again.add(note.id);
          this.#state(id, undefined);
        }
        this.host.onSaved(id, note);
        id = note.id;
      } catch (failure) {
        if (this.#disposed) return false;
        this.host.update(id, value => refuseSave(value, pending.input.idempotencyKey, failure));
        const code = codeOf(failure);
        if (code === 'CONFLICT' && conflicts++ < 5) {
          try { await this.host.join(id, await this.host.api.note(id)); continue; }
          catch (reason) { return codeOf(reason) === 'NOT_FOUND' ? this.#lost(id) : this.#fail(id, reason, true); }
        }
        // The rights were read again meanwhile, so the answer was dropped; the same key brings it back.
        if (code === 'STALE_ACCESS' && stale++ < 3) continue;
        if (DENIED.includes(code)) return this.#denied(id, failure);
        return this.#fail(id, failure, code !== 'INVALID_INPUT');
      }
      if (!this.host.draft(id)?.dirty) { this.#state(id, undefined); return true; }
      // The letters of the last seconds wait for their own pause, unless somebody is leaving the note.
      if (this.#again.has(id) || behind) continue;
      this.#state(id, undefined);
      this.edited(id);
      return true;
    }
  }

  async #denied(id: string, failure: unknown): Promise<boolean> {
    try {
      const note = await this.host.api.note(id);
      if (this.#disposed) return false;
      if (note.canEdit) return this.#fail(id, failure, true);
      this.host.update(id, value => ({ ...value, note: { ...value.note, canEdit: false } }));
      this.#state(id, 'refused', failure as Error);
      return false;
    } catch (reason) {
      return codeOf(reason) === 'NOT_FOUND' ? this.#lost(id) : this.#fail(id, reason, true);
    }
  }

  #lost(id: string) {
    this.forget(id);
    if (!this.#disposed) this.host.onLost(id);
    return false;
  }
}
