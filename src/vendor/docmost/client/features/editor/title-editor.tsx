import React, { useContext, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { Document } from "@tiptap/extension-document";
import { Heading } from "@tiptap/extension-heading";
import { Text } from "@tiptap/extension-text";
import { Placeholder } from "@tiptap/extension-placeholder";
import { UndoRedo } from "@tiptap/extensions";
import { Extension } from "@tiptap/core";
import { Plugin } from "@tiptap/pm/state";
import { useAtomValue, useSetAtom } from "jotai";
import { pageEditorAtom, titleEditorAtom } from "./atoms/editor-atoms";
import { useTranslation } from "react-i18next";
import { NOTE_TITLE_MAX_LENGTH, TITLE_LIMIT_MESSAGE, rejectsTitleEdit } from "@knowledge/titleLimit";
import { NoteAppearanceContext } from "@knowledge/appearance";

export interface TitleEditorProps {
  pageId: string;
  title: string;
  editable: boolean;
  onChange: (title: string) => void;
}

function titleLimit(onReject: () => void) {
  return Extension.create({
    name: "titleLimit",
    addProseMirrorPlugins() {
      return [new Plugin({
        props: {
          handleDOMEvents: {
            beforeinput(view, event) {
              const text = event.inputType === "insertText" || event.inputType === "insertReplacementText"
                ? event.data ?? event.dataTransfer?.getData("text/plain")
                : undefined;
              if (!text) return false;
              const { from, to } = view.state.selection;
              const current = view.state.doc.textContent;
              const next = current.length - view.state.doc.textBetween(from, to).length + text.length;
              if (!rejectsTitleEdit(current.length, next)) return false;
              event.preventDefault();
              onReject();
              return true;
            },
          },
        },
        filterTransaction(tr, state) {
          if (!tr.docChanged || tr.getMeta("preventUpdate")) return true;
          if (!rejectsTitleEdit(state.doc.textContent.length, tr.doc.textContent.length)) return true;
          onReject();
          return false;
        },
      })];
    },
  });
}

function titleDocument(title: string) {
  return { type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: title ? [{ type: "text", text: title }] : [] }] };
}

export function TitleEditor({ pageId, title, editable, onChange }: TitleEditorProps) {
  const { t } = useTranslation();
  const quiet = useContext(NoteAppearanceContext).chrome === "document";
  const pageEditor = useAtomValue(pageEditorAtom);
  const setTitleEditor = useSetAtom(titleEditorAtom);
  const change = useRef(onChange); change.current = onChange;
  const [limitHit, setLimitHit] = useState(false);
  const placeholderText = t("Untitled");
  const placeholderRef = useRef(placeholderText);
  placeholderRef.current = placeholderText;
  const titleEditor = useEditor({
    extensions: [
      Document.extend({ content: "heading" }), Heading.configure({ levels: [1] }), Text,
      Placeholder.configure({ placeholder: () => placeholderRef.current, showOnlyWhenEditable: false }),
      UndoRedo.configure({ depth: 20 }),
      titleLimit(() => setLimitHit(true)),
    ],
    content: titleDocument(title), editable, immediatelyRender: true,
    shouldRerenderOnTransaction: false,
    onUpdate: ({ editor }) => { setLimitHit(false); change.current(editor.getText()); },
    onBlur: () => setLimitHit(false),
    editorProps: { attributes: { "aria-label": t("Note title"), role: "textbox", "aria-readonly": String(!editable) } },
  // Not by the id: a new note gets its real one while somebody writes here, and the cursor has to stay.
  }, []);

  useEffect(() => {
    setTitleEditor(titleEditor);
    return () => setTitleEditor(null);
  }, [titleEditor, setTitleEditor]);
  useEffect(() => {
    if (titleEditor && !titleEditor.isDestroyed && titleEditor.getText() !== title) {
      titleEditor.commands.setContent(titleDocument(title), { emitUpdate: false });
    }
  }, [title, titleEditor]);
  useEffect(() => {
    if (!titleEditor || titleEditor.isDestroyed) return;
    titleEditor.setEditable(editable, false);
    titleEditor.setOptions({ editorProps: { attributes: { "aria-label": t("Note title"), role: "textbox", "aria-readonly": String(!editable) } } });
    titleEditor.view.dispatch(titleEditor.state.tr.setMeta("placeholderLocale", placeholderText));
  }, [editable, titleEditor, t, placeholderText]);

  function handleTitleKeyDown(event: React.KeyboardEvent) {
    if (!titleEditor || !pageEditor || !editable || event.shiftKey) return;
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    const { key } = event;
    const { $head } = titleEditor.state.selection;
    if (key === "Enter") {
      event.preventDefault();
      const { $from } = titleEditor.state.selection;
      const textAfterCursor = titleEditor.getText().slice($from.parentOffset);
      if (quiet && !textAfterCursor && pageEditor.state.doc.firstChild?.isTextblock) {
        pageEditor.commands.setTextSelection(1);
        // At once: letters typed right after Enter belong to the text.
        pageEditor.view.focus();
        return;
      }
      if (textAfterCursor) {
        titleEditor.commands.deleteRange({ from: $from.pos, to: titleEditor.state.doc.content.size - 1 });
      }
      pageEditor.chain().command(({ tr }) => { tr.setMeta("addToHistory", false); return true; })
        .insertContentAt(0, { type: "paragraph", content: textAfterCursor ? [{ type: "text", text: textAfterCursor }] : undefined })
        .focus("start").run();
      if (quiet) pageEditor.view.focus();
      return;
    }
    if (key === "ArrowDown" || (key === "ArrowRight" && !$head.nodeAfter)) pageEditor.commands.focus("start");
  }

  return <div className="page-title">
    <EditorContent editor={titleEditor} onKeyDown={handleTitleKeyDown} />
    {limitHit && <p role="alert" className="note-title-limit-message">{t(TITLE_LIMIT_MESSAGE, { max: NOTE_TITLE_MAX_LENGTH })}</p>}
  </div>;
}
