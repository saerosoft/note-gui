import type { Editor } from '@tiptap/core';
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model';

const isUnboundFile = (node: ProseMirrorNode) => (node.type.name === 'image' || node.type.name === 'attachment') && !node.attrs.fileId;

/** Deletes image and attachment blocks without an uploaded file (one undo step); returns how many it removed. */
export function dropUnboundFiles(editor: Editor): number {
  const ranges: { from: number; to: number }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (!isUnboundFile(node)) return true;
    ranges.push({ from: pos, to: pos + node.nodeSize });
    return false;
  });
  if (!ranges.length) return 0;
  const tr = editor.state.tr;
  for (const range of ranges.reverse()) tr.delete(range.from, range.to);
  editor.view.dispatch(tr);
  return ranges.length;
}

function strip(fragment: Fragment, removed: { count: number }): Fragment {
  const nodes: ProseMirrorNode[] = [];
  fragment.forEach(node => {
    if (isUnboundFile(node)) { removed.count++; return; }
    if (node.isLeaf) { nodes.push(node); return; }
    const before = removed.count;
    const content = strip(node.content, removed);
    if (removed.count === before) { nodes.push(node); return; }
    const copy = node.type.createAndFill(node.attrs, content, node.marks);
    if (copy) nodes.push(copy);
  });
  return Fragment.fromArray(nodes);
}

/** Leaves pasted or dropped image and attachment blocks without an uploaded file out of the slice. */
export function withoutUnboundFiles(slice: Slice): { slice: Slice; removed: number } {
  const removed = { count: 0 };
  const content = strip(slice.content, removed);
  if (!removed.count) return { slice, removed: 0 };
  return { slice: content.size ? Slice.maxOpen(content) : Slice.empty, removed: removed.count };
}
