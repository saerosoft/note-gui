import { writeAtEnd } from "@knowledge/editor/nativeSelection";
import classes from "./styles/editor.module.css";
import React, { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Alert, Container } from "@mantine/core";
import type { JSONContent } from "@tiptap/core";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { TitleEditor } from "./title-editor";
import PageEditor from "./page-editor";
import { FixedToolbar } from "./components/fixed-toolbar/fixed-toolbar";
import { MobileEditorToolbar } from "@knowledge/MobileEditorToolbar";
import { AttachmentContext } from "@knowledge/editor/attachmentContext";
import { useNoteAccess, useNoteHost } from "@knowledge/hostRuntime";
import type { NoteCoreApi } from "@knowledge/model";
import { insertFiles } from "@knowledge/editor/insertFiles";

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
  /** Stands below the text. */
  below?: ReactNode;
  onTitleChange: (title: string) => void;
  onChange: (content: JSONContent, soon?: boolean) => void;
  /** Takes a file out of the note, with a chance to undo it. */
  onRemoveFile?: (file: { id: string; name: string }) => void;
  onInvalid: () => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export function FullEditor({ api, pageId, title, content, editable, showToolbar = false, showMobileToolbar = false, hideInlineTitle = false, onOpenAssistant, byline, below, onTitleChange, onChange, onInvalid, onEditorReady, onRemoveFile }: FullEditorProps) {
  const { t } = useTranslation();
  const host = useNoteHost();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const editorRef = useRef<Editor | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAliveRef = useRef(true);
  const [uploadError, setUploadError] = useState("");
  const [liveFileIds, setLiveFileIds] = useState<ReadonlySet<string> | null>(null);
  const tracksLiveFiles = Boolean(host.onOpenAttachment);

  const notifyFileUploaded = useCallback((fileId: string) => {
    setLiveFileIds(current => {
      if (!current) return current;
      const next = new Set(current);
      next.add(fileId);
      return next;
    });
  }, []);

  useEffect(() => {
    setUploadError("");
  }, [pageId]);

  useEffect(() => {
    uploadAliveRef.current = true;
    const stop = onAccessLost(() => {
      uploadAliveRef.current = false;
      setUploadError("");
      setLiveFileIds(null);
    });
    return () => {
      uploadAliveRef.current = false;
      stop();
    };
  }, [onAccessLost]);

  useEffect(() => {
    if (!tracksLiveFiles) {
      setLiveFileIds(null);
      return;
    }
    let active = true;
    let sequence = 0;
    async function loadLiveFiles() {
      const request = ++sequence;
      try {
        const ids = new Set<string>();
        let cursor: string | null = null;
        let complete = false;
        for (let pageIndex = 0; pageIndex < 4; pageIndex++) {
          const result = await api.files(pageId, cursor);
          if (!active || request !== sequence || !uploadAliveRef.current) return;
          for (const item of result.items) ids.add(item.id);
          if (result.nextCursor == null) {
            complete = true;
            break;
          }
          cursor = result.nextCursor;
        }
        if (active && request === sequence && uploadAliveRef.current) {
          setLiveFileIds(complete ? ids : null);
        }
      } catch {
        if (active && request === sequence) setLiveFileIds(null);
      }
    }
    void loadLiveFiles();
    const stopRefresh = onAccessRefresh(loadLiveFiles);
    const onDeleted = (event: Event) => {
      const detail = (event as CustomEvent<{ fileId?: string }>).detail;
      if (!detail?.fileId) return;
      setLiveFileIds(current => {
        if (!current || !current.has(detail.fileId!)) return current;
        const next = new Set(current);
        next.delete(detail.fileId!);
        return next;
      });
    };
    const onAdded = (event: Event) => { const { fileId } = (event as CustomEvent<{ fileId?: string }>).detail ?? {}; if (fileId) notifyFileUploaded(fileId); };
    window.addEventListener("note-attachment-deleted", onDeleted);
    window.addEventListener("note-attachment-added", onAdded);
    return () => {
      active = false;
      sequence++;
      stopRefresh();
      window.removeEventListener("note-attachment-deleted", onDeleted);
      window.removeEventListener("note-attachment-added", onAdded);
    };
  }, [api, pageId, tracksLiveFiles, onAccessRefresh, notifyFileUploaded]);

  useEffect(() => {
    if (!editable) return;
    const onAttach = (event: Event) => {
      const { editor: targetEditor, accept = "" } = (event as CustomEvent<{ editor?: Editor; accept?: string }>).detail ?? {};
      if (!fileInputRef.current || (targetEditor && editorRef.current && targetEditor !== editorRef.current)) return;
      fileInputRef.current.accept = accept;
      fileInputRef.current.click();
    };
    window.addEventListener("note-gui-attach-file", onAttach);
    return () => window.removeEventListener("note-gui-attach-file", onAttach);
  }, [editable]);

  async function addFiles(files: File[], pos: number | null) {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed || !editor.isEditable || !uploadAliveRef.current) return;
    setUploadError("");
    await insertFiles(editor, files, pos, {
      upload: file => api.upload(pageId, file),
      wanted: () => uploadAliveRef.current,
      onUploaded: notifyFileUploaded,
      onRefused: messages => setUploadError(messages.join("\n")),
      uploading: name => t("Uploading {{name}}…", { name }),
    });
  }

  // The editor area stretches to the toolbar; a click in its empty part below the document continues at the end.
  function focusEndBelowContent(event: React.MouseEvent<HTMLDivElement>) {
    const editor = editorRef.current;
    const content = event.currentTarget.querySelector(".editor-container");
    if (event.target !== event.currentTarget || !editor || editor.isDestroyed || !content) return;
    if (event.clientY > content.getBoundingClientRect().bottom) writeAtEnd(editor);
  }

  const uploadNotice = uploadError ? (
    <Alert color="red" role="alert" radius={0} py={6} withCloseButton closeButtonLabel={t("Close")} onClose={() => setUploadError("")} classNames={{ root: classes.uploadNotice, message: classes.uploadNoticeMessage }}>
      {uploadError}
    </Alert>
  ) : null;
  const showFixedToolbar = editable && showToolbar && !showMobileToolbar;

  const isBodyEmpty = !content?.content?.length
    || (content.content.length === 1 && content.content[0]?.type === "paragraph" && !content.content[0]?.content?.length);
  const compactEmpty = Boolean(below && isBodyEmpty);

  return (
    <AttachmentContext.Provider value={{ api, noteId: pageId, editable, liveFileIds, removeFile: onRemoveFile }}>
      <Container size={1020} data-print data-compact-empty={compactEmpty ? "true" : undefined} className={classes.editor + (compactEmpty ? " note-editor-compact-empty" : "")} style={{ display: "flex", flexDirection: "column", flex: "1 0 auto" }} onClick={focusEndBelowContent}>
        {hideInlineTitle
          ? <h1 className="note-print-title">{title}</h1>
          : <MemoizedTitleEditor pageId={pageId} title={title} editable={editable} onChange={onTitleChange} />}
        {byline && <div className={classes.byline + " print-hide"}>{byline}</div>}
        <MemoizedPageEditor
          pageId={pageId}
          content={content}
          editable={editable}
          onChange={onChange}
          onInvalid={onInvalid}
          onOpenAssistant={onOpenAssistant}
          onFiles={(files, pos) => void addFiles(files, pos)}
          onEditorReady={instance => {
            editorRef.current = instance;
            onEditorReady?.(instance);
          }}
        />
        {editable && (
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={event => {
              const selected = [...event.target.files ?? []];
              event.target.value = "";
              if (selected.length) void addFiles(selected, null);
            }}
          />
        )}
        {below}
      </Container>
      {editable && showMobileToolbar
        ? <MobileEditorToolbar onOpenAssistant={onOpenAssistant} notice={uploadNotice} />
        : (showFixedToolbar || uploadNotice) && (
          <div className={classes.bottomDock}>
            {uploadNotice}
            {showFixedToolbar && <MemoizedFixedToolbar />}
          </div>
        )}
    </AttachmentContext.Provider>
  );
}
