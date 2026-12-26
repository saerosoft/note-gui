import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";
import { v4 as uuidv4 } from "uuid";
import classes from "./code-block.module.css";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button, Group, Modal, Textarea, useComputedColorScheme } from "@mantine/core";
import DOMPurify from "dompurify";
import { useDiagramSource } from "@knowledge/docmost/useDiagramSource";
import { useDiagramUnload } from "@knowledge/docmost/useDiagramUnload";
import { captureDiagram } from "@knowledge/docmost/diagramCapture";
import { DiagramAssistantSlot, useNoteAssistant, useNotePaneMeta } from "@knowledge/assistantRuntime";
import { ask, askDiscard } from "@knowledge/ask";
import { useNoteAccess } from "@knowledge/hostRuntime";
import { removeEmptyDiagram, takeOpenRequest } from "@knowledge/docmost/diagramOpenRequest";

/** What is wrong, in the language of the reader; the engine only speaks English. */
function mermaidProblem(failure: unknown, t: TFunction): string {
  const line = /\bline (\d+)/i.exec(failure instanceof Error ? failure.message : String(failure))?.[1];
  return line ? t("Mermaid syntax error (line {{line}})", { line }) : t("Mermaid syntax error");
}

export default function MermaidView(props: NodeViewProps) {
  const access = useNoteAccess();
  const assistant = useNoteAssistant();
  const paneMeta = useNotePaneMeta();
  const { t } = useTranslation();
  const computedColorScheme = useComputedColorScheme();
  const stored = useDiagramSource(props);
  const [preview, setPreview] = useState("");
  const [error, setError] = useState("");
  const [opened, setOpened] = useState(false);
  const [source, setSource] = useState("");
  const [modalPreview, setModalPreview] = useState("");
  const [modalPreviewError, setModalPreviewError] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const updateSource = (next: string) => {
    sourceRef.current = next;
    setSource(next);
  };
  useDiagramUnload(opened && dirty);
  useEffect(() => access.onAccessLost(() => { updateSource(""); setPreview(""); setError(""); setModalPreview(""); setModalPreviewError(""); setAssistantOpen(false); setDirty(false); setOpened(false); }), [access]);

  useEffect(() => {
    let active = true;
    setPreview(""); setError("");
    if (!stored.loaded || !stored.source) return;
    void import("mermaid").then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, securityLevel: "strict",
        htmlLabels: false, theme: computedColorScheme === "light" ? "default" : "dark" });
      const item = await mermaid.render(`mermaid-${uuidv4()}`, stored.source);
      if (active) setPreview(DOMPurify.sanitize(item.svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ["foreignObject", "image", "script", "iframe"] }));
    }).catch(failure => { if (active) setError(mermaidProblem(failure, t)); });
    return () => { active = false; };
  }, [stored.loaded, stored.source, computedColorScheme, t]);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    setModalPreview(""); setModalPreviewError("");
    if (!source.trim()) return;
    void import("mermaid").then(async ({ default: mermaid }) => {
      mermaid.initialize({ startOnLoad: false, suppressErrorRendering: true, securityLevel: "strict",
        htmlLabels: false, theme: computedColorScheme === "light" ? "default" : "dark" });
      const item = await mermaid.render(`mermaid-edit-${uuidv4()}`, source);
      if (active) setModalPreview(DOMPurify.sanitize(item.svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ["foreignObject", "image", "script", "iframe"] }));
    }).catch(failure => { if (active) setModalPreviewError(mermaidProblem(failure, t)); });
    return () => { active = false; };
  }, [opened, source, computedColorScheme, t]);

  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (stored.loaded && takeOpenRequest(props)) { updateSource(stored.source); setDirty(false); setAutoOpened(true); setOpened(true); }
  }, [stored.loaded]);
  /** A drawing that cannot be drawn is only taken over when the person wants that. */
  async function save() {
    try { await (await import("mermaid")).default.parse(source); }
    catch (failure) {
      if (!await ask({ title: t("Save a drawing with an error?"), text: t("{{problem}}. The note will show the message instead of the drawing. The source is kept.", { problem: mermaidProblem(failure, t) }), confirm: t("Save anyway") }).then(answer => answer !== null)) return;
    }
    if (await stored.saveData(source)) { setDirty(false); setAssistantOpen(false); setOpened(false); }
  }
  async function close() {
    if (stored.busy) return;
    if (!dirty || await askDiscard(t("What you drew here is not in the note yet."))) { setDirty(false); setAssistantOpen(false); setOpened(false); if (autoOpened) removeEmptyDiagram(props); }
  }
  const hasDiagramAssistant = Boolean(assistant?.bridge?.mountDiagramAssistant && stored.editable);
  return <NodeViewWrapper ref={stored.container} contentEditable={false}>
    <Group justify="space-between"><strong>Mermaid</strong><Button size="xs" disabled={!stored.loaded} onClick={() => { updateSource(stored.source); setDirty(false); setOpened(true); }}>{stored.editable ? t("Edit source") : t("View source")}</Button></Group>
    <div className={classes.mermaid} contentEditable={false} dangerouslySetInnerHTML={{ __html: preview }}/>
    {(stored.error || error) && <p className={classes.error} role="alert">{t("{{error}} · The source is preserved.", { error: stored.error || error })}</p>}
    <Modal.Root
      opened={opened && stored.loaded}
      keepMounted={opened}
      onClose={() => void close()}
      zIndex={1400}
      size={hasDiagramAssistant && assistantOpen ? "min(1180px, 96vw)" : hasDiagramAssistant ? "xl" : "md"}
      closeOnEscape={!stored.busy}
      classNames={{ content: "mermaid-dialog", inner: "mermaid-dialog-viewport" }}
    >
      <Modal.Overlay/>
      <Modal.Content>
        <Modal.Header className="drawio-dialog-header">
          <Modal.Title className="drawio-dialog-title">Mermaid</Modal.Title>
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
            <Button size="compact-sm" variant="default" disabled={stored.busy} onClick={() => void close()}>{t("Cancel")}</Button>
            <Button size="compact-sm" loading={stored.busy} disabled={!stored.editable} onClick={() => void save()}>{t("Save to note")}</Button>
          </Group>
          <Modal.CloseButton className="drawio-dialog-close" aria-label={t("Close Mermaid")} disabled={stored.busy}/>
        </Modal.Header>
        <Modal.Body className="mermaid-dialog-body">
          <div className="note-diagram-split" data-assistant-open={hasDiagramAssistant && assistantOpen ? "true" : undefined}>
            <div className="note-diagram-main">
              <Textarea label={t("Mermaid source")} value={source} onChange={event => { updateSource(event.currentTarget.value); setDirty(true); }} readOnly={!stored.editable || stored.busy} autosize minRows={8}/>
              {modalPreview && <div className={classes.mermaid} aria-label={t("Preview")} dangerouslySetInnerHTML={{ __html: modalPreview }}/>}
              {modalPreviewError && <p className={classes.error} role="alert">{modalPreviewError}</p>}
              {stored.error && <p role="alert">{stored.error}</p>}
            </div>
            {hasDiagramAssistant && assistantOpen && (
              <div className="note-diagram-aside">
                <DiagramAssistantSlot context={{
                  paneId: paneMeta?.paneId ?? "Left",
                  spaceId: paneMeta?.spaceId ?? "",
                  noteId: paneMeta?.noteId ?? "",
                  kind: "mermaid",
                  editable: stored.editable,
                  getSource: () => sourceRef.current,
                  applyDraftSource: nextSource => { updateSource(nextSource); setDirty(true); },
                  saveAndApplySource: async nextSource => {
                    updateSource(nextSource);
                    const saved = await stored.saveData(nextSource);
                    if (saved) { setDirty(false); setAssistantOpen(false); setOpened(false); }
                    return saved;
                  },
                  captureCandidate: candidateSource => captureDiagram("mermaid", candidateSource, { theme: computedColorScheme }),
                }}/>
              </div>
            )}
          </div>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  </NodeViewWrapper>;
}
