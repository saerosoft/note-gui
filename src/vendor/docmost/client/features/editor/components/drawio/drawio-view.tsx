import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { ActionIcon, Button, Card, Group, Loader, LoadingOverlay, Modal, Text, Textarea, useComputedColorScheme } from "@mantine/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDisclosure } from "@mantine/hooks";
import clsx from "clsx";
import { IconEdit } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useDiagramSource } from "@knowledge/docmost/useDiagramSource";
import { diagramPayload, isEmptyDrawio, useDrawioOrigin } from "@knowledge/docmost/diagramFiles";
import { useDiagramUnload } from "@knowledge/docmost/useDiagramUnload";
import { captureDiagram } from "@knowledge/docmost/diagramCapture";
import { DrawioPreview } from "@knowledge/docmost/DrawioPreview";
import { DiagramAssistantSlot, useNoteAssistant, useNotePaneMeta } from "@knowledge/assistantRuntime";
import { askDiscard } from "@knowledge/ask";
import { useNoteAccess } from "@knowledge/hostRuntime";
import { useAttachments } from "@knowledge/editor/attachmentContext";
import { removeEmptyDiagram, takeOpenRequest } from "@knowledge/docmost/diagramOpenRequest";

const DRAWIO_INIT_TIMEOUT_MS = 10_000;
const DRAWIO_EMBED_CSS = 'a[href*="github.com/jgraph/drawio"] { display: none !important; }';

export default function DrawioView(props: NodeViewProps) {
  const access = useNoteAccess();
  const assistant = useNoteAssistant();
  const paneMeta = useNotePaneMeta();
  const { t, i18n } = useTranslation();
  const stored = useDiagramSource(props);
  const { editable } = useAttachments();
  const canEdit = editable && props.editor.isEditable;
  const authorized = useRef(true);
  const frameWindow = useRef<Window | null>(null);
  const frameOrigin = useRef<string | null>(null);
  const sourceDetailsRef = useRef<HTMLDetailsElement>(null);
  const sourceInputRef = useRef<HTMLTextAreaElement>(null);
  const [initialXML, setInitialXML] = useState("");
  const xml = useRef("");
  const [opened, { open, close }] = useDisclosure(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const computedColorScheme = useComputedColorScheme();
  const computedColorSchemeRef = useRef(computedColorScheme);
  computedColorSchemeRef.current = computedColorScheme;
  const [dirty, setDirty] = useState(false);
  const [messageError, setMessageError] = useState("");
  const [frameStatus, setFrameStatus] = useState<"loading" | "ready" | "unreachable">("loading");
  const [reloadCount, setReloadCount] = useState(0);
  const origin = useDrawioOrigin();
  const originRef = useRef(origin);
  originRef.current = origin;
  const setFrame = useCallback((element: HTMLIFrameElement | null) => {
    // React detaches refs in a hidden retained modal; retire this window only on close, origin change, or revocation.
    if (element && origin) {
      frameWindow.current = element.contentWindow;
      frameOrigin.current = origin;
    }
  }, [origin]);
  useEffect(() => {
    if (!origin || frameOrigin.current !== origin) {
      frameWindow.current = null;
      frameOrigin.current = null;
      setFrameStatus("loading");
    }
  }, [origin]);
  useEffect(() => {
    if (!opened || !origin || frameStatus !== "loading") return;
    const timer = window.setTimeout(() => setFrameStatus("unreachable"), DRAWIO_INIT_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [opened, origin, frameStatus, reloadCount]);
  useDiagramUnload(opened && dirty);
  useEffect(() => access.onAccessLost(() => { authorized.current = false; frameWindow.current = null; frameOrigin.current = null; xml.current = ""; setInitialXML(""); setAssistantOpen(false); setDirty(false); setMessageError(""); setFrameStatus("loading"); close(); }), [access, close]);

  const handleOpen = () => {
    if (!stored.loaded || !authorized.current) return;
    xml.current = stored.source; setInitialXML(stored.source); setDirty(false); setMessageError(""); setFrameStatus("loading"); setReloadCount(0); open();
  };
  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (stored.loaded && takeOpenRequest(props)) { setAutoOpened(true); handleOpen(); }
  }, [stored.loaded]);
  const handleClose = useCallback(async () => {
    if (stored.busy) return;
    if (!dirty || await askDiscard(t("What you drew here is not in the note yet."))) { frameWindow.current = null; frameOrigin.current = null; setAssistantOpen(false); setDirty(false); setFrameStatus("loading"); close(); if (autoOpened) removeEmptyDiagram(props); }
  }, [stored.busy, dirty, close, t, autoOpened, props]);
  const apply = useCallback(async (source: string) => {
    if (await stored.saveData(source)) { frameWindow.current = null; frameOrigin.current = null; setAssistantOpen(false); setDirty(false); setFrameStatus("loading"); close(); return true; }
    return false;
  }, [stored.saveData, close]);

  const applyDraftXml = useCallback((nextXml: string) => {
    try {
      diagramPayload("drawio", nextXml);
      xml.current = nextXml;
      setInitialXML(nextXml);
      setDirty(true);
      setMessageError("");
      const liveOrigin = originRef.current;
      if (liveOrigin && frameWindow.current && frameOrigin.current === liveOrigin) {
        frameWindow.current.postMessage(JSON.stringify({ action: "load", xml: nextXml, autosave: 1 }), liveOrigin);
      }
    } catch (failure) {
      setMessageError((failure as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!opened || !origin) return;
    const receive = (event: MessageEvent) => {
      if (!authorized.current || !frameWindow.current || event.origin !== origin || event.source !== frameWindow.current || typeof event.data !== "string" || event.data.length > 10_000_000) return;
      let data: { event?: string; xml?: string };
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.event === "configure") {
        frameWindow.current?.postMessage(JSON.stringify({ action: "configure", config: { css: DRAWIO_EMBED_CSS, customCss: DRAWIO_EMBED_CSS } }), origin);
      }
      if (data.event === "init") {
        setFrameStatus("ready");
        frameWindow.current?.postMessage(JSON.stringify({ action: "load", xml: xml.current, autosave: 1 }), origin);
      }
      if ((data.event === "save" || data.event === "autosave") && typeof data.xml === "string" && canEdit) {
        try {
          diagramPayload("drawio", data.xml);
          xml.current = data.xml; setInitialXML(data.xml); setDirty(true); setMessageError(""); setFrameStatus("ready");
          if (data.event === "save" && stored.editable) void apply(data.xml);
        } catch (failure) { setMessageError((failure as Error).message); }
      }
      if (data.event === "exit") void handleClose();
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [opened, origin, canEdit, stored.editable, apply, handleClose]);

  const retryFrame = () => {
    frameWindow.current = null;
    frameOrigin.current = null;
    setMessageError("");
    setFrameStatus("loading");
    setReloadCount(count => count + 1);
  };

  const openXmlSource = () => {
    if (sourceDetailsRef.current) sourceDetailsRef.current.open = true;
    window.requestAnimationFrame(() => sourceInputRef.current?.focus());
  };

  const hasDiagramAssistant = Boolean(assistant?.bridge?.mountDiagramAssistant && stored.editable);
  const drawioLang = (i18n.resolvedLanguage || i18n.language || "ko").toLowerCase().startsWith("ko") ? "ko" : "en";
  const originHost = (() => {
    if (!origin) return "";
    try { return new URL(origin).host; } catch { return origin; }
  })();
  const xmlEditable = stored.editable && !stored.busy && (!origin || frameStatus === "unreachable");
  const canSave = stored.editable && (!origin || frameStatus === "ready" || dirty);
  return <NodeViewWrapper ref={stored.container} data-drag-handle contentEditable={false}>
    <Modal.Root opened={opened && stored.loaded} keepMounted={opened} onClose={() => void handleClose()} fullScreen closeOnEscape={!stored.busy} zIndex={1400} classNames={{ content: "drawio-dialog", inner: "drawio-dialog-viewport" }}>
      <Modal.Overlay/><Modal.Content>
        <Modal.Header className="drawio-dialog-header">
          <Modal.Title className="drawio-dialog-title">{t("Draw diagram")}</Modal.Title>
          <Group gap="xs" wrap="nowrap" className="drawio-dialog-header-actions">
            {hasDiagramAssistant && (
              <Button
                size="compact-sm"
                variant="light"
                aria-pressed={assistantOpen}
                data-active={assistantOpen ? "true" : undefined}
                className="drawio-dialog-assistant-btn"
                onClick={() => setAssistantOpen(value => !value)}
              >
                {t("AI diagram assistant")}
              </Button>
            )}
            <Button size="compact-sm" variant="default" disabled={stored.busy} onClick={() => void handleClose()}>{t("Cancel")}</Button>
            <Button size="compact-sm" onClick={() => void apply(xml.current)} loading={stored.busy} disabled={!canSave}>{t("Save to note")}</Button>
          </Group>
          <Modal.CloseButton className="drawio-dialog-close" aria-label={t("Close drawing")} disabled={stored.busy}/>
        </Modal.Header>
        <Modal.Body pos="relative" className="drawio-workspace"><LoadingOverlay visible={stored.busy}/>
          <div className="note-diagram-split note-diagram-split-full" data-assistant-open={hasDiagramAssistant && assistantOpen ? "true" : undefined}>
            <div className="note-diagram-main">
              {origin ? <>
                <Text size="xs" c="dimmed" className="drawio-origin-note">{t("Diagrams are edited on {{host}}", { host: originHost })}</Text>
                {frameStatus === "unreachable" && (
                  <div className="drawio-unreachable" role="alert">
                    <Text size="sm">{t("Could not connect to the Draw.io editor. You can retry or edit the XML source below.")}</Text>
                    <Group gap="xs" mt="xs">
                      <Button size="xs" variant="default" onClick={retryFrame}>{t("Retry")}</Button>
                      <Button size="xs" variant="subtle" onClick={openXmlSource}>{t("View XML source")}</Button>
                    </Group>
                  </div>
                )}
                <div className="drawio-stage" hidden={frameStatus === "unreachable"}>
                  {frameStatus === "loading" && (
                    <div className="drawio-loading" role="status" aria-live="polite">
                      <Loader size="sm"/>
                      <Text size="sm" c="dimmed">{t("Loading Draw.io editor…")}</Text>
                    </div>
                  )}
                  <iframe key={`${origin}:${reloadCount}`} ref={setFrame} title="Draw.io editor" src={`${origin}/?embed=1&proto=json&configure=1&spin=1&libraries=1&stealth=1&pwa=0&plugins=0&drafts=0&lang=${drawioLang}&noSaveBtn=1&noExitBtn=1&saveAndExit=0&chrome=${canEdit ? '1' : '0'}&ui=${computedColorScheme === "light" ? "kennedy" : "dark"}`}
                    sandbox="allow-scripts allow-same-origin allow-downloads" className="drawio-canvas" onError={() => setFrameStatus("unreachable")}/>
                </div>
              </>
                : <Text>{t("The Draw.io editor address is not configured. You can edit the XML source.")}</Text>}
              <details ref={sourceDetailsRef} className="drawio-source" open={!origin || frameStatus === "unreachable" || undefined}><summary>{t("View XML source")}</summary>
                <Textarea ref={sourceInputRef} label="Draw.io XML" value={initialXML} readOnly={!xmlEditable} autosize minRows={8} maxRows={12}
                  onChange={event => { xml.current = event.currentTarget.value; setInitialXML(xml.current); setDirty(true); }}/>
              </details>
              {(stored.error || messageError) && <Text role="alert" c="red">{stored.error || messageError}</Text>}
            </div>
            {hasDiagramAssistant && assistantOpen && (
              <div className="note-diagram-aside">
                <DiagramAssistantSlot context={{
                  paneId: paneMeta?.paneId ?? "Left",
                  spaceId: paneMeta?.spaceId ?? "",
                  noteId: paneMeta?.noteId ?? "",
                  kind: "drawio",
                  editable: stored.editable,
                  getSource: () => xml.current,
                  applyDraftSource: applyDraftXml,
                  saveAndApplySource: async nextXml => {
                    applyDraftXml(nextXml);
                    return apply(nextXml);
                  },
                  captureCandidate: candidateSource => captureDiagram("drawio", candidateSource, { theme: computedColorSchemeRef.current, drawioOrigin: originRef.current }),
                }}/>
              </div>
            )}
          </div>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
    <Card radius="md" onClick={event => event.detail === 2 && handleOpen()} p="xs" withBorder className={clsx(props.selected && "ProseMirror-selectednode")}>
      {stored.loaded && isEmptyDrawio(stored.source) ? <p className="note-drawing-empty">{t("Empty diagram.")}</p> : <DrawioPreview source={stored.loaded ? stored.source : undefined} origin={origin}/>}
      <Group justify="center" className="note-drawing-tools"><ActionIcon variant="transparent" color="gray" aria-label={t(stored.editable ? "Edit diagram" : "View diagram")} onClick={handleOpen} disabled={!stored.loaded}><IconEdit size={18}/></ActionIcon>
        <Text component="span" size="lg" c="dimmed">{t(stored.editable ? "Double-click to edit Draw.io diagram" : "Double-click to view Draw.io diagram")}</Text>
      </Group>
      {stored.error && <Text role="alert" c="red">{stored.error}</Text>}
    </Card>
  </NodeViewWrapper>;
}
