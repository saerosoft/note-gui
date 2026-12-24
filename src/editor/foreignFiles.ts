import type { Editor, JSONContent } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { diagramPayload } from '../docmost/diagramFiles';
import { ApiError } from '../access';
import type { NoteCoreApi } from '../model';
import { editDraft, type Draft } from '../paneState';
import { documentSchema } from './documentSchema';
import { COMPLETE_CHANGE } from './insertFiles';

const DRAWINGS = ['mermaid', 'excalidraw', 'drawio'];
const FILES = ['image', 'attachment', ...DRAWINGS];
const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const fileOf = (node: JSONContent) => node.type && FILES.includes(node.type) && typeof node.attrs?.fileId === 'string' && node.attrs.fileId ? node.attrs.fileId : null;

/** The files that the text shows, each with the first block that shows it. */
export function filesOf(body: JSONContent, found = new Map<string, JSONContent>()): Map<string, JSONContent> {
  const id = fileOf(body);
  if (id && !found.has(id)) found.set(id, body);
  body.content?.forEach(child => filesOf(child, found));
  return found;
}

/** Puts other files in the place of these; a block whose file is null is left out. */
export function replaceFiles<T extends Transform>(tr: T, files: ReadonlyMap<string, string | null>): T {
  const blocks: { pos: number; node: ProseMirrorNode; file: string | null }[] = [];
  tr.doc.descendants((node, pos) => {
    const file = FILES.includes(node.type.name) ? files.get(String(node.attrs.fileId)) : undefined;
    if (file !== undefined) blocks.push({ pos, node, file });
  });
  for (const { pos, node, file } of blocks.reverse()) {
    if (file) tr.setNodeMarkup(pos, undefined, { ...node.attrs, fileId: file }, node.marks);
    else tr.delete(pos, pos + node.nodeSize);
  }
  return tr;
}

export function withFiles(body: JSONContent, files: ReadonlyMap<string, string | null>): JSONContent {
  return replaceFiles(new Transform(documentSchema().nodeFromJSON(body)), files).doc.toJSON() as JSONContent;
}

/** Stores the file of a block from another note at this note. The server lets only somebody read it who may read that note. */
export async function copyFile(api: Pick<NoteCoreApi, 'attachment' | 'foreignAttachment' | 'upload'>, noteId: string, block: JSONContent): Promise<string> {
  const id = String(block.attrs?.fileId), blob = await (api.foreignAttachment?.(id) ?? api.attachment(id, 1)), type = blob.type.split(';')[0].trim();
  if (DRAWINGS.includes(block.type!)) return (await api.upload(noteId, diagramPayload(block.type!, await blob.text()))).attachmentId;
  const name = String(block.attrs?.title || block.attrs?.alt || (block.type === 'image' ? 'image' : 'file')).slice(0, 200);
  const extension = block.type === 'image' && !/\.\w{2,5}$/.test(name) ? EXTENSIONS[type] : undefined;
  return (await api.upload(noteId, new File([blob], extension ? `${name}.${extension}` : name, { type }))).attachmentId;
}

interface Host {
  api: () => NoteCoreApi;
  draft: (id: string) => Draft | undefined;
  update: (id: string, change: (draft: Draft) => Draft) => void;
  editor: (id: string) => Editor | null;
  /** The id under which the server knows the note; a new note is saved first. */
  known: (id: string) => Promise<string>;
  /** The name of a note here, which stays when a new note gets its id. */
  key: (id: string) => string;
  onLeftOut: (count: number) => void;
}
// The answer was lost, or belongs to rights that changed meanwhile; it says nothing about the file.
const LATER = ['NETWORK', 'STALE_ACCESS'];
const add = <T>(values: Map<string, T>, key: string, create: () => T) => { const value = values.get(key) ?? create(); values.set(key, value); return value; };

/**
 * Files, pictures and drawings that were pasted from another note. The server stores them at this note as well, because a note may
 * only show its own files. Until that is done the rest of the note is saved without them.
 */
export class ForeignFiles {
  #own = new Map<string, Set<string>>();
  #copies = new Map<string, Map<string, string>>();
  #jobs = new Map<string, Promise<void>>();
  constructor(readonly host: Host) {}

  #ownOf(id: string) { return add(this.#own, this.host.key(id), () => new Set<string>()); }
  uploaded(id: string, fileId: string) { this.#ownOf(id).add(fileId); }
  erased(id: string, fileId: string) { this.#ownOf(id).delete(fileId); }

  /** The files in the text of this note that are not known to be its own. */
  in(id: string): string[] {
    const draft = this.host.draft(id);
    if (!draft) return [];
    const own = this.#ownOf(id);
    for (const file of filesOf(draft.note.bodyJson).keys()) own.add(file);
    return [...filesOf(draft.body).keys()].filter(file => !own.has(file));
  }
  /** What can be saved now. */
  without(id: string, body: JSONContent): JSONContent {
    const files = this.in(id);
    return files.length ? withFiles(body, new Map(files.map(file => [file, null]))) : body;
  }
  adopt(id: string): Promise<void> {
    const key = this.host.key(id), running = this.#jobs.get(key);
    if (running) return running;
    if (!this.host.draft(id)?.note.canEdit || !this.in(id).length) return Promise.resolve();
    const job = this.#adopt(id).finally(() => this.#jobs.delete(key));
    this.#jobs.set(key, job);
    return job;
  }

  async #adopt(from: string) {
    const announce = (fileId: string) => window.dispatchEvent(new CustomEvent('note-attachment-added', { detail: { fileId } }));
    this.in(from).forEach(announce);
    let id: string;
    try {
      id = await this.host.known(from);
      // The text may hold files of this note that its saved version does not show, such as those of a draft that was kept here.
      for (let cursor: string | null = null, pages = 0; pages < 40; pages++) {
        const page = await this.host.api().files(id, cursor);
        for (const file of page.items) this.uploaded(id, file.id);
        if (page.nextCursor == null) break;
        cursor = page.nextCursor;
      }
    } catch { return; }
    const copies = add(this.#copies, this.host.key(id), () => new Map<string, string>()), late = new Set<string>();
    for (;;) {
      const open = this.in(id).filter(file => !late.has(file));
      if (!open.length) return;
      const files = new Map<string, string | null>();
      for (const file of open) {
        const copy = copies.get(file), block = filesOf(this.host.draft(id)!.body).get(file);
        if (copy && this.#ownOf(id).has(copy)) { files.set(file, copy); continue; }
        if (!block) continue;
        try {
          const stored = await copyFile(this.host.api(), id, block);
          this.uploaded(id, stored); copies.set(file, stored); announce(stored); files.set(file, stored);
        } catch (failure) {
          if (failure instanceof ApiError && LATER.includes(failure.code)) late.add(file); else files.set(file, null);
        }
      }
      if (!this.host.draft(id)) return;
      if (files.size) this.#put(id, files);
      const left = [...files.values()].filter(file => file === null).length;
      if (left) this.host.onLeftOut(left);
    }
  }
  #put(id: string, files: ReadonlyMap<string, string | null>) {
    const editor = this.host.editor(id);
    if (!editor) { this.host.update(id, draft => editDraft(draft, { body: withFiles(draft.body, files) })); return; }
    const tr = replaceFiles(editor.state.tr, files);
    if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(COMPLETE_CHANGE, true));
  }
}
