import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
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
import { acceptMetadata, acceptSave, canClose, editDraft, hasServerChanges, hydrateCachedDraft, openDraft, prepareSave, refuseSave, type Draft } from './paneState';
import Page from './vendor/docmost/client/pages/page/page';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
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
import { diagramPayload } from './docmost/diagramFiles';
import { exportNoteHtml, exportNoteMarkdown } from './docmost/exportNote';
import { bindDiagramsIntoDocument, checkPatch, resolveDiagramPredecessors, type UploadedDiagram } from './docmost/assistantPatch';
import { documentSchema } from './editor/documentSchema';
import { NoteTitleStep, titleOfTransaction } from './editor/titleStep';
import { dropUnboundFiles } from './editor/unboundFiles';
import { closeHistory } from '@tiptap/pm/history';
import { NOTE_TITLE_MAX_LENGTH, TITLE_LIMIT_MESSAGE, rejectsTitleEdit } from './titleLimit';
import {
  clearCachedDraft,
  readAutoSavePreference,
  readCachedDraft,
  subscribeAutoSavePreference,
  writeCachedDraft,
  type AutoSavePreference,
} from './draftCache';
import type { NoteActiveDraftSnapshot, NoteApplyDraftPatch, NoteApplyRefusal, NoteHeaderExtraMenuIcon } from './host';
import { readGlobalToolbarVisibility, subscribeGlobalToolbarVisibility, writeGlobalToolbarVisibility } from './toolbarPreference';

// A note-level refusal: this note is gone or hidden from this user, while the workspace stays reachable.
const noteLossCodes = ['NOT_FOUND'];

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

interface Props { api: NoteCoreApi; paneId: string; requestedId: string | null; requestSeq?: number; onLocation: (id: string | null) => void; onDirty: (value: boolean) => void; onActivate: () => void; onOpenTree?: () => void; leadingTabControls?: ReactNode; trailingTabControls?: ReactNode }
export function Pane({ api: suppliedApi, paneId, requestedId, requestSeq = 0, onLocation, onDirty, onActivate, onOpenTree, leadingTabControls, trailingTabControls }: Props) {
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
  const api = useNoteCore(suppliedApi);
  const assistant = useNoteAssistant();
  const navigation = useNoteNavigation();
  const appearance = useNoteAppearance();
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
  const [latestByNote, setLatestByNote] = useState<Record<string, Draft>>({});
  const clearLatest = (ids: string[]) => setLatestByNote(values => {
    if (!ids.some(id => id in values)) return values;
    const next = { ...values };
    for (const id of ids) delete next[id];
    return next;
  });
  const [titleLimitHit, setTitleLimitHit] = useState(false);
  const [details, setDetails] = useState<'details' | 'knowledge' | 'assistant' | null>(null);
  const detailsRef = useRef(details); detailsRef.current = details;
  const [detailPanel, setDetailPanel] = useState<NotePanel>('comments');
  const [openedDetails, setOpenedDetails] = useState(false);
  const [openedKnowledge, setOpenedKnowledge] = useState(false);
  const [openedAssistant, setOpenedAssistant] = useState(false);
  const [showToolbar, setShowToolbar] = useState<boolean>(() => readGlobalToolbarVisibility());
  useEffect(() => subscribeGlobalToolbarVisibility(setShowToolbar), []);
  const [autoSavePref, setAutoSavePref] = useState<AutoSavePreference>(() => readAutoSavePreference());
  useEffect(() => subscribeAutoSavePreference(setAutoSavePref), []);
  const [autoSaving, setAutoSaving] = useState(false);
  const lastEditVersionRef = useRef<Record<string, number>>({});
  const [invalid, setInvalid] = useState<Record<string, boolean>>({});
  // Notes this session can no longer reach; their unsaved text stays visible for copying.
  const [lost, setLost] = useState<Record<string, boolean>>({});
  const lostRef = useRef(lost); lostRef.current = lost;
  const markNoteLost = useCallback((id: string) => {
    if (lostRef.current[id]) return;
    lostRef.current = { ...lostRef.current, [id]: true };
    setLost(lostRef.current);
  }, []);
  const forgetNoteLost = (ids: string[]) => {
    if (!ids.some(id => lostRef.current[id])) return;
    const next = { ...lostRef.current }; for (const id of ids) delete next[id];
    lostRef.current = next; setLost(next);
  };
  const state = useRef(drafts); state.current = drafts;
  const sessionEpoch = useRef(0);
  const openSequence = useRef(0);
  const activeRef = useRef(active); activeRef.current = active;
  const editorRef = useRef<Editor | null>(null);
  const canEditRef = useRef(false);
  const invalidRef = useRef(invalid); invalidRef.current = invalid;
  const saving = useRef(false);
  const tabOwners = useRef<Record<string, symbol>>({});
  const nativeDrafts = useRef(new Set<symbol>());
  const [nativeDirty, setNativeDirty] = useState(false);
  const reportNativeDraft = useCallback((owner: symbol, dirty: boolean) => {
    if (dirty) nativeDrafts.current.add(owner); else nativeDrafts.current.delete(owner);
    setNativeDirty(nativeDrafts.current.size > 0);
  }, []);
  useEffect(() => () => { tabOwners.current = {}; }, []);
  useEffect(() => onAccessLost(() => {
    sessionEpoch.current++; tabOwners.current = {}; lastEditVersionRef.current = {}; state.current = {}; setDrafts({}); setCommentDrafts({}); setPropertyDrafts({}); setTabs([]); setActive(null); setLatestByNote({}); setDetails(null); setOpenedDetails(false); setOpenedKnowledge(false); setOpenedAssistant(false); lostRef.current = {}; setLost({}); setError(t('Check your access. The open notes were removed.')); assistant?.notifyDraftChanged(paneId);
  }), [assistant, paneId]);
  const update = (id: string, transform: (draft: Draft) => Draft) => setDrafts(values => values[id] ? { ...values, [id]: transform(values[id]) } : values);
  async function open(id: string) {
    if (id !== activeRef.current && nativeDrafts.current.size && !window.confirm(t('Discard unapplied diagram changes and open another note?'))) { onLocation(activeRef.current); return; }
    const sequence = ++openSequence.current;
    if (state.current[id]) { setActive(id); onLocation(id); return; }
    if (Object.keys(state.current).length >= 12) { setError(t('You can open up to 12 notes in one pane. Close tabs you are not using.')); return; }
    setBusy(true); setError(''); const epoch = sessionEpoch.current;
    try {
      const note = await api.note(id);
      if (epoch !== sessionEpoch.current || sequence !== openSequence.current) return;
      tabOwners.current[id] = Symbol(id);
      forgetNoteLost([id]);
      const cached = readCachedDraft(note.spaceId, note.id);
      const initialDraft = cached ? hydrateCachedDraft(note, cached) : openDraft(note);
      if (cached) {
        if (initialDraft.dirty) lastEditVersionRef.current[id] = initialDraft.version;
        else {
          delete lastEditVersionRef.current[id];
          clearCachedDraft(note.id);
        }
      }
      setDrafts(values => ({ ...values, [id]: values[id] || initialDraft }));
      setLatestByNote(values => {
        if (initialDraft.staleBase && hasServerChanges(initialDraft, note)) return { ...values, [id]: openDraft(note) };
        if (!(id in values)) return values;
        const next = { ...values };
        delete next[id];
        return next;
      });
      setCommentDrafts(values => values[id] ? values : { ...values, [id]: { body: '', busy: false } });
      setPropertyDrafts(values => values[id] ? values : { ...values, [id]: createPropertyDraft(note.revision) });
      setTabs(values => values.includes(id) ? values : [...values, id]);
      setActive(id);
      onLocation(id);
    }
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
          if (state.current[id]?.dirty) { markNoteLost(id); return; }
          delete tabOwners.current[id];
          delete lastEditVersionRef.current[id];
          setDrafts(values => { const next = { ...values }; delete next[id]; state.current = next; return next; });
          setCommentDrafts(values => { const next = { ...values }; delete next[id]; return next; });
          setPropertyDrafts(values => { const next = { ...values }; delete next[id]; return next; });
          setTabs(values => values.filter(value => value !== id));
          if (activeRef.current === id) { setActive(null); onLocation(null); }
          clearLatest([id]);
        }
      }));
    };
    const moved = () => { void refresh().catch(failure => setError(failure.message)); };
    const stop = onAccessRefresh(refresh);
    window.addEventListener('note-moved', moved);
    return () => { stop(); window.removeEventListener('note-moved', moved); };
  }, [api, onLocation]);
  useEffect(() => { if (requestedId) void open(requestedId); }, [requestedId, requestSeq]);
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
  const canEdit = !!draft?.note.canEdit && (!policyApi || !!(policy?.capabilities.read && policy.capabilities.write)) && !(active && lost[active]);
  canEditRef.current = canEdit;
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
    return {
      paneId,
      spaceId: current.note.spaceId,
      noteId: current.note.id,
      title: current.title,
      body: structuredClone(editor && !editor.isDestroyed ? editor.getJSON() : current.body),
      revision: current.note.revision,
      dirty: current.dirty,
      editable: canEditRef.current && !invalidRef.current[id],
      selection,
    };
  }, [paneId]);

  const applyAssistantPatch = useCallback(async (patch: NoteApplyDraftPatch): Promise<PaneApplyResult> => {
    const uploadedFileIds: string[] = [];
    const refuse = (refusal: NoteApplyRefusal, failure?: unknown): PaneApplyResult => ({ applied: false, uploadedFileIds, refusal, ...(failure === undefined ? {} : { failure }) });
    const id = activeRef.current;
    const current = id ? state.current[id] : undefined;
    if (!id || !current || !canEditRef.current || invalidRef.current[id] || lostRef.current[id]) return refuse({ code: 'NOT_EDITABLE', message: 'The open note is not editable.' });
    const epoch = sessionEpoch.current;
    const owner = tabOwners.current[id];
    const liveEditor = () => { const editor = editorRef.current; return editor && !editor.isDestroyed ? editor : null; };
    const liveBody = liveEditor()?.getJSON() ?? current.body;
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
      if (epoch !== sessionEpoch.current || activeRef.current !== id || tabOwners.current[id] !== owner || !canEditRef.current || lostRef.current[id]) {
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
    if (!editor) {
      update(id, value => editDraft(value, { ...(title !== undefined ? { title } : {}), ...(body ? { body } : {}) }));
    } else if (body || title !== undefined) {
      const tr = editor.state.tr;
      if (body) {
        const nextDoc = editor.schema.nodeFromJSON(body);
        const mode = patch.mode ?? 'replace_document';
        if (mode === 'replace_selection') {
          const { from, to } = editor.state.selection;
          const inlineReplacement = nextDoc.childCount === 1 && nextDoc.firstChild?.isTextblock && from < to;
          tr.replaceWith(from, to, inlineReplacement && nextDoc.firstChild ? nextDoc.firstChild.content : nextDoc.content);
        } else if (mode === 'insert_below') {
          const { $to } = editor.state.selection;
          tr.insert($to.depth >= 1 ? $to.after(1) : editor.state.doc.content.size, nextDoc.content);
        } else {
          tr.replaceWith(0, editor.state.doc.content.size, nextDoc.content);
        }
      }
      if (title !== undefined) tr.step(new NoteTitleStep(latest.title, title));
      // One apply is one undo entry: it neither joins the edit before it nor the typing after it.
      editor.view.dispatch(closeHistory(tr));
      editor.view.dispatch(closeHistory(editor.state.tr));
    }
    assistant?.notifyDraftChanged(paneId);
    return { applied: true, uploadedFileIds };
  }, [api, assistant, paneId]);

  useEffect(() => {
    if (!assistant) return;
    return assistant.registerPane(paneId, { paneId, getSnapshot: getDraftSnapshot, applyPatch: applyAssistantPatch });
  }, [assistant, paneId, getDraftSnapshot, applyAssistantPatch]);
  useEffect(() => { assistant?.notifyDraftChanged(paneId); }, [assistant, paneId, active, drafts, canEdit, invalid]);
  const handleEditorReady = useCallback((instance: Editor | null) => {
    editorRef.current = instance;
    instance?.on('transaction', ({ transaction }) => {
      const title = titleOfTransaction(transaction);
      const id = activeRef.current;
      if (title !== undefined && id) update(id, value => editDraft(value, { title }));
    });
    // Hosts read the selection from the draft snapshot; a selected range or its end is news for them.
    let selected = false;
    instance?.on('selectionUpdate', ({ editor }) => {
      const now = !editor.state.selection.empty;
      if (now || selected) assistant?.notifyDraftChanged(paneId);
      selected = now;
    });
    assistant?.notifyDraftChanged(paneId);
  }, [assistant, paneId]);
  useEffect(() => { onDirty(nativeDirty || Object.values(drafts).some(value => value.dirty) || Object.values(commentDrafts).some(value => !!value.body.trim() || value.busy) || Object.values(propertyDrafts).some(value => value.dirty || value.busy)); }, [nativeDirty, drafts, commentDrafts, propertyDrafts, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  // Persist unsaved note drafts to local cache immediately so closing or restarting the app preserves edits.
  const flushDirtyDraftsToCache = useCallback(() => {
    for (const [id, current] of Object.entries(state.current)) {
      if (!current.dirty) continue;
      const body = id === activeRef.current && editorRef.current && !editorRef.current.isDestroyed
        ? editorRef.current.getJSON()
        : current.body;
      writeCachedDraft({
        spaceId: current.note.spaceId,
        noteId: id,
        title: current.title,
        body,
        baseRevision: current.note.revision,
        updatedAt: new Date().toISOString(),
      });
    }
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

  useEffect(() => {
    const onFlush = () => flushDirtyDraftsToCache();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushDirtyDraftsToCache();
    };
    window.addEventListener('pagehide', onFlush);
    window.addEventListener('beforeunload', onFlush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', onFlush);
      window.removeEventListener('beforeunload', onFlush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [flushDirtyDraftsToCache]);

  async function save(targetId?: string, fromAutoSave = false): Promise<boolean> {
    const id = targetId ?? activeRef.current;
    if (!id || saving.current || invalidRef.current[id] || lostRef.current[id]) return false;
    let current = state.current[id];
    if (!current || !current.dirty || !canEditRef.current) return false;
    saving.current = true;
    const editor = id === activeRef.current ? editorRef.current : null;
    const dropped = editor && !editor.isDestroyed ? dropUnboundFiles(editor) : 0;
    if (dropped) current = editDraft(current, { body: editor!.getJSON() });
    const prepared = prepareSave(current); const pending = prepared.pending!; const epoch = sessionEpoch.current;
    setDrafts(values => ({ ...values, [id]: prepared })); setBusy(true); if (fromAutoSave) setAutoSaving(true); setError(dropped ? t('{{count}} image or file blocks without an uploaded file were removed before saving.', { count: dropped }) : '');
    try {
      const note = await api.save(id, pending.input);
      if (epoch === sessionEpoch.current) {
        const latestDraft = state.current[id];
        if (!latestDraft || latestDraft.version === pending.version) {
          clearCachedDraft(id);
        }
        update(id, value => acceptSave(value, note, pending.version));
        clearLatest([id]);
        window.dispatchEvent(new Event('note-changed'));
      }
      return epoch === sessionEpoch.current;
    }
    catch (e) {
      if (epoch === sessionEpoch.current) {
        update(id, value => refuseSave(value, pending.input.idempotencyKey, e));
        if (e instanceof ApiError && noteLossCodes.includes(e.code)) markNoteLost(id); else setError((e as Error).message);
      }
      return false;
    }
    finally { setBusy(false); setAutoSaving(false); saving.current = false; }
  }

  // Idle auto-save: when enabled in settings, automatically commit unsaved edits N minutes after editing stops.
  const activeDraftVersion = draft?.dirty ? draft.version : 0;
  useEffect(() => {
    if (!autoSavePref.enabled || !active || !draft?.dirty || draft.staleBase || !canEdit || invalid[active]) return;
    const delayMs = Math.max(1, autoSavePref.delayMinutes) * 60_000;
    const timer = window.setTimeout(() => {
      void save(active, true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoSavePref.enabled, autoSavePref.delayMinutes, active, draft?.dirty, draft?.staleBase, activeDraftVersion, canEdit, invalid]);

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
  function closeTabs(idsToClose: string[]) {
    if (saving.current || idsToClose.length === 0) return;
    const closable: string[] = [];
    for (const id of idsToClose) {
      const currentDraft = drafts[id];
      const isDirty = Boolean(
        currentDraft?.dirty
        || (id === active && nativeDrafts.current.size > 0)
        || commentDrafts[id]?.body.trim()
        || commentDrafts[id]?.busy
        || propertyDrafts[id]?.dirty
        || propertyDrafts[id]?.busy,
      );
      if (!canClose(currentDraft && { ...currentDraft, dirty: isDirty }, () => window.confirm(t('Discard unsaved changes and close the tab?')))) {
        continue;
      }
      closable.push(id);
    }
    if (closable.length === 0) return;
    const closeSet = new Set(closable);
    for (const id of closable) {
      clearCachedDraft(id);
      delete tabOwners.current[id];
      delete lastEditVersionRef.current[id];
    }
    clearLatest(closable);
    forgetNoteLost(closable);
    const remaining = tabs.filter(value => !closeSet.has(value));
    setTabs(remaining);
    setDrafts(values => { const next = { ...values }; for (const id of closable) delete next[id]; return next; });
    setCommentDrafts(values => { const next = { ...values }; for (const id of closable) delete next[id]; return next; });
    setPropertyDrafts(values => { const next = { ...values }; for (const id of closable) delete next[id]; return next; });
    if (active && closeSet.has(active)) {
      const next = remaining.at(-1) || null;
      setActive(next);
      onLocation(next);
    }
  }
  const tabsRef = useRef<string[]>(tabs); tabsRef.current = tabs;
  const forceCloseNote = useCallback((id: string) => {
    clearCachedDraft(id);
    delete tabOwners.current[id];
    delete lastEditVersionRef.current[id];
    setLatestByNote(values => {
      if (!(id in values)) return values;
      const next = { ...values };
      delete next[id];
      return next;
    });
    if (lostRef.current[id]) { const next = { ...lostRef.current }; delete next[id]; lostRef.current = next; setLost(next); }
    const currentTabs = tabsRef.current;
    if (!currentTabs.includes(id) && activeRef.current !== id) return;
    const remaining = currentTabs.filter(value => value !== id);
    setTabs(remaining);
    setDrafts(values => {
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
  useEffect(() => {
    if (!navigation) return;
    return navigation.registerClose(forceCloseNote);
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
  function openDetails(panel: NotePanel) {
    setOpenedDetails(true); setDetailPanel(panel); setDetails('details');
  }
  function toggleKnowledge() {
    setOpenedKnowledge(true); setDetails(value => value === 'knowledge' ? null : 'knowledge');
  }
  function closePanel() {
    setDetails(null);
    const editor = editorRef.current;
    if (editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
  }
  function toggleAssistant() {
    setOpenedAssistant(true); setDetails(value => value === 'assistant' ? null : 'assistant');
  }
  const [copyNotice, setCopyNotice] = useState('');
  async function copyUnsavedText(id: string) {
    const current = state.current[id];
    if (!current) return;
    const editor = editorRef.current;
    const body = editor && !editor.isDestroyed && activeRef.current === id ? editor.state.doc.textBetween(0, editor.state.doc.content.size, '\n') : '';
    try { await navigator.clipboard.writeText(`${current.title}\n\n${body}`); setCopyNotice(t('Copied the unsaved text.')); }
    catch { setCopyNotice(t('Copying failed. Select the text in the note and copy it.')); }
  }
  const hasDocumentAssistant = Boolean(assistant?.bridge?.mountDocumentAssistant);
  const toggleToolbarVisibility = () => {
    const next = !showToolbar;
    setShowToolbar(next);
    writeGlobalToolbarVisibility(next);
  };
  const paneRef = useRef<HTMLElement>(null);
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

  const headerActions: {
    label: string; tooltip?: string; icon: ReactNode; minWidth: number; run: () => void;
    color?: string; pressed?: boolean; expanded?: boolean;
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
    expanded: details === 'assistant', color: details === 'assistant' ? 'blue' : 'gray', run: toggleAssistant,
  });
  headerActions.push({
    label: t('Comments and note details'), tooltip: t('Comments'), icon: <IconMessage size={20} stroke={1.5}/>,
    expanded: details === 'details', minWidth: 560,
    run: () => { if (details === 'details') setDetails(null); else openDetails('comments'); },
  });
  const effectiveShowMobileToolbar = Boolean(narrow && showToolbar);
  const effectiveShowDesktopToolbar = Boolean(!narrow && showToolbar);
  return <NativeDraftContext.Provider value={reportNativeDraft}><DocmostPaneProvider><section ref={paneRef} className="pane note-gui-pane" aria-label={t('{{pane}} editor pane', { pane: t(paneId) })} onFocusCapture={onActivate} onPointerDownCapture={onActivate} onKeyDown={event => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.code === 'KeyS' || event.key.toLowerCase() === 's')) {
      event.preventDefault();
      if (!event.repeat) void save();
    }
  }}>
    {!appearance.hideTabs && <Box className="note-gui-tabs" data-has-controls={Boolean(leadingTabControls || trailingTabControls) || undefined}>
      {leadingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-leading">{leadingTabControls}</Group>}
      <Box className="note-gui-tabs-scroll"><Tabs value={active} onChange={id => { if (id) void open(id); }}>
        <Tabs.List aria-label={t('{{pane}} note tabs', { pane: t(paneId) })} style={{ flexWrap: 'nowrap' }}>
          {tabs.map(id => {
            const tabDirty = Boolean(drafts[id]?.dirty || (id === active && nativeDirty) || commentDrafts[id]?.body.trim() || commentDrafts[id]?.busy || propertyDrafts[id]?.dirty || propertyDrafts[id]?.busy);
            return <Group key={id} gap={2} wrap="nowrap" className="note-gui-tab-item">
              <Tabs.Tab
                value={id}
                data-dirty={tabDirty ? 'true' : undefined}
                title={tabDirty ? t('Unsaved edits (not yet synced to server)') : (drafts[id]?.title || t('Untitled note'))}
                onContextMenu={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  const x = Math.min(event.clientX, Math.max(8, window.innerWidth - 236));
                  const y = Math.min(event.clientY, Math.max(8, window.innerHeight - 340));
                  setTabContextMenu({ tabId: id, x, y });
                }}
              >
                {tabDirty && <span className="note-gui-tab-dirty-dot" aria-hidden="true" />}
                {drafts[id]?.title || t('Untitled note')}{tabDirty ? ' •' : ''}
              </Tabs.Tab>
              <ActionIcon size="xs" variant="subtle" color="gray" aria-label={t('Close tab {{title}}', { title: String(drafts[id]?.title) })} disabled={busy} onClick={() => close(id)}>×</ActionIcon>
            </Group>;
          })}
        </Tabs.List>
      </Tabs></Box>
      {trailingTabControls && <Group gap={4} wrap="nowrap" className="note-gui-tabs-controls note-gui-tabs-trailing">{trailingTabControls}</Group>}
    </Box>}
    {error && <Alert color="red" role="alert">{error}</Alert>}{busy && <p role="status">{t('Processing…')}</p>}
    {!draft || !active ? <div className="empty"><h2>{t('Select a note')}</h2>{narrow ? <><p>{t('Open a note from the note list or create a new note.')}</p>{onOpenTree && <Button variant="light" size="sm" aria-controls="page-navigation" onClick={onOpenTree}>{t('Open note list')}</Button>}</> : <p>{t('Open a note from the tree on the left or create a new note.')}</p>}</div> : <div className="note-gui-page">
      {latest && <Alert color="orange"><p>{t('Server version {{revision}} · {{title}}. Your current edits are kept.', { revision: latest.note.revision, title: latest.title })}</p><details><summary>{t('View server original')}</summary><pre>{JSON.stringify(latest.body, null, 2)}</pre></details><Group>
        <Button onClick={() => { if (window.confirm(t('Discard your changes and open the server version?'))) { clearCachedDraft(active); delete lastEditVersionRef.current[active]; update(active, () => latest); setEditorEpoch(value => value + 1); setError(''); clearLatest([active]); } }}>{t('Open server version')}</Button>
        <Button variant="subtle" onClick={() => clearLatest([active])}>{t('Keep my edits')}</Button>
      </Group></Alert>}
      {lost[active] && <Alert color="red" role="alert" className="note-access-lost">
        <p>{t('You can no longer access this note.')}{draft.dirty ? ` ${t('Your unsaved changes were not saved. Copy them before you close the tab.')}` : ''}</p>
        <Group gap="xs">
          {draft.dirty && <Button size="xs" onClick={() => void copyUnsavedText(active)}>{t('Copy unsaved text')}</Button>}
          <Button size="xs" variant="subtle" onClick={() => forceCloseNote(active)}>{t('Close tab')}</Button>
        </Group>
        {copyNotice && <Text size="sm" role="status">{copyNotice}</Text>}
      </Alert>}
      <NotePaneMetaContext.Provider value={{ paneId, spaceId: draft.note.spaceId, noteId: active }}>
      <Page editorKey={`${paneId}:${active}:${editorEpoch}`} header={<>
        <Group gap="xs" wrap="nowrap" className="note-page-breadcrumb">
          {appearance.hideTabs && leadingTabControls}
          <IconFileText size={17} stroke={1.5}/>
          {appearance.titlePlacement === 'header' ? (
            <Popover opened={titleLimitHit} position="bottom-start" withinPortal zIndex={1400} trapFocus={false} returnFocus={false} onChange={opened => { if (!opened) setTitleLimitHit(false); }}>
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
                      editorRef.current?.commands.focus('start');
                    }
                  }}
                />
              </Popover.Target>
              <Popover.Dropdown role="alert" className="note-title-limit-message">{t(TITLE_LIMIT_MESSAGE, { max: NOTE_TITLE_MAX_LENGTH })}</Popover.Dropdown>
            </Popover>
          ) : (
            <Text size="sm" truncate>{draft.title || t('Untitled')}</Text>
          )}
        </Group>
        <Group gap={2} wrap="nowrap" className="note-page-actions" data-compact={paneWidth < 720 || undefined}>
        <Tooltip label={t('Check latest version')} position="bottom">
          <ActionIcon variant="subtle" color="gray" aria-label={t('Check latest version')} disabled={busy} style={{ display: paneWidth < 620 ? 'none' : undefined }} onClick={checkLatest}><IconRefresh size={18}/></ActionIcon>
        </Tooltip>
        <Button size="xs" variant={draft.dirty ? 'filled' : 'subtle'} color={draft.dirty ? 'orange' : 'gray'} disabled={!canEdit || !draft.dirty || busy || invalid[active]} onClick={() => void save()}>{autoSaving ? t('Auto-saving…') : t('Save')}</Button>
        {headerActions.map(action => paneWidth >= action.minWidth && (
          <Tooltip key={action.label} label={action.tooltip ?? action.label} position="bottom">
            <ActionIcon variant={action.expanded ? 'light' : 'subtle'} color={action.color ?? 'gray'}
              aria-label={action.label} aria-pressed={action.pressed} aria-expanded={action.expanded}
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
        <Menu position="bottom-end" withinPortal zIndex={1400}><Menu.Target><Tooltip label={t('Page menu')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Page menu')}><IconDots size={20}/></ActionIcon></Tooltip></Menu.Target>
          <Menu.Dropdown style={{ maxHeight: 'min(72vh, 520px)', overflowY: 'auto' }}>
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
             {knowledgeContext && <Menu.Item leftSection={<IconInfoCircle size={16}/>} onClick={() => { setOpenedKnowledge(true); setDetails('knowledge'); }}>{t('Current summary, evidence, and history')}</Menu.Item>}
            <Menu.Divider/>
            <Menu.Item leftSection={showToolbar ? <IconEyeOff size={16}/> : <IconEye size={16}/>} onClick={toggleToolbarVisibility}>{showToolbar ? t('Hide formatting toolbar') : t('Show formatting toolbar')}</Menu.Item>
            <Menu.Divider/>
            <Menu.Item leftSection={<IconPrinter size={16}/>} onClick={() => { if (typeof window !== 'undefined') window.print(); }}>{t('Print')}</Menu.Item>
            <Menu.Item leftSection={<IconMarkdown size={16}/>} onClick={() => exportNoteMarkdown(draft.title || t('Untitled'), editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.getJSON() : draft.body)}>{t('Export as Markdown (.md)')}</Menu.Item>
            <Menu.Item leftSection={<IconFileExport size={16}/>} onClick={() => exportNoteHtml(draft.title || t('Untitled'), editorRef.current && !editorRef.current.isDestroyed ? editorRef.current.getJSON() : draft.body)}>{t('Export as HTML (.html)')}</Menu.Item>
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
                  {hostActions?.onDelete && !hasExtraTrash && (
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
        api, pageId: active, title: draft.title, content: draft.body, showToolbar: effectiveShowDesktopToolbar, showMobileToolbar: effectiveShowMobileToolbar, hideInlineTitle: appearance.titlePlacement === 'header', onOpenAssistant: hasDocumentAssistant ? toggleAssistant : undefined, editable: canEdit && !invalid[active],
         byline: <Group gap={8} wrap="wrap"><Text size="xs" c={draft.dirty ? 'orange' : 'dimmed'} className="note-body-status">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') + ' · ' : (draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' ? t('Existing body') + ' · ' : ''}{audience} · {t('Version {{revision}}', { revision: draft.note.revision })} · {draft.dirty ? (autoSavePref.enabled ? `${t('Unsaved edits')} · ${t('Auto-save in {{minutes}}m', { minutes: autoSavePref.delayMinutes })}` : t('Unsaved edits')) : t('Saved')}</Text>
           {knowledgeContext && currentKnowledgeCount?.noteId === active && <Button size="compact-xs" variant="light" leftSection={<IconInfoCircle size={14} stroke={1.6}/>} className="note-current-knowledge-count" aria-label={t('Open {{total}} current summary items', { total: currentKnowledgeCount.count })} onClick={() => { setOpenedKnowledge(true); setDetails('knowledge'); }}>{t('{{total}} current summary items', { total: currentKnowledgeCount.count })}</Button>}</Group>,
        onTitleChange: title => update(active, value => editDraft(value, { title })),
        onInvalid: () => setInvalid(values => ({ ...values, [active]: true })),
        onChange: body => update(active, value => editDraft(value, { body })),
        onEditorReady: handleEditorReady,
      }} panelOpen={details !== null} panels={(openedDetails || openedKnowledge || openedAssistant) && <Aside title={details === 'assistant' ? t('AI writing assistant') : details === 'knowledge' ? t('Knowledge info') : t('Note details')} closeLabel={details === 'assistant' ? t('Close AI writing assistant') : details === 'knowledge' ? t('Close knowledge info') : t('Close note details')} onClose={closePanel}>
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
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) && <Text size="xs" c="dimmed">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') : t('Existing body')}</Text>}
           {(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' && <Text size="sm">{t('This body does not separate human-written content from earlier automatic summaries. The original was preserved.')}</Text>}
           <NoteCurrentKnowledge key={`${active}:${draft.note.revision}`} api={knowledgeContext} noteId={active} spaceId={draft.note.spaceId}/>
           <NoteKnowledgeContext api={knowledgeContext} note={draft.note}/>
        </div>}
         {openedDetails && <div hidden={details !== 'details'} className="note-detail-panels"><NotePanels key={active} api={api} note={{ ...draft.note, canEdit }} dirty={draft.dirty} panel={detailPanel} onPanelChange={setDetailPanel} isCurrent={ownsTab} commentDraft={commentDrafts[active]} onCommentDraftChange={transform => setCommentDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} propertyDraft={propertyDrafts[active]} onPropertyDraftChange={transform => setPropertyDrafts(values => ownsTab() && values[active] ? { ...values, [active]: transform(values[active]) } : values)} onOpen={id => void open(id)} onRevision={note => { if (ownsTab()) update(active, value => acceptMetadata(value, note)); }} onRestore={note => { if (ownsTab()) acceptRestore(note); }}/></div>}
      </Aside>}/>
      </NotePaneMetaContext.Provider>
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
              <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); exportNoteMarkdown(targetDraft.title || t('Untitled'), targetDraft.body); }}>
                <IconMarkdown size={15} /><span>{t('Export as Markdown (.md)')}</span>
              </button>
              <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setTabContextMenu(null); exportNoteHtml(targetDraft.title || t('Untitled'), targetDraft.body); }}>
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
