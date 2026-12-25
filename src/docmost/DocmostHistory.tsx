import { Badge, Box, Button, Group, Modal, Paper, Stack, Switch, Text } from '@mantine/core';
import type { JSONContent } from '@tiptap/core';
import { diffLines } from 'diff';
import { useAtom, useAtomValue } from 'jotai';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { NoteCoreApi, Page, Revision } from '../model';
import { AttachmentContext } from '../editor/attachmentContext';
import HistoryList from '../vendor/docmost/client/features/page-history/components/history-list';
import { HistoryEditor } from '../vendor/docmost/client/features/page-history/components/history-editor';
import { activeHistoryIdAtom, comparePairAtom, diffCountsAtom, highlightChangesAtom } from '../vendor/docmost/client/features/page-history/atoms/history-atoms';

interface Props {
  api: NoteCoreApi;
  noteId: string;
  currentRevision?: number;
  currentTitle?: string;
  history: Page<Revision>;
  busy: boolean;
  canRestore: boolean;
  onRestore: (revision: Revision) => void;
  onLoadMore: () => void;
}

export interface CompactDiffLine {
  kind: 'add' | 'remove' | 'context' | 'ellipsis';
  text: string;
}

export interface CompactDiffSummary {
  lines: CompactDiffLine[];
  addedCount: number;
  removedCount: number;
  hiddenChangedCount: number;
  isInitial: boolean;
}

const MAX_REPRESENTATIVE_CHANGED_LINES = 12;
const MAX_INITIAL_PREVIEW_LINES = 4;

export function extractRevisionPlainLines(node: JSONContent | undefined): string[] {
  if (!node || typeof node !== 'object') return [];
  const type = typeof node.type === 'string' ? node.type : '';
  const children = Array.isArray(node.content) ? node.content : [];

  const collectInline = (item: JSONContent): string => {
    if (typeof item.text === 'string') return item.text;
    if (item.type === 'hardBreak') return '\n';
    if (item.type === 'attachment' || item.type === 'image') {
      const label = typeof item.attrs?.title === 'string' && item.attrs.title.trim()
        ? item.attrs.title.trim()
        : item.type;
      return `[${label}]`;
    }
    if (Array.isArray(item.content)) {
      return item.content.map(collectInline).join('');
    }
    return '';
  };

  if (type === 'paragraph' || type === 'heading') {
    const prefix = type === 'heading'
      ? `${'#'.repeat(Math.min(Math.max(Number(node.attrs?.level ?? 1), 1), 6))} `
      : '';
    const text = collectInline(node);
    return text.split('\n').map(line => `${prefix}${line}`.trimEnd()).filter(line => line.trim().length > 0);
  }
  if (type === 'codeBlock') {
    return collectInline(node).split('\n').map(line => line.trimEnd()).filter(line => line.trim().length > 0);
  }
  if (type === 'tableRow') {
    const cells = children.map(cell => extractRevisionPlainLines(cell).join(' ').trim());
    return cells.some(Boolean) ? [`| ${cells.join(' | ')} |`] : [];
  }
  if (type === 'taskItem') {
    const mark = node.attrs?.checked ? 'x' : ' ';
    const inner = children.flatMap(extractRevisionPlainLines);
    return inner.length > 0 ? [`- [${mark}] ${inner.join(' ')}`] : [];
  }
  if (type === 'listItem') {
    const inner = children.flatMap(extractRevisionPlainLines);
    return inner.length > 0 ? [`- ${inner.join(' ')}`] : [];
  }
  if (type === 'attachment' || type === 'image' || type === 'mermaid' || type === 'drawio' || type === 'excalidraw') {
    const label = typeof node.attrs?.title === 'string' && node.attrs.title.trim()
      ? node.attrs.title.trim()
      : type;
    return [`[${label}]`];
  }
  if (type === 'horizontalRule') {
    return ['---'];
  }
  return children.flatMap(extractRevisionPlainLines);
}

export function buildCompactRevisionDiff(current: Revision, previous?: Revision): CompactDiffSummary {
  const currentLines = extractRevisionPlainLines(current.bodyJson);
  if (!previous) {
    const preview = currentLines.slice(0, MAX_INITIAL_PREVIEW_LINES).map(text => ({
      kind: 'context' as const,
      text: text.length > 140 ? `${text.slice(0, 140)}…` : text,
    }));
    const hidden = Math.max(0, currentLines.length - MAX_INITIAL_PREVIEW_LINES);
    return {
      lines: preview,
      addedCount: currentLines.length,
      removedCount: 0,
      hiddenChangedCount: hidden,
      isInitial: true,
    };
  }

  const prevLines = extractRevisionPlainLines(previous.bodyJson);
  const parts = diffLines(prevLines.join('\n'), currentLines.join('\n'));
  const lines: CompactDiffLine[] = [];
  let addedCount = 0;
  let removedCount = 0;
  let shownChanged = 0;
  let hiddenChangedCount = 0;

  if (previous.title !== current.title) {
    removedCount += 1;
    addedCount += 1;
    lines.push({ kind: 'remove', text: previous.title });
    lines.push({ kind: 'add', text: current.title });
    shownChanged += 2;
  }

  let hasEmittedChange = shownChanged > 0;
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    const rawLines = part.value.replace(/\n$/, '').split('\n').filter(line => line.length > 0);
    if (part.added || part.removed) {
      const kind = part.added ? 'add' : 'remove';
      if (part.added) addedCount += rawLines.length;
      else removedCount += rawLines.length;

      for (const line of rawLines) {
        if (shownChanged < MAX_REPRESENTATIVE_CHANGED_LINES) {
          lines.push({ kind, text: line.length > 160 ? `${line.slice(0, 160)}…` : line });
          shownChanged += 1;
          hasEmittedChange = true;
        } else {
          hiddenChangedCount += 1;
        }
      }
    } else if (rawLines.length > 0 && shownChanged < MAX_REPRESENTATIVE_CHANGED_LINES) {
      const nextIsChange = Boolean(parts[i + 1]?.added || parts[i + 1]?.removed);
      if (hasEmittedChange && nextIsChange) {
        if (rawLines.length <= 2) {
          for (const ctxLine of rawLines) {
            lines.push({ kind: 'context', text: ctxLine.length > 140 ? `${ctxLine.slice(0, 140)}…` : ctxLine });
          }
        } else {
          lines.push({ kind: 'ellipsis', text: '…' });
          const last = rawLines[rawLines.length - 1];
          lines.push({ kind: 'context', text: last.length > 140 ? `${last.slice(0, 140)}…` : last });
        }
      } else if (!hasEmittedChange && nextIsChange) {
        const last = rawLines[rawLines.length - 1];
        lines.push({ kind: 'context', text: last.length > 140 ? `${last.slice(0, 140)}…` : last });
      }
    }
  }

  return {
    lines,
    addedCount,
    removedCount,
    hiddenChangedCount,
    isInitial: false,
  };
}

export function DocmostHistory({ api, noteId, currentRevision, currentTitle, history, busy, canRestore, onRestore, onLoadMore }: Props) {
  const { t } = useTranslation();
  const active = useAtomValue(activeHistoryIdAtom);
  const pair = useAtomValue(comparePairAtom);
  const counts = useAtomValue(diffCountsAtom);
  const [highlight, setHighlight] = useAtom(highlightChangesAtom);
  const [detailOpen, setDetailOpen] = useState(false);

  useEffect(() => {
    setDetailOpen(false);
  }, [noteId]);

  const index = history.items.findIndex(item => item.id === active);
  const current = pair ? history.items.find(item => item.id === pair.newerId) : history.items[index < 0 ? 0 : index];
  const previous = pair ? history.items.find(item => item.id === pair.olderId) : history.items[(index < 0 ? 0 : index) + 1];

  const compactDiff = useMemo(
    () => (current ? buildCompactRevisionDiff(current, previous) : undefined),
    [current, previous],
  );

  const isCurrentVersion = (revision: Revision) =>
    currentRevision !== undefined
    && revision.revision === currentRevision
    && (history.items.length >= 2 || (currentTitle !== undefined && revision.title === currentTitle));

  return <AttachmentContext.Provider value={{ api, noteId, editable: false }}>
    <HistoryList pageId={noteId} currentRevision={currentRevision} currentTitle={currentTitle} historyItems={history.items} isLoading={busy} hasNextPage={history.nextCursor !== null} fetchNextPage={onLoadMore} canRestore={canRestore}
      confirmRestore={id => { const revision = history.items.find(item => item.id === id); if (canRestore && revision && !isCurrentVersion(revision)) onRestore(revision); }}/>
    {current && compactDiff && <>
      {(current.presentation?.bodyOrigin ?? current.bodyOrigin) === 'LEGACY_UNCLASSIFIED' && <p className="legacy-body-notice">{t('This version is an existing body whose authorship classification needs review. Restoring keeps both the source and its authorship classification.')}</p>}
      <Paper withBorder p="xs" mt="sm" radius="md" className="note-history-diff-card">
        <Group justify="space-between" gap="xs" wrap="nowrap" mb="xs">
          <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
            <Text size="xs" fw={600} truncate>
              {compactDiff.isInitial ? t('Initial version preview') : t('Representative changes')}
            </Text>
            {!compactDiff.isInitial && (
              <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
                {`+${compactDiff.addedCount} / -${compactDiff.removedCount}`}
              </Badge>
            )}
          </Group>
          <Button size="compact-xs" variant="light" onClick={() => setDetailOpen(true)} style={{ flexShrink: 0 }}>
            {t('View details')}
          </Button>
        </Group>

        {compactDiff.lines.length === 0 ? (
          <Text size="xs" c="dimmed">
            {t('No text changes from previous version')}
          </Text>
        ) : (
          <Stack gap={2} role="region" aria-label={t('Representative changes')}>
            {compactDiff.lines.map((line, lineIdx) => (
              <Box
                key={`${lineIdx}:${line.kind}`}
                component="div"
                style={{
                  fontFamily: 'var(--mantine-font-family-monospace, ui-monospace, monospace)',
                  fontSize: '11.5px',
                  lineHeight: 1.45,
                  padding: '2px 6px',
                  borderRadius: '4px',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  backgroundColor: line.kind === 'add'
                    ? 'rgba(16, 185, 129, 0.12)'
                    : line.kind === 'remove'
                    ? 'rgba(239, 68, 68, 0.12)'
                    : 'transparent',
                  color: line.kind === 'add'
                    ? 'var(--mantine-color-teal-8, #047857)'
                    : line.kind === 'remove'
                    ? 'var(--mantine-color-red-8, #b91c1c)'
                    : 'var(--mantine-color-dimmed)',
                }}>
                {line.kind === 'add' ? `+ ${line.text}` : line.kind === 'remove' ? `- ${line.text}` : line.text}
              </Box>
            ))}
            {compactDiff.hiddenChangedCount > 0 && (
              <Text size="xs" c="dimmed" mt={4}>
                {compactDiff.isInitial
                  ? t('… {{count}} more lines', { count: compactDiff.hiddenChangedCount })
                  : t('… {{count}} more changed lines', { count: compactDiff.hiddenChangedCount })}
              </Text>
            )}
          </Stack>
        )}
      </Paper>

      <Modal
        opened={detailOpen}
        onClose={() => setDetailOpen(false)}
        size="xl"
        title={t('Version {{revision}} · {{title}}', { revision: current.revision, title: current.title })}
        centered
        zIndex={1300}
        styles={{
          inner: { inset: 0, left: 0, right: 0, padding: '16px' },
          content: { width: '100%', maxWidth: 'min(860px, calc(100vw - 32px))' },
          body: { maxHeight: '78vh', overflowY: 'auto' },
        }}
      >
        <Group justify="space-between" mb="sm">
          <Switch label={t('Show changes')} checked={highlight} onChange={event => setHighlight(event.currentTarget.checked)}/>
          {counts && <Text size="xs">{t('Added {{added}} · Deleted {{deleted}}', { added: counts.added, deleted: counts.deleted })}</Text>}
        </Group>
        {detailOpen && (
          <HistoryEditor title={current.title} content={current.bodyJson} previousContent={previous?.bodyJson}/>
        )}
      </Modal>
    </>}
  </AttachmentContext.Provider>;
}
