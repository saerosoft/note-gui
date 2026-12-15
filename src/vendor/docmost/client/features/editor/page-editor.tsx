import "./styles/index.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { getSchema, type JSONContent } from "@tiptap/core";
import { useSetAtom } from "jotai";
import { pageEditorAtom } from "./atoms/editor-atoms";
import { editorExtensions } from "@knowledge/editor/extensions";
import { normalizePastedHtml } from "@knowledge/editor/htmlPaste";
import SlashCommand from "./extensions/slash-command";
import { validateDocument } from "@knowledge/docmost/validateDocument";
import { useTranslation } from "react-i18next";
import { EditorBubbleMenu } from './components/bubble-menu/bubble-menu';
import TableMenu from './components/table/table-menu';
import CalloutMenu from './components/callout/callout-menu';
import { EditorLinkMenu } from './components/link/link-menu';

export interface PageEditorProps {
  pageId: string;
  editable: boolean;
  content: JSONContent;
  onChange: (content: JSONContent) => void;
  onInvalid: () => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export default function PageEditor({ pageId, editable, content, onChange, onInvalid, onEditorReady }: PageEditorProps) {
  const { t } = useTranslation();
  const setEditor = useSetAtom(pageEditorAtom);
  const [menuContainer, setMenuContainer] = useState<HTMLDivElement | null>(null);
  const change = useRef(onChange); change.current = onChange;
  const invalidate = useRef(onInvalid); invalidate.current = onInvalid;
  const [initialValid] = useState(() => validateDocument(content, getSchema(editorExtensions())));
  const invalid = useRef(!initialValid);
  const [error, setError] = useState(initialValid ? "" : "This note has unsupported content. Saving is stopped to protect the source.");
  useEffect(() => { if (!initialValid) invalidate.current(); }, [initialValid]);
  function rejectContent() {
    invalid.current = true;
    invalidate.current();
    setError("This note has unsupported content. Saving is stopped to protect the source.");
  }
  const editor = useEditor({
    extensions: [...editorExtensions(), SlashCommand], content, editable,
    immediatelyRender: true, shouldRerenderOnTransaction: false,
    enableContentCheck: true,
    onContentError: rejectContent,
    onUpdate({ editor }) { if (!invalid.current) change.current(editor.getJSON()); },
    editorProps: {
      scrollThreshold: 80, scrollMargin: 80,
      attributes: { "aria-label": t("Note body"), role: "textbox", "aria-multiline": "true", "data-note-editor": "body" },
      transformPastedHTML: normalizePastedHtml,
      handleDOMEvents: { keydown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.code === "KeyS") { event.preventDefault(); return true; }
        return false;
      } },
    },
  }, [pageId]);

  useLayoutEffect(() => {
    setEditor(editor);
    onEditorReady?.(editor);
    return () => {
      setEditor(null);
      onEditorReady?.(null);
    };
  }, [editor, setEditor, onEditorReady]);
  useEffect(() => { editor?.setEditable(editable && !invalid.current, false); }, [editor, editable, error]);
  useEffect(() => {
    if (!editor || editor.isDestroyed || invalid.current || JSON.stringify(content) === JSON.stringify(editor.getJSON())) return;
    if (!validateDocument(content, editor.schema)) { rejectContent(); return; }
    editor.commands.setContent(content, { emitUpdate: false });
  }, [editor, content]);

  return <div className="editor-container" style={{ position: "relative" }}>
    {error && <p role="alert">{t(error)}</p>}
    <div ref={setMenuContainer}>
      <EditorContent editor={editor} />
      {editor && editable && menuContainer && <>
        <EditorLinkMenu editor={editor} appendTo={menuContainer}/>
        <EditorBubbleMenu editor={editor} appendTo={menuContainer}/>
        <TableMenu editor={editor} appendTo={menuContainer}/>
        <CalloutMenu editor={editor} appendTo={menuContainer}/>
      </>}
    </div>
    <div onClick={() => { if (editor && !editor.isDestroyed) editor.commands.focus("end"); }} style={{ minHeight: 32 }} />
  </div>;
}
