// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import type { JSONContent } from '@tiptap/core';
import type { Editor } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNoteAccess, mountNoteCoreGui, type MountedNoteGui, type NoteCoreApi, type NoteDocumentAssistantContext } from './index';

const savedBody: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Initial body' }] }] };

function makeApi(bodyJson: JSONContent = savedBody, title = 'Architecture'): NoteCoreApi {
  let uploads = 0;
  return {
    spaces: vi.fn().mockResolvedValue([{ id: 'space-1', name: 'Workspace', myRole: 'OWNER' }]),
    tree: vi.fn().mockResolvedValue({ items: [{ id: 'note-1', spaceId: 'space-1', title, visibility: 'SPACE', hasChildren: false }], nextCursor: null }),
    ancestors: vi.fn().mockResolvedValue([]),
    note: vi.fn().mockImplementation(async () => ({ id: 'note-1', spaceId: 'space-1', title, bodyJson: structuredClone(bodyJson), visibility: 'SPACE', revision: 2, canEdit: true, updatedAt: '2026-12-13T00:00:00Z' })),
    findNotes: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    save: vi.fn().mockImplementation(async (_id: string, input: { title: string; bodyJson: JSONContent }) => ({ id: 'note-1', spaceId: 'space-1', title: input.title, bodyJson: input.bodyJson, visibility: 'SPACE', revision: 3, canEdit: true, updatedAt: '2026-12-13T00:00:00Z' })),
    move: vi.fn(),
    history: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    restore: vi.fn(),
    comments: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    comment: vi.fn(),
    properties: vi.fn().mockResolvedValue([]),
    setProperties: vi.fn(),
    deleteProperty: vi.fn(),
    files: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    upload: vi.fn().mockImplementation(async (_id: string, file: File) => ({ attachmentId: `upload-${++uploads}`, revision: 1, name: file.name, mimeType: file.type })),
    attachment: vi.fn().mockResolvedValue(new Blob(['graph TD\n  A --> B'], { type: 'text/plain' })),
  };
}

let mounted: MountedNoteGui | undefined;
async function mount(api: NoteCoreApi) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let context: NoteDocumentAssistantContext | undefined;
  mounted = mountNoteCoreGui(container, {
    api,
    locale: 'en-US',
    appearance: { chrome: 'embedded', colorScheme: 'light' },
    host: { access: createNoteAccess(), destinations: {} },
    assistant: { mountDocumentAssistant(slot, value) { context = value; slot.textContent = 'Host panel'; return () => { slot.textContent = ''; }; } },
  });
  await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
  fireEvent.click(await screen.findByRole('button', { name: 'AI assistant' }));
  await waitFor(() => expect(context).toBeDefined());
  const body = await waitFor(() => { const element = document.querySelector<HTMLElement & { editor?: Editor }>('[data-note-editor="body"]'); expect(element?.editor).toBeDefined(); return element!; });
  return { context: context!, editor: body.editor! };
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.history.replaceState(null, '', '/notes?space=space-1&note=note-1');
});

afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear();
});

const newBody: JSONContent = { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Rewritten' }] }] };

describe('assistant patch application', () => {
  it('reverts the title and body of one applied patch with a single undo and restores both on redo', async () => {
    const api = makeApi();
    const { context, editor } = await mount(api);
    await act(async () => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' typed'); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));

    expect(await act(() => context.applyPatch({ title: 'AI title', body: newBody }))).toBe(true);
    await waitFor(() => expect(mounted!.getActiveDraft()?.title).toBe('AI title'));

    await act(async () => { editor.commands.undo(); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.title).toBe('Architecture'));
    expect(editor.getText()).toBe('Initial body typed');

    await act(async () => { editor.commands.redo(); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.title).toBe('AI title'));
    expect(editor.getText()).toContain('Rewritten');
  });

  it('reverts a title-only patch with one undo and leaves the note clean again', async () => {
    const { context, editor } = await mount(makeApi());
    expect(await act(() => context.applyPatch({ title: 'Only the title' }))).toBe(true);
    await waitFor(() => expect(mounted!.getActiveDraft()).toMatchObject({ title: 'Only the title', dirty: true }));
    await act(async () => { editor.commands.undo(); });
    await waitFor(() => expect(mounted!.getActiveDraft()).toMatchObject({ title: 'Architecture', dirty: false }));
  });

  it.each([
    ['a paragraph without attributes', { type: 'doc', content: [{ type: 'paragraph' }] }],
    ['a paragraph with empty content', { type: 'doc', content: [{ type: 'paragraph', content: [] }] }],
    ['a table without default cell attributes', { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell' }] }] }] }] }] }],
    ['a diagram without a source attribute', { type: 'doc', content: [{ type: 'mermaid', attrs: { fileId: 'file-1' } }, { type: 'paragraph' }] }],
  ])('is clean again when a patch restores the saved document exactly (%s)', async (_name, stored) => {
    const { context, editor } = await mount(makeApi(stored as JSONContent, 'Untitled page'));
    const before = mounted!.getActiveDraft()!;
    expect(before.dirty).toBe(false);
    expect(await act(() => context.applyPatch({ title: 'Weekly meeting', body: newBody }))).toBe(true);
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));
    expect(await act(() => context.applyPatch({ title: before.title, body: before.body }))).toBe(true);
    await waitFor(() => expect(mounted!.getActiveDraft()).toMatchObject({ title: 'Untitled page', dirty: false }));
    expect(editor.getJSON().content!.slice(0, before.body.content!.length)).toEqual(before.body.content);
  });

  it('refuses an invalid patch before uploading anything and names the rule and the node', async () => {
    const api = makeApi();
    const { context } = await mount(api);
    const result = await act(() => context.applyPatchWithResult({
      body: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'mermaid', attrs: { source: 'graph TD; A-->B' } }, { type: 'video', attrs: { src: 'x' } }] },
      diagrams: [{ kind: 'mermaid', source: 'graph TD; A-->B' }],
    }));
    expect(result).toEqual({ applied: false, uploadedFileIds: [], refusal: expect.objectContaining({ code: 'INVALID_DOCUMENT', path: [2], nodeType: 'video' }) });
    expect(api.upload).not.toHaveBeenCalled();
    expect(await act(() => context.applyPatch({ body: { type: 'doc', content: [{ type: 'video' }] }, diagrams: [{ kind: 'mermaid', source: 'graph TD; A-->B' }] }))).toBe(false);
    expect(api.upload).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown diagram kind', { diagrams: [{ kind: 'plantuml', source: 'x' }] }, { code: 'INVALID_DIAGRAM', diagramIndex: 0 }],
    ['an empty diagram source', { diagrams: [{ kind: 'mermaid', source: '  ' }] }, { code: 'INVALID_DIAGRAM', diagramIndex: 0 }],
    ['a negative replace index', { diagrams: [{ kind: 'mermaid', source: 'graph TD; A-->B', replaceIndex: -1 }] }, { code: 'INVALID_DIAGRAM', diagramIndex: 0 }],
    ['an unknown attribute', { body: { type: 'doc', content: [{ type: 'paragraph', attrs: { color: 'red' } }] } }, { code: 'INVALID_DOCUMENT', path: [0], nodeType: 'paragraph', attribute: 'color' }],
    ['an image without a file', { body: { type: 'doc', content: [{ type: 'paragraph' }, { type: 'image', attrs: { fileId: null } }] } }, { code: 'MISSING_FILE', path: [1], nodeType: 'image' }],
    ['an attachment without a file', { body: { type: 'doc', content: [{ type: 'attachment', attrs: { title: 'a.pdf' } }] } }, { code: 'MISSING_FILE', path: [0], nodeType: 'attachment' }],
    ['an ftp link', { body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: 'ftp://files.example.com' } }] }] }] } }, { code: 'UNSAFE_LINK', path: [0, 0], nodeType: 'text' }],
    ['a protocol-relative link', { body: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'link', attrs: { href: '//evil.example' } }] }] }] } }, { code: 'UNSAFE_LINK', path: [0, 0] }],
  ])('refuses %s with a machine-readable reason and uploads nothing', async (_name, patch, refusal) => {
    const api = makeApi();
    const { context } = await mount(api);
    const result = await act(() => context.applyPatchWithResult(patch as never));
    expect(result.applied).toBe(false);
    expect(result.refusal).toMatchObject(refusal);
    expect(typeof result.refusal?.message).toBe('string');
    expect(api.upload).not.toHaveBeenCalled();
    expect(mounted!.getActiveDraft()?.dirty).toBe(false);
  });

  it('refuses a read-only note with a reason', async () => {
    const api = makeApi();
    vi.mocked(api.note).mockImplementation(async () => ({ id: 'note-1', spaceId: 'space-1', title: 'Architecture', bodyJson: savedBody, visibility: 'SPACE', revision: 2, canEdit: false, updatedAt: '' }) as never);
    const { context } = await mount(api);
    expect(await act(() => context.applyPatchWithResult({ title: 'x' }))).toMatchObject({ applied: false, uploadedFileIds: [], refusal: { code: 'NOT_EDITABLE' } });
  });

  it('normalises a new scheme-less link and keeps an existing link exactly as it is', async () => {
    const stored: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'old', marks: [{ type: 'link', attrs: { href: 'legacy.example', title: null } }] }] }] };
    const { context, editor } = await mount(makeApi(stored));
    const body: JSONContent = { type: 'doc', content: [stored.content![0], { type: 'paragraph', content: [{ type: 'text', text: 'new', marks: [{ type: 'link', attrs: { href: 'example.com/path' } }] }] }] };
    expect(await act(() => context.applyPatchWithResult({ body }))).toEqual({ applied: true, uploadedFileIds: [] });
    const marks = editor.getJSON().content!.map(node => node.content![0].marks![0].attrs!.href);
    expect(marks).toEqual(['legacy.example', 'https://example.com/path']);
  });

  it('reports the uploads of an applied patch and of a patch that failed after an upload', async () => {
    const api = makeApi();
    const { context } = await mount(api);
    const applied = await act(() => context.applyPatchWithResult({ body: { type: 'doc', content: [{ type: 'mermaid', attrs: { source: 'graph TD; A-->B' } }] }, diagrams: [{ kind: 'mermaid', source: 'graph TD; A-->B' }] }));
    expect(applied).toEqual({ applied: true, uploadedFileIds: ['upload-1'] });

    vi.mocked(api.upload).mockResolvedValueOnce({ attachmentId: 'upload-2', revision: 1, name: 'a', mimeType: 'text/plain' } as never).mockRejectedValueOnce(new Error('Quota exceeded'));
    const failed = await act(() => context.applyPatchWithResult({ diagrams: [{ kind: 'mermaid', source: 'graph TD; C-->D' }, { kind: 'mermaid', source: 'graph TD; E-->F' }] }));
    expect(failed).toEqual({ applied: false, uploadedFileIds: ['upload-2'], refusal: expect.objectContaining({ code: 'UPLOAD_FAILED', diagramIndex: 1, message: 'Quota exceeded' }) });
  });

  it('binds each uploaded diagram to the node with the same source and never appends a node that is already in the body', async () => {
    const stored: JSONContent = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro' }] },
      { type: 'mermaid', attrs: { fileId: 'old-mermaid', source: 'graph TD; 빌드-->배포' } },
      { type: 'excalidraw', attrs: { fileId: 'old-excalidraw', source: null } },
      { type: 'paragraph', content: [{ type: 'text', text: 'Outro' }] },
    ] };
    const api = makeApi(stored);
    const { context, editor } = await mount(api);
    const translated = 'graph TD; Build-->Deploy';
    const drawio = '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/></root></mxGraphModel></diagram></mxfile>';
    const body: JSONContent = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Intro' }] },
      { type: 'mermaid', attrs: { fileId: 'old-mermaid', source: translated } },
      { type: 'excalidraw', attrs: { fileId: 'old-excalidraw', source: null } },
      { type: 'drawio', attrs: { source: drawio } },
      { type: 'paragraph', content: [{ type: 'text', text: 'Outro' }] },
    ] };
    const result = await act(() => context.applyPatchWithResult({ body, diagrams: [{ kind: 'mermaid', source: translated, replaceIndex: 1 }, { kind: 'drawio', source: drawio }] }));
    expect(result).toEqual({ applied: true, uploadedFileIds: ['upload-1', 'upload-2'] });
    expect(editor.getJSON().content!.map(node => [node.type, node.attrs?.fileId ?? null])).toEqual([
      ['paragraph', null], ['mermaid', 'upload-1'], ['excalidraw', 'old-excalidraw'], ['drawio', 'upload-2'], ['paragraph', null],
    ]);
    expect(editor.getJSON().content![1].attrs!.source).toBe(translated);
  });

  it('saves through the assistant context exactly once and reports whether it saved', async () => {
    const api = makeApi();
    const { context } = await mount(api);
    expect(await act(() => context.save())).toBe(false);
    expect(api.save).not.toHaveBeenCalled();
    await act(() => context.applyPatch({ title: 'Saved title' }));
    const [first, second] = await act(() => Promise.all([context.save(), context.save()]));
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(vi.mocked(api.save).mock.calls[0][1]).toMatchObject({ title: 'Saved title' });
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(false));
  });

  it('saves once on Ctrl+S pressed inside the host panel', async () => {
    const api = makeApi();
    const { context } = await mount(api);
    await act(() => context.applyPatch({ title: 'Saved from the panel' }));
    fireEvent.keyDown(screen.getByText('Host panel'), { key: 's', code: 'KeyS', ctrlKey: true });
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.save).mock.calls[0][1]).toMatchObject({ title: 'Saved from the panel' });
  });
});
