import { createContext, useContext } from 'react';
import type { NoteCoreApi } from '../model';
import { useNoteCore } from '../hostRuntime';

export interface AttachmentContextValue {
  api: NoteCoreApi;
  noteId: string;
  editable: boolean;
  liveFileIds?: ReadonlySet<string> | null;
  notifyFileUploaded?: (fileId: string) => void;
  reportUploadError?: (message: string) => void;
}

export const AttachmentContext = createContext<AttachmentContextValue | null>(null);
export function useAttachments() {
  const value = useContext(AttachmentContext);
  const api = useNoteCore(value?.api);
  if (!value || !api) throw new Error('Missing pane attachment context');
  return { ...value, api };
}
