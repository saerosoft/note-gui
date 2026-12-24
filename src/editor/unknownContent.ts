import type { JSONContent } from '@tiptap/core';
import type { NodeType, Schema } from '@tiptap/pm/model';

/** Blocks and words of the text that hold something the schema does not know, unchanged. */
export const UNKNOWN_BLOCK = 'unknownBlock';
export const UNKNOWN_INLINE = 'unknownInline';

const isHeld = (node: JSONContent) => node.type === UNKNOWN_BLOCK || node.type === UNKNOWN_INLINE;
const hold = (node: JSONContent, inline: boolean): JSONContent => ({ type: inline ? UNKNOWN_INLINE : UNKNOWN_BLOCK, attrs: { json: JSON.stringify(node) } });

function known(node: JSONContent, schema: Schema): boolean {
  const type = node.type ? schema.nodes[node.type] : undefined;
  if (!type || Object.keys(node.attrs ?? {}).some(key => !(key in (type.spec.attrs ?? {})))) return false;
  return (node.marks ?? []).every(mark => {
    const markType = schema.marks[mark.type];
    return markType && Object.keys(mark.attrs ?? {}).every(key => key in (markType.spec.attrs ?? {}));
  });
}

/** The node as this schema can hold it, or null when it cannot stand below this parent in any form. */
function fit(node: JSONContent, parent: NodeType, schema: Schema): JSONContent | null {
  const inline = parent.inlineContent;
  const held = () => parent.contentMatch.matchType(schema.nodes[inline ? UNKNOWN_INLINE : UNKNOWN_BLOCK]) || inline ? hold(node, inline) : null;
  if (!known(node, schema)) return held();
  const type = schema.nodes[node.type!];
  if (inline !== type.isInline) return held();
  if (type.isText) return node;
  const content = node.content?.map(child => fit(child, type, schema));
  if (content?.includes(null)) return held();
  const next = content ? { ...node, content: content as JSONContent[] } : node;
  try { schema.nodeFromJSON(next).check(); return next; } catch { return held(); }
}

/** Puts everything that the schema does not know into cards, so that the rest of the note can be read and written. */
export function holdUnknown(body: JSONContent, schema: Schema): JSONContent {
  const doc = schema.nodes.doc;
  if (body.type !== 'doc' || !known(body, schema)) return body;
  let changed = false;
  const content = (body.content ?? []).map(child => {
    try { if (known(child, schema)) { schema.nodeFromJSON(child).check(); if (allKnown(child, schema)) return child; } } catch { /* A part of it does not fit. */ }
    changed = true;
    return fit(child, doc, schema) ?? child;
  });
  return changed ? { ...body, content } : body;
}
const allKnown = (node: JSONContent, schema: Schema): boolean => known(node, schema) && (node.content ?? []).every(child => allKnown(child, schema));

/** The body as it is stored: what stands in the cards goes back to its place, and only words carry marks. */
export function releaseUnknown(body: JSONContent): JSONContent {
  if (isHeld(body)) {
    try {
      const node: unknown = JSON.parse(String(body.attrs?.json));
      if (node && typeof node === 'object' && typeof (node as JSONContent).type === 'string') return node as JSONContent;
    } catch { /* Shown and saved as it is. */ }
    return body;
  }
  if (body.marks && body.type !== 'text') { const { marks: _, ...plain } = body; return releaseUnknown(plain); }
  if (!body.content) return body;
  const content = body.content.map(releaseUnknown);
  return content.every((node, index) => node === body.content![index]) ? body : { ...body, content };
}

/** The body in the form the editor takes, when its cards are the ones that this note already has; otherwise the body as given. */
export function holdOnly(body: JSONContent, open: JSONContent, schema: Schema): JSONContent {
  const held = holdUnknown(body, schema), cards = (node: JSONContent): string[] => isHeld(node) ? [String(node.attrs?.json)] : (node.content ?? []).flatMap(cards);
  const present = new Set(cards(open).map(json => JSON.stringify(sorted(JSON.parse(json)))));
  return cards(held).every(json => present.has(JSON.stringify(sorted(JSON.parse(json))))) ? held : body;
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : 1).map(([key, item]) => [key, sorted(item)]));
}

const words = (node: JSONContent): string => node.text ?? (node.content ?? []).map(words).filter(Boolean).join(node.content?.some(child => child.type === 'text') ? '' : '\n');

/** What a card shows: the kind of the block and its words, or its source when it has none. */
export function heldSource(value: unknown): { type: string; text: string; json: string } {
  try {
    const node = JSON.parse(String(value)) as JSONContent;
    return { type: String(node.type), text: words(node), json: JSON.stringify(node, null, 2) };
  } catch { return { type: '?', text: '', json: String(value) }; }
}
