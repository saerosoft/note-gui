import { getSchema } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import { editorExtensions } from './extensions';

let schema: Schema | undefined;
/** The note body schema, for work outside a mounted editor. */
export function documentSchema(): Schema {
  return schema ??= getSchema(editorExtensions());
}
