import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../access';
import { useAttachments } from '../editor/attachmentContext';
import { useNoteAccess } from '../hostRuntime';
import { useNearScreen } from '../printing';

export function useAuthorizedFile(fileId: string | null) {
  const access = useNoteAccess();
  const { api } = useAttachments();
  const container = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string>();
  const [size, setSize] = useState<number>();
  const [type, setType] = useState<string>();
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);
  const [visible, setVisible] = useNearScreen(container, Boolean(fileId) && !url && !error);
  const authorized = useRef(true);
  const currentUrl = useRef<string | undefined>(undefined);
  const request = useRef(0);
  function clear() {
    if (currentUrl.current) URL.revokeObjectURL(currentUrl.current);
    currentUrl.current = undefined; setUrl(undefined); setSize(undefined); setError(''); setNotFound(false);
  }
  useEffect(() => {
    authorized.current = true;
    return access.onAccessLost(() => { authorized.current = false; request.current++; clear(); });
  }, [access]);
  useEffect(() => {
    let active = true;
    async function load() {
      const sequence = ++request.current; const epoch = access.generation;
      clear();
      if (!visible || !fileId || !authorized.current) return;
      try {
        const blob = await api.attachment(fileId, 1);
        if (!active || !authorized.current || sequence !== request.current || epoch !== access.generation) return;
        const objectUrl = URL.createObjectURL(blob); currentUrl.current = objectUrl; setUrl(objectUrl); setSize(blob.size); setType(blob.type);
      } catch (failure) {
        if (active && authorized.current && sequence === request.current && epoch === access.generation) {
          setNotFound(failure instanceof ApiError && failure.code === 'NOT_FOUND');
          setError((failure as Error).message);
        }
      }
    }
    void load();
    const stop = access.onAccessRefresh(load);
    return () => { active = false; request.current++; stop(); if (currentUrl.current) URL.revokeObjectURL(currentUrl.current); currentUrl.current = undefined; };
  }, [api, fileId, visible, access]);
  return { container, url, size, type, error, notFound, visible, load: () => setVisible(true) };
}
