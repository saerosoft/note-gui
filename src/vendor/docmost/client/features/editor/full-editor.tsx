import classes from "./styles/editor.module.css";
import React, { type ReactNode } from "react";
import { Container } from "@mantine/core";
import type { JSONContent } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import { TitleEditor } from "./title-editor";
import PageEditor from "./page-editor";
import { FixedToolbar } from "./components/fixed-toolbar/fixed-toolbar";
import { MobileEditorToolbar } from "@knowledge/MobileEditorToolbar";
import { AttachmentContext } from "@knowledge/editor/attachmentContext";
import type { NoteCoreApi } from "@knowledge/model";

const MemoizedTitleEditor = React.memo(TitleEditor);
const MemoizedPageEditor = React.memo(PageEditor);
const MemoizedFixedToolbar = React.memo(FixedToolbar);

export interface FullEditorProps {
  api: NoteCoreApi;
  pageId: string;
  title: string;
  content: JSONContent;
  editable: boolean;
  showToolbar?: boolean;
  showMobileToolbar?: boolean;
  onOpenAssistant?: () => void;
  byline?: ReactNode;
  onTitleChange: (title: string) => void;
  onChange: (content: JSONContent) => void;
  onInvalid: () => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export function FullEditor({ api, pageId, title, content, editable, showToolbar = false, showMobileToolbar = false, onOpenAssistant, byline, onTitleChange, onChange, onInvalid, onEditorReady }: FullEditorProps) {
  return (
    <AttachmentContext.Provider value={{ api, noteId: pageId, editable }}>
      <Container size={900} className={classes.editor} style={{ display: "flex", flexDirection: "column", flex: 1 }}>
        {editable && showToolbar && !showMobileToolbar && <MemoizedFixedToolbar />}
        <MemoizedTitleEditor pageId={pageId} title={title} editable={editable} onChange={onTitleChange} />
        {byline && <div className={classes.byline}>{byline}</div>}
        <MemoizedPageEditor pageId={pageId} content={content} editable={editable} onChange={onChange} onInvalid={onInvalid} onEditorReady={onEditorReady} />
      </Container>
      {editable && showMobileToolbar && <MobileEditorToolbar onOpenAssistant={onOpenAssistant} />}
    </AttachmentContext.Provider>
  );
}
