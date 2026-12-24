import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ActionIcon } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

/** A picture over the whole page. A click beside it, the cross and Escape close it. */
export function PictureViewer({ src, name, onClose }: { src: string; name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  useEffect(() => {
    dialog.current?.querySelector('button')?.focus({ preventScroll: true });
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Tab') event.preventDefault();
      if (event.key !== 'Escape') return;
      event.preventDefault(); event.stopPropagation(); close.current();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);
  return createPortal(<div ref={dialog} className="note-picture-viewer" role="dialog" aria-modal="true" aria-label={name || t('Image')} onClick={event => { event.stopPropagation(); if (!(event.target instanceof HTMLImageElement)) onClose(); }}>
    <img src={src} alt={name}/>
    <ActionIcon variant="default" size={44} radius="xl" aria-label={t('Close')}><IconX size={20}/></ActionIcon>
  </div>, document.body);
}
