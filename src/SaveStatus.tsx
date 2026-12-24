import { Button, Text, UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { SaveState } from './noteSaver';

interface Props { fresh: boolean; dirty: boolean; state?: SaveState; automatic: boolean; disabled: boolean; onSave: () => void }

/** The state of the note in words. A colour appears only when a save failed. */
export function SaveStatus({ fresh, dirty, state, automatic, disabled, onSave }: Props) {
  const { t } = useTranslation();
  if (state === 'failed' && automatic) return <UnstyledButton className="note-save-status" data-state="failed" onClick={onSave}>{t('Not saved · Try again')}</UnstyledButton>;
  if (!automatic && state !== 'saving' && state !== 'refused') return <Button size="compact-sm" variant="default" className="note-save-button" disabled={disabled || !dirty} onClick={onSave}>{t('Save')}</Button>;
  if (fresh && !dirty && !state) return null;
  return <Text component="span" size="xs" c="dimmed" className="note-save-status" data-state={state ?? (dirty ? 'waiting' : 'saved')}>
    {state === 'refused' ? t('Not saved') : dirty || state === 'saving' ? t('Saving…') : t('Saved')}
  </Text>;
}
