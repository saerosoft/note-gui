import type { CommandProps } from '@tiptap/core';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

/**
 * Chain after inserting a block node. When the insertion left that block node-selected, the caret moves past it
 * (into the following text block, or into a new paragraph right after it), so the next insertion or keystroke
 * does not replace the block.
 */
export function continueAfterInsertedBlock({ tr, dispatch }: CommandProps): boolean {
  const { selection } = tr;
  if (!dispatch || !(selection instanceof NodeSelection) || !selection.node.isBlock) return true;
  const { $to } = selection;
  if ($to.nodeAfter?.isTextblock) {
    tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
  } else {
    const paragraph = $to.parent.contentMatchAt($to.index()).defaultType?.create();
    if (!paragraph) return true;
    tr.insert($to.pos, paragraph);
    tr.setSelection(TextSelection.create(tr.doc, $to.pos + 1));
  }
  tr.scrollIntoView();
  return true;
}
