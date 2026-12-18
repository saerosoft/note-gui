import { useEffect, useState } from "react";
import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { ActionIcon, Badge, Button, Group, Loader, Paper, Text } from "@mantine/core";
import { IconDownload, IconFileOff, IconPaperclip, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useAuthorizedFile } from "@knowledge/docmost/useAuthorizedFile";
import { useAttachments } from "@knowledge/editor/attachmentContext";
import { useNoteHost } from "@knowledge/hostRuntime";

export default function AttachmentView(props: NodeViewProps) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const { liveFileIds } = useAttachments();
  const { node } = props;
  const fileId = node.attrs.fileId ? String(node.attrs.fileId) : null;
  const name = String(node.attrs.title || t("attachment"));
  const file = useAuthorizedFile(host.onOpenAttachment ? null : fileId);
  const url = file.url;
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

  async function handleOpen(event: React.MouseEvent) {
    if (!fileId || !host.onOpenAttachment || isDeleted) return;
    event.preventDefault();
    event.stopPropagation();
    await host.onOpenAttachment({
      id: fileId,
      fileName: name,
      byteSize: file.size,
    });
  }

  return (
    <NodeViewWrapper ref={file.container} contentEditable={false}>
      <Paper withBorder p="6px 10px" radius="md" data-drag-handle data-attachment-deleted={isDeleted || undefined} style={isDeleted ? { opacity: 0.72 } : undefined}>
        <Group
          justify="space-between"
          gap="md"
          style={{ cursor: isDeleted ? "default" : "pointer" }}
          wrap="nowrap"
          onClick={event => {
            if (host.onOpenAttachment && fileId && !isDeleted) {
              void handleOpen(event);
            }
          }}
        >
          <Group wrap="nowrap" gap="sm" style={{ minWidth: 0, flex: 1 }}>
            {isDeleted ? (
              <IconFileOff size={18} style={{ flexShrink: 0 }} />
            ) : !url && file.visible && !file.error && !host.onOpenAttachment ? (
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

            {!isDeleted && file.size !== undefined && (
              <Text component="span" size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {`${file.size.toLocaleString()} B`}
              </Text>
            )}
          </Group>

          {((!isDeleted && url && !host.onOpenAttachment) || props.editor.isEditable) && (
            <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
              {!isDeleted && url && !host.onOpenAttachment && (
                <ActionIcon component="a" href={url} download={name} variant="default" aria-label={t("Download")}>
                  <IconDownload size={16} />
                </ActionIcon>
              )}
              {props.editor.isEditable && (
                <ActionIcon
                  variant="subtle"
                  color="red"
                  aria-label={t("Remove attachment")}
                  onClick={event => {
                    event.preventDefault();
                    event.stopPropagation();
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
      {!isDeleted && !file.visible && !host.onOpenAttachment && <Button size="xs" variant="subtle" onClick={file.load}>{t("Open attachment")}</Button>}
      {!isDeleted && file.error && !host.onOpenAttachment && <Text role="alert" c="red">{file.error}</Text>}
    </NodeViewWrapper>
  );
}
