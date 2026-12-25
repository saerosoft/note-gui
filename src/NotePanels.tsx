import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Tabs, Text, UnstyledButton } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';
import CommentListWithTabs from './vendor/docmost/client/features/comment/components/comment-list-with-tabs';
import { DocmostHistory } from './docmost/DocmostHistory';
import { NoteProperties, type PropertyDraft } from './NoteProperties';
import { NoteRelations } from './NoteRelations';
import { NoteAttachments } from './NoteAttachments';
import type { AddComment, CommentPage, Note, NoteCoreApi, Page, Revision } from './model';
import { useNoteAccess, useRelations, useNoteAssociations } from './hostRuntime';
import { NoteAssociations } from './NoteAssociations';
import { ask } from './ask';
import type { RemovedFile } from './useFileRemoval';
import { useShortDateTime } from './dateTime';
import { HostInfo, InfoSection } from './NoteInfo';
import { groupRevisions } from './revisionGroups';
import type { RevisionPair } from './RevisionView';

export type NotePanel = 'comments' | 'history' | 'properties' | 'relations' | 'attachments' | 'associations' | 'sources' | 'outline';
export interface CommentDraft { body: string; busy: boolean; error?: string; pending?: { noteId: string; input: AddComment } }
interface Props { api: NoteCoreApi; removedFile?: string; onRemoveFile?: (file: RemovedFile) => void; note: Note; dirty: boolean; /** Saves the text of now; null when that failed. */ stored?: () => Promise<number | null>; panel?: NotePanel; panelVisible?: boolean; onPanelChange?: (panel: NotePanel) => void; isCurrent?: () => boolean; commentDraft?: CommentDraft; onCommentDraftChange?: (transform: (draft: CommentDraft) => CommentDraft) => void; propertyDraft?: PropertyDraft; onPropertyDraftChange?: (transform: (draft: PropertyDraft) => PropertyDraft) => void; onRestore: (note: Note) => void; onOpen: (id: string) => void; onRevision: (note: Note) => void;
  /** Three tabs: comments, history, info. The versions of one sitting are one entry and open in the place of the text. */
  quiet?: { selected?: string; onSelect: (revision: RevisionPair) => void; knowledge?: ReactNode; outline?: ReactNode } }
export function NotePanels({ api, removedFile, onRemoveFile, note, dirty, stored, panel: selectedPanel, panelVisible = true, onPanelChange, isCurrent, commentDraft: suppliedCommentDraft, onCommentDraftChange, propertyDraft, onPropertyDraftChange, onRestore, onOpen, onRevision, quiet }: Props) {
  const { t } = useTranslation();
  const relations = useRelations();
  const associations = useNoteAssociations();
  const access = useNoteAccess();
  const [localPanel, setLocalPanel] = useState<NotePanel>('comments');
  const panel = selectedPanel || localPanel;
  const [visited, setVisited] = useState<NotePanel[]>([panel]);
  useEffect(() => { setVisited(values => values.includes(panel) ? values : [...values, panel]); }, [panel]);
  function select(value: string | null) {
    if (!value) return;
    const next = value as NotePanel;
    setLocalPanel(next); onPanelChange?.(next);
  }
  const [comments, setComments] = useState<CommentPage>({ items: [], nextCursor: null });
  const revealNewestComment = useRef(false);
  const [newestCommentReveal, setNewestCommentReveal] = useState(0);
  const [history, setHistory] = useState<Page<Revision>>({ items: [], nextCursor: null });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [reload, setReload] = useState(0);
  const [localCommentDraft, setLocalCommentDraft] = useState<CommentDraft>({ body: '', busy: false });
  const commentDraft = suppliedCommentDraft ?? localCommentDraft;
  const updateCommentDraft = onCommentDraftChange ?? setLocalCommentDraft;
  const mounted = useRef(true);
  const commenting = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const ownsTab = isCurrent ?? (() => mounted.current);
  useEffect(() => {
    let alive = true; let sequence = 0;
    async function load() {
      const request = ++sequence;
      setError(''); setBusy(true); setLoaded(false); setComments({ items: [], nextCursor: null }); setHistory({ items: [], nextCursor: null });
      try {
        if (panel === 'comments') {
          const revealing = revealNewestComment.current;
          let value = await api.comments(note.id, null);
          while (revealing && value.nextCursor !== null && alive && request === sequence) {
            const next = await api.comments(note.id, value.nextCursor);
            value = { items: [...value.items, ...next.items].slice(-100), nextCursor: next.nextCursor, total: next.total ?? value.total };
          }
          if (alive && request === sequence) {
            setComments(value);
            if (revealing) { revealNewestComment.current = false; setNewestCommentReveal(count => count + 1); }
          }
        }
        if (panel === 'history') { const value = await api.history(note.id, null); if (alive && request === sequence) setHistory(value); }
        if (alive && request === sequence) { setLoaded(true); if (reload) updateCommentDraft(value => value.error ? { ...value, error: undefined } : value); }
      } catch (failure) { if (alive && request === sequence) setError((failure as Error).message); }
      finally { if (alive && request === sequence) setBusy(false); }
    }
    void load();
    const stop = access.onAccessRefresh(load);
    return () => { alive = false; sequence++; stop(); };
  }, [api, note.id, note.revision, panel, access, reload]);
  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function retryRead() {
    setBusy(true); setError('');
    try { const current = await api.note(note.id); if (ownsTab()) { onRevision(current); setReload(value => value + 1); } }
    catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }
  async function comment(message: string) {
    if (commenting.current || busy || commentDraft.busy || !message.trim()) return false;
    commenting.current = true;
    const previous = commentDraft.pending;
    const request = previous && previous.noteId === note.id && previous.input.body === message
      ? previous : { noteId: note.id, input: { body: message, idempotencyKey: crypto.randomUUID() } };
    updateCommentDraft(value => ({ ...value, pending: request, busy: true, error: undefined }));
    setBusy(true); setError('');
    let committed = false;
    try {
      await api.comment(request.noteId, request.input);
      committed = true;
      if (!ownsTab()) return true;
      updateCommentDraft(value => ({ ...value, pending: undefined, body: value.body === message ? '' : value.body }));
      const current = await api.note(request.noteId);
      if (ownsTab()) { revealNewestComment.current = true; onRevision(current); setReload(value => value + 1); }
    } catch (failure) { updateCommentDraft(value => ({ ...value, error: (failure as Error).message })); }
    finally { commenting.current = false; if (ownsTab()) { setBusy(false); updateCommentDraft(value => ({ ...value, busy: false })); } }
    return committed;
  }
  const short = useShortDateTime();
  const commentList = <CommentListWithTabs comments={comments} canComment={note.canEdit} isLoading={busy || commentDraft.busy} showEmpty={loaded} revealNewest={newestCommentReveal} draft={commentDraft.body} onDraftChange={body => updateCommentDraft(value => ({ ...value, body }))} onSave={comment}
      onLoadMore={() => void perform(async () => { const page = await api.comments(note.id, comments.nextCursor); setComments({ items: [...comments.items, ...page.items].slice(-100), nextCursor: page.nextCursor, total: page.total ?? comments.total }); })}/>;
  async function choose(group: RevisionPair) {
    // The version before the oldest one shown decides what changed in it.
    if (group.previous || history.nextCursor === null) { quiet!.onSelect(group); return; }
    await perform(async () => {
      const page = await api.history(note.id, history.nextCursor);
      const items = [...history.items, ...page.items];
      setHistory({ items, nextCursor: page.nextCursor });
      quiet!.onSelect(groupRevisions(items).find(value => value.current.id === group.current.id) ?? group);
    });
  }
  const failure = error || commentDraft.error;
  const commentCount = comments.total ?? (loaded && panel === 'comments' ? (comments.nextCursor !== null ? `${comments.items.length}+` : comments.items.length) : undefined);
  const commentTab = (
    <Tabs.Tab
      value="comments"
      aria-label={t('Comments')}
      rightSection={commentCount !== undefined ? <Badge size="xs" variant="light" color="gray" aria-hidden="true">{commentCount}</Badge> : undefined}
    >
      {t('Comments')}
    </Tabs.Tab>
  );
  if (quiet) {
    const tab = panel === 'comments' || panel === 'history' || panel === 'outline' ? panel : 'info';
    const groups = groupRevisions(history.items);
    return <aside className="note-panels" aria-label={t('Note details')}>
      <Tabs value={tab} onChange={value => select(value === 'info' ? 'properties' : value)}><Tabs.List aria-label={t('Note detail panels')}>
        {commentTab}<Tabs.Tab value="history">{t('History')}</Tabs.Tab><Tabs.Tab value="info">{t('Info')}</Tabs.Tab><Tabs.Tab value="outline">{t('Outline')}</Tabs.Tab>
      </Tabs.List></Tabs>
      {failure && <p role="alert">{failure} {!busy && !commentDraft.busy && <Button size="compact-xs" variant="subtle" onClick={() => void retryRead()}>{t('Try again')}</Button>}</p>}
      {visited.includes('comments') && <div hidden={tab !== 'comments'} className="note-panel-content">{commentList}</div>}
      {visited.includes('history') && <div hidden={tab !== 'history'} className="note-panel-content note-versions">
        {groups.map((group, index) => <UnstyledButton key={group.current.id} className="note-version" aria-pressed={quiet.selected === group.current.id} onClick={() => void choose(group)}>
          <Text component="span" size="sm" fw={500}>{short(group.current.createdAt)}{index === 0 && <Text component="span" size="xs" c="dimmed"> · {t('Now')}</Text>}</Text>
          <Text component="span" size="xs" c="dimmed">{[group.current.editorName, group.count > 1 && t('saved {{count}} times', { count: group.count })].filter(Boolean).join(' · ')}</Text>
        </UnstyledButton>)}
        {history.nextCursor !== null && <Button size="compact-sm" variant="subtle" color="gray" disabled={busy} onClick={() => void perform(async () => { const page = await api.history(note.id, history.nextCursor); setHistory({ items: [...history.items, ...page.items], nextCursor: page.nextCursor }); })}>{t('Show older versions')}</Button>}
        {loaded && tab === 'history' && !groups.length && <Text size="sm" c="dimmed">{t('No page history saved yet.')}</Text>}
      </div>}
      {tab === 'outline' && <div className="note-panel-content">{quiet.outline}</div>}
      {tab === 'info' || visited.some(value => value !== 'comments' && value !== 'history' && value !== 'outline') ? <div hidden={tab !== 'info'} className="note-panel-content note-info">
        <HostInfo spaceId={note.spaceId} noteId={note.id}/>
        <InfoSection title={t('Properties')} open><NoteProperties api={api} note={note} dirty={dirty} draft={propertyDraft} onDraftChange={onPropertyDraftChange} isCurrent={ownsTab} onRevision={onRevision}/></InfoSection>
        <InfoSection title={t('Files')} open><NoteAttachments api={api} noteId={note.id} revision={note.revision} canEdit={note.canEdit} removed={removedFile} onRemove={onRemoveFile}/></InfoSection>
        {relations && <InfoSection title={t('Relations')} open={panel === 'relations'}><NoteRelations api={api} relations={relations} note={note} panelVisible={panelVisible && tab === 'info'} onOpen={onOpen} onRevision={onRevision}/></InfoSection>}
        {associations && <InfoSection title={t('Note links')} open={panel === 'associations'}><NoteAssociations api={associations} note={note} onOpen={onOpen}/></InfoSection>}
        {quiet.knowledge && <InfoSection title={t('Sources')} open={panel === 'sources'}>{quiet.knowledge}</InfoSection>}
      </div> : null}
    </aside>;
  }
  return <aside className="note-panels" aria-label={t('Note details')}>
    <Tabs value={panel} onChange={select}><Tabs.List aria-label={t('Note detail panels')}>
       {commentTab}<Tabs.Tab value="history">{t('History')}</Tabs.Tab><Tabs.Tab value="properties">{t('Properties')}</Tabs.Tab>{relations && <Tabs.Tab value="relations">{t('Relations')}</Tabs.Tab>}<Tabs.Tab value="attachments">{t('Files')}</Tabs.Tab>{associations && <Tabs.Tab value="associations">{t('Note links')}</Tabs.Tab>}
    </Tabs.List></Tabs>
    {(error || commentDraft.error) && <p role="alert">{error || commentDraft.error}</p>}{busy && <p role="status">{t('Processing…')}</p>}
    {(error || commentDraft.error) && !busy && !commentDraft.busy && <Button variant="subtle" onClick={() => void retryRead()}>{t('Reload note details')}</Button>}
    {visited.includes('comments') && <div hidden={panel !== 'comments'} className="note-panel-content">{commentList}</div>}
    {visited.includes('history') && <div hidden={panel !== 'history'} className="note-panel-content">
      {dirty && <p>{t('Save your current changes before restoring.')}</p>}
      <DocmostHistory api={api} noteId={note.id} currentRevision={note.revision} currentTitle={note.title} history={history} busy={busy || !loaded} canRestore={note.canEdit && loaded && !dirty && !busy}
        onRestore={async revision => { if (await ask({ title: t('Restore version {{revision}} as a new version?', { revision: revision.revision }), confirm: t('Restore') }) !== null) void perform(async () => {
          const current = stored ? await stored() : note.revision;
          if (current !== null) onRestore(await api.restore(note.id, revision.revision, current));
        }); }}
        onLoadMore={() => void perform(async () => { const page = await api.history(note.id, history.nextCursor); setHistory({ items: [...history.items, ...page.items].slice(-100), nextCursor: page.nextCursor }); })}/>
    </div>}
    {visited.includes('properties') && <div hidden={panel !== 'properties'} className="note-panel-content"><NoteProperties api={api} note={note} dirty={dirty} draft={propertyDraft} onDraftChange={onPropertyDraftChange} isCurrent={ownsTab} onRevision={onRevision}/></div>}
    {visited.includes('attachments') && <div hidden={panel !== 'attachments'} className="note-panel-content"><NoteAttachments api={api} noteId={note.id} revision={note.revision} canEdit={note.canEdit} removed={removedFile} onRemove={onRemoveFile}/></div>}
      {visited.includes('relations') && relations && <div hidden={panel !== 'relations'} className="note-panel-content"><NoteRelations api={api} relations={relations} note={note} panelVisible={panelVisible && panel === 'relations'} onOpen={onOpen} onRevision={onRevision}/></div>}
      {visited.includes('associations') && associations && <div hidden={panel !== 'associations'} className="note-panel-content"><NoteAssociations api={associations} note={note} onOpen={onOpen}/></div>}
  </aside>;
}
