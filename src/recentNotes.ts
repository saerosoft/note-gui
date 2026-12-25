const STORAGE_PREFIX = 'note-gui:recent-notes:';
const MAX_RECENT = 32;
const memory = new Map<string, string[]>();

function readStored(spaceId: string): string[] {
  const cached = memory.get(spaceId);
  if (cached) return cached;
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + spaceId);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const ids = parsed.filter((value): value is string => typeof value === 'string' && value.length > 0).slice(0, MAX_RECENT);
    memory.set(spaceId, ids);
    return ids;
  } catch {
    return [];
  }
}

function writeStored(spaceId: string, ids: string[]) {
  memory.set(spaceId, ids);
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_PREFIX + spaceId, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or privacy restrictions.
  }
}

export function recordRecentNote(spaceId: string, noteId: string) {
  if (!spaceId || !noteId) return;
  const current = readStored(spaceId);
  const next = [noteId, ...current.filter(id => id !== noteId)].slice(0, MAX_RECENT);
  writeStored(spaceId, next);
}

export function readRecentNoteIds(spaceId: string): string[] {
  if (!spaceId) return [];
  return [...readStored(spaceId)];
}

export function clearRecentNotes(spaceId?: string) {
  if (spaceId) {
    memory.delete(spaceId);
    if (typeof window !== 'undefined') {
      try { window.localStorage.removeItem(STORAGE_PREFIX + spaceId); } catch {}
    }
    return;
  }
  memory.clear();
  if (typeof window === 'undefined') return;
  try {
    for (let i = window.localStorage.length - 1; i >= 0; i--) {
      const key = window.localStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restrictions.
  }
}
