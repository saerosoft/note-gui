// @vitest-environment jsdom
import { useEffect } from 'react';
import { useAtomValue } from 'jotai';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeAutoSavePreference } from './draftCache';
import { api } from './api';
import { ApiError } from './access';
import { linkHref } from './docmost/safeLinkUrl';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
import { FullEditor } from './vendor/docmost/client/features/editor/full-editor';
import { pageEditorAtom } from './vendor/docmost/client/features/editor/atoms/editor-atoms';
import { createNoteAccess, mountNoteCoreGui, type MountedNoteGui, type NoteCoreApi, type NoteDocumentAssistantContext } from './index';

vi.mock('./docmost/excalidraw', async importOriginal => ({
  ...await importOriginal<typeof import('./docmost/excalidraw')>(),
  loadExcalidraw: vi.fn(async () => ({ loadFromBlob: async () => ({ elements: [], appState: {}, files: {} }), Excalidraw: () => null, serializeAsJSON: () => '{}', languages: [] })),
  renderExcalidrawPreview: vi.fn(async () => ({ svg: '', empty: true, omittedExternalMedia: false })),
}));

let captured: Editor | null = null;
function Capture() {
  const body = useAtomValue(pageEditorAtom);
  useEffect(() => { captured = body; }, [body]);
  return null;
}
function pasteHtml(editor: Editor, html: string) {
  act(() => { editor.commands.focus('end'); });
  fireEvent.paste(editor.view.dom, { clipboardData: { types: ['text/html', 'text/plain'], files: [], items: [], getData: (type: string) => type === 'text/html' ? html : '' } });
}
function editorPage(content: JSONContent, onChange = vi.fn()) {
  return <DocmostPaneProvider><section className="pane" aria-label="pane">
    <FullEditor showToolbar api={api} pageId="note" title="Title" content={content} editable onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()}/>
    <Capture/>
  </section></DocmostPaneProvider>;
}
async function renderEditor(content: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original body' }] }] }) {
  render(editorPage(content));
  return waitFor(() => { expect(captured).toBeTruthy(); return captured!; });
}

const savedBody: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Initial body' }] }] };
function makeApi(bodyJson: JSONContent = savedBody): NoteCoreApi {
  return {
    spaces: vi.fn().mockResolvedValue([{ id: 'space-1', name: 'Workspace', myRole: 'OWNER' }]),
    tree: vi.fn().mockResolvedValue({ items: [{ id: 'note-1', spaceId: 'space-1', title: 'Architecture', visibility: 'SPACE', hasChildren: false }], nextCursor: null }),
    ancestors: vi.fn().mockResolvedValue([]),
    note: vi.fn().mockImplementation(async () => ({ id: 'note-1', spaceId: 'space-1', title: 'Architecture', bodyJson: structuredClone(bodyJson), visibility: 'SPACE', revision: 2, canEdit: true, updatedAt: '' })),
    findNotes: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    save: vi.fn(),
    move: vi.fn(),
    history: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    restore: vi.fn(),
    comments: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    comment: vi.fn(),
    properties: vi.fn().mockResolvedValue([]),
    setProperties: vi.fn(),
    deleteProperty: vi.fn(),
    files: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    upload: vi.fn(),
    attachment: vi.fn().mockResolvedValue(new Blob(['graph TD\n  A --> B'], { type: 'text/plain' })),
  };
}
let mounted: MountedNoteGui | undefined;
async function mountGui(noteApi: NoteCoreApi, locale: 'ko-KR' | 'en-US' = 'ko-KR') {
  const container = document.createElement('div');
  document.body.appendChild(container);
  let context: NoteDocumentAssistantContext | undefined;
  const access = createNoteAccess();
  mounted = mountNoteCoreGui(container, {
    api: noteApi, locale,
    appearance: { chrome: 'embedded', colorScheme: 'light' },
    host: { access, destinations: {} },
    assistant: { mountDocumentAssistant(slot, value) { context = value; slot.textContent = 'Host panel'; return () => { slot.textContent = ''; }; } },
  });
  await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
  const body = await waitFor(() => { const element = document.querySelector<HTMLElement & { editor?: Editor }>('[data-note-editor="body"]'); expect(element?.editor).toBeDefined(); return element!; });
  return { editor: body.editor!, context: () => context, access };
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
  mounted?.unmount(); mounted = undefined; captured = null;
  cleanup(); vi.unstubAllGlobals(); document.body.innerHTML = ''; localStorage.clear(); writeAutoSavePreference({ enabled: false });
});

describe('editor link rule', () => {
  it.each([
    ['https://example.com/a', 'https://example.com/a'],
    ['http://example.com', 'http://example.com/'],
    ['example.com/path', 'https://example.com/path'],
    ['mailto:team@example.com', 'mailto:team@example.com'],
    ['tel:+82-2-123-4567', 'tel:+82-2-123-4567'],
    ['/docs/start', '/docs/start'],
    ['#section-2', '#section-2'],
  ])('stores %s as %s', (input, stored) => expect(linkHref(input)).toBe(stored));

  it.each(['ftp://files.example.com', 'ftps://files.example.com', 'sms:+8210', 'callto:alice', 'cid:part1', 'xmpp:alice@example.com', '//evil.example/x', 'javascript:alert(1)', 'https://user:pw@example.com', './relative', '../relative', 'https://./relative', 'http://../relative', 'http://.', 'https://..'])('refuses %s', input => expect(linkHref(input)).toBeNull());

  it('keeps pasted web, email and phone links and drops refused link schemes from pasted HTML', async () => {
    const editor = await renderEditor();
    pasteHtml(editor, '<p><a href="https://example.com/path">a</a> <a href="ftp://files.example.com">b</a> <a href="//evil.example">c</a> <a href="tel:123">d</a> <a href="mailto:team@example.com">e</a></p>');
    const hrefs = editor.getJSON().content!.flatMap(block => block.content ?? []).flatMap(node => node.marks?.map(mark => mark.attrs!.href) ?? []);
    expect(hrefs).toEqual(['https://example.com/path', 'tel:123', 'mailto:team@example.com']);
  });

  it('refuses the same schemes when a link is set from the editor', async () => {
    const editor = await renderEditor();
    act(() => { editor.commands.setTextSelection({ from: 1, to: 9 }); });
    expect(editor.commands.setLink({ href: 'ftp://files.example.com' })).toBe(false);
    expect(editor.commands.setLink({ href: './relative' })).toBe(false);
    expect(editor.commands.setLink({ href: '../relative' })).toBe(false);
    expect(editor.commands.setLink({ href: '/docs/start' })).toBe(true);
  });
});

describe('image and attachment blocks without a file', () => {
  it('leaves pasted images that are not uploaded files out and says so', async () => {
    const editor = await renderEditor();
    pasteHtml(editor, '<p>before</p><img src="https://example.com/a.png"><p>after</p>');
    expect(editor.getJSON().content!.some(node => node.type === 'image')).toBe(false);
    expect(editor.getText()).toContain('after');
    expect(await screen.findByText('업로드된 파일이 아닌 붙여 넣은 이미지·파일 1개는 넣지 않았습니다. 미디어 삽입으로 추가해 주세요.')).toBeTruthy();
  });

  it('removes image and attachment blocks without a file before saving and says so', async () => {
    const noteApi = makeApi();
    vi.mocked(noteApi.files).mockResolvedValue({ items: [{ id: 'file-1' }], nextCursor: null } as never);
    vi.mocked(noteApi.save).mockImplementation(async (_id, input) => ({ id: 'note-1', spaceId: 'space-1', title: input.title, bodyJson: input.bodyJson, visibility: 'SPACE', revision: 3, canEdit: true, updatedAt: '' }) as never);
    const { editor } = await mountGui(noteApi);
    act(() => { editor.commands.insertContentAt(editor.state.doc.content.size, [{ type: 'image', attrs: { fileId: null } }, { type: 'attachment', attrs: { fileId: 'file-1', title: 'kept.pdf' } }, { type: 'attachment', attrs: { title: 'lost.pdf' } }]); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(noteApi.save).toHaveBeenCalledTimes(1));
    const types = vi.mocked(noteApi.save).mock.calls[0][1].bodyJson.content!.map(node => [node.type, node.attrs?.fileId ?? null]);
    expect(types).not.toContainEqual(['image', null]);
    expect(types).not.toContainEqual(['attachment', null]);
    expect(types).toContainEqual(['attachment', 'file-1']);
    expect(await screen.findByText('업로드된 파일이 없는 이미지·파일 블록 2개를 빼고 저장했습니다.')).toBeTruthy();
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(false));
  });
});

describe('selection on touch devices', () => {
  it('takes over a native selection made while the editor has no focus and enables copy in the editor menu', async () => {
    const editor = await renderEditor();
    const text = editor.view.dom.querySelector('p')!.firstChild!;
    act(() => { document.getSelection()!.setBaseAndExtent(text, 0, text, 8); document.dispatchEvent(new Event('selectionchange')); });
    expect(editor.state.selection).toMatchObject({ from: 1, to: 9 });
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('Original');
    act(() => { editor.commands.setTextSelection(3); });
    act(() => { document.getSelection()!.setBaseAndExtent(text, 9, text, 13); });
    fireEvent.contextMenu(editor.view.dom, { clientX: 100, clientY: 100 });
    const menu = await screen.findByRole('menu', { name: '편집기 작업' });
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('body');
    expect(within(menu).getByRole('menuitem', { name: '복사' }).hasAttribute('disabled')).toBe(false);
  });
});

describe('dirty state on open', () => {
  it.each([
    ['a table', { type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'cell' }] }] }] }] }] }],
    ['a diagram', { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }, { type: 'mermaid', attrs: { fileId: 'file-1' } }] }],
  ])('opens a note that ends with %s as saved, also after the editor adds its trailing paragraph', async (_name, body) => {
    const { editor } = await mountGui(makeApi(body as JSONContent));
    act(() => { editor.commands.setTextSelection(2); editor.commands.focus(); });
    await waitFor(() => expect(editor.getJSON().content!.at(-1)!.type).toBe('paragraph'));
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(mounted!.getActiveDraft()?.dirty).toBe(false);
    expect(screen.queryByText(/저장하지 않은 변경/)).toBeNull();
  });
});

describe('aside', () => {
  it('names the open panel on its close button and returns the focus to the note body when it closes', async () => {
    await mountGui(makeApi());
    fireEvent.click(await screen.findByRole('button', { name: 'AI 작성 보조' }));
    const close = await screen.findByRole('button', { name: 'AI 작성 보조 닫기' });
    expect(screen.queryByRole('button', { name: '노트 상세 닫기' })).toBeNull();
    fireEvent.click(close);
    await waitFor(() => expect(document.activeElement?.getAttribute('data-note-editor')).toBe('body'));
    fireEvent.click(screen.getByRole('button', { name: '댓글 및 노트 상세' }));
    expect(await screen.findByRole('button', { name: '노트 상세 닫기' })).toBeTruthy();
  });

  it('returns the focus to the note body when the host closes the panel through its context', async () => {
    const { context } = await mountGui(makeApi());
    fireEvent.click(await screen.findByRole('button', { name: 'AI 작성 보조' }));
    await waitFor(() => expect(context()).toBeDefined());
    act(() => context()!.close());
    await waitFor(() => expect(document.activeElement?.getAttribute('data-note-editor')).toBe('body'));
  });
});

describe('note-level access loss', () => {
  it('takes the note away and offers the unsaved words when saving finds the note gone', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const noteApi = makeApi();
    vi.mocked(noteApi.save).mockRejectedValue(new ApiError('요청한 정보를 찾을 수 없습니다.', 'NOT_FOUND'));
    const { editor } = await mountGui(noteApi);
    vi.mocked(noteApi.note).mockRejectedValue(new ApiError('요청한 정보를 찾을 수 없습니다.', 'NOT_FOUND'));
    act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' unsaved words'); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    const place = (await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).parentElement!;
    expect(place.textContent).toContain('나가기 전에 복사해 두세요');
    expect(place.textContent).toContain('unsaved words');
    expect(place.textContent).not.toContain('Initial body');
    expect(screen.queryByText(/로그인 또는 워크스페이스 접근 권한/)).toBeNull();
    expect(screen.queryByDisplayValue('Architecture')).toBeNull();
    expect(document.querySelector('[data-note-editor="body"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '저장하지 않은 내용 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('unsaved words'));
    expect(await screen.findByText('저장하지 않은 내용을 복사했습니다.')).toBeTruthy();
  });

  it('takes a note with unsaved changes away and keeps the words when a reload finds it gone', async () => {
    const noteApi = makeApi();
    const { editor, access } = await mountGui(noteApi);
    act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' unsaved words'); });
    await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));
    vi.mocked(noteApi.note).mockRejectedValue(new ApiError('요청한 정보를 찾을 수 없습니다.', 'NOT_FOUND'));
    await act(async () => { await expect(access.refresh()).rejects.toMatchObject({ code: 'NOT_FOUND' }); });
    const place = (await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).parentElement!;
    expect(mounted!.getActiveDraft()).toBeNull();
    expect(place.textContent).toContain('unsaved words');
    expect(screen.getByRole('button', { name: '저장하지 않은 내용 복사' })).toBeTruthy();
  });

  it('shows the same note-level message when the host reports that this note is no longer reachable', async () => {
    const { editor, context } = await mountGui(makeApi());
    fireEvent.click(await screen.findByRole('button', { name: 'AI 작성 보조' }));
    await waitFor(() => expect(context()).toBeDefined());
    const slot = context()!;
    act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' draft'); });
    act(() => slot.reportNoteAccessLost());
    expect(await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '저장하지 않은 내용 복사' })).toBeTruthy();
    expect(await slot.applyPatchWithResult({ title: 'x' })).toMatchObject({ applied: false, refusal: { code: 'NOT_EDITABLE' } });
  });

  it('preserves only the user unsaved words and strips server text when workspace access is revoked', async () => {
    const { editor, access } = await mountGui(makeApi());
    const events: { noteId: string; words?: string }[] = [];
    const onEnded = (event: Event) => {
      events.push((event as CustomEvent<{ noteId: string; words?: string }>).detail);
    };
    window.addEventListener('note-access-ended', onEnded);
    try {
      act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, ' only my draft'); });
      await waitFor(() => expect(mounted!.getActiveDraft()?.dirty).toBe(true));
      act(() => access.revoke());
      expect(mounted!.unsavedWords()).toBe('only my draft');
      expect(mounted!.unsavedWords()).not.toContain('Initial body');
      expect(events.at(-1)?.words).toBe('only my draft');
      expect(document.querySelector('[data-note-editor="body"]')).toBeNull();
    } finally {
      window.removeEventListener('note-access-ended', onEnded);
    }
  });
});

describe('diagram slash inserts', () => {
  it.each([
    ['mermaid', 'Mermaid 닫기'],
    ['drawio', '그림 그리기 닫기'],
    ['excalidraw', '취소'],
  ])('opens the %s editor at once and removes the empty block when it is closed without saving', async (kind, closeName) => {
    const editor = await renderEditor();
    act(() => { editor.commands.clearContent(); editor.commands.focus(); editor.commands.insertContent(`/${kind}`); });
    await screen.findByRole('listbox', { name: '슬래시 명령어' });
    act(() => editor.view.focus());
    fireEvent.keyDown(editor.view.dom, { key: 'Enter' });
    const close = await screen.findByRole('button', { name: closeName }, { timeout: 5000 });
    expect(editor.getJSON().content!.map(node => node.type)).toContain(kind);
    fireEvent.click(close);
    await waitFor(() => expect(editor.getJSON().content!.map(node => node.type)).not.toContain(kind));
  });

  it('keeps a diagram that was inserted another way when its editor closes without saving, and names Draw.io in Korean', async () => {
    const editor = await renderEditor({ type: 'doc', content: [{ type: 'drawio' }, { type: 'paragraph' }] });
    expect(await screen.findByText('Draw.io 다이어그램을 편집하려면 더블 클릭하세요')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다이어그램 편집' }));
    fireEvent.click(await screen.findByRole('button', { name: '그림 그리기 닫기' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: '그림 그리기 닫기' })).toBeNull());
    expect(editor.getJSON().content!.map(node => node.type)).toContain('drawio');
  });
});

// These cases save by hand; automatic saving has its own.
beforeEach(() => { writeAutoSavePreference({ enabled: false }); });
