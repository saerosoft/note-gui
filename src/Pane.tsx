import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActionIcon, Alert, Box, Button, Group, Menu, Popover, Tabs, Text, Tooltip } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useTranslation } from 'react-i18next';
import {
  IconCopy,
  IconDots,
  IconEye,
  IconEyeOff,
  IconFileExport,
  IconFilePlus,
  IconFileText,
  IconFolder,
  IconFolderShare,
  IconGitBranch,
  IconHistory,
  IconInfoCircle,
  IconLayoutColumns,
  IconLink,
  IconListDetails,
  IconMarkdown,
  IconMessage,
  IconPalette,
  IconPaperclip,
  IconPin,
  IconPrinter,
  IconRefresh,
  IconShare,
  IconSparkles,
  IconStar,
  IconStarFilled,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import Aside from './vendor/docmost/client/components/layouts/global/aside';
import type { Note, NoteCoreApi } from './model';
import { acceptMetadata, canClose, editDraft, hasServerChanges, hydrateCachedDraft, openDraft, prepareSave, rebaseDraft, sameBody, type Draft } from './paneState';
import { NoteSaver, type SaveState } from './noteSaver';
import { recordRecentNote } from './recentNotes';
import { errorCode, formatFailure, isConnectionLoss, type Outage } from './connection';
import { reportUndoFailure } from './undoable';
import { survivesClosing } from './transport';
import { replaceContent } from './editor/replaceContent';
import Page from './vendor/docmost/client/pages/page/page';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
import { SaveStatus } from './SaveStatus';
import { DocumentHeader } from './DocumentHeader';
import { NoteByline } from './NoteByline';
import { HostBelow } from './NoteInfo';
import { RevisionView, type RevisionPair } from './RevisionView';
import { findText } from './editor/findText';
import { ForeignFiles } from './editor/foreignFiles';
import { holdOnly, holdUnknown, releaseUnknown } from './editor/unknownContent';
import { ask, askDiscard } from './ask';
import { checkUpload } from './uploadLimits';
import { useFileRemoval } from './useFileRemoval';
import { NoteOutline } from './NoteOutline';
import { useWriting } from './useWriting';
import { LoadingNote, MissingNote, NoteNotices, TakenNote, TakenWords } from './NoteNotices';
import { unsavedWords } from './unsavedWords';
import { NotePanels, type CommentDraft, type NotePanel } from './NotePanels';
import { createPropertyDraft, type PropertyDraft } from './NoteProperties';
import { NoteKnowledgeContext } from './NoteKnowledgeContext';
import { NoteCurrentKnowledge } from './NoteCurrentKnowledge';
import { ApiError } from './access';
import { useNoteAccess, useNoteCore, useNoteHost, useKnowledgeContext, useRelations, useNotePolicy, useNoteContentAccess, useNoteAssociations } from './hostRuntime';
import { useNoteAppearance } from './appearance';
import { NativeDraftContext } from './docmost/nativeDraft';
import { DocumentAssistantSlot, NotePaneMetaContext, publicApplyResult, throwUploadFailure, useNoteAssistant, type PaneApplyResult } from './assistantRuntime';
import { useNoteNavigation } from './navigationRuntime';
import { printLoaded } from './printing';
import { diagramPayload } from './docmost/diagramFiles';
import { exportNoteHtml, exportNoteMarkdown } from './docmost/exportNote';
import { bindDiagramsIntoDocument, checkPatch, resolveDiagramPredecessors, type UploadedDiagram } from './docmost/assistantPatch';
import { documentSchema } from './editor/documentSchema';
import { NoteTitleStep, titleOfTransaction } from './editor/titleStep';
import { dropUnboundFiles } from './editor/unboundFiles';
import { closeHistory } from '@tiptap/pm/history';
import { NOTE_TITLE_MAX_LENGTH, TITLE_LIMIT_MESSAGE, rejectsTitleEdit } from './titleLimit';
import {
  AUTOSAVE_DELAY,
  clearCachedDraft,
  readAutoSavePreference,
  readCachedDraft,
  subscribeAutoSavePreference,
  writeCachedDraft,
  type AutoSavePreference,
} from './draftCache';
import type { NoteActiveDraftSnapshot, NoteApplyDraftPatch, NoteApplyRefusal, NoteHeaderExtraMenuIcon, NoteOpenOptions, NoteSaveState } from './host';
import { readGlobalToolbarVisibility, subscribeGlobalToolbarVisibility, writeGlobalToolbarVisibility } from './toolbarPreference';

// A note-level refusal: this note is gone or hidden from this user, while the workspace stays reachable.
const noteLossCodes = ['NOT_FOUND', 'FORBIDDEN', 'ACCESS_DENIED'];
const isNoteLoss = (failure: unknown) => noteLossCodes.includes(errorCode(failure));

function hasVisibleDialog(): boolean {
  if (typeof document === 'undefined') return false;
  for (const el of document.querySelectorAll<HTMLElement>('[role="dialog"], dialog[open]')) {
    if (el.closest('[hidden], [aria-hidden="true"]')) continue;
    let node: HTMLElement | null = el;
    let hidden = false;
    while (node) {
      if (node.style.display === 'none' || node.style.visibility === 'hidden') { hidden = true; break; }
      node = node.parentElement;
    }
    if (hidden) continue;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const computed = window.getComputedStyle(el);
      if (computed.display === 'none' || computed.visibility === 'hidden') continue;
    }
    return true;
  }
  return false;
}

/** A kept draft with everything this version does not know in cards, like the note it belongs to. */
function heldDraft(cached: ReturnType<typeof readCachedDraft>): ReturnType<typeof readCachedDraft> {
  const held = (body: JSONContent) => holdUnknown(body, documentSchema());
  return cached && { ...cached, body: held(cached.body), ...(cached.base ? { base: { ...cached.base, body: held(cached.base.body) } } : {}) };
}

interface Props {
  api: NoteCoreApi; paneId: string; requestedId: string | null; request?: Pick<NoteOpenOptions, 'tab' | 'focus' | 'text'> & { sequence: number };
  onLocation: (id: string | null) => void; onDirty: (value: boolean) => void; onActivate: () => void; onOpenTree?: () => void;
  leadingTabControls?: ReactNode; trailingTabControls?: ReactNode; split?: boolean; onSplit?: () => void; onBeside?: (id: string) => void; /** The panel of this pane opened. */ onPanel?: () => void; panelElsewhere?: boolean; onOutage?: (outage: Outage | undefined) => void; userName?: string;
}
export function Pane({ api: suppliedApi, paneId, requestedId, request, onLocation, onDirty, onActivate, onOpenTree, leadingTabControls, trailingTabControls, split, onSplit, onBeside, onPanel, panelElsewhere, onOutage, userName }: Props) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const hostActions = host.noteActions;
  const [, setHostControlTick] = useState(0);
  const [tabContextMenu, setTabContextMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const bump = () => setHostControlTick(v => v + 1);
    window.addEventListener('note-host-controls-changed', bump);
    return () => window.removeEventListener('note-host-controls-changed', bump);
  }, []);
  useEffect(() => {
    if (!tabContextMenu) return;
    const dismiss = () => setTabContextMenu(null);
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', dismiss, true);
    return () => {
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', dismiss, true);
    };
  }, [tabContextMenu]);
  const givenApi = useNoteCore(suppliedApi);
  // Files and comments need a note that the server knows; a new one is saved first.
  const known = useRef<(id: string) => Promise<string>>(async id => id);
  const foreignRef = useRef<ForeignFiles | null>(null);
  const uploadLimits = useRef(host.uploadLimits); uploadLimits.current = host.uploadLimits;
  const api = useMemo<NoteCoreApi>(() => {
    const held = <T extends { bodyJson: JSONContent }>(value: T): T => ({ ...value, bodyJson: holdUnknown(value.bodyJson, documentSchema()) });
    return Object.assign(Object.create(givenApi) as NoteCoreApi, {
      note: async (id: string) => held(await givenApi.note(id)),
      restore: async (...args: Parameters<NoteCoreApi['restore']>) => held(await givenApi.restore(...args)),
      history: async (...args: Parameters<NoteCoreApi['history']>) => { const page = await givenApi.history(...args); return { ...page, items: page.items.map(held) }; },
      save: async (id: string, input: Parameters<NoteCoreApi['save']>[1]) => held(await givenApi.save(id, { ...input, bodyJson: releaseUnknown(input.bodyJson) })),
      attachment: (id: string, revision: number) => givenApi.foreignAttachment && Object.keys(state.current).some(note => foreignRef.current?.in(note).includes(id))
        ? givenApi.foreignAttachment(id) : givenApi.attachment(id, revision),
      upload: async (id: string, file: File, previous?: Parameters<NoteCoreApi['upload']>[2]) => {
        checkUpload(file, uploadLimits.current);
        const noteId = await known.current(id), stored = await givenApi.upload(noteId, file, previous);
        foreignRef.current?.uploaded(noteId, stored.attachmentId);
        return stored;
      },
    });
  }, [givenApi]);
  const assistant = useNoteAssistant();
  const navigation = useNoteNavigation();
  const appearance = useNoteAppearance();
  const quiet = appearance.chrome === 'document';
  const paneRef = useRef<HTMLElement>(null);
  const writing = useWriting(paneRef);
  const narrow = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
  const knowledgeContext = useKnowledgeContext();
  const relations = useRelations();
  const associations = useNoteAssociations();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const [tabs, setTabs] = useState<string[]>([]);
  const tabsRef = useRef<string[]>(tabs); tabsRef.current = tabs;
  const editorKeys = useRef<Record<string, string>>({});
  const renamed = useRef<Record<string, string>>({});
  const [active, setActive] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [commentDrafts, setCommentDrafts] = useState<Record<string, CommentDraft>>({});
  const [propertyDrafts, setPropertyDrafts] = useState<Record<string, PropertyDraft>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [editorEpoch, setEditorEpoch] = useState(0);
  const [contextEpoch, setContextEpoch] = useState(0);
  const [latestByNote, setLatestByNote] = useState<Record<string, Draft>>({});
  const saverRef = useRef<NoteSaver | null>(null);
  const clearLatest = (ids: string[]) => setLatestByNote(values => {
    if (!ids.some(id => id in values)) return values;
    const next = { ...values };
    for (const id of ids) delete next[id];
    return next;
  });
  const [titleLimitHit, setTitleLimitHit] = useState(false);
  const [details, setDetails] = useState<'details' | 'knowledge' | 'assistant' | null>(null);
  const detailsRef = useRef(details); detailsRef.current = details;
  const panelOpen = details !== null;
  useEffect(() => { if (panelOpen) onPanel?.(); }, [panelOpen]);
  useEffect(() => { if (panelElsewhere) setDetails(null); }, [panelElsewhere]);
  const [detailPanel, setDetailPanel] = useState<NotePanel>('comments');
  const [openedDetails, setOpenedDetails] = useState(false);
  const [openedKnowledge, setOpenedKnowledge] = useState(false);
  const [openedAssistant, setOpenedAssistant] = useState(false);
  const [showToolbar, setShowToolbar] = useState<boolean>(() => readGlobalToolbarVisibility());
  useEffect(() => subscribeGlobalToolbarVisibility(setShowToolbar), []);
  const [autoSavePref, setAutoSavePref] = useState<AutoSavePreference>(() => readAutoSavePreference());
  useEffect(() => subscribeAutoSavePreference(setAutoSavePref), []);
  const [saveStates, setSaveStates] = useState<Record<string, SaveState | undefined>>({});
  const saveStatesRef = useRef(saveStates); saveStatesRef.current = saveStates;
  const [unreached, setUnreached] = useState<ReadonlySet<string>>(new Set());
  const [kept, setKept] = useState(true);
  // Notes whose text took in what somebody else wrote; true when a paragraph now holds both versions.
  const [joined, setJoined] = useState<Record<string, boolean>>({});
  const lastEditVersionRef = useRef<Record<string, number>>({});
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  // A note whose right to read has ended while it was open. Only the words that this person had not saved are still here.
  const [copyNotice, setCopyNotice] = useState('');
  const [revision, setRevision] = useState<RevisionPair & { noteId: string }>();
  const [taken, setTaken] = useState<{ words: string }>();
  const takenRef = useRef(taken); takenRef.current = taken;
  const loseNoteRef = useRef<(id: string) => void>(() => {});
  const markNoteLost = useCallback((id: string) => loseNoteRef.current(id), []);
  // Changed at once and rendered afterwards: a save, a merge and the next letter must all see the newest text.
  const state = useRef(drafts);
  const commit = useCallback((change: (values: Record<string, Draft>) => Record<string, Draft>) => {
    state.current = change(state.current);
    setDrafts(state.current);
  }, []);
  const sessionEpoch = useRef(0);
  const openSequence = useRef(0);
  const activeRef = useRef(active); activeRef.current = active;
  const editorRef = useRef<Editor | null>(null);
  const canEditRef = useRef(false);
  const spaceWritable = useRef(true);
  const commentDraftsRef = useRef(commentDrafts); commentDraftsRef.current = commentDrafts;
  const propertyDraftsRef = useRef(propertyDrafts); propertyDraftsRef.current = propertyDrafts;
  const invalidRef = useRef(invalid); invalidRef.current = invalid;
  const tabOwners = useRef<Record<string, symbol>>({});
  const nativeDrafts = useRef(new Set<symbol>());
  const [nativeDirty, setNativeDirty] = useState(false);
  const reportNativeDraft = useCallback((owner: symbol, dirty: boolean) => {
    if (dirty) nativeDrafts.current.add(owner); else nativeDrafts.current.delete(owner);
    setNativeDirty(nativeDrafts.current.size > 0);
  }, []);
  useEffect(() => () => { tabOwners.current = {}; }, []);
  useEffect(() => onAccessLost(() => {
    const words = allWords.current();
    const lostIds = Object.keys(state.current);
    const lostActive = activeRef.current ?? lostIds[0] ?? '';
    sessionEpoch.current++; openSequence.current++; setBusy(false); tabOwners.current = {}; lastEditVersionRef.current = {}; commit(() => ({})); setCommentDrafts({}); setPropertyDrafts({}); setTabs([]); setActive(null); setLatestByNote({}); setDetails(null); setOpenedDetails(false); setOpenedKnowledge(false); setOpenedAssistant(false); setError(t('Check your access. The open notes were removed.')); assistant?.notifyDraftChanged(paneId);
    if (words) {
      const next = { words };
      takenRef.current = next;
      setTaken(next);
      setCopyNotice('');
      navigation?.rememberUnsavedWords(words);
      window.dispatchEvent(new CustomEvent('note-access-ended', { detail: { noteId: lostActive, words } }));
    }
  }), [assistant, navigation, paneId]);
  const update = useCallback((id: string, transform: (draft: Draft) => Draft, soon?: boolean) => {
    const before = state.current[id];
    if (!before) return;
    const after = transform(before);
    commit(values => ({ ...values, [id]: after }));
    if (after.dirty && after.version !== before.version) saverRef.current?.edited(id, soon);
  }, [commit]);
  const showTabs = (change: (values: string[]) => string[]) => { tabsRef.current = change(tabsRef.current); setTabs(tabsRef.current); };
  // A note that made room for another one stays here until its text is saved.
  const left = useRef(new Set<string>());
  const hasPanelText = (id: string) => Boolean(commentDraftsRef.current[id]?.body.trim() || commentDraftsRef.current[id]?.busy || propertyDraftsRef.current[id]?.dirty || propertyDraftsRef.current[id]?.busy);
  function drop(ids: string[]) {
    if (!ids.length) return;
    const without = <T,>(values: Record<string, T>) => { const next = { ...values }; for (const id of ids) delete next[id]; return next; };
    for (const id of ids) { delete tabOwners.current[id]; delete lastEditVersionRef.current[id]; left.current.delete(id); saverRef.current?.forget(id); }
    commit(without); setCommentDrafts(without); setPropertyDrafts(without); setSaveStates(without); setJoined(without); setUnreached(ids => new Set([...ids].filter(id => state.current[id])));
    clearLatest(ids);
  }
  /** What stands in the note and in its comment box and has not reached the server. */
  function wordsOf(id: string) {
    const held = state.current[id];
    const editor = editorRef.current;
    const body = id === activeRef.current && editor && !editor.isDestroyed ? editor.getJSON() : held.body;
    return [unsavedWords({ ...held, body }), commentDraftsRef.current[id]?.body.trim()].filter(Boolean).join('\n\n');
  }
  loseNoteRef.current = id => {
    const held = state.current[id];
    if (!held) return;
    const words = [takenRef.current?.words, wordsOf(id)].filter(Boolean).join('\n\n');
    clearCachedDraft(id);
    showTabs(values => values.filter(value => value !== id));
    drop([id]);
    setTaken({ words }); setCopyNotice('');
    if (activeRef.current === id) { activeRef.current = null; setActive(null); setDetails(null); setRevision(undefined); }
    window.dispatchEvent(new CustomEvent('note-access-ended', { detail: { noteId: id, words } }));
  };
  function settleLeft() {
    const saver = saverRef.current;
    drop([...left.current].filter(id => !state.current[id]?.dirty && !saver?.busy(id)));
    // Its text did not arrive: the note comes back as a tab, where the reason stands.
    for (const id of left.current) if (saver?.failed(id) || !state.current[id]?.note.canEdit) { left.current.delete(id); showTabs(values => [...values, id]); }
  }
  const [arrival, setArrival] = useState<{ id: string; focus?: 'title'; text?: string; sequence: number }>();
  async function open(id: string, { tab, focus, text }: Pick<NoteOpenOptions, 'tab' | 'focus' | 'text'> = {}) {
    if (id !== activeRef.current && nativeDrafts.current.size && !await askDiscard(t('Discard unapplied diagram changes and open another note?'))) { onLocation(activeRef.current); return; }
    const sequence = ++openSequence.current;
    const before = activeRef.current;
    if (before && before !== id && autoSavePref.enabled) void saverRef.current?.save(before);
    const arrive = () => { if (focus || text) setArrival({ id, focus, text, sequence }); };
    if (state.current[id]) {
      left.current.delete(id);
      showTabs(values => values.includes(id) ? values : [...values, id]);
      recordRecentNote(state.current[id].note.spaceId, id);
      activeRef.current = id; setActive(id); setBusy(false); onLocation(id); arrive(); void recheck(id);
      return;
    }
    if (quiet) {
      const oldest = tabsRef.current.filter(value => value !== before && !state.current[value]?.dirty && !hasPanelText(value)).slice(0, Math.max(0, tabsRef.current.length - (tab === 'current' ? 12 : 11)));
      if (oldest.length) {
        const last = oldest.at(-1)!;
        setClosedTab({ id: last, title: state.current[last]?.title || t('Untitled') });
        showTabs(values => values.filter(value => !oldest.includes(value)));
        drop(oldest);
      }
    }
    else if (Object.keys(state.current).length >= 12) { setError(t('You can open up to 12 notes in one pane. Close tabs you are not using.')); return; }
    if (!takenRef.current?.words) setTaken(undefined);
    setBusy(true); setError(''); const epoch = sessionEpoch.current;
    try {
      const note = await api.note(id);
      if (sequence !== openSequence.current) return;
      // The rights were read again meanwhile, so this answer may be an old one.
      if (epoch !== sessionEpoch.current) { void open(id, { tab, focus, text }); return; }
      tabOwners.current[id] = Symbol(id);
      const cached = heldDraft(readCachedDraft(note.spaceId, note.id));
      const initialDraft = cached ? hydrateCachedDraft(note, cached) : openDraft(note);
      if (cached) {
        if (initialDraft.dirty) lastEditVersionRef.current[id] = initialDraft.version;
        else {
          delete lastEditVersionRef.current[id];
          clearCachedDraft(note.id);
        }
      }
      commit(values => ({ ...values, [id]: values[id] || initialDraft }));
      checked.current[id] = Date.now();
      if (initialDraft.dirty) saverRef.current?.edited(id);
      setLatestByNote(values => {
        if (initialDraft.staleBase && hasServerChanges(initialDraft, note)) return { ...values, [id]: openDraft(note) };
        if (!(id in values)) return values;
        const next = { ...values };
        delete next[id];
        return next;
      });
      setCommentDrafts(values => values[id] ? values : { ...values, [id]: { body: '', busy: false } });
      setPropertyDrafts(values => values[id] ? values : { ...values, [id]: createPropertyDraft(note.revision) });
      const old = activeRef.current;
      const replaced = tab === 'current' && old && !hasPanelText(old) && (autoSavePref.enabled || !state.current[old]?.dirty) ? old : null;
      showTabs(values => values.includes(id) ? values : replaced ? values.map(value => value === replaced ? id : value) : [...values, id]);
      recordRecentNote(note.spaceId, note.id);
      activeRef.current = id; setActive(id);
      onLocation(id);
      if (replaced) { left.current.add(replaced); settleLeft(); }
      arrive();
    }
    catch (e) {
      if (sequence !== openSequence.current) return;
      if (quiet) setMissing({ id, failure: e as Error }); else setError((e as Error).message);
    } finally { if (sequence === openSequence.current) setBusy(false); }
  }
  const [missing, setMissing] = useState<{ id: string; failure: Error }>();
  const [closedTab, setClosedTab] = useState<{ id: string; title: string }>();
  useEffect(() => {
    if (!closedTab) return;
    const timer = setTimeout(() => setClosedTab(undefined), 10_000);
    return () => clearTimeout(timer);
  }, [closedTab]);
  useEffect(() => {
    const refresh = async () => {
      setContextEpoch(value => value + 1);
      const epoch = ++sessionEpoch.current;
      await Promise.all(Object.keys(state.current).map(async id => {
        const owner = tabOwners.current[id], seen = state.current[id].note;
        try {
          const note = await api.note(id);
          if (epoch === sessionEpoch.current && owner === tabOwners.current[id]) await takeOver(id, note, false, seen);
        } catch (failure) {
          if (epoch !== sessionEpoch.current || owner !== tabOwners.current[id]) return;
          if (!isNoteLoss(failure)) throw failure;
          markNoteLost(id);
        }
      }));
    };
    // An open note stays on the screen when it cannot be read again; its state says when a save fails.
    const moved = () => { void refresh().catch(failure => { if (!quiet) setError(failure.message); }); };
    const stop = onAccessRefresh(refresh);
    window.addEventListener('note-moved', moved);
    return () => { stop(); window.removeEventListener('note-moved', moved); };
  }, [api, onLocation, quiet]);
  const handledRequest = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!requestedId) return;
    // The address of a new note changes with its first save. That is no new wish for the title or a place in the text.
    const repeated = request !== undefined && handledRequest.current === request.sequence;
    handledRequest.current = request?.sequence;
    // Letters typed until the wanted note is there must not end up in the one that is still shown.
    if (activeRef.current !== requestedId && document.activeElement instanceof HTMLElement && document.activeElement.closest('.note-gui-pane [data-note-editor], .page-title .ProseMirror, .note-header-title-input')) document.activeElement.blur();
    void open(requestedId, repeated ? undefined : request);
  }, [requestedId, request?.sequence]);
  useEffect(() => { setMissing(undefined); }, [active, requestedId, request?.sequence]);
  useEffect(() => {
    if (!missing || isNoteLoss(missing.failure)) return;
    const again = () => { setMissing(undefined); void open(missing.id, request); };
    window.addEventListener('online', again);
    return () => window.removeEventListener('online', again);
  }, [missing]);
  const draft = active ? drafts[active] : undefined;
  const latest = active ? latestByNote[active] : undefined;
  const knowledgeRevision = draft?.note.revision;
  const [currentKnowledgeCount, setCurrentKnowledgeCount] = useState<{ noteId: string; count: string } | null>(null);
  useEffect(() => {
    if (!knowledgeContext || !active) return;
    let alive = true; let sequence = 0; const noteId = active;
    // A failed read shows no count; the knowledge panel reports read errors itself.
    const read = () => {
      const request = ++sequence;
      knowledgeContext.currentKnowledge(noteId, null).then(
        page => { if (alive && request === sequence) setCurrentKnowledgeCount(page.items.length ? { noteId, count: `${page.items.length}${page.nextCursor !== null ? '+' : ''}` } : null); },
        () => { if (alive && request === sequence) setCurrentKnowledgeCount(null); },
      );
    };
    read();
    window.addEventListener('note-changed', read);
    return () => { alive = false; window.removeEventListener('note-changed', read); };
  }, [knowledgeContext, active, knowledgeRevision, contextEpoch]);
  const policyApi = useNotePolicy();
  const policy = useNoteContentAccess(draft?.note.spaceId ?? '');
  const canEdit = !!draft?.note.canEdit && (!policyApi || !!(policy?.capabilities.read && policy.capabilities.write));
  canEditRef.current = canEdit;
  spaceWritable.current = !policyApi || !!(policy?.capabilities.read && policy.capabilities.write);
  const audience = policy?.mode === 'SHARED' ? t('Shared with organization members') : policyApi && !policy ? t('Checking visibility') : draft?.note.visibility === 'PRIVATE' ? t('Only visible to me') : draft?.note.visibility === 'ADMINISTRATORS' ? t('Administrators only') : t('Space members');
  const activeOwner = active ? tabOwners.current[active] : undefined;
  const ownsTab = () => active !== null && tabOwners.current[active] === activeOwner;
  const getDraftSnapshot = useCallback((): NoteActiveDraftSnapshot | null => {
    const id = activeRef.current;
    if (!id) return null;
    const current = state.current[id];
    if (!current) return null;
    const editor = editorRef.current;
    const selection = editor && !editor.isDestroyed
      ? {
        from: editor.state.selection.from,
        to: editor.state.selection.to,
        text: editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n'),
      }
      : undefined;
    const rawSave = saveStatesRef.current[id];
    const saveState: NoteSaveState = rawSave === 'saving'
      ? 'saving'
      : rawSave === 'failed' || rawSave === 'refused'
      ? 'error'
      : current.dirty
      ? 'dirty'
      : current.note.revision > 0
      ? 'saved'
      : 'idle';
    return {
      paneId,
      spaceId: current.note.spaceId,
      noteId: current.note.id,
      title: current.title,
      body: structuredClone(releaseUnknown(editor && !editor.isDestroyed ? editor.getJSON() : current.body)),
      revision: current.note.revision,
      dirty: current.dirty,
      saveState,
      editable: canEditRef.current && !invalidRef.current[id],
      selection,
    };
  }, [paneId]);

  const applyAssistantPatch = useCallback(async (given: NoteApplyDraftPatch): Promise<PaneApplyResult> => {
    let patch = given;
    const uploadedFileIds: string[] = [];
    const refuse = (refusal: NoteApplyRefusal, failure?: unknown): PaneApplyResult => ({ applied: false, uploadedFileIds, refusal, ...(failure === undefined ? {} : { failure }) });
    const id = activeRef.current;
    const current = id ? state.current[id] : undefined;
    if (!id || !current || !canEditRef.current || invalidRef.current[id]) return refuse({ code: 'NOT_EDITABLE', message: 'The open note is not editable.' });
    const epoch = sessionEpoch.current;
    const owner = tabOwners.current[id];
    const liveEditor = () => { const editor = editorRef.current; return editor && !editor.isDestroyed ? editor : null; };
    const liveBody = liveEditor()?.getJSON() ?? current.body;
    if (patch.body) patch = { ...patch, body: holdOnly(patch.body, liveBody, liveEditor()?.schema ?? documentSchema()) };
    const checked = checkPatch(patch, liveEditor()?.schema ?? documentSchema(), liveBody);
    if ('refusal' in checked) return refuse(checked.refusal);

    const diagramItems = patch.diagrams ?? [];
    const predecessors = diagramItems.length > 0 ? resolveDiagramPredecessors(checked.body ?? liveBody, diagramItems) : [];
    const uploadedDiagrams: UploadedDiagram[] = [];
    for (const [diagramIndex, item] of diagramItems.entries()) {
      let attachment;
      try { attachment = await api.upload(id, diagramPayload(item.kind, item.source), predecessors[diagramIndex]); }
      catch (failure) { return refuse({ code: 'UPLOAD_FAILED', message: (failure as Error)?.message || 'Upload failed.', diagramIndex }, failure); }
      uploadedFileIds.push(attachment.attachmentId);
      if (epoch !== sessionEpoch.current || activeRef.current !== id || tabOwners.current[id] !== owner || !canEditRef.current) {
        return refuse({ code: 'NOTE_CHANGED', message: 'The open note or its access changed during the upload.', diagramIndex });
      }
      uploadedDiagrams.push({ kind: item.kind, fileId: attachment.attachmentId, source: item.source, replaceIndex: item.replaceIndex });
    }

    const editor = liveEditor();
    const latest = state.current[id] ?? current;
    const title = patch.title !== undefined && patch.title !== latest.title ? patch.title : undefined;
    let body: JSONContent | undefined;
    if (checked.body !== undefined || uploadedDiagrams.length > 0) {
      body = structuredClone(checked.body ?? (editor ? editor.getJSON() : latest.body));
      bindDiagramsIntoDocument(body, uploadedDiagrams);
    }
    let highlightBlockIndex: number | null = null;
    let highlightPos: number | null = null;
    if (!editor) {
      update(id, value => editDraft(value, { ...(title !== undefined ? { title } : {}), ...(body ? { body } : {}) }));
    } else if (body || title !== undefined) {
      const tr = editor.state.tr;
      if (body) {
        const nextDoc = editor.schema.nodeFromJSON(body);
        const mode = patch.mode ?? 'replace_document';
        if (mode === 'replace_selection') {
          const { from, to } = editor.state.selection;
          highlightPos = from;
          const inlineReplacement = nextDoc.childCount === 1 && nextDoc.firstChild?.isTextblock && from < to;
          tr.replaceWith(from, to, inlineReplacement && nextDoc.firstChild ? nextDoc.firstChild.content : nextDoc.content);
        } else if (mode === 'insert_below') {
          const { $to } = editor.state.selection;
          const insertAt = $to.depth >= 1 ? $to.after(1) : editor.state.doc.content.size;
          highlightPos = insertAt;
          tr.insert(insertAt, nextDoc.content);
        } else {
          const prevDoc = editor.state.doc;
          const minCount = Math.min(prevDoc.childCount, nextDoc.childCount);
          let diffIdx = minCount;
          for (let i = 0; i < minCount; i += 1) {
            if (!prevDoc.child(i).eq(nextDoc.child(i))) { diffIdx = i; break; }
          }
          highlightBlockIndex = Math.min(diffIdx, Math.max(0, nextDoc.childCount - 1));
          tr.replaceWith(0, editor.state.doc.content.size, nextDoc.content);
        }
      }
      if (title !== undefined) tr.step(new NoteTitleStep(latest.title, title));
      // One apply is one undo entry: it neither joins the edit before it nor the typing after it.
      editor.view.dispatch(closeHistory(tr));
      editor.view.dispatch(closeHistory(editor.state.tr));
      if (highlightPos !== null || highlightBlockIndex !== null) {
        requestAnimationFrame(() => {
          const live = liveEditor();
          if (!live) return;
          let targetPos: number | null = highlightPos;
          if (targetPos === null && highlightBlockIndex !== null) {
            let offset = 0;
            for (let i = 0; i < live.state.doc.childCount; i += 1) {
              if (i === highlightBlockIndex) { targetPos = offset; break; }
              offset += live.state.doc.child(i).nodeSize;
            }
          }
          if (targetPos === null) return;
          const safePos = Math.max(0, Math.min(targetPos, Math.max(0, live.state.doc.content.size - 1)));
          const rawNode = live.view.nodeDOM(safePos) ?? live.view.domAtPos(safePos).node;
          const el = rawNode instanceof HTMLElement ? rawNode : rawNode?.parentElement;
          const blockEl = el?.closest('.ProseMirror > *') ?? el;
          if (blockEl instanceof HTMLElement) {
            if (typeof blockEl.scrollIntoView === 'function') {
              blockEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            blockEl.classList.remove('note-ai-applied-flash');
            void blockEl.offsetWidth;
            blockEl.classList.add('note-ai-applied-flash');
            window.setTimeout(() => blockEl.classList.remove('note-ai-applied-flash'), 2400);
          }
        });
      }
    }
    assistant?.notifyDraftChanged(paneId);
    return { applied: true, uploadedFileIds };
  }, [api, assistant, paneId]);

  useEffect(() => {
    if (!assistant) return;
    return assistant.registerPane(paneId, { paneId, getSnapshot: getDraftSnapshot, applyPatch: applyAssistantPatch });
  }, [assistant, paneId, getDraftSnapshot, applyAssistantPatch]);
  useEffect(() => { assistant?.notifyDraftChanged(paneId); }, [assistant, paneId, active, drafts, saveStates, canEdit, invalid]);
  const handleEditorReady = useCallback((instance: Editor | null) => {
    editorRef.current = instance;
    instance?.on('transaction', ({ transaction }) => {
      const title = titleOfTransaction(transaction);
      const id = activeRef.current;
      if (title !== undefined && id) update(id, value => editDraft(value, { title }));
    });
    const pasted = () => { setTimeout(() => { if (activeRef.current) void foreignRef.current?.adopt(activeRef.current); }, 0); };
    instance?.on('paste', pasted); instance?.on('drop', pasted);
    // Hosts read the selection from the draft snapshot; a selected range or its end is news for them.
    let selected = false;
    instance?.on('selectionUpdate', ({ editor }) => {
      const now = !editor.state.selection.empty;
      if (now || selected) assistant?.notifyDraftChanged(paneId);
      selected = now;
    });
    assistant?.notifyDraftChanged(paneId);
  }, [assistant, paneId]);
  useEffect(() => {
    if (!arrival || arrival.id !== active) return;
    const frame = requestAnimationFrame(() => {
      setArrival(undefined);
      if (arrival.focus) { paneRef.current?.querySelector<HTMLElement>('.note-header-title-input, .page-title .ProseMirror')?.focus(); return; }
      const editor = editorRef.current, place = editor && !editor.isDestroyed && arrival.text ? findText(editor.state.doc, arrival.text) : null;
      if (!editor || !place) return;
      const from = editor.view.domAtPos(place.from), to = editor.view.domAtPos(place.to), range = document.createRange();
      range.setStart(from.node, from.offset); range.setEnd(to.node, to.offset);
      (from.node instanceof Element ? from.node : from.node.parentElement)?.scrollIntoView({ block: 'center' });
      if (typeof Highlight === 'undefined') return;
      const mark = new Highlight(range);
      CSS.highlights.set('note-arrival', mark);
      setTimeout(() => { if (CSS.highlights.get('note-arrival') === mark) CSS.highlights.delete('note-arrival'); }, 5_000);
    });
    return () => cancelAnimationFrame(frame);
  }, [arrival, active, drafts]);
  useEffect(() => { onDirty(nativeDirty || Object.values(drafts).some(value => value.dirty) || Object.values(commentDrafts).some(value => !!value.body.trim() || value.busy) || Object.values(propertyDrafts).some(value => value.dirty || value.busy)); }, [nativeDirty, drafts, commentDrafts, propertyDrafts, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // Persist unsaved note drafts to local cache immediately so closing or restarting the app preserves edits.
  const flushDirtyDraftsToCache = useCallback(() => {
    let everyOne = true;
    for (const [id, current] of Object.entries(state.current)) {
      if (!current.dirty) continue;
      const body = id === activeRef.current && editorRef.current && !editorRef.current.isDestroyed
        ? editorRef.current.getJSON()
        : current.body;
      everyOne = writeCachedDraft({
        spaceId: current.note.spaceId,
        noteId: id,
        title: current.title,
        body: releaseUnknown(body),
        baseRevision: current.note.revision,
        ...(current.staleBase ? {} : { base: { title: current.note.title, body: releaseUnknown(current.note.bodyJson) } }),
        updatedAt: new Date().toISOString(),
      }) && everyOne;
    }
    setKept(everyOne);
  }, []);

  useEffect(() => {
    let anyChanged = false;
    for (const [id, current] of Object.entries(drafts)) {
      if (current.dirty && lastEditVersionRef.current[id] !== current.version) {
        lastEditVersionRef.current[id] = current.version;
        anyChanged = true;
      } else if (!current.dirty && lastEditVersionRef.current[id] !== undefined) {
        delete lastEditVersionRef.current[id];
        // Edits that returned the note to its saved state leave no draft to keep.
        clearCachedDraft(id);
      }
    }
    if (!anyChanged) return;
    flushDirtyDraftsToCache();
  }, [drafts, flushDirtyDraftsToCache]);

  const [newerVersion, setNewerVersion] = useState<Record<string, number>>({});
  const noteSavedChannelRef = useRef<BroadcastChannel | undefined>(undefined);
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    let channel: BroadcastChannel | undefined;
    try {
      channel = new BroadcastChannel('note-gui:note-saved');
      noteSavedChannelRef.current = channel;
      channel.onmessage = event => {
        const msg = event.data as { noteId?: string; spaceId?: string; revision?: number; sourcePane?: string } | undefined;
        if (!msg?.noteId || typeof msg.revision !== 'number' || msg.sourcePane === paneId) return;
        const current = state.current[msg.noteId];
        if (!current || (msg.spaceId && msg.spaceId !== current.note.spaceId)) return;
        if (msg.revision > current.note.revision) {
          setNewerVersion(values => (values[msg.noteId!] ?? 0) >= msg.revision! ? values : { ...values, [msg.noteId!]: msg.revision! });
        }
      };
    } catch {
      channel = undefined;
    }
    return () => {
      noteSavedChannelRef.current = undefined;
      channel?.close();
    };
  }, [paneId]);

  useEffect(() => {
    const onFlush = () => { flushDirtyDraftsToCache(); saveAll(); };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') onFlush();
      else if (activeRef.current) void recheck(activeRef.current);
    };
    const onFocus = () => {
      if (activeRef.current && document.visibilityState === 'visible') void recheck(activeRef.current, { noticeOnly: true });
    };
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushDirtyDraftsToCache]);

  const untitled = t('Untitled');
  const foreign = foreignRef.current ??= new ForeignFiles({
    api: () => apiRef.current,
    draft: id => state.current[id],
    update: (id, change) => update(id, change, true),
    editor: id => { const editor = editorRef.current; return id === activeRef.current && editor && !editor.isDestroyed ? editor : null; },
    known: id => known.current(id),
    key: id => editorKeys.current[id] ?? id,
    onLeftOut: count => setError(leftOutRef.current(count)),
  });
  /** Notes whose request on its way lacks a block of their text. */
  const incomplete = useRef(new Set<string>());
  const leftOutRef = useRef<(count: number) => string>(() => '');
  leftOutRef.current = count => t('{{count}} pasted pictures or files were left out, because they could not be copied from the other note.', { count });
  const saver = saverRef.current ??= new NoteSaver({
    api: { save: (id, input) => apiRef.current.save(id, input), note: id => apiRef.current.note(id) },
    draft: id => state.current[id],
    update,
    prepare: id => {
      const editor = id === activeRef.current ? editorRef.current : null;
      const dropped = editor && !editor.isDestroyed && !state.current[id]?.pending ? dropUnboundFiles(editor) : 0;
      if (dropped) setError(t('{{count}} image or file blocks without an uploaded file were removed before saving.', { count: dropped }));
      update(id, value => {
        const next = prepareSave(value, untitledRef.current);
        if (next === value) return value;
        if (foreign.in(id).length) incomplete.current.add(id); else incomplete.current.delete(id);
        return { ...next, pending: { ...next.pending!, input: { ...next.pending!.input, bodyJson: foreign.without(id, next.pending!.input.bodyJson) } } };
      });
      void foreign.adopt(id);
      return state.current[id];
    },
    canSave: id => {
      const current = state.current[id];
      return !!current?.note.canEdit && spaceWritable.current && !current.staleBase && !invalidRef.current[id];
    },
    join: (id, note) => takeOver(id, note, true),
    delay: () => readAutoSavePreference().enabled ? AUTOSAVE_DELAY : null,
    onState: (id, value, failure) => {
      setSaveStates(values => ({ ...values, [id]: value }));
      const offline = value === 'failed' && isConnectionLoss(failure);
      // A new try is under way, not yet a better state.
      if (value !== 'saving') setUnreached(ids => ids.has(id) === offline ? ids : new Set(offline ? [...ids, id] : [...ids].filter(other => other !== id)));
      // Without automatic saving, and for a text that the server refuses, the reason has to be read.
      if (value === 'failed') settleLeft();
      if (value === 'failed' && !(quiet && offline) && (!readAutoSavePreference().enabled || (failure instanceof ApiError && failure.code === 'INVALID_INPUT'))) { saveError.current = failure?.message ?? ''; setError(saveError.current); }
      else if (value === undefined) setError(current => current === saveError.current ? '' : current);
    },
    onSaved: (id, note) => {
      if (note.id !== id) rename(id, note.id);
      const by = userNameRef.current;
      if (by && !note.editorName) update(note.id, value => ({ ...value, note: { ...value.note, editorName: by } }));
      // What this request had to leave out is not saved yet. It goes with the next one as soon as its file belongs to this note.
      if (incomplete.current.delete(id)) {
        update(note.id, value => ({ ...value, dirty: true }));
        void foreign.adopt(note.id).then(() => { if (state.current[note.id]?.dirty && !foreign.in(note.id).length) saverRef.current?.edited(note.id, true); });
      }
      if (!state.current[note.id]?.dirty) clearCachedDraft(note.id);
      clearLatest([note.id]);
      setNewerVersion(values => {
        if (!(note.id in values)) return values;
        const { [note.id]: _, ...rest } = values;
        return rest;
      });
      try {
        noteSavedChannelRef.current?.postMessage({ noteId: note.id, spaceId: note.spaceId, revision: note.revision, sourcePane: paneId });
      } catch {
        // Ignore broadcast failures in restricted environments.
      }
      window.dispatchEvent(new Event('note-changed'));
      settleLeft();
    },
    onLost: markNoteLost,
  });
  const saveError = useRef('');
  const apiRef = useRef(api); apiRef.current = api;
  const untitledRef = useRef(untitled); untitledRef.current = untitled;
  const userNameRef = useRef(userName); userNameRef.current = userName;
  const save = (targetId?: string) => {
    const id = targetId ?? activeRef.current;
    // A draft of an earlier version of this editor does not know what it was based on; the writer decides first.
    if (id && id === activeRef.current && state.current[id]?.staleBase) void checkLatest();
    if (!id) return Promise.resolve(false);
    // What was pasted from another note goes with the text when its copy is quick.
    return foreign.in(id).length ? Promise.race([foreign.adopt(id), new Promise(done => setTimeout(done, 3_000))]).then(() => saver.save(id)) : saver.save(id);
  };
  const removal = useFileRemoval(active, () => editorRef.current && !editorRef.current.isDestroyed ? editorRef.current : null, async (noteId, id) => {
    if (!apiRef.current.deleteAttachment) return;
    await apiRef.current.deleteAttachment(id);
    foreign.erased(noteId, id);
    window.dispatchEvent(new CustomEvent('note-attachment-deleted', { detail: { fileId: id, noteId } }));
  }, failure => {
    const message = formatFailure(failure, t('Could not delete the attachment. Please try again.'));
    if (Object.keys(state.current).length) setError(message);
    else reportUndoFailure(message);
  });
  /** Works wherever the page has the focus; it may be on nothing after a click on something that is gone. */
  const saveByKey = useRef(() => {});
  saveByKey.current = () => { const pane = paneRef.current; if (pane && !pane.closest('[hidden]') && pane.checkVisibility?.() !== false) void save(); };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || (event.code !== 'KeyS' && event.key.toLowerCase() !== 's')) return;
      event.preventDefault();
      if (!event.repeat) saveByKey.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const saveAll = () => { if (readAutoSavePreference().enabled) for (const id of Object.keys(state.current)) void saver.save(id); };
  const saveAllRef = useRef(saveAll); saveAllRef.current = saveAll;
  useEffect(() => {
    const retry = () => saver.retry();
    window.addEventListener('online', retry);
    return () => { window.removeEventListener('online', retry); saveAllRef.current(); saver.dispose(); };
  }, [saver]);
  const offline = unreached.size > 0;
  useEffect(() => {
    onOutage?.(offline ? { kept, retry: () => saver.retry() } : undefined);
    return () => onOutage?.(undefined);
  }, [offline, kept, saver, onOutage]);

  /**
   * Brings a newer version of the note under the text on the screen. Nothing that stands there is replaced by an older text: the
   * version counts, or that the note was read after the state `seen` and nothing was saved since. A host that writes on the device
   * first counts its own versions, so the text of somebody else can come under a number that is already known.
   */
  async function takeOver(id: string, note: Note, conflict = false, seen?: Note) {
    const known = state.current[id];
    if (!known) return;
    if (known.staleBase || (note.title === known.note.title && sameBody(note.bodyJson, known.note.bodyJson)) || (saver.busy(id) && !conflict)) {
      update(id, value => conflict ? { ...value, note, pending: undefined } : acceptMetadata(value, note));
      return;
    }
    const live = () => { const editor = editorRef.current; return id === activeRef.current && editor && !editor.isDestroyed ? editor : null; };
    // A syllable that is just being composed belongs to the keyboard; wait for its end.
    if (live()?.view.composing) await new Promise<void>(done => {
      const dom = live()!.view.dom, end = () => { clearTimeout(timer); dom.removeEventListener('compositionend', end); setTimeout(done, 0); };
      const timer = setTimeout(end, 3_000);
      dom.addEventListener('compositionend', end);
    });
    const current = state.current[id];
    if (!current) return;
    if (!conflict && (saver.busy(id) || (note.revision <= current.note.revision && current.note !== seen))) { update(id, value => acceptMetadata(value, note)); return; }
    const mine = current.dirty, before = current.body, result = rebaseDraft(current, note), editor = live();
    commit(values => ({ ...values, [id]: result.draft }));
    if (editor) replaceContent(editor, result.draft.body);
    if (!state.current[id].dirty) { clearCachedDraft(id); saver.forget(id); }
    if (mine && !sameBody(before, result.draft.body)) setJoined(values => ({ ...values, [id]: result.kept > 0 }));
    setNewerVersion(values => {
      if (!(id in values)) return values;
      const { [id]: _, ...rest } = values;
      return rest;
    });
  }
  const checked = useRef<Record<string, number>>({});
  const recheckLater = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(recheckLater.current), []);
  known.current = async id => {
    const now = state.current[id] ? id : renamed.current[id] ?? id;
    if (state.current[now]?.note.revision !== 0) return now;
    update(now, value => ({ ...value, dirty: true, version: value.version + 1 }));
    await saver.save(now);
    if (!renamed.current[now]) throw new Error(t('This note is not saved yet. Try again when it is.'));
    return renamed.current[now];
  };
  /** Another device may have written while this note was not looked at. */
  async function recheck(id: string, options?: { force?: boolean; noticeOnly?: boolean }) {
    if (saver.busy(id) || !state.current[id] || state.current[id].note.revision === 0) return;
    if (!options?.force) {
      const wait = (checked.current[id] ?? 0) + 5_000 - Date.now();
      if (wait > 0) {
        // Put off, not dropped: somebody else may have saved since the last look.
        clearTimeout(recheckLater.current);
        recheckLater.current = setTimeout(() => { if (activeRef.current === id && document.visibilityState !== 'hidden') void recheck(id, options); }, wait);
        return;
      }
    }
    checked.current[id] = Date.now();
    const epoch = sessionEpoch.current, seen = state.current[id].note;
    try {
      const note = await apiRef.current.note(id);
      if (epoch !== sessionEpoch.current) return;
      if (options?.noticeOnly) {
        if (note.revision > seen.revision || note.title !== seen.title || !sameBody(note.bodyJson, seen.bodyJson)) {
          setNewerVersion(values => ({ ...values, [id]: Math.max(note.revision, seen.revision + 1) }));
        }
        return;
      }
      await takeOver(id, note, false, seen);
    } catch (failure) { if (epoch === sessionEpoch.current && isNoteLoss(failure)) markNoteLost(id); }
  }
  /** A new note gets its id from the server with its first save; the open text goes on under that id. */
  function rename(from: string, to: string) {
    if (from === to) return;
    if (!state.current[from] && !tabsRef.current.includes(from) && activeRef.current !== from) return;
    const moved = <T,>(values: Record<string, T>) => {
      if (!(from in values)) return values;
      const next = { ...values, [to]: values[from] };
      delete next[from];
      return next;
    };
    renamed.current[from] = to;
    editorKeys.current[to] = editorKeys.current[from] ?? from;
    tabOwners.current = moved(tabOwners.current);
    lastEditVersionRef.current = moved(lastEditVersionRef.current);
    commit(values => {
      const next = moved(values);
      const entry = next[to];
      if (!entry || entry.note.id === to) return next;
      return { ...next, [to]: { ...entry, note: { ...entry.note, id: to } } };
    });
    setCommentDrafts(moved); setPropertyDrafts(moved); setSaveStates(moved); setJoined(moved);
    tabsRef.current = tabsRef.current.map(id => id === from ? to : id); setTabs(tabsRef.current);
    clearCachedDraft(from);
    if (state.current[to]?.dirty) { flushDirtyDraftsToCache(); saver.edited(to); }
    if (activeRef.current === from) { activeRef.current = to; setActive(to); onLocation(to); }
  }
  const renameRef = useRef(rename); renameRef.current = rename;

  function acceptRestore(note: Note) {
    const current = state.current[note.id];
    if (!current) return;
    if (!current.dirty) {
      clearCachedDraft(note.id);
      delete lastEditVersionRef.current[note.id];
      clearLatest([note.id]);
    }
    update(note.id, value => value.dirty ? acceptMetadata(value, note) : openDraft(note));
    if (!current.dirty && activeRef.current === note.id) setEditorEpoch(value => value + 1);
  }
  async function closeTabs(idsToClose: string[]) {
    if (idsToClose.length === 0) return;
    if (autoSavePref.enabled) await Promise.all(idsToClose.map(async id => { await foreign.adopt(id); return state.current[id]?.dirty ? saver.save(id) : true; }));
    const closable: string[] = [];
    for (const id of idsToClose) {
      const currentDraft = state.current[id];
      const isDirty = Boolean(
        currentDraft?.dirty
        || (id === active && nativeDrafts.current.size > 0)
        || commentDrafts[id]?.body.trim()
        || commentDrafts[id]?.busy
        || propertyDrafts[id]?.dirty
        || propertyDrafts[id]?.busy,
      );
      if (!await canClose(currentDraft && { ...currentDraft, dirty: isDirty }, () => askDiscard(t('Discard unsaved changes and close the tab?')))) {
        continue;
      }
      closable.push(id);
    }
    if (closable.length === 0) return;
    const closeSet = new Set(closable);
    for (const id of closable) clearCachedDraft(id);
    showTabs(values => values.filter(value => !closeSet.has(value)));
    const remaining = tabsRef.current;
    drop(closable);
    if (activeRef.current && closeSet.has(activeRef.current)) {
      const next = remaining.at(-1) || null;
      activeRef.current = next; setActive(next);
      onLocation(next);
    }
  }
  const forceCloseNote = useCallback((id: string) => {
    clearCachedDraft(id);
    saverRef.current?.forget(id);
    delete tabOwners.current[id];
    delete lastEditVersionRef.current[id];
    setLatestByNote(values => {
      if (!(id in values)) return values;
      const next = { ...values };
      delete next[id];
      return next;
    });
    const currentTabs = tabsRef.current;
    if (!currentTabs.includes(id) && activeRef.current !== id) return;
    const remaining = currentTabs.filter(value => value !== id);
    setTabs(remaining);
    commit(values => {
      if (!(id in values)) return values;
      const next = { ...values };
      delete next[id];
      return next;
    });
    setCommentDrafts(values => {
      if (!(id in values)) return values;
      const next = { ...values };
      delete next[id];
      return next;
    });
    setPropertyDrafts(values => {
      if (!(id in values)) return values;
      const next = { ...values };
      delete next[id];
      return next;
    });
    if (activeRef.current === id) {
      const next = remaining.at(-1) || null;
      setActive(next);
      onLocation(next);
    }
  }, [onLocation]);
  const dismissNoteDetails = useCallback((): boolean => {
    if (detailsRef.current !== 'details') return false;
    const id = activeRef.current;
    if (!id || !state.current[id]) return false;
    if (paneRef.current?.closest('[hidden]')) return false;
    if (hasVisibleDialog()) return false;
    detailsRef.current = null;
    setDetails(null);
    return true;
  }, []);
  useEffect(() => {
    if (!navigation) return;
    return navigation.registerDismissDetails(paneId, dismissNoteDetails);
  }, [navigation, paneId, dismissNoteDetails]);
  const showHistory = useRef<() => boolean>(() => false);
  showHistory.current = () => {
    if (!activeRef.current || !state.current[activeRef.current]) return false;
    openDetails('history');
    return true;
  };
  useEffect(() => navigation?.registerShowHistory(paneId, () => showHistory.current()), [navigation, paneId]);
  const allWords = useRef<() => string>(() => ''); allWords.current = () => [takenRef.current?.words, ...Object.keys(state.current).map(wordsOf)].filter(Boolean).join('\n\n');
  useEffect(() => navigation?.registerLeaving(paneId, {
    words: () => allWords.current(),
    blocks: () => {
      const saver = saverRef.current;
      if (takenRef.current?.words || nativeDrafts.current.size || Object.keys(state.current).some(hasPanelText)) return true;
      const automatic = readAutoSavePreference().enabled;
      return Object.entries(state.current).some(([id, value]) => value.dirty && (!automatic || value.staleBase || saver?.failed(id) || !value.note.canEdit || !survivesClosing(JSON.stringify(value.body))));
    },
    saveAll: async () => {
      if (!readAutoSavePreference().enabled) return !Object.values(state.current).some(value => value.dirty);
      const ids = Object.keys(state.current).filter(id => state.current[id].dirty);
      await Promise.all(ids.map(async id => { await foreignRef.current?.adopt(id); await saverRef.current!.save(id); }));
      return !Object.values(state.current).some(value => value.dirty);
    },
    discard: () => { setTaken(undefined); drop(Object.keys(state.current).map(id => { clearCachedDraft(id); return id; })); },
  }), [navigation, paneId]);
  useEffect(() => {
    if (!navigation) return;
    const stopClose = navigation.registerClose(forceCloseNote);
    const stopRename = navigation.registerRename((from, to) => renameRef.current(from, to));
    return () => { stopClose(); stopRename(); };
  }, [navigation, forceCloseNote]);
  function close(id: string) {
    closeTabs([id]);
  }
  function renderExtraIcon(icon?: NoteHeaderExtraMenuIcon) {
    switch (icon) {
      case 'pin': return <IconPin size={16} />;
      case 'subpage': return <IconFilePlus size={16} />;
      case 'duplicate': return <IconCopy size={16} />;
      case 'folder': return <IconFolder size={16} />;
      case 'move': return <IconFolderShare size={16} />;
      case 'icon': return <IconPalette size={16} />;
      case 'share': return <IconShare size={16} />;
      case 'trash': return <IconTrash size={16} />;
      case 'attach': return <IconPaperclip size={16} />;
      default: return <IconDots size={16} />;
    }
  }
  /** Comments and the assistant belong to a note that the server knows. */
  function withKnownNote(run: () => void) {
    if (!activeRef.current || state.current[activeRef.current]?.note.revision !== 0) { run(); return; }
    known.current(activeRef.current).then(run, failure => setError((failure as Error).message));
  }
  function openDetails(panel: NotePanel) {
    withKnownNote(() => showDetails(panel));
  }
  function showDetails(panel: NotePanel) {
    const id = activeRef.current;
    // Properties, comments and versions belong to the stored text.
    if (id && state.current[id]?.dirty && autoSavePref.enabled) void saver.save(id);
    setOpenedDetails(true); setDetailPanel(panel); setDetails('details');
  }
  function toggleKnowledge() {
    setOpenedKnowledge(true); setDetails(value => value === 'knowledge' ? null : 'knowledge');
  }
  function closePanel(reason: 'escape' | 'close' | 'back' = 'close') {
    const closingAssistant = detailsRef.current === 'assistant';
    setDetails(null);
    const touchDevice = typeof window !== 'undefined' && (
      window.matchMedia?.('(pointer: coarse)').matches === true
      || (window.matchMedia?.('(hover: none)').matches === true && (navigator.maxTouchPoints ?? 0) > 0)
    );
    const focusEditor = () => {
      const editor = editorRef.current;
      if (editor && !editor.isDestroyed) {
        editor.commands.focus(null, { scrollIntoView: false });
        return true;
      }
      return false;
    };
    const focusHeaderFallback = () => {
      const root = paneRef.current;
      if (!root) return;
      const candidates = [
        ...(closingAssistant ? Array.from(root.querySelectorAll<HTMLElement>('[data-note-assistant-toggle="true"]')) : []),
        ...Array.from(root.querySelectorAll<HTMLElement>('.note-page-actions button:not([disabled]), .note-doc-header button:not([disabled])')),
      ];
      const visible = candidates.find(el => {
        if (el.closest('[hidden], [aria-hidden="true"]')) return false;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      });
      visible?.focus({ preventScroll: true });
    };
    if (reason === 'escape') {
      requestAnimationFrame(() => {
        if (!focusEditor()) focusHeaderFallback();
      });
      return;
    }
    if (touchDevice || reason === 'back') {
      requestAnimationFrame(focusHeaderFallback);
      return;
    }
    requestAnimationFrame(() => {
      if (!focusEditor()) focusHeaderFallback();
    });
  }
  function toggleAssistant() { withKnownNote(showAssistant); }
  function showAssistant() {
    setOpenedAssistant(true);
    if (details === 'assistant') closePanel('close');
    else setDetails('assistant');
  }
  const openAssistantRef = useRef(() => {});
  openAssistantRef.current = () => {
    if (!hasDocumentAssistant) return;
    withKnownNote(() => {
      setOpenedAssistant(true);
      setDetails('assistant');
    });
  };
  useEffect(() => {
    const onWish = () => {
      if (paneRef.current?.closest('[hidden]')) return;
      openAssistantRef.current();
    };
    window.addEventListener('note-gui-ai-wish', onWish);
    return () => window.removeEventListener('note-gui-ai-wish', onWish);
  }, []);
  async function copyUnsavedText(id: string) {
    const current = state.current[id];
    if (!current) return;
    const editor = editorRef.current;
    const body = editor && !editor.isDestroyed && activeRef.current === id ? editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n') : '';
    try { await navigator.clipboard.writeText(`${current.title}\n\n${body}`); setCopyNotice(t('Copied the unsaved text.')); }
    catch { setCopyNotice(t('Copying failed. Select the text in the note and copy it.')); }
  }
  async function restoreRevision() {
    if (!revision || await ask({ title: t('Restore this version?'), text: t('The text of now stays in the history.'), confirm: t('Restore this version') }) === null) return;
    const id = revision.noteId;
    if (state.current[id]?.dirty && !await saver.save(id)) return;
    try {
      const note = await api.restore(id, revision.current.revision, state.current[id].note.revision);
      acceptRestore(note); setRevision(undefined);
      window.dispatchEvent(new Event('note-changed'));
    } catch (failure) { setError((failure as Error).message); }
  }
  /** With two notes side by side only this one goes on the paper. */
  function printPane() {
    const pane = paneRef.current;
    pane?.setAttribute('data-printing', '');
    window.addEventListener('afterprint', () => pane?.removeAttribute('data-printing'), { once: true });
    void printLoaded();
  }
  async function copyTakenWords() {
    if (!taken?.words) return;
    try { await navigator.clipboard.writeText(taken.words); setCopyNotice(t('Copied the unsaved text.')); setTaken({ words: '' }); }
    catch { setCopyNotice(t('Copying failed. Select the text and copy it.')); }
  }
  function exportNote(form: 'print' | 'markdown' | 'html') {
    if (!draft) return;
    if (form === 'print') { printPane(); return; }
    const body = editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.getJSON() : draft.body;
    void (form === 'markdown' ? exportNoteMarkdown : exportNoteHtml)(draft.title, body, t('Untitled'));
  }
  const hasDocumentAssistant = Boolean(assistant?.bridge?.mountDocumentAssistant);
  const toggleToolbarVisibility = () => {
    const next = !showToolbar;
    setShowToolbar(next);
    writeGlobalToolbarVisibility(next);
  };
  const [paneWidth, setPaneWidth] = useState(Infinity);
  useEffect(() => {
    if (!paneRef.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setPaneWidth(entry.contentRect.width));
    observer.observe(paneRef.current);
    return () => observer.disconnect();
  }, []);

  async function checkLatest() {
    if (!active) return;
    const id = active;
    const epoch = sessionEpoch.current;
    setError('');
    try {
      const note = await api.note(id);
      const current = state.current[id];
      if (epoch !== sessionEpoch.current || activeRef.current !== id || !ownsTab() || !current) return;
      setLatestByNote(values => {
        const next = { ...values };
        if (hasServerChanges(current, note)) next[id] = openDraft(note);
        else delete next[id];
        return next;
      });
    } catch (e) {
      if (epoch === sessionEpoch.current && ownsTab()) setError((e as Error).message);
    }
  }

  function goToHeading(index: number) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return;
    const places: number[] = [];
    editor.state.doc.descendants((node, pos) => { if (node.type.name === 'heading') places.push(pos); });
    const heading = places[index] === undefined ? null : editor.view.nodeDOM(places[index]);
    if (narrow) setDetails(null);
    // On a phone the panel covers the text until the next frame.
    if (heading instanceof HTMLElement) requestAnimationFrame(() => heading.scrollIntoView({ block: 'start', behavior: 'smooth' }));
  }

  const knowledge = knowledgeContext && draft && active && <Fragment key={contextEpoch}>
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) && <Text size="xs" c="dimmed">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') : t('Existing body')}</Text>}
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' && <Text size="sm">{t('This body does not separate human-written content from earlier automatic summaries. The original was preserved.')}</Text>}
           <NoteCurrentKnowledge key={`${active}:${draft.note.revision}`} api={knowledgeContext} noteId={active} spaceId={draft.note.spaceId}/>
           <NoteKnowledgeContext api={knowledgeContext} note={draft.note}/>
  </Fragment>;
  const titleInput = draft && active && <Popover opened={titleLimitHit} position="bottom-start" withinPortal zIndex={1400} trapFocus={false} returnFocus={false} onChange={opened => { if (!opened) setTitleLimitHit(false); }}>
              <Popover.Target>
                <input
                  type="text"
                  className="note-header-title-input"
                  aria-label={t('Page title')}
                  aria-invalid={titleLimitHit || undefined}
                  value={draft.title}
                  placeholder={t('Untitled')}
                  readOnly={!canEdit || Boolean(invalid[active])}
                  onChange={event => {
                    if (!canEdit || invalid[active]) return;
                    const nextTitle = event.currentTarget.value;
                    if (rejectsTitleEdit(draft.title.length, nextTitle.length)) { setTitleLimitHit(true); return; }
                    setTitleLimitHit(false);
                    update(active, value => editDraft(value, { title: nextTitle }));
                  }}
                  onBlur={() => setTitleLimitHit(false)}
                  onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      const editor = editorRef.current;
                      if (!editor) return;
                      editor.commands.setTextSelection(1);
                      // At once: letters typed right after Enter belong to the text.
                      editor.view.focus();
                    }
                  }}
                />
              </Popover.Target>
              <Popover.Dropdown role="alert" className="note-title-limit-message">{t(TITLE_LIMIT_MESSAGE, { max: NOTE_TITLE_MAX_LENGTH })}</Popover.Dropdown>
            </Popover>;
  const saveState = active ? saveStates[active] : undefined;
  const editorKey = `${paneId}:${active && editorKeys.current[active] || active}:${editorEpoch}`;
  const [headingGone, setHeadingGone] = useState(false);
  useEffect(() => {
    const heading = quiet && paneRef.current?.querySelector('.page-title');
    if (!heading || typeof IntersectionObserver === 'undefined') return;
    const watch = new IntersectionObserver(entries => setHeadingGone(!entries.at(-1)!.isIntersecting));
    watch.observe(heading);
    return () => { watch.disconnect(); setHeadingGone(false); };
  }, [quiet, editorKey, !draft]);
  const headerActions: {
    label: string; tooltip?: string; icon: ReactNode; minWidth: number; run: () => void;
    color?: string; pressed?: boolean; expanded?: boolean; assistantToggle?: boolean;
  }[] = [];
  if (active && hostActions?.onShare) headerActions.push({
    label: t('Share'), icon: <IconShare size={18} stroke={1.6}/>, minWidth: 430,
    run: () => hostActions.onShare?.(active),
  });
  if (active && hostActions?.onToggleFavorite) {
    const favorited = Boolean(hostActions.isFavorite?.(active));
    headerActions.push({
      label: favorited ? t('Remove from favorites') : t('Add to favorites'),
      icon: favorited ? <IconStarFilled size={18}/> : <IconStar size={18} stroke={1.6}/>,
      pressed: favorited, color: favorited ? 'yellow' : 'gray', minWidth: 500,
      run: () => {
        hostActions.onToggleFavorite?.(active);
        setHostControlTick(v => v + 1);
      },
    });
  }
  if (hasDocumentAssistant) headerActions.push({
    label: t('AI assistant'), icon: <IconSparkles size={19} stroke={1.5}/>, minWidth: 370,
    expanded: details === 'assistant', color: details === 'assistant' ? 'blue' : 'gray', run: toggleAssistant, assistantToggle: true,
  });
  headerActions.push({
    label: t('Comments and note details'), tooltip: t('Comments'), icon: <IconMessage size={20} stroke={1.5}/>,
    expanded: details === 'details', minWidth: 560,
    run: () => { if (details === 'details') setDetails(null); else openDetails('comments'); },
  });
  const effectiveShowMobileToolbar = Boolean(narrow && showToolbar);
  const effectiveShowDesktopToolbar = Boolean(!narrow && showToolbar);
  return <NativeDraftContext.Provider value={reportNativeDraft}><DocmostPaneProvider><section ref={paneRef} className="pane note-gui-pane" data-writing={writing} data-panel={quiet && details ? details : undefined} aria-label={t('{{pane}} editor pane', { pane: t(paneId) })} onFocusCapture={onActivate} onPointerDownCapture={onActivate}>
    {(quiet ? !narrow && tabs.length > 1 : !appearance.hideTabs) && <Box className="note-gui-tabs" data-has-controls={Boolean(leadingTabControls || trailingTabControls) || undefined}>
      {leadingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-leading">{leadingTabControls}</Group>}
      <Box className="note-gui-tabs-scroll"><Tabs value={active} onChange={id => { if (id) void open(id); }}>
        <Tabs.List aria-label={t('{{pane}} note tabs', { pane: t(paneId) })} style={{ flexWrap: 'nowrap' }}>
          {tabs.map(id => {
            const tabDirty = Boolean(drafts[id]?.dirty || (id === active && nativeDirty) || commentDrafts[id]?.body.trim() || commentDrafts[id]?.busy || propertyDrafts[id]?.dirty || propertyDrafts[id]?.busy);
            const assistantStatus = hostActions?.getAssistantStatus?.(id);
            return <Group key={id} gap={2} wrap="nowrap" className="note-gui-tab-item">
              <Tabs.Tab
                value={id}
                data-dirty={tabDirty && !quiet ? 'true' : undefined}
                data-assistant-status={assistantStatus}
                title={assistantStatus === 'running' ? t('AI response in progress') : assistantStatus === 'ready' ? t('AI response ready') : tabDirty && !quiet ? t('Unsaved edits (not yet synced to server)') : (drafts[id]?.title || t('Untitled'))}
                onContextMenu={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  const x = Math.min(event.clientX, Math.max(8, window.innerWidth - 236));
                  const y = Math.min(event.clientY, Math.max(8, window.innerHeight - 340));
                  setTabContextMenu({ tabId: id, x, y });
                }}
              >
                {assistantStatus && <span className="note-gui-tab-assistant-dot" data-status={assistantStatus} aria-hidden="true" />}
                {tabDirty && !quiet && <span className="note-gui-tab-dirty-dot" aria-hidden="true" />}
                {drafts[id]?.title || t('Untitled')}{tabDirty && !quiet ? ' •' : ''}
              </Tabs.Tab>
              <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t('Close tab {{title}}', { title: String(drafts[id]?.title) })} disabled={busy} onClick={() => close(id)}>×</ActionIcon>
            </Group>;
          })}
        </Tabs.List>
      </Tabs></Box>
      {trailingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-trailing">{trailingTabControls}</Group>}
    </Box>}
    {error && <Alert color="red" role="alert">{error}</Alert>}{busy && !quiet && <p role="status">{t('Processing…')}</p>}
    {taken?.words && (draft || missing) && <TakenWords words={taken.words} copied={copyNotice} onCopy={() => void copyTakenWords()} onDiscard={() => setTaken(undefined)}/>}
    {taken && !draft && !missing && !busy ? <TakenNote words={taken.words} copied={copyNotice} onCopy={() => void copyTakenWords()} onBack={() => { setTaken(undefined); if (hostActions?.onBack) hostActions.onBack(); else onLocation(null); }}/>
    : quiet && missing ? <MissingNote failure={missing.failure} onRetry={() => { setMissing(undefined); void open(missing.id, request); }} onBack={activeRef.current && activeRef.current !== missing.id ? () => { setMissing(undefined); onLocation(activeRef.current); } : hostActions?.onBack}/>
    : quiet && (!draft || !active) ? (busy ? <LoadingNote/> : <div className="empty"><p>{t('Select a note')}</p></div>)
    : !draft || !active ? <div className="empty"><h2>{t('Select a note')}</h2>{narrow ? <><p>{t('Open a note from the note list or create a new note.')}</p>{onOpenTree && <Button variant="light" size="sm" aria-controls="page-navigation" onClick={onOpenTree}>{t('Open note list')}</Button>}</> : <p>{t('Open a note from the tree on the left or create a new note.')}</p>}</div> : <div className="note-gui-page">
      {latest && <Alert color="orange"><p>{t('Server version {{revision}} · {{title}}. Your current edits are kept.', { revision: latest.note.revision, title: latest.title })}</p><details><summary>{t('View server original')}</summary><pre>{JSON.stringify(latest.body, null, 2)}</pre></details><Group>
        <Button onClick={async () => { if (await askDiscard(t('Discard your changes and open the server version?'))) { clearCachedDraft(active); delete lastEditVersionRef.current[active]; update(active, () => latest); setEditorEpoch(value => value + 1); setError(''); clearLatest([active]); } }}>{t('Open server version')}</Button>
        <Button variant="subtle" onClick={() => clearLatest([active])}>{t('Keep my edits')}</Button>
      </Group></Alert>}
      {newerVersion[active] !== undefined && newerVersion[active] > draft.note.revision && !latest && <div className="note-newer-version-banner" role="status">
        <span>{t('New version available')}</span>
        <Button size="compact-xs" variant="subtle" onClick={() => void recheck(active, { force: true })}>{t('View')}</Button>
      </div>}
      <NoteNotices refused={draft.dirty && !canEdit} joined={joined[active]} onCopy={() => void copyUnsavedText(active)} copied={copyNotice} onCompare={() => openDetails('history')} onJoinedRead={() => setJoined(({ [active]: _, ...values }) => values)}/>
      <NotePaneMetaContext.Provider value={{ paneId, spaceId: draft.note.spaceId, noteId: active }}>
      <Page editorKey={editorKey} cover={revision?.current && revision.noteId === active ? <RevisionView api={api} noteId={active} revision={revision} onRestore={canEdit && revision.current.revision !== draft.note.revision ? () => void restoreRevision() : undefined} onClose={() => { setRevision(undefined); if (narrow) openDetails('history'); }}/> : undefined} header={quiet ? <DocumentHeader api={api} note={draft.note} narrow={!!narrow} actions={hostActions}
        title={headingGone ? draft.title || t('Untitled') : undefined} dirty={draft.dirty} saveState={saveState} offline={unreached.has(active)} kept={kept} automatic={autoSavePref.enabled} canSave={canEdit && !invalid[active]} onSave={() => void save()}
        panel={details} onAssistant={hasDocumentAssistant ? toggleAssistant : undefined} onDetails={() => { if (details === 'details') setDetails(null); else openDetails(detailPanel); }}
        split={split} onSplit={onSplit} onExport={exportNote}/> : <>
        <Group gap="xs" wrap="nowrap" className="note-page-breadcrumb">
          {appearance.hideTabs && leadingTabControls}
          <IconFileText size={17} stroke={1.5}/>
          {appearance.titlePlacement === 'header' ? (
            titleInput
          ) : (
            <Text size="sm" truncate>{draft.title || t('Untitled')}</Text>
          )}
        </Group>
        <Group gap={2} wrap="nowrap" className="note-page-actions" data-compact={paneWidth < 720 || undefined}>
        <Tooltip label={t('Check latest version')} position="bottom">
          <ActionIcon variant="subtle" color="gray" aria-label={t('Check latest version')} disabled={busy} style={{ display: paneWidth < 620 ? 'none' : undefined }} onClick={checkLatest}><IconRefresh size={18}/></ActionIcon>
        </Tooltip>
        <SaveStatus fresh={!draft.note.revision} dirty={draft.dirty} state={saveState} automatic={autoSavePref.enabled} disabled={!canEdit || busy || !!invalid[active]} onSave={() => void save()}/>
        {headerActions.map(action => paneWidth >= action.minWidth && (
          <Tooltip key={action.label} label={action.tooltip ?? action.label} position="bottom">
            <ActionIcon variant={action.expanded ? 'light' : 'subtle'} color={action.color ?? 'gray'}
              aria-label={action.label} aria-pressed={action.pressed} aria-expanded={action.expanded}
              data-note-assistant-toggle={action.assistantToggle ? 'true' : undefined}
              onClick={action.run}>{action.icon}</ActionIcon>
          </Tooltip>
        ))}
         {paneWidth >= 670 && knowledgeContext && <Tooltip label={t('Current summary, evidence, and history')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Knowledge info')} aria-expanded={details === 'knowledge'} onClick={toggleKnowledge}><IconInfoCircle size={20} stroke={1.5}/></ActionIcon></Tooltip>}
        {paneWidth >= 720 && hostActions?.onDelete && (
          <Tooltip label={t('Move to trash')} position="bottom">
            <ActionIcon
              variant="subtle"
              color="red"
              aria-label={t('Move to trash')}
              data-note-delete-action="true"
              onClick={() => hostActions.onDelete?.(active)}
            >
              <IconTrash size={18} stroke={1.6}/>
            </ActionIcon>
          </Tooltip>
        )}
        <Menu position="bottom-end" withinPortal zIndex={1400} middlewares={{ flip: true, shift: { padding: 8 } }}><Menu.Target><Tooltip label={t('Page menu')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Page menu')}><IconDots size={20}/></ActionIcon></Tooltip></Menu.Target>
          <Menu.Dropdown style={{ maxHeight: 'calc(100dvh - 72px)', maxWidth: 'calc(100vw - 16px)', overflowY: 'auto' }}>
            {headerActions.map(action => paneWidth < action.minWidth && (
              <Menu.Item key={action.label} leftSection={action.icon} onClick={action.run}>{action.label}</Menu.Item>
            ))}
            {paneWidth < 620 && <Menu.Item leftSection={<IconRefresh size={16}/>} disabled={busy} onClick={checkLatest}>{t('Check latest version')}</Menu.Item>}
            <Menu.Label>{audience} · {t('Version {{revision}}', { revision: draft.note.revision })}</Menu.Label>
            <Menu.Item leftSection={<IconHistory size={16}/>} onClick={() => openDetails('history')}>{t('Page revision history')}</Menu.Item>
            <Menu.Item leftSection={<IconListDetails size={16}/>} onClick={() => openDetails('properties')}>{t('Properties')}</Menu.Item>
             {relations && <Menu.Item leftSection={<IconGitBranch size={16}/>} onClick={() => openDetails('relations')}>{t('Relations')}</Menu.Item>}
             {associations && <Menu.Item leftSection={<IconLink size={16}/>} onClick={() => openDetails('associations')}>{t('Note links')}</Menu.Item>}
            <Menu.Item leftSection={<IconPaperclip size={16}/>} onClick={() => openDetails('attachments')}>{t('Attached files')}</Menu.Item>
             {paneWidth < 670 && knowledgeContext && <Menu.Item leftSection={<IconInfoCircle size={16}/>} onClick={() => { setOpenedKnowledge(true); setDetails('knowledge'); }}>{t('Current summary, evidence, and history')}</Menu.Item>}
            <Menu.Divider/>
            <Menu.Item leftSection={showToolbar ? <IconEyeOff size={16}/> : <IconEye size={16}/>} onClick={toggleToolbarVisibility}>{showToolbar ? t('Hide formatting toolbar') : t('Show formatting toolbar')}</Menu.Item>
            <Menu.Divider/>
            <Menu.Item leftSection={<IconPrinter size={16}/>} onClick={printPane}>{t('Print')}</Menu.Item>
            <Menu.Item leftSection={<IconMarkdown size={16}/>} onClick={() => exportNoteMarkdown(draft.title, editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.getJSON() : draft.body, t('Untitled'))}>{t('Export as Markdown (.md)')}</Menu.Item>
            <Menu.Item leftSection={<IconFileExport size={16}/>} onClick={() => void exportNoteHtml(draft.title, editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.getJSON() : draft.body, t('Untitled'))}>{t('Export as HTML (.html)')}</Menu.Item>
            {(() => {
              const extra = hostActions?.getExtraMenuItems?.(active) ?? [];
              const hasExtraTrash = extra.some(item => item.icon === 'trash' || item.tone === 'danger');
              if (!extra.length && !hostActions?.onDelete) return null;
              return (
                <>
                  {extra.length > 0 && <Menu.Divider/>}
                  {extra.map(item => (
                    <Fragment key={item.id}>
                      {item.dividerBefore && <Menu.Divider/>}
                      <Menu.Item
                        leftSection={renderExtraIcon(item.icon)}
                        color={item.tone === 'danger' ? 'red' : item.tone === 'warning' ? 'orange' : undefined}
                        disabled={item.disabled}
                        onClick={() => item.onSelect(active)}
                      >
                        {item.label}
                      </Menu.Item>
                    </Fragment>
                  ))}
                  {paneWidth < 720 && hostActions?.onDelete && !hasExtraTrash && (
                    <>
                      <Menu.Divider/>
                      <Menu.Item leftSection={<IconTrash size={16}/>} color="red" onClick={() => hostActions.onDelete?.(active)}>
                        {t('Move to trash')}
                      </Menu.Item>
                    </>
                  )}
                </>
              );
            })()}
          </Menu.Dropdown>
        </Menu>
      </Group></>} editor={{
        api, pageId: active, title: draft.title, content: draft.body, showToolbar: quiet ? !narrow && writing === 'body' : effectiveShowDesktopToolbar, showMobileToolbar: quiet ? !!narrow && writing === 'body' : effectiveShowMobileToolbar, hideInlineTitle: !quiet && appearance.titlePlacement === 'header', onOpenAssistant: hasDocumentAssistant ? toggleAssistant : undefined, editable: canEdit && !invalid[active],
         byline: quiet ? <NoteByline note={draft.note} restricted={policy?.mode !== 'SHARED' && (draft.note.visibility === 'PRIVATE' || draft.note.visibility === 'ADMINISTRATORS') ? audience : undefined} facts={hostActions?.getFacts?.(active) ?? []}/> : <Group gap={8} wrap="wrap"><Text size="xs" c="dimmed" className="note-body-status">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') + ' · ' : (draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' ? t('Existing body') + ' · ' : ''}{audience} · {t('Version {{revision}}', { revision: draft.note.revision })}</Text>
           {knowledgeContext && currentKnowledgeCount?.noteId === active && <Button size="compact-xs" variant="light" leftSection={<IconInfoCircle size={14} stroke={1.6}/>} className="note-current-knowledge-count" aria-label={t('Open {{total}} current summary items', { total: currentKnowledgeCount.count })} onClick={() => { setOpenedKnowledge(true); setDetails('knowledge'); }}>{t('{{total}} current summary items', { total: currentKnowledgeCount.count })}</Button>}</Group>,
        below: hostActions?.mountBelow && draft.note.revision > 0 ? <HostBelow spaceId={draft.note.spaceId} noteId={active}/> : undefined,
        onTitleChange: title => update(active, value => editDraft(value, { title })),
        onInvalid: () => setInvalid(values => ({ ...values, [active]: true })),
        onChange: (body, soon) => update(active, value => editDraft(value, { body }), soon),
        onRemoveFile: api.deleteAttachment ? file => removal.remove(active, file) : undefined,
        onEditorReady: handleEditorReady,
      }} panelOpen={details !== null} panelKind={details ?? undefined} panels={(openedDetails || openedKnowledge || openedAssistant) && <Aside panel={details ?? undefined} title={details === 'assistant' ? t('AI writing assistant') : details === 'knowledge' ? t('Knowledge info') : quiet ? '' : t('Note details')} closeLabel={details === 'assistant' ? t('Close AI writing assistant') : details === 'knowledge' ? t('Close knowledge info') : t('Close note details')} onClose={() => closePanel('close')}>
         {openedAssistant && hasDocumentAssistant && <div hidden={details !== 'assistant'} style={{ display: details === 'assistant' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}>
           <DocumentAssistantSlot context={{
             paneId,
             spaceId: draft.note.spaceId,
             noteId: active,
             editable: canEdit && !invalid[active],
             getDraft: getDraftSnapshot,
             applyPatch: async patch => throwUploadFailure(await applyAssistantPatch(patch)),
             applyPatchWithResult: async patch => publicApplyResult(await applyAssistantPatch(patch)),
             save: () => save(),
             reportNoteAccessLost: () => markNoteLost(active),
             captureDiagram: (kind, source) => assistant!.captureDiagram(kind, source),
             close: closePanel,
           }}/>
         </div>}
         {openedKnowledge && knowledgeContext && <div key={contextEpoch} hidden={details !== 'knowledge'} className="note-knowledge-panels">
           {knowledge}
        </div>}
         {openedDetails && <div hidden={details !== 'details'} className="note-detail-panels"><NotePanels key={active} api={api} removedFile={removal.removed?.id} onRemoveFile={file => removal.remove(active, file)} note={{ ...draft.note, canEdit }} dirty={draft.dirty && !autoSavePref.enabled} stored={async () => { if (state.current[active]?.dirty && !await saver.save(active)) return null; return state.current[active]?.note.revision ?? null; }} panel={detailPanel} panelVisible={details === 'details'} onPanelChange={setDetailPanel}
           quiet={quiet ? { selected: revision?.noteId === active ? revision.current.id : undefined, onSelect: value => { setRevision({ ...value, noteId: active }); if (narrow) setDetails(null); }, knowledge, outline: <NoteOutline body={draft.body} onGo={goToHeading}/> } : undefined} isCurrent={ownsTab} commentDraft={commentDrafts[active]} onCommentDraftChange={transform => setCommentDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} propertyDraft={propertyDrafts[active]} onPropertyDraftChange={transform => setPropertyDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} onOpen={id => void open(id)} onRevision={note => { if (ownsTab()) update(active, value => acceptMetadata(value, note)); }} onRestore={note => { if (ownsTab()) acceptRestore(note); }}/></div>}
      </Aside>}/>
      </NotePaneMetaContext.Provider>
    </div>}
    {removal.removed && <div className="note-closed-tab" role="status">
      <span>{t('Deleted: {{name}}', { name: removal.removed.name })}</span>
      <Button size="compact-sm" variant="subtle" onClick={removal.undo}>{t('Undo')}</Button>
    </div>}
    {closedTab && !narrow && !removal.removed && <div className="note-closed-tab" role="status">
      <span>{t('The oldest tab was closed: {{title}}', { title: closedTab.title })}</span>
      <Button size="compact-sm" variant="subtle" color="gray" onClick={() => { setClosedTab(undefined); void open(closedTab.id); }}>{t('Open again')}</Button>
    </div>}
    {tabContextMenu && (() => {
      const targetId = tabContextMenu.tabId;
      const targetDraft = drafts[targetId];
      const idx = tabs.indexOf(targetId);
      const otherIds = tabs.filter(id => id !== targetId);
      const rightIds = idx >= 0 ? tabs.slice(idx + 1) : [];
      const extra = hostActions?.getExtraMenuItems?.(targetId) ?? [];
      const favorited = Boolean(hostActions?.isFavorite?.(targetId));
      return (
        <div
          role="menu"
          aria-label={t('Tab actions')}
          className="note-context-menu"
          style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
          onPointerDown={event => event.stopPropagation()}
        >
          <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); close(targetId); }}>
            <IconX size={15} /><span>{t('Close tab')}</span>
          </button>
          <button type="button" role="menuitem" className="note-context-menu-item" disabled={otherIds.length === 0} onClick={() => { setTabContextMenu(null); closeTabs(otherIds); }}>
            <IconX size={15} /><span>{t('Close other tabs')}</span>
          </button>
          <button type="button" role="menuitem" className="note-context-menu-item" disabled={rightIds.length === 0} onClick={() => { setTabContextMenu(null); closeTabs(rightIds); }}>
            <IconX size={15} /><span>{t('Close tabs to the right')}</span>
          </button>
          {onBeside && targetId !== active && <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); onBeside(targetId); }}>
            <IconLayoutColumns size={15} /><span>{t('Open beside')}</span>
          </button>}
          <div className="note-context-menu-divider" />
          {hostActions?.onShare && (
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); hostActions.onShare?.(targetId); }}>
              <IconShare size={15} /><span>{t('Share')}</span>
            </button>
          )}
          {hostActions?.onToggleFavorite && (
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); hostActions.onToggleFavorite?.(targetId); setHostControlTick(v => v + 1); }}>
              {favorited ? <IconStarFilled size={15} /> : <IconStar size={15} />}
              <span>{favorited ? t('Remove from favorites') : t('Add to favorites')}</span>
            </button>
          )}
          <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); void open(targetId).then(() => openDetails('properties')); }}>
            <IconListDetails size={15} /><span>{t('Properties')}</span>
          </button>
          <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); void open(targetId).then(() => openDetails('history')); }}>
            <IconHistory size={15} /><span>{t('Page revision history')}</span>
          </button>
          {targetDraft && (
            <>
              <div className="note-context-menu-divider" />
              <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); exportNoteMarkdown(targetDraft.title, targetDraft.body, t('Untitled')); }}>
                <IconMarkdown size={15} /><span>{t('Export as Markdown (.md)')}</span>
              </button>
              <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); void exportNoteHtml(targetDraft.title, targetDraft.body, t('Untitled')); }}>
                <IconFileExport size={15} /><span>{t('Export as HTML (.html)')}</span>
              </button>
            </>
          )}
          {extra.length > 0 && (
            <>
              <div className="note-context-menu-divider" />
              {extra.map(item => (
                <button
                  key={item.id}
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  data-tone={item.tone}
                  className="note-context-menu-item"
                  onClick={() => { setTabContextMenu(null); item.onSelect(targetId); }}
                >
                  {renderExtraIcon(item.icon)}<span>{item.label}</span>
                </button>
              ))}
            </>
          )}
          {hostActions?.onDelete && !extra.some(item => item.icon === 'trash' || item.tone === 'danger') && (
            <>
              <div className="note-context-menu-divider" />
              <button
                type="button"
                role="menuitem"
                data-tone="danger"
                className="note-context-menu-item"
                onClick={() => { setTabContextMenu(null); hostActions.onDelete?.(targetId); }}
              >
                <IconTrash size={15} /><span>{t('Move to trash')}</span>
              </button>
            </>
          )}
        </div>
      );
    })()}
  </section></DocmostPaneProvider></NativeDraftContext.Provider>;
}
