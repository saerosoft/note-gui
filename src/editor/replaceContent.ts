import type { Editor, JSONContent } from '@tiptap/core';
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { pairBlocks } from './mergeDocuments';

/** Changes from the end to the start, so every position still belongs to the document before the change. */
function replaceChildren(tr: Transaction, before: ProseMirrorNode, after: ProseMirrorNode, start: number) {
  const old = before.content.content, now = after.content.content, starts = [start];
  for (const node of old) starts.push(starts.at(-1)! + node.nodeSize);
  const pairs = pairBlocks(old.map(node => node.toJSON() as JSONContent), now.map(node => node.toJSON() as JSONContent));
  let endI = old.length, endJ = now.length;
  for (const [i, j] of [...pairs.reverse(), [-1, -1]]) {
    if (i + 1 < endI || j + 1 < endJ) tr.replaceWith(starts[i + 1], starts[endI], now.slice(j + 1, endJ));
    endI = i; endJ = j;
    if (i < 0 || old[i].eq(now[j])) continue;
    const one = old[i], other = now[j], from = one.content.findDiffStart(other.content), end = one.content.findDiffEnd(other.content);
    if (one.isLeaf || !one.sameMarkup(other)) tr.replaceWith(starts[i], starts[i + 1], other);
    else if (!one.isTextblock) replaceChildren(tr, one, other, starts[i] + 1);
    else if (from !== null && end) {
      const overlap = Math.max(0, from - Math.min(end.a, end.b));
      tr.replace(starts[i] + 1 + from, starts[i] + 1 + end.a + overlap, other.slice(from, end.b + overlap));
    }
  }
}

/**
 * Brings the open document to another text and touches only what differs, so the cursor, the selection and the undo steps of the
 * writer stay where they are.
 */
export function replaceContent(editor: Editor, body: JSONContent, { emitUpdate = true } = {}): boolean {
  const next = editor.schema.nodeFromJSON(body), { doc, tr } = editor.state;
  if (next.eq(doc)) return false;
  replaceChildren(tr, doc, next, 0);
  if (!tr.doc.eq(next)) tr.replaceWith(0, tr.doc.content.size, Fragment.from(next.content));
  tr.setMeta('addToHistory', false);
  if (!emitUpdate) tr.setMeta('preventUpdate', true);
  editor.view.dispatch(tr);
  return true;
}
