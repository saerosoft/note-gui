import { Group, Switch, Text } from '@mantine/core';
import { useAtom, useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import type { NoteCoreApi, Page, Revision } from '../model';
import { AttachmentContext } from '../editor/attachmentContext';
import HistoryList from '../vendor/docmost/client/features/page-history/components/history-list';
import { HistoryEditor } from '../vendor/docmost/client/features/page-history/components/history-editor';
import { activeHistoryIdAtom, comparePairAtom, diffCountsAtom, highlightChangesAtom } from '../vendor/docmost/client/features/page-history/atoms/history-atoms';

interface Props {
  api: NoteCoreApi;
  noteId: string;
  history: Page<Revision>;
  busy: boolean;
  canRestore: boolean;
  onRestore: (revision: Revision) => void;
  onLoadMore: () => void;
}
export function DocmostHistory({ api, noteId, history, busy, canRestore, onRestore, onLoadMore }: Props) {
  const { t } = useTranslation();
  const active = useAtomValue(activeHistoryIdAtom);
  const pair = useAtomValue(comparePairAtom);
  const counts = useAtomValue(diffCountsAtom);
  const [highlight, setHighlight] = useAtom(highlightChangesAtom);
  const index = history.items.findIndex(item => item.id === active);
  const current = pair ? history.items.find(item => item.id === pair.newerId) : history.items[index < 0 ? 0 : index];
  const previous = pair ? history.items.find(item => item.id === pair.olderId) : history.items[(index < 0 ? 0 : index) + 1];
  return <AttachmentContext.Provider value={{ api, noteId, editable: false }}>
    <HistoryList pageId={noteId} historyItems={history.items} isLoading={busy} hasNextPage={history.nextCursor !== null} fetchNextPage={onLoadMore} canRestore={canRestore}
      confirmRestore={id => { const revision = history.items.find(item => item.id === id); if (canRestore && revision) onRestore(revision); }}/>
    {current && <>
       {(current.presentation?.bodyOrigin ?? current.bodyOrigin) === 'LEGACY_UNCLASSIFIED' && <p className="legacy-body-notice">{t('This version is an existing body whose authorship classification needs review. Restoring keeps both the source and its authorship classification.')}</p>}
      <Group justify="space-between" my="sm"><Switch label={t('Show changes')} checked={highlight} onChange={event => setHighlight(event.currentTarget.checked)}/>
        {counts && <Text size="xs">{t('Added {{added}} · Deleted {{deleted}}', { added: counts.added, deleted: counts.deleted })}</Text>}
      </Group>
      <HistoryEditor title={current.title} content={current.bodyJson} previousContent={previous?.bodyJson}/>
    </>}
  </AttachmentContext.Provider>;
}
