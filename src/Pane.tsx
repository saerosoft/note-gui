import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActionIcon, Alert, Box, Button, Group, Menu, Tabs, Text, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useTranslation } from 'react-i18next';
import { IconDots, IconFileText, IconHistory, IconInfoCircle, IconMessage, IconPaperclip, IconRefresh } from '@tabler/icons-react';
import Aside from './vendor/docmost/client/components/layouts/global/aside';
import type { Note, NoteCoreApi } from './model';
import { acceptMetadata, acceptSave, canClose, editDraft, openDraft, prepareSave, reorder, type Draft } from './paneState';
import Page from './vendor/docmost/client/pages/page/page';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
import { NotePanels, type CommentDraft, type NotePanel } from './NotePanels';
import { createPropertyDraft, type PropertyDraft } from './NoteProperties';
import { NoteKnowledgeContext } from './NoteKnowledgeContext';
import { NoteCurrentKnowledge } from './NoteCurrentKnowledge';
import { ApiError } from './access';
import { useNoteAccess, useNoteCore, useKnowledgeContext, useRelations, useNotePolicy, useNoteContentAccess, useNoteAssociations } from './hostRuntime';
import { NativeDraftContext } from './docmost/nativeDraft';

interface Props { api: NoteCoreApi; paneId: string; requestedId: string | null; onLocation: (id: string | null) => void; onDirty: (value: boolean) => void; onActivate: () => void; onOpenTree?: () => void; leadingTabControls?: ReactNode; trailingTabControls?: ReactNode }
export function Pane({ api: suppliedApi, paneId, requestedId, onLocation, onDirty, onActivate, onOpenTree, leadingTabControls, trailingTabControls }: Props) {
  const { t } = useTranslation();
  const api = useNoteCore(suppliedApi);
  const narrow = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
  const knowledgeContext = useKnowledgeContext();
  const relations = useRelations();
  const associations = useNoteAssociations();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const [tabs, setTabs] = useState<string[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, CommentDraft>>({});
  const [propertyDrafts, setPropertyDrafts] = useState<Record<string, PropertyDraft>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [contextEpoch, setContextEpoch] = useState(0);
  const [latest, setLatest] = useState<Draft>();
  const [details, setDetails] = useState<'details' | 'knowledge' | null>(null);
  const [detailPanel, setDetailPanel] = useState<NotePanel>('comments');
  const [openedDetails, setOpenedDetails] = useState(false);
  const [openedKnowledge, setOpenedKnowledge] = useState(false);
  const [showToolbar, setShowToolbar] = useState(false);
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  const state = useRef(drafts); state.current = drafts;
  const sessionEpoch = useRef(0);
  const openSequence = useRef(0);
  const activeRef = useRef(active); activeRef.current = active;
  const saving = useRef(false);
  const tabOwners = useRef<Record<string, symbol>>({});
  const nativeDrafts = useRef(new Set<symbol>());
  const [nativeDirty, setNativeDirty] = useState(false);
  const reportNativeDraft = useCallback((owner: symbol, dirty: boolean) => {
    if (dirty) nativeDrafts.current.add(owner); else nativeDrafts.current.delete(owner);
    setNativeDirty(nativeDrafts.current.size > 0);
  }, []);
  useEffect(() => () => { tabOwners.current = {}; }, []);
  useEffect(() => onAccessLost(() => { sessionEpoch.current++; tabOwners.current = {}; state.current = {}; setDrafts({}); setCommentDrafts({}); setPropertyDrafts({}); setTabs([]); setActive(null); setLatest(undefined); setDetails(null); setOpenedDetails(false); setOpenedKnowledge(false); setError(t('Check your access. The open notes were removed.')); }), []);
  const update = (id: string, transform: (draft: Draft) => Draft) => setDrafts(values => values[id] ? { ...values, [id]: transform(values[id]) } : values);
  async function open(id: string) {
    if (id !== activeRef.current && nativeDrafts.current.size && !window.confirm(t('Discard unapplied diagram changes and open another note?'))) { onLocation(activeRef.current); return; }
    const sequence = ++openSequence.current;
    if (state.current[id]) { setActive(id); onLocation(id); return; }
    if (Object.keys(state.current).length >= 12) { setError(t('You can open up to 12 notes in one pane. Close tabs you are not using.')); return; }
    setBusy(true); setError(''); const epoch = sessionEpoch.current;
    try { const note = await api.note(id); if (epoch !== sessionEpoch.current || sequence !== openSequence.current) return; tabOwners.current[id] = Symbol(id); setDrafts(values => ({ ...values, [id]: values[id] || openDraft(note) })); setCommentDrafts(values => values[id] ? values : { ...values, [id]: { body: '', busy: false } }); setPropertyDrafts(values => values[id] ? values : { ...values, [id]: createPropertyDraft(note.revision) }); setTabs(values => values.includes(id) ? values : [...values, id]); setActive(id); onLocation(id); }
    catch (e) { if (epoch === sessionEpoch.current) setError((e as Error).message); } finally { setBusy(false); }
  }
  useEffect(() => {
    const refresh = async () => {
      setContextEpoch(value => value + 1);
      const epoch = ++sessionEpoch.current;
      openSequence.current++;
      await Promise.all(Object.keys(state.current).map(async id => {
        const owner = tabOwners.current[id];
        try {
          const note = await api.note(id);
          if (epoch === sessionEpoch.current && owner === tabOwners.current[id]) update(id, value => acceptMetadata(value, note));
        } catch (failure) {
          if (epoch !== sessionEpoch.current || owner !== tabOwners.current[id]) return;
          if (!(failure instanceof ApiError) || failure.code !== 'NOT_FOUND') throw failure;
          delete tabOwners.current[id];
          setDrafts(values => { const next = { ...values }; delete next[id]; state.current = next; return next; });
          setCommentDrafts(values => { const next = { ...values }; delete next[id]; return next; });
          setPropertyDrafts(values => { const next = { ...values }; delete next[id]; return next; });
          setTabs(values => values.filter(value => value !== id));
          if (activeRef.current === id) { setActive(null); onLocation(null); }
          setLatest(undefined);
        }
      }));
    };
    const moved = () => { void refresh().catch(failure => setError(failure.message)); };
    const stop = onAccessRefresh(refresh);
    window.addEventListener('note-moved', moved);
    return () => { stop(); window.removeEventListener('note-moved', moved); };
  }, [api, onLocation]);
  useEffect(() => { if (requestedId) void open(requestedId); }, [requestedId]);
  const draft = active ? drafts[active] : undefined;
  const policyApi = useNotePolicy();
  const policy = useNoteContentAccess(draft?.note.spaceId ?? '');
  const canEdit = !!draft?.note.canEdit && (!policyApi || !!(policy?.capabilities.read && policy.capabilities.write));
  const audience = policy?.mode === 'SHARED' ? t('Shared with organization members') : policyApi && !policy ? t('Checking visibility') : draft?.note.visibility === 'PRIVATE' ? t('Only visible to me') : draft?.note.visibility === 'ADMINISTRATORS' ? t('Administrators only') : t('Space members');
  const activeOwner = active ? tabOwners.current[active] : undefined;
  const ownsTab = () => active !== null && tabOwners.current[active] === activeOwner;
  useEffect(() => { setLatest(undefined); }, [active]);
  useEffect(() => { onDirty(nativeDirty || Object.values(drafts).some(value => value.dirty) || Object.values(commentDrafts).some(value => !!value.body.trim() || value.busy) || Object.values(propertyDrafts).some(value => value.dirty || value.busy)); }, [nativeDirty, drafts, commentDrafts, propertyDrafts, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);
  async function save() {
    if (!active || !draft || !canEdit || invalid[active] || saving.current) return;
    const id = active; const prepared = prepareSave(draft); const pending = prepared.pending!; const epoch = sessionEpoch.current;
    setDrafts(values => ({ ...values, [id]: prepared })); setBusy(true); saving.current = true; setError('');
    try { const note = await api.save(id, pending.input); if (epoch === sessionEpoch.current) { update(id, value => acceptSave(value, note, pending.version)); window.dispatchEvent(new Event('note-changed')); } }
    catch (e) { if (epoch === sessionEpoch.current) setError((e as Error).message); }
    finally { setBusy(false); saving.current = false; }
  }
  function acceptRestore(note: Note) {
    const current = state.current[note.id];
    if (!current) return;
    update(note.id, value => value.dirty ? acceptMetadata(value, note) : openDraft(note));
    if (!current.dirty && activeRef.current === note.id) setEditorEpoch(value => value + 1);
  }
  function close(id: string) {
    const draft = drafts[id];
    if (saving.current || !canClose(draft && { ...draft, dirty: draft.dirty || (id === active && nativeDrafts.current.size > 0) || !!commentDrafts[id]?.body.trim() || !!commentDrafts[id]?.busy || !!propertyDrafts[id]?.dirty || !!propertyDrafts[id]?.busy }, () => window.confirm(t('Discard unsaved changes and close the tab?')))) return;
    const remaining = tabs.filter(value => value !== id); setTabs(remaining);
    delete tabOwners.current[id];
    setDrafts(values => { const next = { ...values }; delete next[id]; return next; });
    setCommentDrafts(values => { const next = { ...values }; delete next[id]; return next; });
    setPropertyDrafts(values => { const next = { ...values }; delete next[id]; return next; });
    if (active === id) { const next = remaining.at(-1) || null; setActive(next); onLocation(next); }
  }
  function openDetails(panel: NotePanel) {
    setOpenedDetails(true); setDetailPanel(panel); setDetails('details');
  }
  function toggleKnowledge() {
    setOpenedKnowledge(true); setDetails(value => value === 'knowledge' ? null : 'knowledge');
  }
  return <NativeDraftContext.Provider value={reportNativeDraft}><DocmostPaneProvider><section className="pane note-gui-pane" aria-label={t('{{pane}} editor pane', { pane: t(paneId) })} onFocusCapture={onActivate} onPointerDownCapture={onActivate}>
    <Box className="note-gui-tabs" data-has-controls={Boolean(leadingTabControls || trailingTabControls) || undefined}>
      {leadingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-leading">{leadingTabControls}</Group>}
      <Box className="note-gui-tabs-scroll"><Tabs value={active} onChange={id => { if (id) void open(id); }}>
        <Tabs.List aria-label={t('{{pane}} note tabs', { pane: t(paneId) })} style={{ flexWrap: 'nowrap' }}>
          {tabs.map((id, index) => <Group key={id} gap={2} wrap="nowrap" className="note-gui-tab-item">
            <Tabs.Tab value={id} onKeyDown={event => { if (event.altKey && ['ArrowLeft', 'ArrowRight'].includes(event.key)) { event.preventDefault(); setTabs(values => reorder(values, index, index + (event.key === 'ArrowLeft' ? -1 : 1))); } }}>{drafts[id]?.title || t('Untitled note')}{drafts[id]?.dirty || (id === active && nativeDirty) || commentDrafts[id]?.body.trim() || commentDrafts[id]?.busy || propertyDrafts[id]?.dirty || propertyDrafts[id]?.busy ? ' •' : ''}</Tabs.Tab>
            <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t('Close tab {{title}}', { title: String(drafts[id]?.title) })} disabled={busy} onClick={() => close(id)}>×</ActionIcon>
            {tabs.length > 1 && <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t('Move tab left')} disabled={index === 0} onClick={() => setTabs(values => reorder(values, index, index - 1))}>‹</ActionIcon>}
            {tabs.length > 1 && <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t('Move tab right')} disabled={index === tabs.length - 1} onClick={() => setTabs(values => reorder(values, index, index + 1))}>›</ActionIcon>}
          </Group>)}
        </Tabs.List>
      </Tabs></Box>
      {trailingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-trailing">{trailingTabControls}</Group>}
    </Box>
    {error && <Alert color="red" role="alert">{error}</Alert>}{busy && <p role="status">{t('Processing…')}</p>}
    {!draft || !active ? <div className="empty"><h2>{t('Select a note')}</h2>{narrow ? <><p>{t('Open a note from the note list or create a new note.')}</p>{onOpenTree && <Button variant="light" size="sm" aria-controls="page-navigation" onClick={onOpenTree}>{t('Open note list')}</Button>}</> : <p>{t('Open a note from the tree on the left or create a new note.')}</p>}</div> : <div className="note-gui-page">
      {latest && <Alert color="orange"><p>{t('Server version {{revision}} · {{title}}. Your current edits are kept.', { revision: latest.note.revision, title: latest.title })}</p><details><summary>{t('View server original')}</summary><pre>{JSON.stringify(latest.body, null, 2)}</pre></details><Group>
        <Button onClick={() => { if (window.confirm(t('Discard your changes and open the server version?'))) { update(active, () => latest); setEditorEpoch(value => value + 1); setLatest(undefined); } }}>{t('Open server version')}</Button>
        <Button variant="subtle" onClick={() => setLatest(undefined)}>{t('Keep my edits')}</Button>
      </Group></Alert>}
      <Page editorKey={`${paneId}:${active}:${editorEpoch}`} header={<>
        <Group gap="xs" wrap="nowrap" className="note-page-breadcrumb"><IconFileText size={17} stroke={1.5}/><Text size="sm" truncate>{draft.title || t('Untitled')}</Text></Group>
        <Group gap="xs" wrap="nowrap" className="note-page-actions">
        <Tooltip label={t('Check latest version')} withinPortal={false}><ActionIcon variant="subtle" color="gray" aria-label={t('Check latest version')} disabled={busy} onClick={async () => { const id = active; const epoch = sessionEpoch.current; setError(''); try { const note = await api.note(id); if (epoch === sessionEpoch.current && activeRef.current === id && ownsTab()) setLatest(openDraft(note)); } catch (e) { if (epoch === sessionEpoch.current && ownsTab()) setError((e as Error).message); } }}><IconRefresh size={18}/></ActionIcon></Tooltip>
        <Button size="xs" variant={draft.dirty ? 'filled' : 'subtle'} color={draft.dirty ? 'blue' : 'gray'} disabled={!canEdit || !draft.dirty || busy || invalid[active]} onClick={() => void save()}>{t('Save')}</Button>
        <Tooltip label={t('Comments')} withinPortal={false}><ActionIcon variant="subtle" color="gray" aria-label={t('Comments and note details')} aria-expanded={details === 'details'} onClick={() => { if (details === 'details') setDetails(null); else openDetails('comments'); }}><IconMessage size={20} stroke={1.5}/></ActionIcon></Tooltip>
         {knowledgeContext && <Tooltip label={t('Current summary, evidence, and history')} withinPortal={false}><ActionIcon variant="subtle" color="gray" aria-label={t('Knowledge info')} aria-expanded={details === 'knowledge'} onClick={toggleKnowledge}><IconInfoCircle size={20} stroke={1.5}/></ActionIcon></Tooltip>}
        <Menu position="bottom-end" withinPortal={false}><Menu.Target><ActionIcon variant="subtle" color="gray" aria-label={t('Page menu')}><IconDots size={20}/></ActionIcon></Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>{audience} · {t('Version {{revision}}', { revision: draft.note.revision })}</Menu.Label>
            <Menu.Item leftSection={<IconHistory size={16}/>} onClick={() => openDetails('history')}>{t('Page revision history')}</Menu.Item>
            <Menu.Item onClick={() => openDetails('properties')}>{t('Properties')}</Menu.Item>
             {relations && <Menu.Item onClick={() => openDetails('relations')}>{t('Relations')}</Menu.Item>}
             {associations && <Menu.Item onClick={() => openDetails('associations')}>{t('Note links')}</Menu.Item>}
            <Menu.Item leftSection={<IconPaperclip size={16}/>} onClick={() => openDetails('attachments')}>{t('Attached files')}</Menu.Item>
             {knowledgeContext && <Menu.Item onClick={() => { setOpenedKnowledge(true); setDetails('knowledge'); }}>{t('Current summary, evidence, and history')}</Menu.Item>}
            <Menu.Divider/>
            <Menu.Item onClick={() => setShowToolbar(value => !value)}>{showToolbar ? t('Hide formatting toolbar') : t('Show formatting toolbar')}</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      </Group></>} editor={{
        api, pageId: active, title: draft.title, content: draft.body, showToolbar, editable: canEdit && !invalid[active],
         byline: <Text size="xs" c="dimmed" className="note-body-status">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') + ' · ' : (draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' ? t('Existing body') + ' · ' : ''}{audience} · {t('Version {{revision}}', { revision: draft.note.revision })} · {draft.dirty ? t('Unsaved edits') : t('Saved')}</Text>,
        onTitleChange: title => update(active, value => editDraft(value, { title })),
        onInvalid: () => setInvalid(values => ({ ...values, [active]: true })),
        onChange: body => update(active, value => editDraft(value, { body })),
      }} panelOpen={details !== null} panels={(openedDetails || openedKnowledge) && <Aside title={details === 'knowledge' ? t('Knowledge info') : t('Note details')} onClose={() => setDetails(null)}>
         {openedKnowledge && knowledgeContext && <div key={contextEpoch} hidden={details !== 'knowledge'} className="note-knowledge-panels">
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) && <Text size="xs" c="dimmed">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') : t('Existing body')}</Text>}
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' && <Text size="sm">{t('This body does not separate human-written content from earlier automatic summaries. The original was preserved.')}</Text>}
           <NoteCurrentKnowledge key={`${active}:${draft.note.revision}`} api={knowledgeContext} noteId={active} spaceId={draft.note.spaceId}/>
           <NoteKnowledgeContext api={knowledgeContext} note={draft.note}/>
        </div>}
         {openedDetails && <div hidden={details !== 'details'} className="note-detail-panels"><NotePanels key={active} api={api} note={{ ...draft.note, canEdit }} dirty={draft.dirty} panel={detailPanel} onPanelChange={setDetailPanel} isCurrent={ownsTab} commentDraft={commentDrafts[active]} onCommentDraftChange={transform => setCommentDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} propertyDraft={propertyDrafts[active]} onPropertyDraftChange={transform => setPropertyDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} onOpen={id => void open(id)} onRevision={note => { if (ownsTab()) update(active, value => acceptMetadata(value, note)); }} onRestore={note => { if (ownsTab()) acceptRestore(note); }}/></div>}
      </Aside>}/>
    </div>}
  </section></DocmostPaneProvider></NativeDraftContext.Provider>;
}
