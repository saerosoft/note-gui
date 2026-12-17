import classes from "./styles/editor.module.css";
import React, { useEffect, useRef, type ReactNode } from "react";
import { Container } from "@mantine/core";
import type { JSONContent } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import { TitleEditor } from "./title-editor";
import PageEditor from "./page-editor";
import { FixedToolbar } from "./components/fixed-toolbar/fixed-toolbar";
import { MobileEditorToolbar } from "@knowledge/MobileEditorToolbar";
import { AttachmentContext } from "@knowledge/editor/attachmentContext";
import { useNoteAccess } from "@knowledge/hostRuntime";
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
  hideInlineTitle?: boolean;
  onOpenAssistant?: () => void;
  byline?: ReactNode;
  onTitleChange: (title: string) => void;
  onChange: (content: JSONContent) => void;
  onInvalid: () => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export function FullEditor({ api, pageId, title, content, editable, showToolbar = false, showMobileToolbar = false, hideInlineTitle = false, onOpenAssistant, byline, onTitleChange, onChange, onInvalid, onEditorReady }: FullEditorProps) {
  const { onAccessLost } = useNoteAccess();
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAliveRef = useRef(true);

  useEffect(() => {
    uploadAliveRef.current = true;
    const stop = onAccessLost(() => {
      uploadAliveRef.current = false;
    });
    return () => {
      uploadAliveRef.current = false;
      stop();
    };
  }, [onAccessLost]);

  useEffect(() => {
    if (!editable) return;
    const onAttach = (event: Event) => {
      const targetEditor = (event as CustomEvent<{ editor?: Editor }>).detail?.editor;
      if (targetEditor && editorRef.current && targetEditor !== editorRef.current) return;
      fileInputRef.current?.click();
    };
    window.addEventListener("note-gui-attach-file", onAttach);
    return () => window.removeEventListener("note-gui-attach-file", onAttach);
  }, [editable]);

  async function handleSlashFileChange(file: File) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || !editor.isEditable || !uploadAliveRef.current) return;
    const uploaded = await api.upload(pageId, file);
    if (!uploadAliveRef.current || editor.isDestroyed || !editor.isEditable) return;
    if (file.type.startsWith("image/")) {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "image",
          attrs: { fileId: uploaded.attachmentId, title: uploaded.name, alt: uploaded.name },
        })
        .run();
    } else {
      editor
        .chain()
        .focus()
        .insertContent({
          type: "attachment",
          attrs: { fileId: uploaded.attachmentId, title: uploaded.name },
        })
        .run();
    }
  }

  return (
    <AttachmentContext.Provider value={{ api, noteId: pageId, editable }}>
      <Container size={1020} className={classes.editor} style={{ display: "flex", flexDirection: "column", flex: "1 0 auto" }}>
        {hideInlineTitle
          ? <h1 className="note-print-title">{title}</h1>
          : <MemoizedTitleEditor pageId={pageId} title={title} editable={editable} onChange={onTitleChange} />}
        {byline && <div className={classes.byline}>{byline}</div>}
        <MemoizedPageEditor
          pageId={pageId}
          content={content}
          editable={editable}
          onChange={onChange}
          onInvalid={onInvalid}
          onOpenAssistant={onOpenAssistant}
          onEditorReady={instance => {
            editorRef.current = instance;
            onEditorReady?.(instance);
          }}
        />
        {editable && (
          <input
            ref={fileInputRef}
            type="file"
            hidden
            onChange={event => {
              const selected = event.target.files?.[0];
              event.target.value = "";
              if (selected) void handleSlashFileChange(selected);
            }}
          />
        )}
      </Container>
      {editable && showToolbar && !showMobileToolbar && <MemoizedFixedToolbar />}
      {editable && showMobileToolbar && <MobileEditorToolbar onOpenAssistant={onOpenAssistant} />}
    </AttachmentContext.Provider>
  );
}
