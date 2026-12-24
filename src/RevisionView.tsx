import { ActionIcon, Button, Checkbox, Text } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { useShortDateTime } from './dateTime';
import { AttachmentContext } from './editor/attachmentContext';
import type { NoteCoreApi } from './model';
import type { RevisionGroup } from './revisionGroups';
import { HistoryEditor } from './vendor/docmost/client/features/page-history/components/history-editor';
import { highlightChangesAtom } from './vendor/docmost/client/features/page-history/atoms/history-atoms';
import historyClasses from './vendor/docmost/client/features/page-history/components/css/history.module.css';

export type RevisionPair = Pick<RevisionGroup, 'current' | 'previous'>;
interface Props { api: NoteCoreApi; noteId: string; revision: RevisionPair; onRestore?: () => void; onClose: () => void }

/** An earlier version in the place of the text, as it looked, with the changes marked. */
export function RevisionView({ api, noteId, revision: { current, previous }, onRestore, onClose }: Props) {
  const { t } = useTranslation();
  const short = useShortDateTime();
  const [marked, setMarked] = useAtom(highlightChangesAtom);
  return <section className="note-revision-view" aria-label={t('Version of {{date}}', { date: short(current.createdAt) })}>
    <div className="note-revision-bar">
      <Text size="sm" fw={600} truncate>{short(current.createdAt)}{current.editorName && ` · ${current.editorName}`}</Text>
      {previous && <Checkbox size="xs" color="dark" label={t('Mark changes')} checked={marked} onChange={event => setMarked(event.currentTarget.checked)}/>}
      {onRestore && <Button size="compact-sm" variant="default" onClick={onRestore}>{t('Restore this version')}</Button>}
      <ActionIcon variant="subtle" color="gray" aria-label={t('Back to the note')} onClick={onClose}><IconX size={18} stroke={1.6}/></ActionIcon>
    </div>
    <div className="note-revision-text" data-print><div className={historyClasses.historyEditor}>
      <AttachmentContext.Provider value={{ api, noteId, editable: false }}>
        <HistoryEditor key={current.id} title={current.title} content={current.bodyJson} previousContent={previous?.bodyJson}/>
      </AttachmentContext.Provider>
    </div></div>
  </section>;
}
