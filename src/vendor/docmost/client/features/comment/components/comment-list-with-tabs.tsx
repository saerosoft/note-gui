import { useRef, useState } from "react";
import { ActionIcon, Avatar, Badge, Button, Center, Group, Paper, ScrollArea, Stack, Tabs, Text } from "@mantine/core";
import { IconArrowUp, IconMessageOff } from "@tabler/icons-react";
import { useTranslation } from "react-i18next";
import CommentListItem from "./comment-list-item";
import CommentEditor, { type CommentEditorHandle } from "./comment-editor";
import type { Comment, Page } from "@knowledge/model";

interface Props {
  comments: Page<Comment>;
  canComment: boolean;
  isLoading: boolean;
  showEmpty?: boolean;
  draft?: string;
  onDraftChange?: (body: string) => void;
  onSave: (body: string) => Promise<boolean>;
  onLoadMore: () => void;
}

export default function CommentListWithTabs({ comments, canComment, isLoading, showEmpty = true, draft, onDraftChange, onSave, onLoadMore }: Props) {
  const { t } = useTranslation();
  return <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
    <Tabs defaultValue="open" variant="default" style={{ flex: "1 1 auto", display: "flex", flexDirection: "column" }}>
      <Tabs.List justify="center"><Tabs.Tab value="open" aria-label={t("Comment list")} leftSection={<Badge size="sm" variant="light" color="blue">{comments.items.length}</Badge>}>{t("Comments")}</Tabs.Tab></Tabs.List>
      <ScrollArea mah={400} scrollbarSize={5} type="scroll"><Tabs.Panel value="open" pt="xs">
        {!comments.items.length && !isLoading && showEmpty ? <Center py="xl"><Stack align="center" gap="xs"><IconMessageOff size={32} stroke={1.5} color="var(--mantine-color-dimmed)"/><Text size="sm" c="dimmed">{t("No comments yet.")}</Text></Stack></Center>
          : comments.items.map(comment => <Paper shadow="sm" radius="md" p="sm" mb="sm" withBorder key={comment.id} data-comment-id={comment.id}><CommentListItem comment={comment}/></Paper>)}
        {comments.nextCursor !== null && <Button disabled={isLoading} onClick={onLoadMore}>{t("Load more comments")}</Button>}
      </Tabs.Panel></ScrollArea>
    </Tabs>
    {canComment && <PageCommentInput onSave={onSave} isLoading={isLoading} draft={draft} onDraftChange={onDraftChange}/>}
  </div>;
}

function PageCommentInput({ onSave, isLoading, draft, onDraftChange }: Pick<Props, 'onSave' | 'isLoading' | 'draft' | 'onDraftChange'>) {
  const { t } = useTranslation();
  const [localContent, setLocalContent] = useState("");
  const content = draft ?? localContent;
  const commentEditorRef = useRef<CommentEditorHandle>(null);
  async function handleSave() {
    if (isLoading || !content.trim() || content.length > 10000) return;
    if (await onSave(content) && draft === undefined) { setLocalContent(""); commentEditorRef.current?.clearContent(); }
  }
  return <div style={{ flex: "0 0 auto", borderTop: "1px solid var(--mantine-color-default-border)", paddingTop: "var(--mantine-spacing-sm)", paddingBottom: 25, position: "relative" }}>
    <Group wrap="nowrap" align="flex-start" gap="xs"><Avatar size="sm" style={{ flexShrink: 0, marginTop: 10 }}/><div style={{ flex: 1, minWidth: 0 }}>
      <CommentEditor ref={commentEditorRef} defaultContent={content} onUpdate={body => { setLocalContent(body); onDraftChange?.(body); }} onSave={() => void handleSave()} editable={!isLoading} placeholder={t("Comment")} surface="muted"/>
    </div></Group>
    {content.length > 10000 && <Text role="alert" c="red">{t("Comments must be 10,000 characters or fewer.")}</Text>}
    <ActionIcon variant="filled" radius="xl" size="sm" aria-label={t("Post comment")} onClick={() => void handleSave()} onMouseDown={event => event.preventDefault()}
      loading={isLoading} disabled={!content.trim() || content.length > 10000} style={{ position: "absolute", right: 8, bottom: 30 }}><IconArrowUp size={16}/></ActionIcon>
  </div>;
}
