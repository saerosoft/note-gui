import type { Node } from '@tiptap/pm/model';

export interface ChangedRange { fromA: number; toA: number; fromB: number; toB: number }

const LETTER = /[\p{L}\p{N}\p{M}_]/u;
const letterAt = (doc: Node, pos: number) => pos >= 0 && pos < doc.content.size && LETTER.test(doc.textBetween(pos, pos + 1));
const insideWord = (doc: Node, pos: number) => letterAt(doc, pos - 1) && letterAt(doc, pos);

/** Widens every change to the whole words it touches, so that a reader sees the old word and the new one. */
export function wordChanges(changes: readonly ChangedRange[], before: Node, after: Node): ChangedRange[] {
  const result: ChangedRange[] = [];
  changes.forEach(({ fromA, toA, fromB, toB }, index) => {
    const last = result.at(-1);
    // What lies between two changes is the same in both texts, so both ends move together.
    if (insideWord(before, fromA) || insideWord(after, fromB)) {
      for (; fromB > (last?.toB ?? 0) && letterAt(after, fromB - 1); fromB--) fromA--;
    }
    if (insideWord(before, toA) || insideWord(after, toB)) {
      for (const end = changes[index + 1]?.fromB ?? after.content.size; toB < end && letterAt(after, toB); toB++) toA++;
    }
    if (last && fromB <= last.toB) { last.toA = toA; last.toB = toB; }
    else result.push({ fromA, toA, fromB, toB });
  });
  return result;
}

export interface UnchangedRun { from: number; blocks: { from: number; to: number }[] }

const SHORTEST_FOLD = 3;

/** The blocks of the text that no reader of a comparison needs; the ones beside a change stay. */
export function unchangedRuns(changes: readonly ChangedRange[], after: Node): UnchangedRun[] {
  if (!changes.length) return [];
  const blocks: { from: number; to: number; changed: boolean }[] = [];
  after.forEach((node, from) => {
    const to = from + node.nodeSize;
    blocks.push({ from, to, changed: changes.some(change => change.fromB < to && change.toB > from || change.fromB === change.toB && change.fromB >= from && change.fromB <= to) });
  });
  const runs: UnchangedRun[] = [];
  let run: UnchangedRun | undefined;
  blocks.forEach(({ from, to, changed }, index) => {
    if (changed || blocks[index - 1]?.changed || blocks[index + 1]?.changed) { run = undefined; return; }
    if (!run) { run = { from, blocks: [] }; runs.push(run); }
    run.blocks.push({ from, to });
  });
  return runs.filter(({ blocks: { length } }) => length >= SHORTEST_FOLD);
}
