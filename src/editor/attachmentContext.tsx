import { createContext, useContext } from 'react';
import type { NoteCoreApi } from '../model';
import { useNoteCore } from '../hostRuntime';

export interface AttachmentContextValue {
  api: NoteCoreApi;
  noteId: string;
  editable: boolean;
  liveFileIds?: ReadonlySet<string> | null;
  /** Takes a file out of the note, with a chance to undo it. Missing when the person may not. */
  removeFile?: (file: { id: string; name: string }) => void;
}

export const AttachmentContext = createContext<AttachmentContextValue | null>(null);
export function useAttachments() {
  const value = useContext(AttachmentContext);
  const guarded = useNoteCore(value?.api);
  if (!value || !guarded) throw new Error('Missing pane attachment context');
  // The pane adds its limits and its own files to the guarded client; anything else is replaced by the guarded client.
  const api = Object.prototype.isPrototypeOf.call(guarded, value.api) ? value.api : guarded;
  return { ...value, api };
}
