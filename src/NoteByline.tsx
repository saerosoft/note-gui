import { Fragment } from 'react';
import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useShortDateTime } from './dateTime';
import type { Note } from './model';
import type { NoteFact } from './host';

/** Who changed the note last and when, and only what is out of the ordinary. */
export function NoteByline({ note, restricted, facts }: { note: Note; restricted?: string; facts: NoteFact[] }) {
  const { t } = useTranslation();
  const short = useShortDateTime();
  const changed = !note.updatedAt ? t('New note')
    : note.editorName ? t('{{name}} changed this {{date}}', { name: note.editorName, date: short(note.updatedAt) }) : t('Changed {{date}}', { date: short(note.updatedAt) });
  return <Text size="xs" c="dimmed" className="note-byline">{[changed, restricted, ...facts].filter(fact => fact !== undefined && fact !== '').map((fact, index) => <Fragment key={index}>{index > 0 && ' · '}{typeof fact === 'object' ? <button type="button" onClick={fact.onSelect}>{fact.text}</button> : fact}</Fragment>)}</Text>;
}
