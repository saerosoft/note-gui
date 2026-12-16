import { NodeViewProps, NodeViewWrapper } from "@tiptap/react";
import { Group, Text, Paper, ActionIcon, Loader } from "@mantine/core";
import { IconDownload, IconPaperclip, IconTrash } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import { useAuthorizedFile } from "@knowledge/docmost/useAuthorizedFile";
import { useNoteHost } from "@knowledge/hostRuntime";
import { Button } from "@mantine/core";

export default function AttachmentView(props: NodeViewProps) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const { node } = props;
  const fileId = node.attrs.fileId ? String(node.attrs.fileId) : null;
  const name = String(node.attrs.title || t("attachment"));
  const file = useAuthorizedFile(host.onOpenAttachment ? null : fileId);
  const url = file.url;

  async function handleOpen(event: React.MouseEvent) {
    if (!fileId || !host.onOpenAttachment) return;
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
      <Paper withBorder p="6px 10px" radius="md" data-drag-handle>
        <Group
          justify="space-between"
          gap="md"
          style={{ cursor: "pointer" }}
          wrap="nowrap"
          onClick={event => {
            if (host.onOpenAttachment && fileId) {
              void handleOpen(event);
            }
          }}
        >
          <Group wrap="nowrap" gap="sm" style={{ minWidth: 0, flex: 1 }}>
            {!url && file.visible && !file.error && !host.onOpenAttachment ? (
              <Loader size={18} style={{ flexShrink: 0 }} />
            ) : (
              <IconPaperclip size={18} style={{ flexShrink: 0 }} />
            )}

            <Text component="span" size="sm" fw={500} truncate="end" style={{ minWidth: 0 }}>
              {!url && file.visible && !file.error && !host.onOpenAttachment ? t("Loading attachment…") : name}
            </Text>

            {file.size !== undefined && (
              <Text component="span" size="xs" c="dimmed" style={{ flexShrink: 0 }}>
                {`${file.size.toLocaleString()} B`}
              </Text>
            )}
          </Group>

          {((url && !host.onOpenAttachment) || props.editor.isEditable) && (
            <Group gap={4} wrap="nowrap" style={{ flexShrink: 0 }}>
              {url && !host.onOpenAttachment && (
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
      {!file.visible && !host.onOpenAttachment && <Button size="xs" variant="subtle" onClick={file.load}>{t("Open attachment")}</Button>}
      {file.error && !host.onOpenAttachment && <Text role="alert" c="red">{file.error}</Text>}
    </NodeViewWrapper>
  );
}
