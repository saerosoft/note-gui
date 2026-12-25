import type { JSONContent } from '@tiptap/core';
import type { Draft } from './paneState';

function paragraphs(node: JSONContent, found: string[] = []): string[] {
  const children = node.content ?? [];
  if (children.some(child => child.type === 'text')) found.push(children.map(child => child.type === 'hardBreak' ? '\n' : child.text ?? '').join(''));
  else for (const child of children) paragraphs(child, found);
  return found;
}

/** Strips text that already stood on the server so only the person's own new words remain. */
function addedOnly(edited: string, bases: readonly string[]): string {
  const trimmed = edited.trim();
  if (!trimmed) return '';
  let best: { removed: number; value: string } | undefined;
  for (const base of bases) {
    if (!base) continue;
    if (edited === base) return '';
    if (edited.startsWith(base)) {
      const value = edited.slice(base.length).trim();
      if (!best || base.length > best.removed) best = { removed: base.length, value };
      continue;
    }
    if (edited.endsWith(base)) {
      const value = edited.slice(0, edited.length - base.length).trim();
      if (!best || base.length > best.removed) best = { removed: base.length, value };
      continue;
    }
    let prefix = 0;
    const limit = Math.min(base.length, edited.length);
    while (prefix < limit && base[prefix] === edited[prefix]) prefix++;
    let suffix = 0;
    while (suffix < limit - prefix && base[base.length - 1 - suffix] === edited[edited.length - 1 - suffix]) suffix++;
    const shared = prefix + suffix;
    if (shared === base.length || shared >= Math.max(4, Math.ceil(base.length * 0.5))) {
      const value = edited.slice(prefix, edited.length - suffix).trim();
      if (!best || shared > best.removed) best = { removed: shared, value };
    }
  }
  return best ? best.value : trimmed;
}

/** What this person wrote and the server does not have, with the server's prior text removed. */
export function unsavedWords({ dirty, title, body, note }: Pick<Draft, 'dirty' | 'title' | 'body' | 'note'>): string {
  if (!dirty) return '';
  const baseParagraphs = paragraphs(note.bodyJson);
  const known = new Set(baseParagraphs);
  const titlePart = title === note.title ? [] : [addedOnly(title, [note.title])].filter(Boolean);
  const bodyParts = paragraphs(body)
    .filter(text => text.trim() && !known.has(text))
    .map(text => addedOnly(text, baseParagraphs))
    .filter(Boolean);
  return [...titlePart, ...bodyParts].join('\n');
}
