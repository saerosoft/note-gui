import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JSONContent } from '@tiptap/core';
import { ApiError } from './access';
import type { Note, SaveNote } from './model';
import { NoteSaver, type SaveState } from './noteSaver';
import { editDraft, hydrateCachedDraft, openDraft, prepareSave, rebaseDraft, type Draft } from './paneState';

const doc = (...texts: string[]): JSONContent => ({ type: 'doc', content: texts.map(text => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })) });
const text = (body: JSONContent) => body.content!.map(block => block.content?.[0]?.text ?? '').filter(Boolean);

/** One note on a server that behaves like the real one: a revision per save, a receipt per key. */
function server(...lines: string[]) {
  let note: Note = { id: 'note', spaceId: 'space', title: '제목', revision: 1, bodyJson: doc(...lines), visibility: 'SPACE', parentId: null, canEdit: true };
  const receipts = new Map<string, Note>(), saves: SaveNote[] = [];
  let next: ((commit: () => Note) => Promise<Note>)[] = [];
  const commit = (input: SaveNote): Note => {
    const known = receipts.get(input.idempotencyKey);
    if (known) return known;
    if (!note.canEdit) throw new ApiError('no', 'FORBIDDEN');
    if (input.expectedRevision !== note.revision) throw new ApiError('changed', 'CONFLICT');
    note = { ...note, title: input.title, bodyJson: input.bodyJson, revision: note.revision + 1 };
    receipts.set(input.idempotencyKey, note);
    return note;
  };
  return {
    saves,
    get note() { return note; },
    get text() { return text(note.bodyJson); },
    /** How the next save behaves. */
    then(behaviour: (commit: () => Note) => Promise<Note>) { next.push(behaviour); },
    other(...changed: string[]) { note = { ...note, bodyJson: doc(...changed), revision: note.revision + 1 }; },
    refuse() { note = { ...note, canEdit: false }; },
    api: {
      note: async () => { if (!note.id) throw new ApiError('gone', 'NOT_FOUND'); return structuredClone(note); },
      save: async (_id: string, input: SaveNote) => { saves.push(input); const behave = next.shift(); return structuredClone(behave ? await behave(() => commit(input)) : commit(input)); },
    },
  };
}

function writer(remote: ReturnType<typeof server>, delay: number | null = 20_000) {
  let draft: Draft = openDraft(structuredClone(remote.note));
  const states: (SaveState | undefined)[] = [], kept: number[] = [], lost: string[] = [];
  const saver = new NoteSaver({
    api: remote.api, draft: () => draft, canSave: () => draft.note.canEdit, delay: () => delay,
    update: (_id, change) => { draft = change(draft); }, prepare: () => (draft = prepareSave(draft)),
    join: async (_id, note) => { const joined = rebaseDraft(draft, note); draft = joined.draft; kept.push(joined.kept); },
    onState: (_id, state) => { states.push(state); }, onSaved: () => {}, onLost: id => { lost.push(id); },
  });
  return {
    saver, states, kept, lost,
    get draft() { return draft; },
    get text() { return text(draft.body); },
    get state() { return states.at(-1); },
    write(...lines: string[]) { draft = editDraft(draft, { body: doc(...lines) }); saver.edited('note'); },
  };
}
const network = () => { throw new ApiError('no connection', 'NETWORK'); };

describe('a note saves itself', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('sends the text 20 seconds after the last letter, once', async () => {
    const remote = server('가'), me = writer(remote);
    me.write('가나'); await vi.advanceTimersByTimeAsync(19_000);
    me.write('가나다'); await vi.advanceTimersByTimeAsync(19_000);
    expect(remote.saves).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(remote.text).toEqual(['가나다']);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(remote.saves).toHaveLength(1);
    expect(me.states).toEqual(['saving', undefined]);
  });
  it('sends nothing by itself when the user saves by hand', async () => {
    const remote = server('가'), me = writer(remote, null);
    me.write('가나'); await vi.advanceTimersByTimeAsync(600_000);
    expect(remote.saves).toHaveLength(0);
    expect(await me.saver.save('note')).toBe(true);
    expect(remote.text).toEqual(['가나']);
  });
  it('slow network: letters typed while a save is on its way stay and follow', async () => {
    const remote = server('가'), me = writer(remote);
    remote.then(async commit => { await new Promise(done => setTimeout(done, 25_000)); return commit(); });
    me.write('가 하나'); void me.saver.save('note');
    await vi.advanceTimersByTimeAsync(5_000);
    me.write('가 하나 둘');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(me.text).toEqual(['가 하나 둘']);
    expect(me.draft.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(remote.text).toEqual(['가 하나 둘']);
    expect(me.draft.dirty).toBe(false);
  });
  it('leaving the note while a save is on its way sends the last letters right behind it', async () => {
    const remote = server('가'), me = writer(remote);
    let answer = () => {}; remote.then(async commit => { await new Promise<void>(done => { answer = done; }); return commit(); });
    me.write('가 하나'); const first = me.saver.save('note');
    me.write('가 하나 둘'); const leaving = me.saver.save('note');
    answer(); expect(await first).toBe(true); expect(await leaving).toBe(true);
    expect(remote.text).toEqual(['가 하나 둘']);
  });
  it('no network: keeps the text, tries again by itself and sends the newest text when the connection is back', async () => {
    const remote = server('가'), me = writer(remote);
    for (let index = 0; index < 4; index++) remote.then(async () => network());
    me.write('가 하나'); await vi.advanceTimersByTimeAsync(20_000);
    expect(me.state).toBe('failed');
    me.write('가 하나 둘');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(remote.text).toEqual(['가 하나 둘']);
    expect(me.state).toBeUndefined();
    expect(me.draft.dirty).toBe(false);
  });
  it('sends at once when the browser reports the connection', async () => {
    const remote = server('가'), me = writer(remote);
    remote.then(async () => network());
    me.write('가 하나'); expect(await me.saver.save('note')).toBe(false);
    me.saver.retry(); await vi.advanceTimersByTimeAsync(0);
    expect(remote.text).toEqual(['가 하나']);
  });
  it('a lost answer: the repeated request counts once and nothing is written twice', async () => {
    const remote = server('가'), me = writer(remote);
    remote.then(async commit => { commit(); return network(); });
    me.write('가', '새 문단'); await me.saver.save('note');
    me.write('가', '새 문단 더'); await vi.advanceTimersByTimeAsync(20_000);
    expect(remote.saves[1].idempotencyKey).toBe(remote.saves[0].idempotencyKey);
    expect(remote.text).toEqual(['가', '새 문단 더']);
    expect(remote.note.revision).toBe(3);
  });
  it('a second device: both texts are on the server afterwards and on this screen', async () => {
    const remote = server('첫째', '둘째'), me = writer(remote);
    me.write('첫째 나', '둘째'); remote.other('첫째', '둘째', '셋째 너');
    await vi.advanceTimersByTimeAsync(20_000);
    expect(remote.text).toEqual(['첫째 나', '둘째', '셋째 너']);
    expect(me.text).toEqual(['첫째 나', '둘째', '셋째 너']);
    expect(me.kept).toEqual([0]);
    expect(me.state).toBeUndefined();
  });
  it('two devices that save in turns end with every line of both', async () => {
    const remote = server('시작'), one = writer(remote), two = writer(remote);
    for (let round = 0; round < 6; round++) {
      one.write(...one.text, `하나 ${round}`); two.write(...two.text, `둘 ${round}`);
      await Promise.all([one.saver.save('note'), two.saver.save('note')]);
    }
    expect([...remote.text].sort()).toEqual(['시작', ...Array.from({ length: 6 }, (_, round) => [`하나 ${round}`, `둘 ${round}`]).flat()].sort());
  });
  it('letters typed while the other text is read stay', async () => {
    const remote = server('첫째', '둘째'), me = writer(remote);
    me.write('첫째 나', '둘째'); remote.other('첫째', '둘째', '셋째 너');
    const read = remote.api.note; remote.api.note = async () => { const note = await read(); me.write('첫째 나 더', '둘째'); return note; };
    await me.saver.save('note'); await vi.advanceTimersByTimeAsync(20_000);
    expect(remote.text).toEqual(['첫째 나 더', '둘째', '셋째 너']);
  });
  it('a refused right: the text stays on the screen and nothing is sent any more', async () => {
    const remote = server('가'), me = writer(remote);
    me.write('가 하나'); remote.refuse();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(me.state).toBe('refused');
    expect(me.text).toEqual(['가 하나']);
    expect(me.draft.dirty).toBe(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(remote.saves).toHaveLength(1);
    expect(me.lost).toEqual([]);
  });
  it('a closed tab: the text of the browser joins what others wrote meanwhile', () => {
    const remote = server('첫째', '둘째'), start = structuredClone(remote.note);
    const cached = { title: '제목', body: doc('첫째 나', '둘째'), baseRevision: 1, base: { title: start.title, body: start.bodyJson } };
    remote.other('첫째', '둘째', '셋째 너');
    const draft = hydrateCachedDraft(remote.note, cached);
    expect(text(draft.body)).toEqual(['첫째 나', '둘째', '셋째 너']);
    expect(draft).toMatchObject({ dirty: true, note: { revision: 2 } });
    expect(draft.staleBase).toBeUndefined();
  });
  it('a closed tab whose last request arrived opens as a saved note', () => {
    const remote = server('첫째'), base = { title: '제목', body: structuredClone(remote.note.bodyJson) };
    remote.other('첫째 나');
    expect(hydrateCachedDraft(remote.note, { title: '제목', body: doc('첫째 나'), baseRevision: 1, base }).dirty).toBe(false);
  });
});
