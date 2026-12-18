import { createContext, useContext, useEffect, useRef } from 'react';
import type {
  NoteActiveDraftSnapshot,
  NoteApplyDraftPatch,
  NoteApplyDraftResult,
  NoteColorScheme,
  NoteDiagramCaptureResult,
  NoteDiagramKind,
  NoteDiagramModalContext,
  NoteDocumentAssistantContext,
  NoteHostAssistantBridge,
} from './host';
import { useNoteAccess } from './hostRuntime';

export interface PaneAssistantBinding {
  paneId: string;
  getSnapshot: () => NoteActiveDraftSnapshot | null;
  applyPatch: (patch: NoteApplyDraftPatch) => Promise<PaneApplyResult>;
}

/** An apply result plus the upload error that the boolean API rethrows. */
export type PaneApplyResult = NoteApplyDraftResult & { failure?: unknown };

export interface AssistantController {
  bridge?: NoteHostAssistantBridge;
  registerPane: (paneId: string, binding: PaneAssistantBinding) => () => void;
  setActivePane: (paneId: string) => void;
  notifyDraftChanged: (paneId: string) => void;
  getActiveDraft: () => NoteActiveDraftSnapshot | null;
  subscribeActiveDraft: (listener: (snapshot: NoteActiveDraftSnapshot | null) => void) => () => void;
  applyDraftPatch: (patch: NoteApplyDraftPatch) => Promise<boolean>;
  applyDraftPatchWithResult: (patch: NoteApplyDraftPatch) => Promise<NoteApplyDraftResult>;
  captureDiagram: (kind: NoteDiagramKind, source: string, options?: { theme?: NoteColorScheme }) => Promise<NoteDiagramCaptureResult>;
  dispose: () => void;
}

export function createAssistantController(
  bridge: NoteHostAssistantBridge | undefined,
  captureImpl: (kind: NoteDiagramKind, source: string, options?: { theme?: NoteColorScheme }) => Promise<NoteDiagramCaptureResult>,
): AssistantController {
  let disposed = false;
  let activePane = 'Left';
  const panes = new Map<string, PaneAssistantBinding>();
  const listeners = new Set<(snapshot: NoteActiveDraftSnapshot | null) => void>();

  const currentSnapshot = (): NoteActiveDraftSnapshot | null => {
    if (disposed) return null;
    const primary = panes.get(activePane)?.getSnapshot() ?? null;
    if (primary) return primary;
    for (const binding of panes.values()) {
      const candidate = binding.getSnapshot();
      if (candidate) return candidate;
    }
    return null;
  };

  const emit = () => {
    const snapshot = currentSnapshot();
    for (const listener of [...listeners]) {
      try { listener(snapshot); } catch { /* Isolate host subscriber errors. */ }
    }
  };

  const applyActive = async (patch: NoteApplyDraftPatch): Promise<PaneApplyResult> => {
    const binding = disposed ? undefined : panes.get(activePane) ?? [...panes.values()].find(item => item.getSnapshot() !== null);
    if (!binding) return { applied: false, uploadedFileIds: [], refusal: { code: 'NOT_EDITABLE', message: 'No editable note is open.' } };
    return binding.applyPatch(patch);
  };

  return {
    bridge,
    registerPane(paneId, binding) {
      panes.set(paneId, binding);
      emit();
      return () => {
        if (panes.get(paneId) === binding) {
          panes.delete(paneId);
          emit();
        }
      };
    },
    setActivePane(paneId) {
      if (activePane !== paneId) {
        activePane = paneId;
        emit();
      }
    },
    notifyDraftChanged(paneId) {
      if (paneId === activePane || !panes.get(activePane)?.getSnapshot()) {
        emit();
      }
    },
    getActiveDraft: currentSnapshot,
    subscribeActiveDraft(listener) {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async applyDraftPatch(patch) {
      return throwUploadFailure(await applyActive(patch));
    },
    async applyDraftPatchWithResult(patch) {
      return publicApplyResult(await applyActive(patch));
    },
    captureDiagram(kind, source, options) {
      if (disposed) {
        return Promise.resolve({
          kind,
          ok: false,
          renderError: 'Note editor is unmounted.',
          structuralIssues: [],
          visualCaptureAvailable: false,
          visualCaptureReason: 'UNMOUNTED',
        });
      }
      return captureImpl(kind, source, options);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      panes.clear();
      for (const listener of [...listeners]) {
        try { listener(null); } catch { /* Isolate host subscriber errors. */ }
      }
      listeners.clear();
    },
  };
}

/** The boolean apply API keeps throwing an upload failure, as it always did. */
export function throwUploadFailure(result: PaneApplyResult): boolean {
  if (result.refusal?.code === 'UPLOAD_FAILED') throw result.failure;
  return result.applied;
}

export function publicApplyResult({ applied, uploadedFileIds, refusal }: PaneApplyResult): NoteApplyDraftResult {
  return refusal ? { applied, uploadedFileIds, refusal } : { applied, uploadedFileIds };
}

export const NoteAssistantContext = createContext<AssistantController | null>(null);
export const NotePaneMetaContext = createContext<{ paneId: string; spaceId: string; noteId: string } | null>(null);

export function useNoteAssistant() {
  return useContext(NoteAssistantContext);
}

export function useNotePaneMeta() {
  return useContext(NotePaneMetaContext);
}

/** Mounts a host-owned DOM portal into Note GUI without sharing React runtimes across bundles. */
export function DocumentAssistantSlot({ context }: { context: NoteDocumentAssistantContext }) {
  const controller = useNoteAssistant();
  const access = useNoteAccess();
  const containerRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef(context);
  contextRef.current = context;

  useEffect(() => {
    const mount = controller?.bridge?.mountDocumentAssistant;
    const node = containerRef.current;
    if (!mount || !node) return;
    let cleanup: (() => void) | undefined = mount(node, contextRef.current);
    const stopAccess = access.onAccessLost(() => {
      cleanup?.();
      cleanup = undefined;
    });
    return () => {
      stopAccess();
      cleanup?.();
      cleanup = undefined;
    };
  }, [controller, access, context.paneId, context.noteId, context.spaceId, context.editable]);

  return <div ref={containerRef} data-note-gui-assistant-slot="document" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }} />;
}

/** Mounts a host-owned diagram AI assistant panel inside Mermaid, Excalidraw, or Draw.io modals. */
export function DiagramAssistantSlot({ context }: { context: NoteDiagramModalContext }) {
  const controller = useNoteAssistant();
  const access = useNoteAccess();
  const containerRef = useRef<HTMLDivElement>(null);
  const contextRef = useRef(context);
  contextRef.current = context;

  useEffect(() => {
    const mount = controller?.bridge?.mountDiagramAssistant;
    const node = containerRef.current;
    if (!mount || !node) return;
    let cleanup: (() => void) | undefined = mount(node, contextRef.current);
    const stopAccess = access.onAccessLost(() => {
      cleanup?.();
      cleanup = undefined;
    });
    return () => {
      stopAccess();
      cleanup?.();
      cleanup = undefined;
    };
  }, [controller, access, context.paneId, context.noteId, context.spaceId, context.kind, context.editable]);

  return <div ref={containerRef} data-note-gui-assistant-slot="diagram" />;
}
