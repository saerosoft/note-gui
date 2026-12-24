import type { JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { documentSchema } from './documentSchema';

export interface MergedDocument {
  body: JSONContent;
  /** Blocks that both sides changed at the same place; the document holds both versions of them. */
  kept: number;
}

type Side = { at: (JSONContent | undefined)[]; added: JSONContent[][] };

const forms = new WeakMap<JSONContent, string>();
function form(node: JSONContent): string {
  let value = forms.get(node);
  if (value === undefined) {
    const attrs = Object.entries(node.attrs ?? {}).filter(([, item]) => item !== null && item !== undefined).sort(([a], [b]) => a.localeCompare(b));
    value = JSON.stringify([node.type, attrs, node.text ?? '', (node.marks ?? []).map(form), (node.content ?? []).map(form)]);
    forms.set(node, value);
  }
  return value;
}
const same = (a: JSONContent, b: JSONContent) => a === b || form(a) === form(b);
const textOf = (node: JSONContent): string => node.text ?? (node.content ?? []).map(textOf).join(node.content?.some(child => child.content) ? '\n' : '');
const isBlank = (node: JSONContent) => node.type === 'paragraph' && !node.content?.length;

/** Longest common subsequence as index pairs; equal ends are taken first, so an ordinary edit stays cheap. */
function matches<T>(a: readonly T[], b: readonly T[], equal: (left: T, right: T) => boolean): [number, number][] {
  let start = 0;
  while (start < a.length && start < b.length && equal(a[start], b[start])) start++;
  let endA = a.length, endB = b.length;
  while (endA > start && endB > start && equal(a[endA - 1], b[endB - 1])) { endA--; endB--; }
  const pairs: [number, number][] = Array.from({ length: start }, (_, index) => [index, index]);
  const rows = endA - start, columns = endB - start;
  if (rows && columns && rows * columns <= 4_000_000) {
    const width = columns + 1, table = new Uint32Array((rows + 1) * width);
    for (let i = rows - 1; i >= 0; i--) for (let j = columns - 1; j >= 0; j--) {
      table[i * width + j] = equal(a[start + i], b[start + j]) ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
    }
    for (let i = 0, j = 0; i < rows && j < columns;) {
      if (equal(a[start + i], b[start + j])) pairs.push([start + i++, start + j++]);
      else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
      else j++;
    }
  }
  for (let index = 0; index < a.length - endA; index++) pairs.push([endA + index, endB + index]);
  return pairs;
}

/** 0 to 1: how much of the longer text stands at the start and the end of both. */
function likeness(a: JSONContent, b: JSONContent): number {
  if (a.type !== b.type) return 0;
  const left = textOf(a), right = textOf(b), longest = Math.max(left.length, right.length), shortest = Math.min(left.length, right.length);
  if (!longest) return a.content || a.attrs ? .5 : 1;
  if (!shortest) return 0;
  let head = 0, tail = 0;
  while (head < shortest && left[head] === right[head]) head++;
  while (tail < shortest - head && left[left.length - 1 - tail] === right[right.length - 1 - tail]) tail++;
  // A text that only grew is the same block, however short it was.
  return head + tail === shortest ? Math.max(.5, shortest / longest) : (head + tail) / longest;
}

/** Which block of the second text continues which block of the first: the equal ones, and between them the most similar ones. */
export function pairBlocks(before: JSONContent[], after: JSONContent[]): [number, number][] {
  const pairs: [number, number][] = [];
  let i = 0, j = 0;
  for (const [nextI, nextJ] of [...matches(before, after, same), [before.length, after.length] as [number, number]]) {
    for (; i < nextI; i++) {
      const text = textOf(before[i]);
      let best = -1, score = before[i].content || !text ? .25 : .01;
      for (let k = j; k < nextJ; k++) {
        const value = likeness(before[i], after[k]);
        if (value > score) { best = k; score = value; }
      }
      if (best < 0 && text && nextI - i === nextJ - j && before[i].type === after[j].type) best = j;
      if (best < 0) continue;
      pairs.push([i, best]);
      j = best + 1;
    }
    if (nextI < before.length) pairs.push([nextI, nextJ]);
    i = nextI + 1; j = nextJ + 1;
  }
  return pairs;
}

/** What one side did to every block of the base (kept, changed or removed) and what it put in front of each of them. */
function compare(base: JSONContent[], side: JSONContent[]): Side {
  const at: Side['at'] = Array(base.length).fill(undefined), added: JSONContent[][] = Array.from({ length: base.length + 1 }, () => []);
  let j = 0;
  for (const [index, other] of [...pairBlocks(base, side), [base.length, side.length]]) {
    added[index].push(...side.slice(j, other));
    if (index < base.length) at[index] = side[other];
    j = other + 1;
  }
  return { at, added };
}

const FIXED = new Set(['table', 'tableRow', 'details']);
const isTextblock = (node: JSONContent) => documentSchema().nodes[node.type ?? '']?.isTextblock === true;

function tokens(node: JSONContent): JSONContent[] {
  return (node.content ?? []).flatMap(child => {
    if (typeof child.text !== 'string') return [child];
    const parts = node.type === 'codeBlock' ? child.text.split(/(?<=\n)/u) : child.text.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
    return parts.map(text => ({ ...child, text }));
  });
}
function joined(parts: JSONContent[]): JSONContent[] {
  const result: JSONContent[] = [];
  for (const part of parts) {
    const last = result.at(-1);
    if (last && typeof last.text === 'string' && typeof part.text === 'string' && form({ type: 'marks', marks: last.marks }) === form({ type: 'marks', marks: part.marks })) {
      result[result.length - 1] = { ...last, text: last.text + part.text };
    } else result.push(part);
  }
  return result;
}

/** Words of one paragraph. Nothing when both sides wrote at the same place. */
function mergeText(base: JSONContent, mine: JSONContent, theirs: JSONContent): JSONContent[] | undefined {
  const from = tokens(base), left = tokens(mine), right = tokens(theirs);
  const toLeft = matches(from, left, same), toRight = matches(from, right, same);
  const leftOf = new Map(toLeft), rightOf = new Map(toRight), result: JSONContent[] = [];
  let i = 0, l = 0, r = 0;
  for (;;) {
    let next = i;
    while (next < from.length && !(leftOf.has(next) && rightOf.has(next))) next++;
    const nextL = next < from.length ? leftOf.get(next)! : left.length, nextR = next < from.length ? rightOf.get(next)! : right.length;
    const was = from.slice(i, next), own = left.slice(l, nextL), other = right.slice(r, nextR);
    const equal = (a: JSONContent[], b: JSONContent[]) => a.length === b.length && a.every((item, index) => same(item, b[index]));
    if (equal(own, other) || equal(other, was)) result.push(...own);
    else if (equal(own, was)) result.push(...other);
    else return undefined;
    if (next >= from.length) return joined(result);
    result.push(left[nextL]);
    i = next + 1; l = nextL + 1; r = nextR + 1;
  }
}

function mergeAttrs(base: JSONContent, mine: JSONContent, theirs: JSONContent) {
  const attrs: Record<string, unknown> = {};
  const value = (node: JSONContent, key: string) => node.attrs?.[key] ?? null;
  for (const key of new Set([...Object.keys(mine.attrs ?? {}), ...Object.keys(theirs.attrs ?? {})])) {
    attrs[key] = JSON.stringify(value(mine, key)) !== JSON.stringify(value(base, key)) ? value(mine, key) : value(theirs, key);
  }
  return Object.keys(attrs).length ? { attrs } : {};
}

type Valid = (node: JSONContent) => boolean;

/** One block that both sides changed: the merged block, or both versions. */
function mergeNode(base: JSONContent, mine: JSONContent, theirs: JSONContent, valid: Valid): { nodes: JSONContent[]; kept: number } {
  if (same(mine, theirs) || same(theirs, base)) return { nodes: [mine], kept: 0 };
  if (same(mine, base)) return { nodes: [theirs], kept: 0 };
  const both = { nodes: [theirs, mine], kept: 1 };
  if (base.type !== mine.type || base.type !== theirs.type) return both;
  const attrs = mergeAttrs(base, mine, theirs);
  let merged: JSONContent | undefined, kept = 0;
  if (isTextblock(base)) {
    const content = mergeText(base, mine, theirs);
    if (content) merged = { type: mine.type, ...attrs, ...(content.length ? { content } : {}) };
    // An earlier version of my own text that comes back from the server is not a second text.
    else if (textOf(mine).includes(textOf(theirs))) return { nodes: [mine], kept: 0 };
    else if (textOf(theirs).includes(textOf(mine))) return { nodes: [theirs], kept: 0 };
  } else if (base.content && mine.content && theirs.content) {
    if (FIXED.has(base.type ?? '')) {
      const { content: from } = base, { content: own } = mine, { content: other } = theirs;
      const columns = (node: JSONContent) => node.type === 'table' ? node.content?.[0]?.content?.length : undefined;
      if (base.type === 'table' && columns(base) === columns(mine) && columns(base) === columns(theirs)) {
        const rows = mergeBlocks(from, own, other, valid);
        merged = { ...mine, ...attrs, content: rows.nodes }; kept = rows.kept;
      } else if (from.length === own.length && from.length === other.length) {
        const cells = from.map((cell, index) => mergeNode(cell, own[index], other[index], valid));
        if (cells.every(cell => cell.nodes.length === 1)) {
          merged = { ...mine, ...attrs, content: cells.map(cell => cell.nodes[0]) };
          kept = cells.reduce((sum, cell) => sum + cell.kept, 0);
        }
      }
    } else {
      const blocks = mergeBlocks(base.content, mine.content, theirs.content, valid);
      merged = { ...mine, ...attrs, content: blocks.nodes }; kept = blocks.kept;
    }
  }
  return merged && valid(merged) ? { nodes: [merged], kept } : both;
}

function mergeBlocks(base: JSONContent[], mine: JSONContent[], theirs: JSONContent[], valid: Valid): { nodes: JSONContent[]; kept: number } {
  const own = compare(base, mine), other = compare(base, theirs), nodes: JSONContent[] = [];
  let kept = 0;
  for (let index = 0; index <= base.length; index++) {
    const mineHere = own.added[index];
    const known = (block: JSONContent) => mineHere.some(item => same(item, block) || (item.type === block.type && textOf(block) !== '' && textOf(item).startsWith(textOf(block))));
    const theirsHere = other.added[index].filter(block => !known(block) && !(isBlank(block) && mineHere.length));
    nodes.push(...theirsHere, ...mineHere);
    if (index === base.length) break;
    const left = own.at[index], right = other.at[index];
    if (left && right) {
      const result = mergeNode(base[index], left, right, valid);
      nodes.push(...result.nodes); kept += result.kept;
    } else if (left ? !same(left, base[index]) : right && !same(right, base[index])) {
      // One side removed what the other one changed: the text stays.
      nodes.push((left ?? right)!);
    }
  }
  return { nodes, kept };
}

function parsed(body: JSONContent): ProseMirrorNode | undefined {
  try {
    const node = documentSchema().nodeFromJSON(body);
    node.check();
    return node;
  } catch { return undefined; }
}

/**
 * Joins two versions of a note that started from the same text. No text of either side is dropped: when both changed the same
 * paragraph, or one removed what the other changed, the document holds the changed text, or both of them.
 */
export function mergeDocuments(base: JSONContent, mine: JSONContent, theirs: JSONContent): MergedDocument {
  // The three versions are compared in the form of the editor, which writes every default.
  const [from, own, other] = [base, mine, theirs].map(body => (parsed(body)?.toJSON() as JSONContent | undefined) ?? body);
  if (same(own, other) || same(other, from)) return { body: own, kept: 0 };
  if (same(own, from)) return { body: other, kept: 0 };
  const schema = documentSchema();
  const valid: Valid = node => { try { schema.nodeFromJSON(node).check(); return true; } catch { return false; } };
  const { nodes, kept } = mergeBlocks(from.content ?? [], own.content ?? [], other.content ?? [], valid);
  const body = { ...own, content: nodes };
  if (parsed(body)) return { body, kept };
  return { body: { ...own, content: [...other.content ?? [], ...own.content ?? []] }, kept: 1 };
}

/** The title is one line: my change wins, the other title stays in the history. */
export const mergeTitles = (base: string, mine: string, theirs: string) => mine === base ? theirs : mine;
