import { useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent } from "react";
import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { ActionIcon, Badge, Button, Group, Loader, Paper, Text } from "@mantine/core";
import { IconDownload, IconFileOff, IconPaperclip, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useAuthorizedFile } from "@knowledge/docmost/useAuthorizedFile";
import { useAttachments } from "@knowledge/editor/attachmentContext";
import { blurActiveEditableFocus, preventMediaMouseDown } from "@knowledge/editor/mediaNode";
import { useNoteHost } from "@knowledge/hostRuntime";

export default function AttachmentView(props: NodeViewProps) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const { liveFileIds, editable: contextEditable, removeFile } = useAttachments();
  const { node, editor } = props;
  const fileId = node.attrs.fileId ? String(node.attrs.fileId) : null;
  const name = String(node.attrs.title || t("attachment"));
  const file = useAuthorizedFile(host.onOpenAttachment ? null : fileId);
  const url = file.url;
  const isEditable = contextEditable && editor.isEditable;
  const [deletedEvent, setDeletedEvent] = useState(false);

  useEffect(() => {
    setDeletedEvent(false);
    if (!fileId) return;
    const onDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ fileId?: string }>).detail;
      if (detail?.fileId === fileId) setDeletedEvent(true);
    };
    window.addEventListener("note-attachment-deleted", onDeleted);
    return () => window.removeEventListener("note-attachment-deleted", onDeleted);
  }, [fileId]);

  const isDeleted = Boolean(
    fileId && (
      deletedEvent
      || file.notFound
      || (host.onOpenAttachment && liveFileIds != null && !liveFileIds.has(fileId))
    ),
  );
  const canOpen = Boolean(fileId && host.onOpenAttachment && !isDeleted);

  const [opening, setOpening] = useState<{ percent?: number; failure?: string } | null>(null);
  const loading = Boolean(opening && !opening.failure);

  // The host says when files can be reached again; the reason of an earlier try is no longer true then.
  useEffect(() => {
    const forgetFailure = () => setOpening(current => (current?.failure ? null : current));
    window.addEventListener("note-attachments-reachable", forgetFailure);
    return () => window.removeEventListener("note-attachments-reachable", forgetFailure);
  }, []);

  async function openAttachment() {
    if (!canOpen || !fileId || !host.onOpenAttachment || loading) return;
    setOpening({});
    try {
      await host.onOpenAttachment({
        id: fileId,
        fileName: name,
        byteSize: file.size,
        onProgress: percent => setOpening({ percent }),
        ...(removeFile && isEditable ? { onDelete: () => removeFile({ id: fileId, name }) } : {}),
      });
      setOpening(null);
    } catch (failure) {
      setOpening({ failure: (failure as Error).message || t("The file could not be opened.") });
    }
  }

  function handleRowClick(event: ReactMouseEvent<HTMLElement>) {
    blurActiveEditableFocus(editor);
    if (!canOpen) return;
    event.preventDefault();
    event.stopPropagation();
    void openAttachment();
  }

  function handleInfoKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    if (!canOpen) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      void openAttachment();
    }
  }

  return (
    <NodeViewWrapper ref={file.container} contentEditable={false} onMouseDown={preventMediaMouseDown}>
      <Paper withBorder p="6px 10px" radius="md" data-drag-handle data-attachment-deleted={isDeleted || undefined} style={isDeleted ? { opacity: 0.72 } : undefined}>
        <Group
          justify="space-between"
          gap="md"
          style={{ cursor: isDeleted ? "default" : "pointer" }}
          wrap="nowrap"
          onClick={handleRowClick}
        >
          <Group
            wrap="nowrap"
            gap="sm"
            style={{ minWidth: 0, flex: 1 }}
            role={canOpen ? "button" : undefined}
            tabIndex={canOpen ? 0 : undefined}
            aria-label={canOpen ? t("Open attachment: {{name}}", { name }) : undefined}
            onKeyDown={handleInfoKeyDown}
          >
            {isDeleted ? (
              <IconFileOff size={18} style={{ flexShrink: 0 }} />
            ) : loading || (!url && file.visible && !file.error && !host.onOpenAttachment) ? (
              <Loader size={18} style={{ flexShrink: 0 }} />
            ) : (
              <IconPaperclip size={18} style={{ flexShrink: 0 }} />
            )}

            <Text
              component="span"
              size="sm"
              fw={500}
              truncate="end"
              c={isDeleted ? "dimmed" : undefined}
              td={isDeleted ? "line-through" : undefined}
              style={{ minWidth: 0 }}
            >
              {!isDeleted && !url && file.visible && !file.error && !host.onOpenAttachment ? t("Loading attachment…") : name}
            </Text>

            {isDeleted && (
              <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
                {t("File deleted")}
              </Badge>
            )}

            {loading && opening?.percent !== undefined && (
              <Text component="span" size="xs" c="dimmed" style={{ flexShrink: 0 }} role="status">
                {`${opening.percent} %`}
              </Text>
            )}

            {!isDeleted && file.size !== undefined && (
              <Text component="span" size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {`${file.size.toLocaleString()} B`}
              </Text>
            )}
          </Group>

          {((!isDeleted && url && !host.onOpenAttachment) || isEditable) && (
            <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
              {!isDeleted && url && !host.onOpenAttachment && (
                <ActionIcon
                  component="a"
                  href={url}
                  download={name}
                  variant="default"
                  aria-label={t("Download")}
                  onClick={event => {
                    event.stopPropagation();
                    blurActiveEditableFocus(editor);
                  }}
                >
                  <IconDownload size={16} />
                </ActionIcon>
              )}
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
          )}
        </Group>
      </Paper>
      {!isDeleted && opening?.failure && (
        <Group gap="xs" mt={4} wrap="nowrap" role="alert">
          <Text size="sm" c="red">{opening.failure}</Text>
          <Button size="compact-sm" variant="default" style={{ flexShrink: 0 }} onClick={() => void openAttachment()}>{t("Try again")}</Button>
        </Group>
      )}
      {!isDeleted && !file.visible && !host.onOpenAttachment && (
        <Button
          size="xs"
          variant="subtle"
          onClick={event => {
            event.stopPropagation();
            blurActiveEditableFocus(editor);
            file.load();
          }}
        >
          {t("Open attachment")}
        </Button>
      )}
      {!isDeleted && file.error && !host.onOpenAttachment && <Text role="alert" c="red">{file.error}</Text>}
    </NodeViewWrapper>
  );
}
