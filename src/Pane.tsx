import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActionIcon, Alert, Box, Button, Group, Menu, Tabs, Text, Tooltip } from '@mantine/core';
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
import { acceptMetadata, acceptSave, canClose, editDraft, openDraft, prepareSave, type Draft } from './paneState';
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
import { DocumentAssistantSlot, NotePaneMetaContext, useNoteAssistant } from './assistantRuntime';
import { useNoteNavigation } from './navigationRuntime';
import { diagramPayload } from './docmost/diagramFiles';
import { exportNoteHtml, exportNoteMarkdown } from './docmost/exportNote';
import { validateDocument } from './docmost/validateDocument';
import {
  clearCachedDraft,
  readAutoSavePreference,
  readCachedDraft,
  subscribeAutoSavePreference,
  writeCachedDraft,
  type AutoSavePreference,
} from './draftCache';
import type { NoteActiveDraftSnapshot, NoteApplyDraftPatch, NoteDiagramKind, NoteHeaderExtraMenuIcon } from './host';
import { readGlobalToolbarVisibility, subscribeGlobalToolbarVisibility, writeGlobalToolbarVisibility } from './toolbarPreference';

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
  const [latest, setLatest] = useState<Draft>();
  const [details, setDetails] = useState<'details' | 'knowledge' | 'assistant' | null>(null);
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
    sessionEpoch.current++; tabOwners.current = {}; state.current = {}; setDrafts({}); setCommentDrafts({}); setPropertyDrafts({}); setTabs([]); setActive(null); setLatest(undefined); setDetails(null); setOpenedDetails(false); setOpenedKnowledge(false); setOpenedAssistant(false); setError(t('Check your access. The open notes were removed.')); assistant?.notifyDraftChanged(paneId);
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
      const cached = readCachedDraft(note.spaceId, note.id);
      const initialDraft: Draft = cached
        ? { ...openDraft(note), title: cached.title, body: structuredClone(cached.body), dirty: true, version: 1 }
        : openDraft(note);
      setDrafts(values => ({ ...values, [id]: values[id] || initialDraft }));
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
  useEffect(() => { if (requestedId) void open(requestedId); }, [requestedId, requestSeq]);
  const draft = active ? drafts[active] : undefined;
  const policyApi = useNotePolicy();
  const policy = useNoteContentAccess(draft?.note.spaceId ?? '');
  const canEdit = !!draft?.note.canEdit && (!policyApi || !!(policy?.capabilities.read && policy.capabilities.write));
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

  const applyAssistantPatch = useCallback(async (patch: NoteApplyDraftPatch): Promise<boolean> => {
    const id = activeRef.current;
    if (!id || !canEditRef.current || invalidRef.current[id]) return false;
    const current = state.current[id];
    if (!current) return false;
    const epoch = sessionEpoch.current;
    const owner = tabOwners.current[id];

    const uploadedDiagrams: Array<{ kind: NoteDiagramKind; fileId: string; source: string; replaceIndex?: number }> = [];
    if (patch.diagrams?.length) {
      for (const item of patch.diagrams) {
        const file = diagramPayload(item.kind, item.source);
        const attachment = await api.upload(id, file);
        if (epoch !== sessionEpoch.current || activeRef.current !== id || tabOwners.current[id] !== owner || !canEditRef.current) {
          return false;
        }
        uploadedDiagrams.push({ kind: item.kind, fileId: attachment.attachmentId, source: item.source, replaceIndex: item.replaceIndex });
      }
    }

    if (patch.title !== undefined) {
      update(id, value => editDraft(value, { title: patch.title }));
    }

    if (patch.body !== undefined || uploadedDiagrams.length > 0) {
      const editor = editorRef.current;
      const baseBody: JSONContent = structuredClone(
        patch.body ?? (editor && !editor.isDestroyed ? editor.getJSON() : current.body),
      );
      if (uploadedDiagrams.length > 0) {
        bindDiagramsIntoDocument(baseBody, uploadedDiagrams);
      }
      if (editor && !editor.isDestroyed) {
        if (!validateDocument(baseBody, editor.schema)) return false;
        const nextDoc = editor.schema.nodeFromJSON(baseBody);
        const mode = patch.mode ?? 'replace_document';
        let tr;
        if (mode === 'replace_selection') {
          const { from, to } = editor.state.selection;
          const inlineReplacement = nextDoc.childCount === 1 && nextDoc.firstChild?.isTextblock && from < to;
          if (inlineReplacement && nextDoc.firstChild) {
            tr = editor.state.tr.replaceWith(from, to, nextDoc.firstChild.content);
          } else {
            tr = editor.state.tr.replaceWith(from, to, nextDoc.content);
          }
        } else if (mode === 'insert_below') {
          const { $to } = editor.state.selection;
          const insertPos = $to.depth >= 1 ? $to.after(1) : editor.state.doc.content.size;
          tr = editor.state.tr.insert(insertPos, nextDoc.content);
        } else {
          tr = editor.state.tr.replaceWith(0, editor.state.doc.content.size, nextDoc.content);
        }
        editor.view.dispatch(tr);
      } else {
        update(id, value => editDraft(value, { body: baseBody }));
      }
    }
    assistant?.notifyDraftChanged(paneId);
    return true;
  }, [api, assistant, paneId]);

  useEffect(() => {
    if (!assistant) return;
    return assistant.registerPane(paneId, { paneId, getSnapshot: getDraftSnapshot, applyPatch: applyAssistantPatch });
  }, [assistant, paneId, getDraftSnapshot, applyAssistantPatch]);
  useEffect(() => { assistant?.notifyDraftChanged(paneId); }, [assistant, paneId, active, drafts, canEdit, invalid]);
  const handleEditorReady = useCallback((instance: Editor | null) => {
    editorRef.current = instance;
    assistant?.notifyDraftChanged(paneId);
  }, [assistant, paneId]);
  useEffect(() => { setLatest(undefined); }, [active]);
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

  async function save(targetId?: string, fromAutoSave = false) {
    const id = targetId ?? activeRef.current;
    if (!id || saving.current || invalidRef.current[id]) return;
    const current = state.current[id];
    if (!current || !current.dirty || !canEditRef.current) return;
    const prepared = prepareSave(current); const pending = prepared.pending!; const epoch = sessionEpoch.current;
    setDrafts(values => ({ ...values, [id]: prepared })); setBusy(true); if (fromAutoSave) setAutoSaving(true); saving.current = true; setError('');
    try {
      const note = await api.save(id, pending.input);
      if (epoch === sessionEpoch.current) {
        const latestDraft = state.current[id];
        if (!latestDraft || latestDraft.version === pending.version) {
          clearCachedDraft(id);
        }
        update(id, value => acceptSave(value, note, pending.version));
        window.dispatchEvent(new Event('note-changed'));
      }
    }
    catch (e) { if (epoch === sessionEpoch.current) setError((e as Error).message); }
    finally { setBusy(false); setAutoSaving(false); saving.current = false; }
  }

  // Idle auto-save: when enabled in settings, automatically commit unsaved edits N minutes after editing stops.
  const activeDraftVersion = draft?.dirty ? draft.version : 0;
  useEffect(() => {
    if (!autoSavePref.enabled || !active || !draft?.dirty || !canEdit || invalid[active]) return;
    const delayMs = Math.max(1, autoSavePref.delayMinutes) * 60_000;
    const timer = window.setTimeout(() => {
      void save(active, true);
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [autoSavePref.enabled, autoSavePref.delayMinutes, active, draft?.dirty, activeDraftVersion, canEdit, invalid]);

  function acceptRestore(note: Note) {
    const current = state.current[note.id];
    if (!current) return;
    if (!current.dirty) clearCachedDraft(note.id);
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
    }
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
  function toggleAssistant() {
    setOpenedAssistant(true); setDetails(value => value === 'assistant' ? null : 'assistant');
  }
  const hasDocumentAssistant = Boolean(assistant?.bridge?.mountDocumentAssistant);
  const toggleToolbarVisibility = () => {
    const next = !showToolbar;
    setShowToolbar(next);
    writeGlobalToolbarVisibility(next);
  };
  const effectiveShowMobileToolbar = Boolean(narrow && showToolbar);
  const effectiveShowDesktopToolbar = Boolean(!narrow && showToolbar);
  return <NativeDraftContext.Provider value={reportNativeDraft}><DocmostPaneProvider><section className="pane note-gui-pane" aria-label={t('{{pane}} editor pane', { pane: t(paneId) })} onFocusCapture={onActivate} onPointerDownCapture={onActivate}>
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
        <Button onClick={() => { if (window.confirm(t('Discard your changes and open the server version?'))) { clearCachedDraft(active); update(active, () => latest); setEditorEpoch(value => value + 1); setLatest(undefined); } }}>{t('Open server version')}</Button>
        <Button variant="subtle" onClick={() => setLatest(undefined)}>{t('Keep my edits')}</Button>
      </Group></Alert>}
      <NotePaneMetaContext.Provider value={{ paneId, spaceId: draft.note.spaceId, noteId: active }}>
      <Page editorKey={`${paneId}:${active}:${editorEpoch}`} header={<>
        <Group gap="xs" wrap="nowrap" className="note-page-breadcrumb">
          {appearance.hideTabs && leadingTabControls}
          <IconFileText size={17} stroke={1.5}/>
          {appearance.titlePlacement === 'header' ? (
            <input
              type="text"
              className="note-header-title-input"
              aria-label={t('Page title')}
              value={draft.title}
              placeholder={t('Untitled')}
              readOnly={!canEdit || Boolean(invalid[active])}
              onChange={event => {
                if (!canEdit || invalid[active]) return;
                update(active, value => editDraft(value, { title: event.currentTarget.value }));
              }}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  editorRef.current?.commands.focus('start');
                }
              }}
            />
          ) : (
            <Text size="sm" truncate>{draft.title || t('Untitled')}</Text>
          )}
        </Group>
        <Group gap="xs" wrap="nowrap" className="note-page-actions">
        <Tooltip label={t('Check latest version')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Check latest version')} disabled={busy} onClick={async () => { const id = active; const epoch = sessionEpoch.current; setError(''); try { const note = await api.note(id); if (epoch === sessionEpoch.current && activeRef.current === id && ownsTab()) setLatest(openDraft(note)); } catch (e) { if (epoch === sessionEpoch.current && ownsTab()) setError((e as Error).message); } }}><IconRefresh size={18}/></ActionIcon></Tooltip>
        <Button size="xs" variant={draft.dirty ? 'filled' : 'subtle'} color={draft.dirty ? 'orange' : 'gray'} disabled={!canEdit || !draft.dirty || busy || invalid[active]} onClick={() => void save()}>{autoSaving ? t('Auto-saving…') : t('Save')}</Button>
        {hostActions?.onShare && (
          <Tooltip label={t('Share')} position="bottom">
            <ActionIcon variant="subtle" color="gray" aria-label={t('Share')} onClick={() => hostActions.onShare?.(active)}>
              <IconShare size={18} stroke={1.6}/>
            </ActionIcon>
          </Tooltip>
        )}
        {hostActions?.onToggleFavorite && (() => {
          const favorited = Boolean(hostActions.isFavorite?.(active));
          return (
            <Tooltip label={favorited ? t('Remove from favorites') : t('Add to favorites')} position="bottom">
              <ActionIcon
                variant="subtle"
                color={favorited ? 'yellow' : 'gray'}
                aria-label={favorited ? t('Remove from favorites') : t('Add to favorites')}
                aria-pressed={favorited}
                onClick={() => {
                  hostActions.onToggleFavorite?.(active);
                  setHostControlTick(v => v + 1);
                }}
              >
                {favorited ? <IconStarFilled size={18}/> : <IconStar size={18} stroke={1.6}/>}
              </ActionIcon>
            </Tooltip>
          );
        })()}
        {hasDocumentAssistant && <Tooltip label={t('AI assistant')} position="bottom"><ActionIcon variant={details === 'assistant' ? 'light' : 'subtle'} color={details === 'assistant' ? 'blue' : 'gray'} aria-label={t('AI assistant')} aria-expanded={details === 'assistant'} onClick={toggleAssistant}><IconSparkles size={19} stroke={1.5}/></ActionIcon></Tooltip>}
        <Tooltip label={t('Comments')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Comments and note details')} aria-expanded={details === 'details'} onClick={() => { if (details === 'details') setDetails(null); else openDetails('comments'); }}><IconMessage size={20} stroke={1.5}/></ActionIcon></Tooltip>
         {knowledgeContext && <Tooltip label={t('Current summary, evidence, and history')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Knowledge info')} aria-expanded={details === 'knowledge'} onClick={toggleKnowledge}><IconInfoCircle size={20} stroke={1.5}/></ActionIcon></Tooltip>}
        {hostActions?.onDelete && (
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
         byline: <Text size="xs" c={draft.dirty ? 'orange' : 'dimmed'} className="note-body-status">{(draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'HUMAN' ? t('Human-written body') + ' · ' : (draft.note.presentation?.bodyOrigin ?? draft.note.bodyOrigin) === 'LEGACY_UNCLASSIFIED' ? t('Existing body') + ' · ' : ''}{audience} · {t('Version {{revision}}', { revision: draft.note.revision })} · {draft.dirty ? (autoSavePref.enabled ? `${t('Unsaved edits')} · ${t('Auto-save in {{minutes}}m', { minutes: autoSavePref.delayMinutes })}` : t('Unsaved edits')) : t('Saved')}</Text>,
        onTitleChange: title => update(active, value => editDraft(value, { title })),
        onInvalid: () => setInvalid(values => ({ ...values, [active]: true })),
        onChange: body => update(active, value => editDraft(value, { body })),
        onEditorReady: handleEditorReady,
      }} panelOpen={details !== null} panels={(openedDetails || openedKnowledge || openedAssistant) && <Aside title={details === 'assistant' ? t('AI writing assistant') : details === 'knowledge' ? t('Knowledge info') : t('Note details')} onClose={() => setDetails(null)}>
         {openedAssistant && hasDocumentAssistant && <div hidden={details !== 'assistant'} style={{ display: details === 'assistant' ? 'flex' : 'none', flexDirection: 'column', height: '100%', minHeight: 0 }}>
           <DocumentAssistantSlot context={{
             paneId,
             spaceId: draft.note.spaceId,
             noteId: active,
             editable: canEdit && !invalid[active],
             getDraft: getDraftSnapshot,
             applyPatch: applyAssistantPatch,
             captureDiagram: (kind, source) => assistant!.captureDiagram(kind, source),
             close: () => setDetails(null),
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

function bindDiagramsIntoDocument(
  doc: JSONContent,
  uploaded: Array<{ kind: NoteDiagramKind; fileId: string; source: string; replaceIndex?: number }>,
) {
  const remaining = [...uploaded];
  const visitBindPlaceholders = (node: JSONContent) => {
    if (node.type && (node.type === 'mermaid' || node.type === 'excalidraw' || node.type === 'drawio') && !node.attrs?.fileId) {
      const idx = remaining.findIndex(item => item.kind === node.type && item.replaceIndex === undefined);
      if (idx >= 0) {
        const [match] = remaining.splice(idx, 1);
        node.attrs = { fileId: match.fileId, source: match.kind === 'mermaid' ? match.source : null };
      }
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) visitBindPlaceholders(child);
    }
  };
  visitBindPlaceholders(doc);

  const rootContent = Array.isArray(doc.content) ? doc.content : (doc.content = []);
  for (const item of remaining) {
    const attrs = { fileId: item.fileId, source: item.kind === 'mermaid' ? item.source : null };
    if (item.replaceIndex !== undefined) {
      let seen = 0;
      let replaced = false;
      const visitReplace = (node: JSONContent) => {
        if (replaced) return;
        if (node.type === item.kind) {
          if (seen === item.replaceIndex) {
            node.attrs = attrs;
            replaced = true;
            return;
          }
          seen++;
        }
        if (Array.isArray(node.content)) {
          for (const child of node.content) visitReplace(child);
        }
      };
      visitReplace(doc);
      if (!replaced) {
        rootContent.push({ type: item.kind, attrs });
      }
    } else {
      rootContent.push({ type: item.kind, attrs });
    }
  }
}
