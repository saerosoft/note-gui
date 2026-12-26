import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { ActionIcon, Button, Card, Group, LoadingOverlay, Modal, Text, useComputedColorScheme } from "@mantine/core";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useDisclosure } from "@mantine/hooks";
import type { ExcalidrawImperativeAPI, ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import clsx from "clsx";
import { IconEdit } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useDiagramSource } from "@knowledge/docmost/useDiagramSource";
import { useDiagramUnload } from "@knowledge/docmost/useDiagramUnload";
import { captureDiagram } from "@knowledge/docmost/diagramCapture";
import { diagramPayload } from "@knowledge/docmost/diagramFiles";
import { excalidrawLanguageCode, loadExcalidraw } from "@knowledge/docmost/excalidraw";
import { ExcalidrawPreview } from "@knowledge/docmost/ExcalidrawPreview";
import { DiagramAssistantSlot, useNoteAssistant, useNotePaneMeta } from "@knowledge/assistantRuntime";
import { askDiscard } from "@knowledge/ask";
import { useNoteAccess } from "@knowledge/hostRuntime";
import { removeEmptyDiagram, takeOpenRequest } from "@knowledge/docmost/diagramOpenRequest";

const ExcalidrawComponent = lazy(() => loadExcalidraw().then(module => ({ default: module.Excalidraw })));

export default function ExcalidrawView(props: NodeViewProps) {
  const { onAccessLost } = useNoteAccess();
  const assistant = useNoteAssistant();
  const paneMeta = useNotePaneMeta();
  const { t, i18n } = useTranslation();
  const stored = useDiagramSource(props);
  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawImperativeAPI | null>(null);
  const [excalidrawData, setExcalidrawData] = useState<ExcalidrawInitialDataState | null>(null);
  const [opened, { open, close }] = useDisclosure(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const computedColorScheme = useComputedColorScheme();
  const [dirty, setDirty] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [opening, setOpening] = useState(false);
  const mounted = useRef(true);
  const authorized = useRef(true);
  const openSequence = useRef(0);
  const applySequence = useRef(0);
  const isInitialLoadRef = useRef(true);
  const lastFingerprintRef = useRef("");
  const latestSourceRef = useRef("");
  const excalidrawAPIRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const serializeRef = useRef<Awaited<ReturnType<typeof loadExcalidraw>>["serializeAsJSON"] | null>(null);
  const storedSourceRef = useRef(stored.source);
  storedSourceRef.current = stored.source;
  useDiagramUnload(opened && dirty);
  useEffect(() => {
    mounted.current = true; authorized.current = true;
    const stop = onAccessLost(() => {
      authorized.current = false; openSequence.current++; applySequence.current++;
      excalidrawAPIRef.current = null; latestSourceRef.current = "";
      setDirty(false); setAssistantOpen(false); close(); setExcalidrawAPI(null); setExcalidrawData(null); setLoadError(""); setOpening(false);
    });
    return () => {
      mounted.current = false; authorized.current = false; openSequence.current++; applySequence.current++;
      excalidrawAPIRef.current = null; stop();
    };
  }, [close]);

  const handleExcalidrawAPI = useCallback((api: ExcalidrawImperativeAPI) => {
    excalidrawAPIRef.current = api;
    setExcalidrawAPI(api);
  }, []);

  const handleOpen = async () => {
    if (!stored.loaded || opening || !authorized.current) return;
    const sequence = ++openSequence.current;
    setOpening(true); setLoadError("");
    try {
      const { loadFromBlob, serializeAsJSON } = await loadExcalidraw();
      if (props.editor.isDestroyed || !mounted.current || !authorized.current || sequence !== openSequence.current) return;
      serializeRef.current = serializeAsJSON;
      const scene = await loadFromBlob(new Blob([stored.source], { type: "application/json" }), null, null);
      if (props.editor.isDestroyed || !mounted.current || !authorized.current || sequence !== openSequence.current) return;
      latestSourceRef.current = stored.source;
      setExcalidrawData(scene); setDirty(false); isInitialLoadRef.current = true; open();
    } catch { if (mounted.current && authorized.current && sequence === openSequence.current) setLoadError(t("Could not open the Excalidraw source. The original file is preserved.")); }
    finally { if (mounted.current && sequence === openSequence.current) setOpening(false); }
  };
  const saveData = useCallback(async () => {
    const api = excalidrawAPIRef.current ?? excalidrawAPI;
    if (!api || stored.busy) return;
    setLoadError("");
    try {
      const serialize = serializeRef.current ?? (await loadExcalidraw()).serializeAsJSON;
      serializeRef.current = serialize;
      const source = serialize(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
      if (await stored.saveData(source)) { setDirty(false); setAssistantOpen(false); close(); }
    } catch { if (mounted.current) setLoadError(t("Could not save the Excalidraw source. Please try again.")); }
  }, [excalidrawAPI, stored.busy, stored.saveData, close, t]);
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (stored.loaded && takeOpenRequest(props)) { setAutoOpened(true); void handleOpen(); }
  }, [stored.loaded]);
  const handleClose = useCallback(async () => {
    if (stored.busy) return;
    if (!dirty || await askDiscard(t("What you drew here is not in the note yet."))) {
      applySequence.current++;
      excalidrawAPIRef.current = null;
      setDirty(false); setAssistantOpen(false); close(); setExcalidrawAPI(null);
      if (autoOpened) removeEmptyDiagram(props);
    }
  }, [stored.busy, dirty, close, t, autoOpened, props]);

  const applyAssistantSource = useCallback(async (nextSource: string): Promise<boolean> => {
    if (!mounted.current || !authorized.current) return false;
    try {
      diagramPayload("excalidraw", nextSource);
    } catch (failure) {
      setLoadError((failure as Error).message);
      return false;
    }
    const sequence = ++applySequence.current;
    setLoadError("");
    try {
      const { loadFromBlob, serializeAsJSON } = await loadExcalidraw();
      const scene = await loadFromBlob(new Blob([nextSource], { type: "application/json" }), null, null);
      if (!mounted.current || !authorized.current || sequence !== applySequence.current) return false;
      serializeRef.current = serializeAsJSON;
      const api = excalidrawAPIRef.current;
      if (api) {
        api.updateScene({ elements: scene.elements, appState: scene.appState });
        api.scrollToContent();
        latestSourceRef.current = serializeAsJSON(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
      } else {
        latestSourceRef.current = nextSource;
        setExcalidrawData(scene);
      }
      setDirty(true);
      return true;
    } catch {
      if (mounted.current && authorized.current && sequence === applySequence.current) {
        setLoadError(t("Could not open the Excalidraw source. The original file is preserved."));
      }
      return false;
    }
  }, [t]);

  const getCurrentSource = useCallback(() => {
    const api = excalidrawAPIRef.current;
    if (api && serializeRef.current) {
      return serializeRef.current(api.getSceneElements(), api.getAppState(), api.getFiles(), "local");
    }
    return latestSourceRef.current || storedSourceRef.current;
  }, []);

  const hasDiagramAssistant = Boolean(assistant?.bridge?.mountDiagramAssistant && stored.editable);
  return <NodeViewWrapper ref={stored.container} data-drag-handle contentEditable={false}>
    <Modal.Root opened={opened && stored.loaded} keepMounted={opened} onClose={() => void handleClose()} fullScreen closeOnEscape={false} zIndex={1400} classNames={{ content: "drawio-dialog", inner: "drawio-dialog-viewport" }}>
      <Modal.Overlay/><Modal.Content>
        <Modal.Header className="drawio-dialog-header">
          <Modal.Title className="drawio-dialog-title">Excalidraw</Modal.Title>
          <Group gap="xs" wrap="nowrap" className="drawio-dialog-header-actions">
            {hasDiagramAssistant && (
              <Button
                onClick={() => setAssistantOpen(value => !value)}
                variant="light"
                size="compact-sm"
                aria-pressed={assistantOpen}
                data-active={assistantOpen ? "true" : undefined}
                className="drawio-dialog-assistant-btn"
              >
                {t("AI diagram assistant")}
              </Button>
            )}
            <Button onClick={() => void handleClose()} variant="default" size="compact-sm" disabled={stored.busy}>{t("Cancel")}</Button>
            <Button onClick={() => void saveData()} size="compact-sm" loading={stored.busy} disabled={!stored.editable || !excalidrawAPI}>{t("Save to note")}</Button>
          </Group>
          <Modal.CloseButton className="drawio-dialog-close" aria-label={t("Close Excalidraw")} disabled={stored.busy}/>
        </Modal.Header>
        <Modal.Body pos="relative" className="drawio-workspace">
          <LoadingOverlay visible={stored.busy}/>
          {(stored.error || loadError) && <Text role="alert" c="red" mb="xs">{stored.error || loadError}</Text>}
          <div className="note-diagram-split note-diagram-split-full" data-assistant-open={hasDiagramAssistant && assistantOpen ? "true" : undefined}>
            <div className="note-diagram-main note-diagram-canvas-host">
              <Suspense fallback={<Text role="status">{t("Loading editor…")}</Text>}>
                {excalidrawData && <ExcalidrawComponent langCode={excalidrawLanguageCode(i18n.resolvedLanguage || i18n.language)} excalidrawAPI={handleExcalidrawAPI} onChange={(elements, _appState, files) => {
                  const fingerprint = `${elements.length}:${elements.reduce((sum, element) => sum + (element.version || 0), 0)}:${Object.keys(files).length}`;
                  if (isInitialLoadRef.current) { lastFingerprintRef.current = fingerprint; isInitialLoadRef.current = false; return; }
                  if (fingerprint !== lastFingerprintRef.current) { lastFingerprintRef.current = fingerprint; setDirty(true); }
                }} initialData={{ ...excalidrawData, scrollToContent: true }} theme={computedColorScheme} viewModeEnabled={!stored.editable}/>}
              </Suspense>
            </div>
            {hasDiagramAssistant && assistantOpen && (
              <div className="note-diagram-aside">
                <DiagramAssistantSlot context={{
                  paneId: paneMeta?.paneId ?? "Left",
                  spaceId: paneMeta?.spaceId ?? "",
                  noteId: paneMeta?.noteId ?? "",
                  kind: "excalidraw",
                  editable: stored.editable,
                  getSource: getCurrentSource,
                  applyDraftSource: applyAssistantSource,
                  saveAndApplySource: async nextSource => {
                    if (!(await applyAssistantSource(nextSource))) return false;
                    const saved = await stored.saveData(nextSource);
                    if (saved) { setDirty(false); setAssistantOpen(false); close(); }
                    return saved;
                  },
                  captureCandidate: candidateSource => captureDiagram("excalidraw", candidateSource, { theme: computedColorScheme }),
                }}/>
              </div>
            )}
          </div>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
    <Card radius="md" onClick={event => event.detail === 2 && void handleOpen()} p="xs" withBorder className={clsx(props.selected && "ProseMirror-selectednode")}>
      <ExcalidrawPreview source={stored.loaded ? stored.source : undefined} theme={computedColorScheme}/>
      <Group justify="center" className="note-drawing-tools"><ActionIcon variant="transparent" color="gray" aria-label={t(stored.editable ? "Edit drawing" : "View drawing")} onClick={() => void handleOpen()} disabled={!stored.loaded || opening}><IconEdit size={18}/></ActionIcon>
        <Text component="span" size="lg" c="dimmed">{t(stored.editable ? "Double-click to edit Excalidraw diagram" : "Double-click to view Excalidraw diagram")}</Text>
      </Group>
      {(stored.error || loadError) && <Text role="alert" c="red">{stored.error || loadError}</Text>}
    </Card>
  </NodeViewWrapper>;
}
