import type { JSONContent } from '@tiptap/core';
import { ApiError } from './access';
import type { Note, SaveNote } from './model';
import { documentSchema } from './editor/documentSchema';
import { mergeDocuments, mergeTitles } from './editor/mergeDocuments';

export interface Draft {
  note: Note; title: string; body: JSONContent; dirty: boolean;
  version: number; staleBase?: boolean; pending?: { input: SaveNote; version: number };
}
export function openDraft(note: Note): Draft {
  return { note: structuredClone(note), title: note.title, body: structuredClone(note.bodyJson), dirty: false, version: 0 };
}
type CachedText = { title: string; body: JSONContent; baseRevision: number; base?: { title: string; body: JSONContent } };
export function hydrateCachedDraft(note: Note, cached: CachedText): Draft {
  if (cached.base) {
    const { title, body: bodyJson } = cached.base;
    return rebaseDraft(editDraft(openDraft({ ...note, title, bodyJson, revision: cached.baseRevision }), { title: cached.title, body: structuredClone(cached.body) }), note).draft;
  }
  const baseRevision = Number.isInteger(cached.baseRevision) && cached.baseRevision > 0 ? cached.baseRevision : note.revision;
  if (baseRevision === note.revision) {
    const edited = editDraft(openDraft(note), { title: cached.title, body: structuredClone(cached.body) });
    return edited.dirty ? edited : openDraft(note);
  }
  return {
    note: { ...structuredClone(note), revision: baseRevision },
    title: cached.title,
    body: structuredClone(cached.body),
    dirty: true,
    version: 1,
    staleBase: true,
  };
}
// Stored JSON may omit null attributes that the editor writes out, and key order may differ.
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (!value || typeof value !== 'object') return value;
  const entries = Object.entries(value).filter(([, item]) => item !== null && item !== undefined).map(([key, item]) => [key, canonical(item)] as const);
  return Object.fromEntries(entries.filter(([key, item]) => key !== 'attrs' || Object.keys(item as object).length > 0).sort(([a], [b]) => a.localeCompare(b)));
}
// Canonicalization keeps every string, so a different text length already proves a different body.
function textLength(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum: number, item) => sum + textLength(item), 0);
  if (!value || typeof value !== 'object') return 0;
  let sum = 0;
  for (const [key, item] of Object.entries(value)) sum += key === 'text' && typeof item === 'string' ? item.length : textLength(item);
  return sum;
}
// The editor writes attribute defaults, drops empty content and keeps a paragraph at the end of the document,
// so the saved body is compared in the form the editor gives it on load.
function editorForm(body: JSONContent): JSONContent {
  try {
    const schema = documentSchema();
    const doc = schema.nodeFromJSON(body);
    const paragraph = schema.nodes.paragraph;
    const loaded = doc.lastChild?.type === paragraph ? doc : doc.copy(doc.content.addToEnd(paragraph.create()));
    return loaded.toJSON() as JSONContent;
  } catch { return body; }
}
const savedForms = new WeakMap<JSONContent, { textLength: number; json: string }>();
function savedForm(body: JSONContent) {
  let form = savedForms.get(body);
  if (!form) { const normal = editorForm(body); form = { textLength: textLength(normal), json: JSON.stringify(canonical(normal)) }; savedForms.set(body, form); }
  return form;
}
export function sameBody(body: JSONContent, saved: JSONContent) {
  if (body === saved) return true;
  const form = savedForm(saved);
  return textLength(body) === form.textLength && JSON.stringify(canonical(body)) === form.json;
}
export function hasServerChanges(draft: Draft, server: Note): boolean {
  if (draft.staleBase) return server.revision !== draft.note.revision;
  const matches = (title: string, body: JSONContent) =>
    title === server.title && savedForm(body).json === savedForm(server.bodyJson).json;
  return !matches(draft.note.title, draft.note.bodyJson) && !matches(draft.title, draft.body);
}
export function editDraft(draft: Draft, patch: { title?: string; body?: JSONContent }): Draft {
  const next = { ...draft, ...patch };
  // An edit that returns the note to its saved title and body leaves nothing to save.
  const dirty = draft.staleBase ? true : (next.title !== draft.note.title || !sameBody(next.body, draft.note.bodyJson));
  return { ...next, dirty, version: draft.version + 1 };
}
/**
 * Puts my text on top of a newer version of the note: what others wrote comes in, what I wrote stays. `kept` counts the
 * paragraphs that hold both versions, because both changed the same words.
 */
export function rebaseDraft(draft: Draft, note: Note): { draft: Draft; kept: number } {
  const { body, kept } = mergeDocuments(draft.note.bodyJson, draft.body, note.bodyJson);
  const title = mergeTitles(draft.note.title, draft.title, note.title);
  const next = editDraft({ ...draft, note: structuredClone(note), staleBase: undefined, pending: undefined }, { title, body });
  return { draft: next, kept };
}
export function prepareSave(draft: Draft, untitled = ''): Draft {
  if (draft.pending) return draft;
  return { ...draft, pending: { input: { title: draft.title.trim() ? draft.title : untitled || draft.title, bodyJson: structuredClone(draft.body), expectedRevision: draft.note.revision, idempotencyKey: crypto.randomUUID() }, version: draft.version } };
}
// A definite refusal committed nothing, so the next save sends the current draft under a new key.
// Any other failure may have committed and keeps the pending request for an exact replay.
export function refuseSave(draft: Draft, idempotencyKey: string, failure: unknown): Draft {
  const refused = failure instanceof ApiError && ['CONFLICT', 'INVALID_INPUT', 'NOT_FOUND', 'FORBIDDEN', 'ACCESS_DENIED'].includes(failure.code);
  return refused && draft.pending?.input.idempotencyKey === idempotencyKey ? { ...draft, pending: undefined } : draft;
}
export function acceptSave(draft: Draft, note: Note, savedVersion: number): Draft {
  // The text on the screen stays the same object: the answer of the server must never be written over newer letters.
  return { ...draft, note, staleBase: undefined, pending: undefined, dirty: draft.version !== savedVersion };
}
export function acceptMetadata(draft: Draft, note: Note): Draft {
  if (draft.staleBase || draft.note.title !== note.title || JSON.stringify(draft.note.bodyJson) !== JSON.stringify(note.bodyJson)) {
    // Keep the content revision for conflict checks while accepting current access and location metadata.
    return { ...draft, note: { ...draft.note, spaceId: note.spaceId, parentId: note.parentId, visibility: note.visibility, canEdit: note.canEdit } };
  }
  return { ...draft, note };
}
export function canClose(draft: Draft | undefined, confirm: () => boolean | Promise<boolean>) {
  return !draft?.dirty || confirm();
}
export function reorder<T>(values: readonly T[], from: number, to: number) {
  const result = [...values];
  if (from < 0 || to < 0 || from >= result.length || to >= result.length) return result;
  const [item] = result.splice(from, 1); result.splice(to, 0, item); return result;
}
