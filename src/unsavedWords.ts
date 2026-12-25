import type { JSONContent } from '@tiptap/core';
import type { Draft } from './paneState';

function paragraphs(node: JSONContent, found: string[] = []): string[] {
  const children = node.content ?? [];
  if (children.some(child => child.type === 'text')) found.push(children.map(child => child.type === 'hardBreak' ? '\n' : child.text ?? '').join(''));
  else for (const child of children) paragraphs(child, found);
  return found;
}

/** The paragraphs of a draft that this person wrote or changed. The text that the server already had is left out. */
export function unsavedWords({ dirty, title, body, note }: Pick<Draft, 'dirty' | 'title' | 'body' | 'note'>): string {
  if (!dirty) return '';
  const known = new Set(paragraphs(note.bodyJson));
  return [...(title === note.title ? [] : [title]), ...paragraphs(body).filter(text => text.trim() && !known.has(text))].join('\n');
}
