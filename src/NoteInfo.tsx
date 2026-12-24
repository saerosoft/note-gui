import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNoteHost } from './hostRuntime';

/** One part of the "Info" tab; it reads its data when it is opened for the first time. */
export function InfoSection({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(open);
  const [visited, setVisited] = useState(open);
  useEffect(() => { if (open) { setOpened(true); setVisited(true); } }, [open]);
  return <details className="note-info-section" open={opened} onToggle={event => { setOpened(event.currentTarget.open); if (event.currentTarget.open) setVisited(true); }}>
    <summary>{title}</summary>
    {visited && <div>{children}</div>}
  </details>;
}

/** A place on the page that the host fills. */
function HostPlace({ mount, spaceId, noteId, className, label }: { mount?: (container: HTMLElement, note: { spaceId: string; noteId: string }) => () => void; spaceId: string; noteId: string; className: string; label?: string }) {
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => mount?.(place.current!, { spaceId, noteId }), [mount, spaceId, noteId]);
  return mount ? <div ref={place} className={className} aria-label={label}/> : null;
}

/** What only the host knows about the note. */
export function HostInfo({ spaceId, noteId }: { spaceId: string; noteId: string }) {
  const { t } = useTranslation();
  return <HostPlace mount={useNoteHost().noteActions?.mountInfo} spaceId={spaceId} noteId={noteId} className="note-host-info" label={t('About this note')}/>;
}

/** What the host shows below the text, for example knowledge that it collected for the note. */
export function HostBelow({ spaceId, noteId }: { spaceId: string; noteId: string }) {
  return <HostPlace mount={useNoteHost().noteActions?.mountBelow} spaceId={spaceId} noteId={noteId} className="note-host-below"/>;
}
