import { Button, Text, UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { SaveState } from './noteSaver';

interface Props { fresh: boolean; dirty: boolean; state?: SaveState; /** A line of its own tells about the connection and offers the next try. */ offline?: boolean; kept?: boolean; automatic: boolean; disabled: boolean; onSave: () => void }

/** The state of the note in words. A colour appears only when the text is nowhere but on the screen. */
export function SaveStatus({ fresh, dirty, state, offline = false, kept = true, automatic, disabled, onSave }: Props) {
  const { t } = useTranslation();
  if (state === 'failed' && automatic && !offline) return <UnstyledButton className="note-save-status" data-state="failed" data-unkept={!kept || undefined} onClick={onSave}>{t('Not saved · Try again')}</UnstyledButton>;
  if (!automatic && state !== 'saving' && state !== 'refused') return <Button size="compact-sm" variant="default" className="note-save-button" disabled={disabled || !dirty} onMouseDown={event => event.preventDefault()} onClick={onSave}>{t('Save')}</Button>;
  if (fresh && !dirty && !state) return null;
  return <Text component="span" size="xs" c="dimmed" className="note-save-status" data-state={state ?? (dirty ? 'waiting' : 'saved')} data-unkept={state === 'failed' && !kept || undefined}>
    {state === 'refused' || state === 'failed' ? t('Not saved') : state === 'saving' ? t('Saving…') : dirty ? t('Edited') : t('Saved')}
  </Text>;
}
