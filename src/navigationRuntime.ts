import { createContext, useContext } from 'react';
import type { NoteOpenOptions } from './host';

export type WorkspaceOpenNoteHandler = (noteId: string, options?: NoteOpenOptions) => void;

export interface NoteNavigationController {
  openNote: (noteId: string, options?: NoteOpenOptions) => void;
  register: (handler: WorkspaceOpenNoteHandler) => () => void;
  dispose: () => void;
}

export function createNavigationController(): NoteNavigationController {
  let disposed = false;
  let handler: WorkspaceOpenNoteHandler | null = null;
  let pending: { noteId: string; options?: NoteOpenOptions } | null = null;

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
    dispose() {
      disposed = true;
      handler = null;
      pending = null;
    },
  };
}

export const NoteNavigationContext = createContext<NoteNavigationController | undefined>(undefined);

export function useNoteNavigation() {
  return useContext(NoteNavigationContext);
}
