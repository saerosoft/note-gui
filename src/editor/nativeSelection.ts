import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';

type ContextMenuLikeEvent = MouseEvent & {
  pointerType?: string;
  sourceCapabilities?: { firesTouchEvents?: boolean } | null;
};

/**
 * Checks whether the editor currently has a non-empty ProseMirror or DOM selection inside its body.
 */
export function hasActiveEditorSelection(editor: Editor): boolean {
  if (editor.isDestroyed) return false;
  if (!editor.state.selection.empty) return true;
  const { view } = editor;
  const selection = view.dom.ownerDocument.getSelection();
  const { anchorNode, focusNode } = selection ?? {};
  return Boolean(selection && !selection.isCollapsed && anchorNode && focusNode && view.dom.contains(anchorNode) && view.dom.contains(focusNode));
}

/**
 * Distinguishes touch-initiated contextmenu events (including Android WebView mouse-compatible
 * touch events and WebView's no-button handle-drag follow-up contextmenu) from desktop mouse,
 * pen, keyboard, and DeX right-clicks without width, UA, or timer heuristics.
 */
export function isTouchContextMenuEvent(
  event: ContextMenuLikeEvent,
  fallbackTouch = false,
  hasActiveSelection = false,
): boolean {
  if (event.pointerType === 'touch') return true;
  if (event.pointerType === 'mouse') {
    return fallbackTouch && hasActiveSelection && event.button === -1 && event.buttons === 0;
  }
  if (event.pointerType === 'pen') return false;
  const firesTouch = event.sourceCapabilities?.firesTouchEvents;
  if (typeof firesTouch === 'boolean') return firesTouch;
  return fallbackTouch;
}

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
