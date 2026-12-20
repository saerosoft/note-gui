import { describe, expect, it } from 'vitest';
import { acceptMetadata, acceptSave, canClose, editDraft, hasServerChanges, hydrateCachedDraft, openDraft, prepareSave, reorder } from './paneState';
import type { Note } from './model';

const note: Note = { id: 'note', spaceId: 'space', title: 'Title', revision: 1, bodyOrigin: 'HUMAN', bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original' }] }] }, visibility: 'PRIVATE', canEdit: true, parentId: null };
describe('pane draft ownership', () => {
  it('only offers a server version that differs from both the loaded note and the current edits', () => {
    const draft = openDraft(note);
    const server = { ...note, revision: 27 };
    expect(hasServerChanges(draft, server)).toBe(false);
    const edited = editDraft(draft, { title: 'Local title' });
    expect(hasServerChanges(edited, server)).toBe(false);
    expect(hasServerChanges(edited, { ...server, title: edited.title })).toBe(false);
    expect(hasServerChanges(edited, { ...server, title: 'Remote title' })).toBe(true);
    expect(hasServerChanges(draft, { ...server, bodyJson: { type: 'doc', content: [{ type: 'paragraph' }] } })).toBe(true);
  });
  it('keeps independent drafts for the same note in two panes', () => {
    const left = editDraft(openDraft(note), { title: 'Left title' });
    const right = openDraft(note);
    left.body.content![0].content![0].text = 'Left only';
    expect(right.title).toBe('Title');
    expect(right.body.content![0].content![0].text).toBe('Original');
    expect(note.bodyJson.content![0].content![0].text).toBe('Original');
  });
  it('retains a stable idempotency key and submitted snapshot on retry', () => {
    const first = prepareSave(editDraft(openDraft(note), { title: 'First' }));
    const newer = editDraft(first, { title: 'Newer while request is pending' });
    const retry = prepareSave(newer);
    expect(retry.pending?.input.idempotencyKey).toBe(first.pending?.input.idempotencyKey);
    expect(retry.pending?.input.title).toBe('First');
    const accepted = acceptSave(retry, { ...note, title: 'First', revision: 2 }, first.pending!.version);
    expect(accepted.title).toBe('Newer while request is pending');
    expect(accepted.dirty).toBe(true);
    expect(prepareSave(accepted).pending?.input.expectedRevision).toBe(2);
  });
  it('retains dirty state when close is cancelled and reorders without losing a draft', () => {
    const draft = editDraft(openDraft(note), { title: 'Unsaved' });
    expect(canClose(draft, () => false)).toBe(false);
    expect(draft.title).toBe('Unsaved');
    expect(reorder(['one', 'two', 'three'], 0, 2)).toEqual(['two', 'three', 'one']);
  });
  it('advances comment revisions only when the server body has not changed', () => {
    const dirty = editDraft(openDraft(note), { title: 'My pending title' });
    expect(acceptMetadata(dirty, { ...note, revision: 2 }).note.revision).toBe(2);
    expect(acceptMetadata(dirty, { ...note, title: 'Another author', revision: 3 }).note.revision).toBe(1);
    expect(acceptMetadata(dirty, { ...note, revision: 2 }).title).toBe('My pending title');
  });
  it('is clean again when edits return the title and body to the saved note', () => {
    const edited = editDraft(openDraft(note), { body: { type: 'doc', content: [{ type: 'bulletList', content: [] }] } });
    expect(edited.dirty).toBe(true);
    const reverted = editDraft(edited, { body: { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: null }, content: [{ text: 'Original', type: 'text' }] }] } });
    expect(reverted.dirty).toBe(false);
    expect(reverted.version).toBe(edited.version + 1);
    expect(editDraft(reverted, { title: 'Title ' }).dirty).toBe(true);
    expect(editDraft(reverted, { body: { type: 'doc', content: [{ type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'Original' }] }] } }).dirty).toBe(true);
  });
  it('tells a same-length change from the saved body and compares again after the saved body changes', () => {
    const opened = openDraft(note);
    const paragraph = (text: string, marks?: { type: string }[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text, ...(marks ? { marks } : {}) }] }] });
    expect(editDraft(opened, { body: paragraph('Origina!') }).dirty).toBe(true);
    expect(editDraft(opened, { body: paragraph('Original', [{ type: 'bold' }]) }).dirty).toBe(true);
    expect(editDraft(opened, { body: paragraph('Original!') }).dirty).toBe(true);
    expect(editDraft(opened, { body: opened.note.bodyJson }).dirty).toBe(false);
    const saved = acceptSave(prepareSave(editDraft(opened, { body: paragraph('Saved later') })), { ...note, revision: 2, bodyJson: paragraph('Saved later') }, 1);
    expect(editDraft(saved, { body: paragraph('Original') }).dirty).toBe(true);
    expect(editDraft(saved, { body: paragraph('Saved later') }).dirty).toBe(false);
  });
  it('retains stale cached baseRevision over newer server revision across edits and metadata refreshes until explicitly reset or saved', () => {
    const serverR3: Note = { ...note, revision: 3, title: 'Web R3', bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Web Save' }] }] } };
    const hydrated = hydrateCachedDraft(serverR3, {
      title: 'App Draft',
      body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'App Body' }] }] },
      baseRevision: 2,
    });
    expect(hydrated.note.revision).toBe(2);
    expect(hydrated.dirty).toBe(true);
    expect(hydrated.staleBase).toBe(true);
    expect(hasServerChanges(hydrated, serverR3)).toBe(true);
    expect(prepareSave(hydrated).pending?.input.expectedRevision).toBe(2);

    // Even editing to match server r3 or refreshing metadata keeps the stale baseRevision 2.
    const edited = editDraft(hydrated, { title: serverR3.title, body: structuredClone(serverR3.bodyJson) });
    expect(edited.dirty).toBe(true);
    expect(edited.staleBase).toBe(true);
    expect(edited.note.revision).toBe(2);
    const refreshed = acceptMetadata(edited, { ...serverR3, canEdit: false });
    expect(refreshed.note.revision).toBe(2);
    expect(refreshed.note.canEdit).toBe(false);
    expect(refreshed.staleBase).toBe(true);

    // Same-revision cached draft stays non-stale and opens clean when identical.
    const sameClean = hydrateCachedDraft(serverR3, { title: serverR3.title, body: structuredClone(serverR3.bodyJson), baseRevision: 3 });
    expect(sameClean.dirty).toBe(false);
    expect(sameClean.staleBase).toBeUndefined();
    const sameDirty = hydrateCachedDraft(serverR3, { title: 'Edited R3', body: structuredClone(serverR3.bodyJson), baseRevision: 3 });
    expect(sameDirty.dirty).toBe(true);
    expect(sameDirty.staleBase).toBeUndefined();
    expect(hasServerChanges(sameDirty, serverR3)).toBe(false);
  });
});
