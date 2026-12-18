import { useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { pageEditorAtom } from '../vendor/docmost/client/features/editor/atoms/editor-atoms';
import { useAttachments } from '../editor/attachmentContext';
import { continueAfterInsertedBlock } from '../editor/continueAfterInsertedBlock';
import { useNoteAccess } from '../hostRuntime';

export function useDocmostUpload() {
  const { onAccessLost } = useNoteAccess();
  const { api, noteId, editable, notifyFileUploaded, reportUploadError } = useAttachments();
  const editor = useAtomValue(pageEditorAtom);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const stop = onAccessLost(() => { alive.current = false; setBusy(false); });
    return () => { alive.current = false; stop(); };
  }, []);

  async function upload(files: File[]) {
    if (!editor || !editable || !editor.isEditable || !alive.current || busy) return;
    setBusy(true); reportUploadError?.('');
    // A refused file is reported by name and does not stop the files picked after it.
    const refused: string[] = [];
    try {
      for (const file of files) {
        if (!alive.current || editor.isDestroyed || !editor.isEditable) return;
        let attachment;
        try { attachment = await api.upload(noteId, file); }
        catch (failure) { refused.push(`${file.name}: ${(failure as Error).message}`); continue; }
        if (!alive.current || editor.isDestroyed || !editor.isEditable) return;
        notifyFileUploaded?.(attachment.attachmentId);
        const image = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type);
        editor.chain().focus().insertContent({ type: image ? 'image' : 'attachment', attrs: { fileId: attachment.attachmentId, title: file.name, alt: file.name } }).command(continueAfterInsertedBlock).run();
      }
    } finally {
      if (alive.current) { setBusy(false); reportUploadError?.(refused.join('\n')); }
    }
  }
  return { upload, busy };
}
