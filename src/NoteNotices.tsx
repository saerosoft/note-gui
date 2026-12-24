import { Alert, Button, Group, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from './access';

interface Props { refused: boolean; joined?: boolean; copied: string; onCopy: () => void; onJoinedRead: () => void }

/** What the writer has to know about the text on the screen. */
export function NoteNotices({ refused, joined, copied, onCopy, onJoinedRead }: Props) {
  const { t } = useTranslation();
  // Nothing to do here, so it goes away by itself.
  useEffect(() => {
    if (joined !== false) return;
    const timer = setTimeout(onJoinedRead, 6_000);
    return () => clearTimeout(timer);
  }, [joined]);
  if (refused) return <Alert color="yellow" role="alert" radius={0} className="note-notice">
    <Group gap="xs"><Text size="sm">{t('You can no longer edit this note. Your last changes are not saved; copy them to keep them.')}</Text><Button size="compact-sm" variant="default" onClick={onCopy}>{t('Copy unsaved text')}</Button></Group>
    {copied && <Text size="sm" role="status">{copied}</Text>}
  </Alert>;
  if (joined === undefined) return null;
  return <Alert color={joined ? 'yellow' : 'gray'} role="status" radius={0} className="note-notice" withCloseButton closeButtonLabel={t('Close')} onClose={onJoinedRead}>
    <Text size="sm">{joined ? t('Somebody changed the same paragraph. Both texts are kept, one below the other; delete what you do not need.') : t('What somebody else changed is now part of this text.')}</Text>
  </Alert>;
}

/** The note that was asked for cannot be shown. */
export function MissingNote({ failure, onRetry, onBack }: { failure: Error; onRetry: () => void; onBack?: () => void }) {
  const { t } = useTranslation();
  const gone = failure instanceof ApiError && ['NOT_FOUND', 'FORBIDDEN', 'ACCESS_DENIED'].includes(failure.code);
  return <div className="empty" role="alert">
    <h2>{gone ? t('This note is not here') : t('The note could not be opened')}</h2>
    <p>{gone ? t('It was deleted, or it is not shared with you.') : t('Check the connection. The note opens as soon as it is back.')}</p>
    <Group gap="xs">
      {!gone && <Button size="compact-md" variant="default" onClick={onRetry}>{t('Try again')}</Button>}
      {onBack && <Button size="compact-md" variant="subtle" color="gray" onClick={onBack}>{t('Back')}</Button>}
    </Group>
  </div>;
}

export function LoadingNote() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setShown(true), 200); return () => clearTimeout(timer); }, []);
  return <div className="note-loading" role="status" aria-label={t('Opening the note')}>{shown && [40, 92, 100, 84, 96, 60].map((width, index) => <span key={index} style={{ width: `${width}%` }}/>)}</div>;
}
