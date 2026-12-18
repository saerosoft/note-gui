import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Step, StepMap, StepResult, type Mappable } from '@tiptap/pm/transform';
import type { Transaction } from '@tiptap/pm/state';

/**
 * A body-editor step that carries a note title change. It leaves the document as it is, so a title
 * applied together with a body change lands in the same undo history entry, and undo/redo bring it back.
 */
export class NoteTitleStep extends Step {
  constructor(readonly before: string, readonly title: string) { super(); }
  apply(doc: ProseMirrorNode) { return StepResult.ok(doc); }
  invert() { return new NoteTitleStep(this.title, this.before); }
  map(_mapping: Mappable) { return this; }
  getMap() { return StepMap.empty; }
  merge(other: Step) { return other instanceof NoteTitleStep ? new NoteTitleStep(this.before, other.title) : null; }
  toJSON() { return { stepType: 'noteTitle', before: this.before, title: this.title }; }
  static fromJSON(_schema: unknown, json: { before: string; title: string }) { return new NoteTitleStep(json.before, json.title); }
}

try { Step.jsonID('noteTitle', NoteTitleStep); } catch { /* Registered by another copy of this module. */ }

/** The title a transaction leaves behind, or undefined when it carries no title step. */
export function titleOfTransaction(transaction: Transaction): string | undefined {
  let title: string | undefined;
  for (const step of transaction.steps) if (step instanceof NoteTitleStep) title = step.title;
  return title;
}
