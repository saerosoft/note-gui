import { useEffect, useRef, useState } from 'react';
import type { Editor, JSONContent } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';

const UNDO_TIME = 8_000;

export interface RemovedFile { id: string; name: string }
interface Removal extends RemovedFile { noteId: string; editor: Editor | null; blocks: { pos: number; node: JSONContent }[]; follow: (event: { transaction: Transaction }) => void; timer: ReturnType<typeof setTimeout> }

/**
 * Takes a file out of a note, out of its text too. The file itself goes when the time to undo is over, so nothing has to be
 * brought back from the server.
 */
export function useFileRemoval(openNote: string | null, liveEditor: () => Editor | null, erase: (noteId: string, id: string) => Promise<void>, onError: (failure: Error) => void) {
  const [removed, setRemoved] = useState<Removal>();
  const current = useRef<Removal>(undefined);
  const latest = useRef({ erase, onError }); latest.current = { erase, onError };

  function take() {
    const removal = current.current;
    if (!removal) return;
    clearTimeout(removal.timer);
    removal.editor?.off('transaction', removal.follow);
    current.current = undefined; setRemoved(undefined);
    return removal;
  }
  function putBack({ editor, blocks }: Removal) {
    if (!editor || editor.isDestroyed || !blocks.length) return;
    const tr = editor.state.tr.setMeta('addToHistory', false);
    // From the end to the start, so that every place still belongs to the text before the insertion.
    for (const { pos, node } of [...blocks].reverse()) tr.insert(Math.min(pos, tr.doc.content.size), editor.schema.nodeFromJSON(node));
    editor.view.dispatch(tr);
  }
  async function finish() {
    const removal = take();
    if (!removal) return;
    try { await latest.current.erase(removal.noteId, removal.id); }
    catch (failure) { putBack(removal); latest.current.onError(failure as Error); }
  }
  function undo() { const removal = take(); if (removal) putBack(removal); }
  function remove(noteId: string, { id, name }: RemovedFile) {
    void finish();
    const editor = liveEditor(), blocks: Removal['blocks'] = [];
    if (editor?.isEditable) {
      const { tr } = editor.state;
      editor.state.doc.descendants((node, pos) => {
        if (node.attrs.fileId !== id) return;
        blocks.push({ pos: tr.mapping.map(pos), node: node.toJSON() as JSONContent });
        tr.delete(tr.mapping.map(pos), tr.mapping.map(pos + node.nodeSize));
      });
      // The file is gone afterwards, so Ctrl+Z must not bring back an empty frame.
      if (blocks.length) editor.view.dispatch(tr.setMeta('addToHistory', false));
    }
    const removal: Removal = { id, name, noteId, editor, blocks, timer: setTimeout(() => void finish(), UNDO_TIME), follow: ({ transaction }) => { for (const block of removal.blocks) block.pos = transaction.mapping.map(block.pos); } };
    editor?.on('transaction', removal.follow);
    current.current = removal; setRemoved(removal);
  }
  // The place of its block belongs to the editor of its note.
  useEffect(() => { if (current.current && current.current.noteId !== openNote) void finish(); }, [openNote]);
  useEffect(() => {
    const leave = () => void finish();
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); leave(); };
  }, []);
  return { removed, remove, undo };
}
