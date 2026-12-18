import { useEffect, useState } from "react";
import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { ActionIcon, Badge, Button, Group, Image, Loader, Paper, Text } from "@mantine/core";
import { IconPhotoOff, IconTrash } from "@tabler/icons-react";
import clsx from "clsx";
import classes from "./image-view.module.css";
import { useAuthorizedFile } from "@knowledge/docmost/useAuthorizedFile";
import { useTranslation } from "react-i18next";

export default function ImageView(props: NodeViewProps) {
  const { t } = useTranslation();
  const { node, selected } = props;
  const fileId = node.attrs.fileId ? String(node.attrs.fileId) : null;
  const file = useAuthorizedFile(fileId);
  const src = file.url;
  const alt = String(node.attrs.alt || node.attrs.title || "");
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

  const isDeleted = Boolean(fileId && (deletedEvent || file.notFound));

  return (
    <NodeViewWrapper ref={file.container} data-drag-handle contentEditable={false}>
      {isDeleted ? (
        <Paper withBorder p="8px 12px" radius="md" data-attachment-deleted="true" style={{ opacity: 0.72 }}>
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
        </Paper>
      ) : (
        <div
          className={clsx(
            selected && "ProseMirror-selectednode",
            classes.imageWrapper,
            !src && file.visible && !file.error && classes.skeleton,
          )}
        >
          {src && (
            <Image radius="md" fit="contain" src={src} alt={alt} />
          )}
          {!src && file.visible && !file.error && <Loader size={20}/>}
          {!file.visible && <Button size="xs" variant="subtle" onClick={file.load}>{t("Open image")}</Button>}
          {file.error && <Text role="alert" c="red">{file.error}</Text>}
        </div>
      )}
    </NodeViewWrapper>
  );
}
