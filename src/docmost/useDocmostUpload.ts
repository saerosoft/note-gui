import { useAtomValue } from 'jotai';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { pageEditorAtom } from '../vendor/docmost/client/features/editor/atoms/editor-atoms';
import { useAttachments } from '../editor/attachmentContext';
import { insertFiles } from '../editor/insertFiles';
import { useNoteAccess } from '../hostRuntime';

export function useDocmostUpload() {
  const { t } = useTranslation();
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
    await insertFiles(editor, files, null, {
      upload: file => api.upload(noteId, file),
      wanted: () => alive.current,
      onUploaded: notifyFileUploaded,
      onRefused: messages => reportUploadError?.(messages.join('\n')),
      uploading: name => t('Uploading {{name}}…', { name }),
    });
    if (alive.current) setBusy(false);
  }
  return { upload, busy };
}
