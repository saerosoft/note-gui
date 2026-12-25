import { createContext, useContext } from 'react';
import type { NoteOpenOptions } from './host';

export type WorkspaceOpenNoteHandler = (noteId: string, options?: NoteOpenOptions) => void;
export type WorkspaceRenameNoteHandler = (fromId: string, toId: string) => void;
export type WorkspaceCloseNoteHandler = (noteId: string) => void;
export type PaneDismissDetailsHandler = () => boolean;
export interface PaneLeaving { blocks: () => boolean; words: () => string; saveAll: () => Promise<boolean>; discard: () => void }

export interface NoteNavigationController {
  openNote: (noteId: string, options?: NoteOpenOptions) => void;
  renameNote: (fromId: string, toId: string) => void;
  closeNote: (noteId: string) => void;
  dismissNoteDetails: () => boolean;
  showNoteHistory: () => boolean;
  setActivePane: (paneId: string) => void;
  registerLeaving: (paneId: string, pane: PaneLeaving) => () => void;
  blocksLeaving: () => boolean;
  unsavedWords: () => string;
  rememberUnsavedWords: (words: string) => void;
  saveAll: () => Promise<boolean>;
  /** Saves one pane that is about to close; false while it holds something that is not stored. */
  settlePane: (paneId: string) => Promise<boolean>;
  discardPane: (paneId: string) => void;
  register: (handler: WorkspaceOpenNoteHandler) => () => void;
  registerRename: (handler: WorkspaceRenameNoteHandler) => () => void;
  registerClose: (handler: WorkspaceCloseNoteHandler) => () => void;
  registerDismissDetails: (paneId: string, handler: PaneDismissDetailsHandler) => () => void;
  registerShowHistory: (paneId: string, handler: () => boolean) => () => void;
  dispose: () => void;
}

export function createNavigationController(): NoteNavigationController {
  let disposed = false;
  let activePane = 'Left';
  let handler: WorkspaceOpenNoteHandler | null = null;
  // An address can name a note for each side before the workspace is there.
  let pending: { noteId: string; options?: NoteOpenOptions }[] = [];
  const isRight = (options?: NoteOpenOptions) => options?.pane === 'right';
  const renameHandlers = new Set<WorkspaceRenameNoteHandler>();
  const closeHandlers = new Set<WorkspaceCloseNoteHandler>();
  const dismissDetailsHandlers = new Map<string, PaneDismissDetailsHandler>();
  const showHistoryHandlers = new Map<string, () => boolean>();
  const leaving = new Map<string, PaneLeaving>();
  let preservedWords = '';
  const uniqueParts = (parts: string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      out.push(trimmed);
    }
    return out.join('\n\n');
  };

  return {
    openNote(noteId, options) {
      if (disposed) return;
      const trimmed = noteId.trim();
      if (!trimmed) return;
      if (handler) {
        handler(trimmed, options);
      } else {
        pending = [...pending.filter(value => isRight(value.options) !== isRight(options)), { noteId: trimmed, options }];
      }
    },
    renameNote(fromId, toId) {
      if (disposed) return;
      const from = fromId.trim();
      const to = toId.trim();
      if (!from || !to || from === to) return;
      pending = pending.map(value => value.noteId === from ? { ...value, noteId: to } : value);
      for (const listener of [...renameHandlers]) {
        listener(from, to);
      }
    },
    closeNote(noteId) {
      if (disposed) return;
      const trimmed = noteId.trim();
      if (!trimmed) return;
      pending = pending.filter(value => value.noteId !== trimmed);
      for (const listener of [...closeHandlers]) {
        listener(trimmed);
      }
    },
    dismissNoteDetails() {
      if (disposed) return false;
      return dismissDetailsHandlers.get(activePane)?.() ?? false;
    },
    showNoteHistory: () => !disposed && (showHistoryHandlers.get(activePane)?.() ?? false),
    registerLeaving(paneId, pane) {
      leaving.set(paneId, pane);
      return () => { if (leaving.get(paneId) === pane) leaving.delete(paneId); };
    },
    blocksLeaving: () => [...leaving.values()].some(pane => pane.blocks()),
    unsavedWords: () => uniqueParts([preservedWords, ...[...leaving.values()].map(pane => pane.words())]),
    rememberUnsavedWords(words) {
      if (disposed) return;
      preservedWords = uniqueParts([preservedWords, words]);
    },
    saveAll: async () => (await Promise.all([...leaving.values()].map(pane => pane.saveAll()))).every(Boolean),
    settlePane: async paneId => {
      const pane = leaving.get(paneId);
      return !pane || (await pane.saveAll() && !pane.blocks());
    },
    discardPane: paneId => leaving.get(paneId)?.discard(),
    setActivePane(paneId) {
      if (!disposed) activePane = paneId;
    },
    register(nextHandler) {
      if (disposed) return () => {};
      handler = nextHandler;
      const queued = pending;
      pending = [];
      for (const value of queued) nextHandler(value.noteId, value.options);
      return () => {
        if (handler === nextHandler) handler = null;
      };
    },
    registerRename(nextHandler) {
      if (disposed) return () => {};
      renameHandlers.add(nextHandler);
      return () => {
        renameHandlers.delete(nextHandler);
      };
    },
    registerClose(nextHandler) {
      if (disposed) return () => {};
      closeHandlers.add(nextHandler);
      return () => {
        closeHandlers.delete(nextHandler);
      };
    },
    registerDismissDetails(paneId, nextHandler) {
      if (disposed) return () => {};
      dismissDetailsHandlers.set(paneId, nextHandler);
      return () => {
        if (dismissDetailsHandlers.get(paneId) === nextHandler) dismissDetailsHandlers.delete(paneId);
      };
    },
    registerShowHistory(paneId, nextHandler) {
      if (disposed) return () => {};
      showHistoryHandlers.set(paneId, nextHandler);
      return () => {
        if (showHistoryHandlers.get(paneId) === nextHandler) showHistoryHandlers.delete(paneId);
      };
    },
    dispose() {
      disposed = true;
      handler = null;
      pending = [];
      renameHandlers.clear();
      closeHandlers.clear();
      dismissDetailsHandlers.clear();
      showHistoryHandlers.clear();
      preservedWords = '';
    },
  };
}

export const NoteNavigationContext = createContext<NoteNavigationController | undefined>(undefined);

export function useNoteNavigation() {
  return useContext(NoteNavigationContext);
}
