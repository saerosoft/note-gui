import "./styles/index.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import { getSchema, type JSONContent } from "@tiptap/core";
import { NodeSelection, Selection } from "@tiptap/pm/state";
import { useSetAtom } from "jotai";
import { pageEditorAtom } from "./atoms/editor-atoms";
import { editorExtensions } from "@knowledge/editor/extensions";
import { normalizePastedHtml } from "@knowledge/editor/htmlPaste";
import SlashCommand from "./extensions/slash-command";
import { Placeholder } from "@tiptap/extension-placeholder";
import { docmostI18n } from "@knowledge/docmost/i18n";
import { validateDocument } from "@knowledge/docmost/validateDocument";
import { insertAndOpen } from "@knowledge/docmost/diagramOpenRequest";
import { withoutUnboundFiles } from "@knowledge/editor/unboundFiles";
import { hasActiveEditorSelection, isTouchContextMenuEvent, readCursorBeforeKey, syncNativeSelection, writeAtEnd } from "@knowledge/editor/nativeSelection";
import { Alert } from "@mantine/core";
import { safeLinkUrl } from "@knowledge/docmost/safeLinkUrl";
import { useTranslation } from "react-i18next";
import { replaceContent } from "@knowledge/editor/replaceContent";
import { COMPLETE_CHANGE, fileDropPoint, pastedFiles, showFileDropPlace, UploadPlaces } from "@knowledge/editor/insertFiles";
import { EditorBubbleMenu } from './components/bubble-menu/bubble-menu';
import TableMenu from './components/table/table-menu';
import CalloutMenu from './components/callout/callout-menu';
import { EditorLinkMenu } from './components/link/link-menu';
import {
  IconBold,
  IconBrush,
  IconChartDots,
  IconCheckbox,
  IconClipboard,
  IconCode,
  IconCopy,
  IconEraser,
  IconH2,
  IconItalic,
  IconList,
  IconListNumbers,
  IconMath,
  IconPaperclip,
  IconScissors,
  IconSitemap,
  IconSparkles,
  IconStrikethrough,
  IconTable,
  IconUnderline,
} from "@tabler/icons-react";

export interface PageEditorProps {
  pageId: string;
  editable: boolean;
  content: JSONContent;
  onChange: (content: JSONContent, soon?: boolean) => void;
  onInvalid: () => void;
  onOpenAssistant?: () => void;
  onEditorReady?: (editor: Editor | null) => void;
  /** Files dropped at a position of the text, or pasted at the cursor (null). */
  onFiles?: (files: File[], pos: number | null) => void;
}

const bodyAttributes = (label: string) => ({ "aria-label": label, role: "textbox", "aria-multiline": "true", "data-note-editor": "body" });

const EmptyNoteHint = Placeholder.configure({ placeholder: ({ editor, node }) => editor.isEmpty ? docmostI18n.t("Write here, or press / for blocks") : node.type.name === "paragraph" ? docmostI18n.t("Press / for blocks") : "" });

export default function PageEditor({ editable, content, onChange, onInvalid, onOpenAssistant, onEditorReady, onFiles }: PageEditorProps) {
  const { t } = useTranslation();
  const setEditor = useSetAtom(pageEditorAtom);
  const [menuContainer, setMenuContainer] = useState<HTMLDivElement | null>(null);
  const [bodyMenu, setBodyMenu] = useState<{ x: number; y: number } | null>(null);
  const bodyMenuRef = useRef<HTMLDivElement>(null);
  const touchInputRef = useRef(false);
  useEffect(() => {
    if (!bodyMenu) return;
    const dismiss = () => setBodyMenu(null);
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    const onScroll = (event: Event) => { if (!(event.target instanceof Node && bodyMenuRef.current?.contains(event.target))) dismiss(); };
    window.addEventListener("pointerdown", dismiss);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("pointerdown", dismiss);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [bodyMenu]);
  useLayoutEffect(() => {
    const menu = bodyMenuRef.current;
    if (!bodyMenu || !menu) return;
    const { width, height } = menu.getBoundingClientRect();
    const x = Math.max(8, Math.min(bodyMenu.x, window.innerWidth - width - 8));
    const y = Math.max(8, Math.min(bodyMenu.y, window.innerHeight - height - 8));
    if (x !== bodyMenu.x || y !== bodyMenu.y) setBodyMenu({ x, y });
  }, [bodyMenu]);
  const bodyMenuOpen = bodyMenu !== null;
  useEffect(() => {
    if (bodyMenuOpen) bodyMenuRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not(:disabled)')?.focus({ preventScroll: true });
  }, [bodyMenuOpen]);
  const change = useRef(onChange); change.current = onChange;
  const takeFiles = useRef(onFiles); takeFiles.current = onFiles;
  // Texts that this editor reported itself. They come back as `content`, sometimes after the next letter, and must not replace it.
  const emitted = useRef(new WeakSet<JSONContent>());
  const invalidate = useRef(onInvalid); invalidate.current = onInvalid;
  const [initialValid] = useState(() => validateDocument(content, getSchema(editorExtensions())));
  const invalid = useRef(!initialValid);
  const [error, setError] = useState(initialValid ? "" : "This note has unsupported content. Saving is stopped to protect the source.");
  const [notice, setNotice] = useState(0);
  useEffect(() => { if (!initialValid) invalidate.current(); }, [initialValid]);
  function rejectContent() {
    invalid.current = true;
    invalidate.current();
    setError("This note has unsupported content. Saving is stopped to protect the source.");
  }
  const editor = useEditor({
    extensions: [...editorExtensions(), EmptyNoteHint, SlashCommand, UploadPlaces], content, editable,
    immediatelyRender: true, shouldRerenderOnTransaction: false,
    enableContentCheck: true,
    onContentError: rejectContent,
    onCreate({ editor }) {
      // A note that starts with a diagram or file would otherwise open with that block selected, and the first insert would replace it.
      const { state } = editor;
      const text = state.selection instanceof NodeSelection ? Selection.findFrom(state.doc.resolve(0), 1, true) : null;
      if (text) editor.view.dispatch(state.tr.setSelection(text));
    },
    onUpdate({ editor, transaction }) {
      if (invalid.current) return;
      const body = editor.getJSON();
      emitted.current.add(body);
      // Somebody who is not typing has finished this change: a picture, a drawing, a tick, a file that arrived.
      change.current(body, !editor.view.hasFocus() || transaction.getMeta(COMPLETE_CHANGE) === true);
    },
    editorProps: {
      scrollThreshold: 80, scrollMargin: 80,
      attributes: bodyAttributes(t("Note body")),
      transformPastedHTML: html => normalizePastedHtml(html, setNotice),
      transformPasted: pasted => {
        const { slice, removed } = withoutUnboundFiles(pasted);
        if (removed) setNotice(removed);
        return slice;
      },
      handleDrop: (view, event) => {
        const files = [...event.dataTransfer?.files ?? []];
        if (!files.length || !takeFiles.current || !view.editable) return false;
        event.preventDefault();
        takeFiles.current(files, fileDropPoint(view, event));
        // The browser adds a link to the same file, which was counted as left out just before.
        setNotice(0);
        return true;
      },
      handlePaste: (view, event) => {
        const files = pastedFiles(event.clipboardData);
        if (!files.length || !takeFiles.current || !view.editable) return false;
        takeFiles.current(files, null);
        setNotice(0);
        return true;
      },
      handleDOMEvents: {
        dragover: (view, event) => { if (view.editable) showFileDropPlace(view, event); return false; },
        dragleave: (view, event) => { showFileDropPlace(view, event); return false; },
        keydown: (view, event) => {
          readCursorBeforeKey(view);
          if ((event.metaKey || event.ctrlKey) && !event.altKey && (event.code === "KeyS" || event.key.toLowerCase() === "s")) { event.preventDefault(); return true; }
          if (event.altKey && event.key === "F10") {
            event.preventDefault();
            view.dom.closest(".note-gui-pane")?.querySelector<HTMLElement>("[data-note-tools] button:not(:disabled)")?.focus();
            return true;
          }
          return false;
        },
        click: (_view, event) => {
          if (!event.ctrlKey && !event.metaKey) return false;
          const target = event.target instanceof Element ? event.target : null;
          const anchor = target?.closest<HTMLAnchorElement>("a[href]");
          if (!anchor || anchor.hasAttribute("data-note-id")) return false;
          event.preventDefault();
          const safe = safeLinkUrl(anchor.getAttribute("href") || "");
          if (safe) window.open(safe, "_blank", "noopener,noreferrer");
          return true;
        },
      },
    },
  });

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
    if (!editor) return;
    const follow = () => { if (!editor.isDestroyed && !editor.view.hasFocus()) syncNativeSelection(editor); };
    document.addEventListener("selectionchange", follow);
    return () => document.removeEventListener("selectionchange", follow);
  }, [editor]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.setOptions({ editorProps: { ...editor.options.editorProps, attributes: bodyAttributes(t("Note body")) } });
  }, [editor, t]);
  useEffect(() => {
    if (!editor || editor.isDestroyed || invalid.current || emitted.current.has(content) || JSON.stringify(content) === JSON.stringify(editor.getJSON())) return;
    if (!validateDocument(content, editor.schema)) { rejectContent(); return; }
    // Stored JSON omits attribute defaults; reloading the same document would add an empty undo step.
    if (editor.schema.nodeFromJSON(content).eq(editor.state.doc)) return;
    replaceContent(editor, content, { emitUpdate: false });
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
    onPointerDownCapture={event => { touchInputRef.current = event.pointerType === "touch"; }}
    onTouchStartCapture={() => { touchInputRef.current = true; }}
    onKeyDownCapture={() => { touchInputRef.current = false; }}
    onContextMenu={event => {
      if (!editor || editor.isDestroyed) return;
      const touch = isTouchContextMenuEvent(event.nativeEvent, touchInputRef.current, hasActiveEditorSelection(editor));
      touchInputRef.current = touch;
      syncNativeSelection(editor);
      if (touch) {
        setBodyMenu(null);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      setBodyMenu({ x: event.clientX, y: event.clientY });
    }}
  >
    {error && <p role="alert">{t(error)}</p>}
    {notice > 0 && <Alert color="orange" role="alert" withCloseButton closeButtonLabel={t("Close")} onClose={() => setNotice(0)} className="note-editor-notice">{t("{{count}} pasted images or files were left out because they are not uploaded files. Add them with Insert media.", { count: notice })}</Alert>}
    <div ref={setMenuContainer}>
      <EditorContent editor={editor} />
      {editor && editable && menuContainer && <>
        <EditorLinkMenu editor={editor} appendTo={menuContainer}/>
        <EditorBubbleMenu editor={editor} appendTo={menuContainer} suppressOnTouch={() => touchInputRef.current} onOpenAssistant={onOpenAssistant}/>
        <TableMenu editor={editor} appendTo={menuContainer}/>
        <CalloutMenu editor={editor} appendTo={menuContainer}/>
      </>}
    </div>
    <div onClick={() => { if (editor && !editor.isDestroyed) writeAtEnd(editor); }} style={{ minHeight: 32 }} />
    {bodyMenu && editor && !editor.isDestroyed && (
      <div
        ref={bodyMenuRef}
        role="menu"
        aria-label={t("Editor actions")}
        className="note-context-menu"
        tabIndex={-1}
        style={{ left: bodyMenu.x, top: bodyMenu.y }}
        onPointerDown={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key === "Escape") { setBodyMenu(null); editor.view.focus(); return; }
          const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
          const index = items.indexOf(document.activeElement as HTMLElement);
          const next = event.key === "ArrowDown" ? items[(index + 1) % items.length]
            : event.key === "ArrowUp" ? items[index <= 0 ? items.length - 1 : index - 1]
            : event.key === "Home" ? items[0] : event.key === "End" ? items[items.length - 1] : undefined;
          if (!next) return;
          event.preventDefault();
          next.focus();
        }}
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
              <IconCheckbox size={15} /><span>{t("To-do list")}</span>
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
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); insertAndOpen(editor, "mermaid"); }}>
              <IconChartDots size={15} /><span>{t("Mermaid diagram")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); insertAndOpen(editor, "drawio"); }}>
              <IconSitemap size={15} /><span>{t("Draw.io diagram")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); insertAndOpen(editor, "excalidraw"); }}>
              <IconBrush size={15} /><span>{t("Excalidraw drawing")}</span>
            </button>
            <button type="button" role="menuitem" className="note-context-menu-item" onClick={() => { setBodyMenu(null); insertAndOpen(editor, "blockMath"); }}>
              <IconMath size={15} /><span>{t("Formula")}</span>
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
