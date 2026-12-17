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
import {
  IconBold,
  IconCheckbox,
  IconClipboard,
  IconCode,
  IconCopy,
  IconEraser,
  IconGitFork,
  IconH2,
  IconItalic,
  IconList,
  IconListNumbers,
  IconPaperclip,
  IconScissors,
  IconShape,
  IconSparkles,
  IconStrikethrough,
  IconTable,
  IconUnderline,
} from "@tabler/icons-react";

export interface PageEditorProps {
  pageId: string;
  editable: boolean;
  content: JSONContent;
  onChange: (content: JSONContent) => void;
  onInvalid: () => void;
  onOpenAssistant?: () => void;
  onEditorReady?: (editor: Editor | null) => void;
}

export default function PageEditor({ pageId, editable, content, onChange, onInvalid, onOpenAssistant, onEditorReady }: PageEditorProps) {
  const { t } = useTranslation();
  const setEditor = useSetAtom(pageEditorAtom);
  const [menuContainer, setMenuContainer] = useState<HTMLDivElement | null>(null);
  const [bodyMenu, setBodyMenu] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!bodyMenu) return;
    const dismiss = () => setBodyMenu(null);
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [bodyMenu]);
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

  const runCopySelection = async (cut: boolean) => {
    if (!editor || editor.isDestroyed) return;
    const { from, to } = editor.state.selection;
    const text = from < to ? editor.state.doc.textBetween(from, to, "\n") : "";
    try {
      if (text && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
    } catch {
      // Clipboard API may be denied in non-secure test contexts.
    }
    if (cut && editable && from < to) {
      editor.chain().focus().deleteSelection().run();
    }
  };

  const runPaste = async () => {
    if (!editor || editor.isDestroyed || !editable) return;
    try {
      const text = await navigator.clipboard?.readText?.();
      if (text) {
        editor.chain().focus().insertContent(text).run();
      }
    } catch {
      // Clipboard read may require user permission.
    }
  };

  return <div
    className="editor-container"
    style={{ position: "relative" }}
    onContextMenu={event => {
      if (!editor || editor.isDestroyed) return;
      event.preventDefault();
      event.stopPropagation();
      const x = Math.min(event.clientX, Math.max(8, window.innerWidth - 252));
      const y = Math.min(event.clientY, Math.max(8, window.innerHeight - 410));
      setBodyMenu({ x, y });
    }}
  >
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
    {bodyMenu && editor && !editor.isDestroyed && (
      <div
        role="menu"
        aria-label={t("Editor actions")}
        className="note-context-menu"
        style={{ left: bodyMenu.x, top: bodyMenu.y }}
        onPointerDown={event => event.stopPropagation()}
      >
        {onOpenAssistant && (
          <>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); onOpenAssistant(); }}>
              <IconSparkles size={15} /><span>{t("AI writing assistant")}</span>
            </button>
            <div className="note-context-menu-divider" />
          </>
        )}
        <button type="button" role="menuitem" className="note-context-menu-item" disabled={!editable || editor.state.selection.empty} onClick={() => { setBodyMenu(null); void runCopySelection(true); }}>
          <IconScissors size={15} /><span>{t("Cut")}</span>
        </button>
        <button type="button" role="menuitem" className="note-context-menu-item" disabled={editor.state.selection.empty} onClick={() => { setBodyMenu(null); void runCopySelection(false); }}>
          <IconCopy size={15} /><span>{t("Copy")}</span>
        </button>
        <button type="button" role="menuitem" className="note-context-menu-item" disabled={!editable} onClick={() => { setBodyMenu(null); void runPaste(); }}>
          <IconClipboard size={15} /><span>{t("Paste")}</span>
        </button>
        {editable && (
          <>
            <div className="note-context-menu-divider" />
            <div className="note-context-menu-section">{t("Format")}</div>
            <div className="note-context-menu-inline-row">
              <button type="button" role="menuitem" title={t("Bold")} aria-label={t("Bold")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleBold().run(); }}><IconBold size={15} /></button>
              <button type="button" role="menuitem" title={t("Italic")} aria-label={t("Italic")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleItalic().run(); }}><IconItalic size={15} /></button>
              <button type="button" role="menuitem" title={t("Underline")} aria-label={t("Underline")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleUnderline().run(); }}><IconUnderline size={15} /></button>
              <button type="button" role="menuitem" title={t("Strike")} aria-label={t("Strike")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleStrike().run(); }}><IconStrikethrough size={15} /></button>
              <button type="button" role="menuitem" title={t("Code")} aria-label={t("Code")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleCode().run(); }}><IconCode size={15} /></button>
              <button type="button" role="menuitem" title={t("Clear formatting")} aria-label={t("Clear formatting")} className="note-context-menu-icon-btn" onClick={() => { setBodyMenu(null); editor.chain().focus().unsetAllMarks().run(); }}><IconEraser size={15} /></button>
            </div>
            <div className="note-context-menu-divider" />
            <div className="note-context-menu-section">{t("Insert block")}</div>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleHeading({ level: 2 }).run(); }}>
              <IconH2 size={15} /><span>{t("Heading 2")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleTaskList().run(); }}>
              <IconCheckbox size={15} /><span>{t("Task list")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleBulletList().run(); }}>
              <IconList size={15} /><span>{t("Bullet list")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleOrderedList().run(); }}>
              <IconListNumbers size={15} /><span>{t("Numbered list")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().toggleCodeBlock().run(); }}>
              <IconCode size={15} /><span>{t("Code block")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); }}>
              <IconTable size={15} /><span>{t("Table")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().insertContent({ type: "mermaid" }).run(); }}>
              <IconGitFork size={15} /><span>{t("Mermaid diagram")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); editor.chain().focus().insertContent({ type: "drawio" }).run(); }}>
              <IconShape size={15} /><span>{t("Draw.io diagram")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); window.dispatchEvent(new CustomEvent("note-gui-attach-file", { detail: { editor } })); }}>
              <IconPaperclip size={15} /><span>{t("Attach file")}</span>
            </button>
          </>
        )}
      </div>
    )}
  </div>;
}
