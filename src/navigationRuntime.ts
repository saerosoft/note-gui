import { createContext, useContext } from 'react';
import type { NoteOpenOptions } from './host';

export type WorkspaceOpenNoteHandler = (noteId: string, options?: NoteOpenOptions) => void;
export type WorkspaceCloseNoteHandler = (noteId: string) => void;
export type PaneDismissDetailsHandler = () => boolean;
export interface PaneLeaving { blocks: () => boolean; saveAll: () => Promise<boolean> }

export interface NoteNavigationController {
  openNote: (noteId: string, options?: NoteOpenOptions) => void;
  closeNote: (noteId: string) => void;
  dismissNoteDetails: () => boolean;
  setActivePane: (paneId: string) => void;
  registerLeaving: (paneId: string, pane: PaneLeaving) => () => void;
  blocksLeaving: () => boolean;
  saveAll: () => Promise<boolean>;
  register: (handler: WorkspaceOpenNoteHandler) => () => void;
  registerClose: (handler: WorkspaceCloseNoteHandler) => () => void;
  registerDismissDetails: (paneId: string, handler: PaneDismissDetailsHandler) => () => void;
  dispose: () => void;
}

export function createNavigationController(): NoteNavigationController {
  let disposed = false;
  let activePane = 'Left';
  let handler: WorkspaceOpenNoteHandler | null = null;
  let pending: { noteId: string; options?: NoteOpenOptions } | null = null;
  const closeHandlers = new Set<WorkspaceCloseNoteHandler>();
  const dismissDetailsHandlers = new Map<string, PaneDismissDetailsHandler>();
  const leaving = new Map<string, PaneLeaving>();

  return {
    openNote(noteId, options) {
      if (disposed) return;
      const trimmed = noteId.trim();
      if (!trimmed) return;
      if (handler) {
        handler(trimmed, options);
      } else {
        pending = { noteId: trimmed, options };
      }
    },
    closeNote(noteId) {
      if (disposed) return;
      const trimmed = noteId.trim();
      if (!trimmed) return;
      if (pending?.noteId === trimmed) pending = null;
      for (const listener of [...closeHandlers]) {
        listener(trimmed);
      }
    },
    dismissNoteDetails() {
      if (disposed) return false;
      return dismissDetailsHandlers.get(activePane)?.() ?? false;
    },
    registerLeaving(paneId, pane) {
      leaving.set(paneId, pane);
      return () => { if (leaving.get(paneId) === pane) leaving.delete(paneId); };
    },
    blocksLeaving: () => [...leaving.values()].some(pane => pane.blocks()),
    saveAll: async () => (await Promise.all([...leaving.values()].map(pane => pane.saveAll()))).every(Boolean),
    setActivePane(paneId) {
      if (!disposed) activePane = paneId;
    },
    register(nextHandler) {
      if (disposed) return () => {};
      handler = nextHandler;
      if (pending) {
        const queued = pending;
        pending = null;
        nextHandler(queued.noteId, queued.options);
      }
      return () => {
        if (handler === nextHandler) handler = null;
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
    dispose() {
      disposed = true;
      handler = null;
      pending = null;
      closeHandlers.clear();
      dismissDetailsHandlers.clear();
    },
  };
}

export const NoteNavigationContext = createContext<NoteNavigationController | undefined>(undefined);

export function useNoteNavigation() {
  return useContext(NoteNavigationContext);
}
