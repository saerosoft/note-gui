import type { JSONContent } from '@tiptap/core';

export const DRAFT_CACHE_STORAGE_KEY = 'note-gui:drafts:v1';
export const DRAFT_CACHE_CHANGE_EVENT = 'note-gui-drafts-changed';
export const AUTOSAVE_STORAGE_KEY = 'note-gui:autosave:v2';
export const AUTOSAVE_CHANGE_EVENT = 'note-gui-autosave-changed';

export interface CachedNoteDraft {
  spaceId: string;
  noteId: string;
  title: string;
  body: JSONContent;
  baseRevision: number;
  /** The saved text that the draft started from; with it a draft joins a note that changed meanwhile. */
  base?: { title: string; body: JSONContent };
  updatedAt: string;
}

export interface AutoSavePreference {
  /** On unless the user turned it off. */
  enabled: boolean;
}

/** A note saves itself this long after the last letter. */
export const AUTOSAVE_DELAY = 20_000;
const DEFAULT_AUTOSAVE: AutoSavePreference = { enabled: true };

function readDraftMap(): Record<string, CachedNoteDraft> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(DRAFT_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, CachedNoteDraft>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeDraftMap(map: Record<string, CachedNoteDraft>): boolean {
  if (typeof window === 'undefined') return false;
  let kept = true;
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(DRAFT_CACHE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DRAFT_CACHE_STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // The text matters more than the version it started from.
    try {
      window.localStorage.setItem(DRAFT_CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(Object.entries(map).map(([id, { base: _base, ...draft }]) => [id, draft]))));
    } catch {
      // Full storage or private browsing.
      kept = false;
    }
  }
  const dirtyNoteIds = Object.keys(map);
  window.dispatchEvent(new CustomEvent<{ dirtyNoteIds: string[] }>(DRAFT_CACHE_CHANGE_EVENT, { detail: { dirtyNoteIds } }));
  return kept;
}

export function readCachedDraft(spaceId: string, noteId: string): CachedNoteDraft | null {
  const entry = readDraftMap()[noteId];
  if (!entry || entry.spaceId !== spaceId) return null;
  if (!entry.body || entry.body.type !== 'doc') return null;
  return entry;
}

/** False when this device cannot keep the text. */
export function writeCachedDraft(draft: CachedNoteDraft): boolean {
  const map = readDraftMap();
  map[draft.noteId] = {
    spaceId: draft.spaceId,
    noteId: draft.noteId,
    title: draft.title,
    body: draft.body,
    baseRevision: draft.baseRevision,
    ...(draft.base ? { base: draft.base } : {}),
    updatedAt: draft.updatedAt,
  };
  return writeDraftMap(map);
}

export function clearCachedDraft(noteId: string): void {
  const map = readDraftMap();
  if (!(noteId in map)) return;
  delete map[noteId];
  writeDraftMap(map);
}

export function clearSpaceCachedDrafts(spaceId?: string): void {
  if (!spaceId) {
    writeDraftMap({});
    return;
  }
  const map = readDraftMap();
  let changed = false;
  for (const [id, entry] of Object.entries(map)) {
    if (entry.spaceId === spaceId) {
      delete map[id];
      changed = true;
    }
  }
  if (changed) writeDraftMap(map);
}

export function listCachedDraftNoteIds(spaceId?: string): string[] {
  const map = readDraftMap();
  if (!spaceId) return Object.keys(map);
  return Object.values(map).filter(entry => entry.spaceId === spaceId).map(entry => entry.noteId);
}

export function subscribeCachedDrafts(listener: (dirtyNoteIds: string[]) => void, spaceId?: string): () => void {
  if (typeof window === 'undefined') return () => {};
  const emit = () => listener(listCachedDraftNoteIds(spaceId));
  const onStorage = (event: StorageEvent) => {
    if (event.key === DRAFT_CACHE_STORAGE_KEY) emit();
  };
  window.addEventListener(DRAFT_CACHE_CHANGE_EVENT, emit);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(DRAFT_CACHE_CHANGE_EVENT, emit);
    window.removeEventListener('storage', onStorage);
  };
}

export function normalizeAutoSavePreference(input?: Partial<AutoSavePreference>): AutoSavePreference {
  return { enabled: input?.enabled !== false };
}

export function readAutoSavePreference(): AutoSavePreference {
  if (typeof window === 'undefined') return { ...DEFAULT_AUTOSAVE };
  try {
    const raw = window.localStorage.getItem(AUTOSAVE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AUTOSAVE };
    return normalizeAutoSavePreference(JSON.parse(raw) as Partial<AutoSavePreference>);
  } catch {
    return { ...DEFAULT_AUTOSAVE };
  }
}

export function writeAutoSavePreference(pref: Partial<AutoSavePreference>): AutoSavePreference {
  const normalized = normalizeAutoSavePreference(pref);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(AUTOSAVE_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore storage errors.
    }
    window.dispatchEvent(new CustomEvent<AutoSavePreference>(AUTOSAVE_CHANGE_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function subscribeAutoSavePreference(listener: (pref: AutoSavePreference) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onLocal = (event: Event) => {
    const detail = (event as CustomEvent<AutoSavePreference>).detail;
    if (detail) listener(normalizeAutoSavePreference(detail));
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === AUTOSAVE_STORAGE_KEY) listener(readAutoSavePreference());
  };
  window.addEventListener(AUTOSAVE_CHANGE_EVENT, onLocal);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(AUTOSAVE_CHANGE_EVENT, onLocal);
    window.removeEventListener('storage', onStorage);
  };
}
