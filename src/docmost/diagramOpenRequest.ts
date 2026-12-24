import type { Editor, Range } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeViewProps } from '@tiptap/react';
import { continueAfterInsertedBlock } from '../editor/continueAfterInsertedBlock';

const openRequests = new WeakMap<Editor, number>();

export type EditedBlock = 'mermaid' | 'excalidraw' | 'drawio' | 'inlineMath' | 'blockMath';

/** Inserts an empty drawing or formula in place of the range, or behind the selection, and asks its view to open its editor at once. */
export function insertAndOpen(editor: Editor, kind: EditedBlock, range?: Range) {
  const existing = new Set<ProseMirrorNode>();
  editor.state.doc.descendants(node => { if (node.type.name === kind) existing.add(node); });
  const { to } = editor.state.selection;
  const chain = range ? editor.chain().focus().deleteRange(range) : editor.chain().focus().setTextSelection(to);
  if (!chain.insertContent({ type: kind }).command(continueAfterInsertedBlock).run()) return;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === kind && !existing.has(node) && !openRequests.has(editor)) openRequests.set(editor, pos);
  });
}

/** True once for the view of the block that `insertAndOpen` just inserted. */
export function takeOpenRequest({ editor, getPos }: Pick<NodeViewProps, 'editor' | 'getPos'>) {
  if (!openRequests.has(editor) || openRequests.get(editor) !== getPos()) return false;
  openRequests.delete(editor);
  return true;
}

/** Removes the diagram when it is still an empty placeholder (no uploaded file and no source). */
export function removeEmptyDiagram({ editor, getPos }: Pick<NodeViewProps, 'editor' | 'getPos'>) {
  const pos = getPos();
  const node = typeof pos === 'number' && !editor.isDestroyed ? editor.state.doc.nodeAt(pos) : null;
  if (pos === undefined || !node || node.attrs.fileId || node.attrs.source) return;
  editor.chain().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
}
