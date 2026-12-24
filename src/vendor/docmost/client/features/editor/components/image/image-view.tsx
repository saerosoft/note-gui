import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { ActionIcon, Badge, Button, Group, Image, Loader, Paper, Text } from "@mantine/core";
import { IconMaximize, IconPhotoOff, IconTrash } from "@tabler/icons-react";
import clsx from "clsx";
import classes from "./image-view.module.css";
import { useAuthorizedFile } from "@knowledge/docmost/useAuthorizedFile";
import { useAttachments } from "@knowledge/editor/attachmentContext";
import { PictureViewer } from "@knowledge/PictureViewer";
import { useNoteHost } from "@knowledge/hostRuntime";
import {
  blurActiveEditableFocus,
  clampImageToolbarTop,
  IMAGE_SIZE_LABELS,
  IMAGE_SIZE_PRESETS,
  IMAGE_SIZE_WIDTHS,
  normalizeImageSize,
  preventMediaMouseDown,
  type ImageSizePreset,
} from "@knowledge/editor/mediaNode";
import { useTranslation } from "react-i18next";

export default function ImageView(props: NodeViewProps) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const { editable: contextEditable, removeFile } = useAttachments();
  const [large, setLarge] = useState(false);
  const { node, selected, editor } = props;
  const fileId = node.attrs.fileId ? String(node.attrs.fileId) : null;
  const file = useAuthorizedFile(fileId);
  const src = file.url;
  const alt = String(node.attrs.alt || node.attrs.title || "");
  const imageSize = normalizeImageSize(node.attrs.size);
  const imageWidth = imageSize ? IMAGE_SIZE_WIDTHS[imageSize] : undefined;
  const isEditable = contextEditable && editor.isEditable;
  const [deletedEvent, setDeletedEvent] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [toolbarTop, setToolbarTop] = useState<number | null>(null);
  const blockRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDeletedEvent(false);
    setControlsOpen(false);
    if (!fileId) return;
    const onDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ fileId?: string }>).detail;
      if (detail?.fileId === fileId) setDeletedEvent(true);
    };
    window.addEventListener("note-attachment-deleted", onDeleted);
    return () => window.removeEventListener("note-attachment-deleted", onDeleted);
  }, [fileId]);

  const isDeleted = Boolean(fileId && (deletedEvent || file.notFound));

  useEffect(() => {
    if (!isEditable || isDeleted || !src) setControlsOpen(false);
  }, [isEditable, isDeleted, src]);

  useLayoutEffect(() => {
    if (!controlsOpen) return;
    const syncTop = () => {
      if (!blockRef.current) return;
      const next = clampImageToolbarTop(blockRef.current, toolbarRef.current?.getBoundingClientRect().height ?? 0);
      setToolbarTop(current => (current === next ? current : next));
    };
    syncTop();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(syncTop) : null;
    if (blockRef.current) observer?.observe(blockRef.current);
    if (toolbarRef.current) observer?.observe(toolbarRef.current);
    const vv = window.visualViewport;
    window.addEventListener("scroll", syncTop, { capture: true, passive: true });
    window.addEventListener("resize", syncTop, { passive: true });
    vv?.addEventListener("resize", syncTop);
    vv?.addEventListener("scroll", syncTop);
    return () => {
      observer?.disconnect();
      window.removeEventListener("scroll", syncTop, true);
      window.removeEventListener("resize", syncTop);
      vv?.removeEventListener("resize", syncTop);
      vv?.removeEventListener("scroll", syncTop);
    };
  }, [controlsOpen, imageSize]);

  useEffect(() => {
    if (!controlsOpen) return;
    const dismissIfOutside = (event: Event) => {
      const target = event.target;
      if (target instanceof Node && blockRef.current?.contains(target)) return;
      setControlsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const focusWasInsideToolbar = document.activeElement instanceof Node && Boolean(toolbarRef.current?.contains(document.activeElement));
      setControlsOpen(false);
      if (focusWasInsideToolbar) triggerRef.current?.focus({ preventScroll: true });
    };
    const onEditorFocus = () => setControlsOpen(false);
    window.addEventListener("pointerdown", dismissIfOutside, true);
    window.addEventListener("mousedown", dismissIfOutside, true);
    window.addEventListener("click", dismissIfOutside, true);
    window.addEventListener("keydown", onKeyDown);
    editor.on("focus", onEditorFocus);
    return () => {
      window.removeEventListener("pointerdown", dismissIfOutside, true);
      window.removeEventListener("mousedown", dismissIfOutside, true);
      window.removeEventListener("click", dismissIfOutside, true);
      window.removeEventListener("keydown", onKeyDown);
      editor.off("focus", onEditorFocus);
    };
  }, [controlsOpen, editor]);

  function handleImageTap(event: ReactMouseEvent<HTMLElement>) {
    event.stopPropagation();
    blurActiveEditableFocus(editor);
    if (!isEditable || isDeleted || !src) return;
    if (event.detail === 2) { void openLarge(); return; }
    setControlsOpen(open => !open);
  }

  /** The viewer of the host knows its files; without one the picture is shown over the page. */
  async function openLarge() {
    if (!fileId || !src) return;
    setControlsOpen(false);
    const handled = await host.onOpenAttachment?.({
      id: fileId,
      fileName: String(node.attrs.title || alt || t("Image")),
      mediaType: file.type,
      byteSize: file.size,
      ...(removeFile && isEditable ? { onDelete: () => removeFile({ id: fileId, name: String(node.attrs.title || alt || t("Image")) }) } : {}),
    });
    if (!handled) setLarge(true);
  }

  function handleReadOnlyTap(event: ReactMouseEvent<HTMLElement>) {
    event.stopPropagation();
    blurActiveEditableFocus(editor);
  }

  function handleSelectSize(nextSize: ImageSizePreset) {
    if (!isEditable || isDeleted) return;
    blurActiveEditableFocus(editor);
    if (imageSize !== nextSize) {
      editor.view.dispatch(closeHistory(editor.state.tr));
      props.updateAttributes({ size: nextSize });
    }
  }

  function handleImageKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape" && controlsOpen) {
      event.preventDefault();
      event.stopPropagation();
      setControlsOpen(false);
      return;
    }
    if ((event.key === "Backspace" || event.key === "Delete") && isEditable) {
      event.preventDefault();
      event.stopPropagation();
      setControlsOpen(false);
      props.deleteNode();
    }
  }

  function handleToolbarKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    if (!buttons.length) return;
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (event.key === "ArrowRight") next = buttons[(index + 1) % buttons.length];
    else if (event.key === "ArrowLeft") next = buttons[index <= 0 ? buttons.length - 1 : index - 1];
    else if (event.key === "Home") next = buttons[0];
    else if (event.key === "End") next = buttons[buttons.length - 1];
    if (!next) return;
    event.preventDefault();
    next.focus({ preventScroll: true });
  }

  return (
    <NodeViewWrapper
      ref={file.container}
      data-drag-handle
      contentEditable={false}
      onMouseDown={preventMediaMouseDown}
    >
      {isDeleted ? (
        <Paper
          withBorder
          p="8px 12px"
          radius="md"
          data-attachment-deleted="true"
          style={{ opacity: 0.72 }}
          onClick={handleReadOnlyTap}
        >
          <Group justify="space-between" gap="sm" wrap="nowrap">
            <Group gap="sm" wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
              <IconPhotoOff size={18} style={{ flexShrink: 0 }} />
              {alt && (
                <Text component="span" size="sm" fw={500} c="dimmed" td="line-through" truncate="end" style={{ minWidth: 0 }}>
                  {alt}
                </Text>
              )}
              <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
                {t("File deleted")}
              </Badge>
            </Group>
            {isEditable && (
              <ActionIcon
                variant="subtle"
                color="red"
                aria-label={t("Remove attachment")}
                onClick={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  blurActiveEditableFocus(editor);
                  props.deleteNode();
                }}
              >
                <IconTrash size={16} />
              </ActionIcon>
            )}
          </Group>
        </Paper>
      ) : (
        <div
          ref={blockRef}
          className={clsx(classes.imageBlock, controlsOpen && classes.imageBlockActive)}
        >
          <div
            className={clsx(
              selected && "ProseMirror-selectednode",
              classes.imageWrapper,
              controlsOpen && classes.imageWrapperActive,
              !src && file.visible && !file.error && classes.skeleton,
            )}
            data-image-size={imageSize ?? undefined}
            style={imageWidth ? { width: imageWidth } : undefined}
          >
            {src && (
              isEditable ? (
                <button
                  ref={triggerRef}
                  type="button"
                  className={classes.imageButton}
                  aria-label={alt ? t("Image size: {{name}}", { name: alt }) : t("Image size")}
                  aria-expanded={controlsOpen}
                  onClick={handleImageTap}
                  onKeyDown={handleImageKeyDown}
                >
                  <Image radius="md" fit="contain" src={src} alt={alt} className={classes.image} />
                </button>
              ) : (
                <button type="button" className={clsx(classes.imageButton, classes.imageReader)} aria-label={alt ? t("View larger: {{name}}", { name: alt }) : t("View larger")} onClick={event => { handleReadOnlyTap(event); void openLarge(); }}>
                  <Image radius="md" fit="contain" src={src} alt={alt} className={classes.image} />
                </button>
              )
            )}
            {!src && file.visible && !file.error && <Loader size={20} />}
            {!file.visible && (
              <Button
                size="xs"
                variant="subtle"
                onClick={event => {
                  event.stopPropagation();
                  blurActiveEditableFocus(editor);
                  file.load();
                }}
              >
                {t("Open image")}
              </Button>
            )}
            {file.error && <Text role="alert" c="red">{file.error}</Text>}
          </div>

          {controlsOpen && isEditable && Boolean(src) && (
            <div
              ref={toolbarRef}
              className={classes.sizeToolbar}
              style={toolbarTop !== null ? { top: `${toolbarTop}px`, bottom: "auto" } : undefined}
              role="toolbar"
              aria-label={t("Image size")}
              data-image-size-toolbar="true"
              onMouseDown={preventMediaMouseDown}
              onClick={event => event.stopPropagation()}
              onKeyDown={handleToolbarKeyDown}
            >
              {IMAGE_SIZE_PRESETS.map(option => {
                const active = imageSize === option;
                return (
                  <button
                    key={option}
                    type="button"
                    className={clsx(classes.sizeButton, active && classes.sizeButtonActive)}
                    aria-pressed={active}
                    data-size-option={option}
                    data-active={active || undefined}
                    onClick={event => {
                      event.preventDefault();
                      event.stopPropagation();
                      handleSelectSize(option);
                    }}
                  >
                    {t(IMAGE_SIZE_LABELS[option])}
                  </button>
                );
              })}
              <div className={classes.toolbarDivider} aria-hidden="true" />
              <button
                type="button"
                className={classes.sizeButton}
                onClick={event => { event.preventDefault(); event.stopPropagation(); void openLarge(); }}
              >
                <IconMaximize size={14} className={classes.largeIcon} />{t("View larger")}
              </button>
              <div className={classes.toolbarDivider} aria-hidden="true" />
              <button
                type="button"
                className={clsx(classes.sizeButton, classes.removeButton)}
                aria-label={t("Remove image")}
                onClick={event => {
                  event.preventDefault();
                  event.stopPropagation();
                  blurActiveEditableFocus(editor);
                  setControlsOpen(false);
                  props.deleteNode();
                }}
              >
                <IconTrash size={15} />
              </button>
            </div>
          )}
        </div>
      )}
      {large && src && <PictureViewer src={src} name={alt} onClose={() => { setLarge(false); triggerRef.current?.focus({ preventScroll: true }); }} />}
    </NodeViewWrapper>
  );
}
