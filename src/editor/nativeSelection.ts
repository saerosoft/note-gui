import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

/**
 * Copies a non-empty native selection inside the editor into the editor state. ProseMirror reads the native
 * selection only while the editor has focus; a touch long-press selects text without that focus.
 */
export function syncNativeSelection(editor: Editor): boolean {
  if (editor.isDestroyed) return false;
  const { view } = editor;
  const selection = view.dom.ownerDocument.getSelection();
  const { anchorNode, focusNode } = selection ?? {};
  if (!selection || selection.isCollapsed || !anchorNode || !focusNode || !view.dom.contains(anchorNode) || !view.dom.contains(focusNode)) return false;
  try {
    const anchor = view.posAtDOM(anchorNode, selection.anchorOffset);
    const head = view.posAtDOM(focusNode, selection.focusOffset);
    if (anchor === view.state.selection.anchor && head === view.state.selection.head) return false;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, anchor, head)));
    return true;
  } catch { return false; }
}
