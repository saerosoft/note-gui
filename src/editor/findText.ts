import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

/** The place of a quoted text. White space does not count, because quotes come from the plain form of a note. */
export function findText(doc: ProseMirrorNode, quote: string): { from: number; to: number } | null {
  const wanted = quote.replace(/\s+/g, '').toLowerCase();
  if (!wanted) return null;
  let text = '';
  const positions: number[] = [];
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    for (let index = 0; index < node.text!.length; index++) {
      const letter = node.text![index].toLowerCase();
      // Some capital letters become two letters; the place stays one.
      for (const part of letter) if (!/\s/.test(part)) { text += part; for (let unit = 0; unit < part.length; unit++) positions.push(pos + index); }
    }
  });
  // A quote may be cut or contain marks of the plain form; its longest beginning that occurs still leads to the place.
  for (let length = wanted.length; length >= Math.min(wanted.length, 8); length = Math.floor(length / 2)) {
    const start = text.indexOf(wanted.slice(0, length));
    if (start >= 0) return { from: positions[start], to: positions[start + length - 1] + 1 };
  }
  return null;
}
