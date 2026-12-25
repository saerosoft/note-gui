const MAX_RECENT = 32;
const memory = new Map<string, string[]>();

export function recordRecentNote(spaceId: string, noteId: string) {
  if (!spaceId || !noteId) return;
  const current = memory.get(spaceId) ?? [];
  memory.set(spaceId, [noteId, ...current.filter(id => id !== noteId)].slice(0, MAX_RECENT));
}

export function readRecentNoteIds(spaceId: string): string[] {
  if (!spaceId) return [];
  return [...(memory.get(spaceId) ?? [])];
}

export function clearRecentNotes(spaceId?: string) {
  if (spaceId) {
    memory.delete(spaceId);
    return;
  }
  memory.clear();
}
