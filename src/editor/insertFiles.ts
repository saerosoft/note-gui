import type { Editor, JSONContent } from '@tiptap/core';
import { Extension } from '@tiptap/core';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { dropPoint } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';

const IMAGES = ['image/png', 'image/jpeg', 'image/webp'];

type Change = { add: { id: symbol; pos: number; name: string } } | { remove: symbol };
/** Marks a change that no further typing follows, so it is saved at once. */
export const COMPLETE_CHANGE = 'completeChange';
const uploads = new PluginKey<DecorationSet>('fileUploads');

function uploadingLine(name: string) {
  const line = document.createElement('div');
  line.className = 'note-uploading';
  line.setAttribute('role', 'status');
  line.textContent = name;
  return line;
}

/** Marks the places where files arrive. The marks move with the text around them and are not part of the note. */
export const UploadPlaces = Extension.create({
  name: 'uploadPlaces',
  addProseMirrorPlugins: () => [new Plugin<DecorationSet>({
    key: uploads,
    state: {
      init: () => DecorationSet.empty,
      apply(tr, places) {
        const next = places.map(tr.mapping, tr.doc), change = tr.getMeta(uploads) as Change | undefined;
        if (!change) return next;
        if ('add' in change) return next.add(tr.doc, [Decoration.widget(change.add.pos, () => uploadingLine(change.add.name), { id: change.add.id, side: 1 })]);
        return next.remove(next.find(undefined, undefined, spec => spec.id === change.remove));
      },
    },
    props: { decorations: state => uploads.getState(state) },
  })],
});

const fileSlice = (view: EditorView) => new Slice(Fragment.from(view.state.schema.nodes.attachment.create()), 0, 0);

/** The gap between two blocks where a file lands that is dropped here. */
export function fileDropPoint(view: EditorView, event: { clientX: number; clientY: number }): number {
  const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
  return at ? dropPoint(view.state.doc, at.pos, fileSlice(view)) ?? view.state.doc.content.size : view.state.doc.content.size;
}

const dragged = new WeakSet<Slice>();
/** Lets the line between the blocks follow a dragged file as it follows a dragged block. */
export function showFileDropPlace(view: EditorView, event: DragEvent) {
  const ours = view.dragging && dragged.has(view.dragging.slice);
  if (event.type === 'dragover' && event.dataTransfer?.types.includes('Files')) {
    if (ours) return;
    const slice = fileSlice(view);
    dragged.add(slice);
    view.dragging = { slice, move: false };
  } else if (ours && (event.type === 'dragover' || !(event.relatedTarget instanceof Node && view.dom.contains(event.relatedTarget)))) view.dragging = null;
}

/** Files of a paste; none when the clipboard also holds text, as office programs add a picture of it. */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = [...data?.files ?? []];
  if (!files.length) return [];
  const html = data!.getData('text/html');
  const text = html ? new DOMParser().parseFromString(html, 'text/html').body.textContent : data!.getData('text/plain');
  return text?.trim() ? [] : files;
}

export interface FileUpload {
  upload: (file: File) => Promise<{ attachmentId: string }>;
  /** False when the right to the note went away meanwhile. */
  wanted: () => boolean;
  onUploaded?: (attachmentId: string) => void;
  /** A refused file is reported by name and does not stop the files after it. */
  onRefused: (messages: string[]) => void;
  uploading: (name: string) => string;
}

/** Uploads the files one after another and puts each at the place, also when the text around it changes meanwhile. */
export async function insertFiles(editor: Editor, files: File[], pos: number | null, { upload, wanted, onUploaded, onRefused, uploading }: FileUpload) {
  const { $to, to } = editor.state.selection;
  // Next to the block of the cursor; an empty line stays below the files, ready for the next words.
  const place = pos ?? ($to.depth === 1 && !$to.parent.content.size ? $to.before() : $to.depth ? $to.after(1) : to);
  const refused: string[] = [];
  const places = files.map(file => ({ file, id: Symbol(file.name) }));
  for (const { file, id } of places) editor.view.dispatch(editor.state.tr.setMeta(uploads, { add: { id, pos: place, name: uploading(file.name) } } satisfies Change));
  for (const { file, id } of places) {
    let fileId: string | undefined;
    try { fileId = (await upload(file)).attachmentId; } catch (failure) { refused.push(`${file.name}: ${(failure as Error).message}`); }
    if (editor.isDestroyed || !wanted()) return;
    const [mark] = uploads.getState(editor.state)?.find(undefined, undefined, spec => spec.id === id) ?? [];
    editor.view.dispatch(editor.state.tr.setMeta(uploads, { remove: id } satisfies Change));
    if (!fileId || !mark || !editor.isEditable) continue;
    onUploaded?.(fileId);
    const block: JSONContent = { type: IMAGES.includes(file.type) ? 'image' : 'attachment', attrs: { fileId, title: file.name, alt: file.name } };
    editor.view.dispatch(editor.state.tr.insert(mark.from, editor.schema.nodeFromJSON(block)).setMeta(COMPLETE_CHANGE, true));
  }
  const { doc, schema, tr } = editor.state;
  if (!doc.lastChild?.isTextblock) editor.view.dispatch(tr.insert(doc.content.size, schema.nodes.paragraph.create()));
  onRefused(refused);
}
