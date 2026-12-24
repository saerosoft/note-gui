import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useShortDateTime } from './dateTime';
import type { Note } from './model';

/** Who changed the note last and when, and only what is out of the ordinary. */
export function NoteByline({ note, restricted, facts }: { note: Note; restricted?: string; facts: string[] }) {
  const { t } = useTranslation();
  const short = useShortDateTime();
  const changed = !note.updatedAt ? t('New note')
    : note.editorName ? t('{{name}} changed this {{date}}', { name: note.editorName, date: short(note.updatedAt) }) : t('Changed {{date}}', { date: short(note.updatedAt) });
  return <Text size="xs" c="dimmed" className="note-byline">{[changed, restricted, ...facts].filter(Boolean).join(' · ')}</Text>;
}
