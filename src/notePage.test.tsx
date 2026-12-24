// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './access';
import { createNoteAccess, mountNoteCoreGui, type MountedNoteGui, type Note, type NoteCoreApi, type SaveNote } from './index';

vi.mock('./docmost/excalidraw', async importOriginal => ({ ...await importOriginal<typeof import('./docmost/excalidraw')>(), loadExcalidraw: vi.fn(), renderExcalidrawPreview: vi.fn() }));

const doc = (...paragraphs: string[]): JSONContent => ({ type: 'doc', content: paragraphs.map(text => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) })) });
const words = (body: JSONContent): string => [body.text ?? '', ...(body.content ?? []).map(words)].join(body.type === 'doc' ? '\n' : '').trim();

/** Notes as the real service keeps them: revisions, refused old revisions, and repeated keys that count once. */
class Server {
  notes = new Map<string, Note>();
  keys = new Map<string, Note>();
  requests: SaveNote[] = [];
  gate: Promise<void> | undefined;
  reading: Promise<void> | undefined;
  answer: 'ok' | 'offline' | 'lost' | 'forbidden' = 'ok';
  files: [string, string][] = [];
  constructor(...notes: [string, string, ...string[]][]) { for (const [id, title, ...text] of notes) this.notes.set(id, this.#note(id, title, doc(...text), 1)); }
  #note(id: string, title: string, bodyJson: JSONContent, revision: number): Note {
    return { id, spaceId: 'space', ownerId: 'me', title, bodyJson, visibility: 'SPACE', revision, canEdit: true, parentId: null, updatedAt: '2026-12-24T06:20:00Z', editorName: 'Kim' } as unknown as Note;
  }
  text(id: string) { return words(this.notes.get(id)!.bodyJson); }
  write(id: string, change: (note: Note) => Partial<Note>) { const note = this.notes.get(id)!; this.notes.set(id, { ...note, ...change(note), revision: note.revision + 1 }); }
  async save(id: string, input: SaveNote): Promise<Note> {
    this.requests.push(structuredClone(input));
    await this.gate;
    if (this.answer === 'offline') throw new ApiError('서버에 연결하지 못했습니다.', 'NETWORK');
    if (this.answer === 'forbidden') throw new ApiError('권한이 없습니다.', 'FORBIDDEN');
    const known = this.keys.get(input.idempotencyKey);
    const virtual = id.startsWith('new:');
    const target = virtual ? `real-${id.slice(4)}` : id;
    const before = this.notes.get(target);
    if (!known && !virtual && before!.revision !== input.expectedRevision) throw new ApiError('다른 변경이 먼저 저장되었습니다.', 'CONFLICT');
    const saved = known ?? this.#note(target, input.title, structuredClone(input.bodyJson), (before?.revision ?? 0) + 1);
    if (!known) { this.notes.set(target, saved); this.keys.set(input.idempotencyKey, saved); }
    if (this.answer === 'lost') throw new ApiError('서버 응답을 확인하지 못했습니다.', 'NETWORK');
    return structuredClone(saved);
  }
  api(): NoteCoreApi {
    const page = { items: [], nextCursor: null };
    return {
      spaces: async () => [{ id: 'space', name: 'Workspace', myRole: 'OWNER' }], tree: async () => page, ancestors: async () => [], findNotes: async () => [],
      note: async (id: string) => {
        if (id.startsWith('new:')) return this.#note(id, '', doc(''), 0);
        const note = this.notes.get(id);
        await this.reading;
        if (this.answer === 'offline') throw new ApiError('서버에 연결하지 못했습니다.', 'NETWORK');
        if (!note) throw new ApiError('찾을 수 없습니다.', 'NOT_FOUND');
        return structuredClone(this.answer === 'forbidden' ? { ...note, canEdit: false } : note);
      },
      save: (id: string, input: SaveNote) => this.save(id, input),
      create: vi.fn(), move: vi.fn(), history: async () => page, restore: vi.fn(), comments: async () => page, comment: vi.fn(),
      properties: async () => [], setProperties: vi.fn(), deleteProperty: vi.fn(), files: async () => page, attachment: async () => new Blob(['x']),
      upload: async (id: string, file: File) => { this.files.push([id, file.name]); return { attachmentId: `file-${this.files.length}`, revision: 1, name: file.name, mimeType: file.type }; },
    } as unknown as NoteCoreApi;
  }
}

type Options = Parameters<typeof mountNoteCoreGui>[1];
let mounted: MountedNoteGui | undefined;
let phone = false;
const editor = () => document.querySelector<HTMLElement & { editor: Editor }>('[data-note-editor="body"]')!.editor;
const type = (text: string) => act(() => { const { doc: body } = editor().state; editor().commands.insertContentAt(body.content.size - 1, text); });
const screenText = () => words(editor().getJSON());
const state = () => document.querySelector<HTMLElement>('.note-save-status')!.dataset.state;
const pass = (milliseconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(milliseconds); });
async function open(server: Server, noteId = 'a', options: Partial<Options> = {}, host: Partial<Options['host']> = {}) {
  const container = document.body.appendChild(document.createElement('div'));
  const onLocationChange = vi.fn();
  act(() => {
    mounted = mountNoteCoreGui(container, {
      api: server.api(), locale: 'ko-KR', location: { spaceId: 'space', noteId }, onLocationChange, userName: 'Me',
      appearance: { chrome: 'document', colorScheme: 'light', titlePlacement: 'header' }, host: { access: createNoteAccess(), destinations: {}, ...host }, ...options,
    });
  });
  await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe(noteId));
  await waitFor(() => expect(document.querySelector('[data-note-editor="body"]')).toBeTruthy());
  return onLocationChange;
}
async function close() { await act(async () => { mounted?.unmount(); mounted = undefined; }); document.body.innerHTML = ''; }
async function switchTo(noteId: string, tab: 'current' | 'new' = 'current') {
  await act(async () => { mounted!.openNote(noteId, { tab }); await vi.advanceTimersByTimeAsync(50); });
  await waitFor(() => expect(mounted!.getActiveDraft()?.noteId).toBe(noteId));
}

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  phone = false;
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn((query: string) => ({ matches: phone && query.includes('max-width'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(async () => { await close(); cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('no word is lost', () => {
  it('shows what somebody else saved also when the page was looked at a moment ago', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    await pass(1_000);
    server.write('a', () => ({ bodyJson: doc('One and more') }));
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    await pass(6_000);
    expect(screenText()).toBe('One and more');
  });

  it('on a slow network: letters typed while a save is under way stay and follow with the next one', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    type(' two');
    let answer!: () => void;
    server.gate = new Promise(resolve => { answer = resolve; });
    await pass(20_100);
    expect(server.requests).toHaveLength(1);
    type(' three');
    server.gate = undefined;
    await act(async () => { answer(); });
    await pass(100);
    expect(screenText()).toBe('One two three');
    await pass(20_100);
    expect(server.text('a')).toBe('One two three');
    await waitFor(() => expect(state()).toBe('saved'));
  });

  it('without a network: the state says so, the text survives a new start and is saved when the network is back', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    server.answer = 'offline';
    type(' offline words');
    await pass(20_100);
    expect(screen.getByRole('button', { name: '저장 안 됨 · 다시 시도' })).toBeTruthy();
    expect(mounted!.blocksLeaving()).toBe(true);
    await close();
    expect(server.text('a')).toBe('One');
    server.answer = 'ok';
    await open(server);
    expect(screenText()).toBe('One offline words');
    await pass(20_100);
    expect(server.text('a')).toBe('One offline words');
  });

  it('when the answer of a save gets lost: the same request is repeated and counts once', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    server.answer = 'lost';
    type(' two');
    await pass(20_100);
    type(' three');
    server.answer = 'ok';
    await act(async () => { window.dispatchEvent(new Event('online')); });
    await pass(20_100);
    expect(server.requests[1]).toEqual(server.requests[0]);
    expect(server.text('a')).toBe('One two three');
    expect(server.notes.get('a')!.revision).toBe(3);
  });

  it('when the tab is closed: the last letters are sent at once, and a refused send is made up for later', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    type(' last');
    expect(mounted!.blocksLeaving()).toBe(false);
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitFor(() => expect(server.text('a')).toBe('One last'));
    server.answer = 'offline';
    type(' words');
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await close();
    server.answer = 'ok';
    await open(server);
    expect(screenText()).toBe('One last words');
  });

  it('with a second device: both texts end up in the note, on the screen and on the server', async () => {
    const server = new Server(['a', 'Plan', 'First', 'Second']);
    await open(server);
    act(() => { editor().commands.insertContentAt(6, ' by me'); });
    server.write('a', () => ({ bodyJson: doc('First', 'Second by you', 'Third by you') }));
    await pass(20_100);
    await waitFor(() => expect(server.text('a')).toBe('First by me\nSecond by you\nThird by you'));
    expect(screenText()).toBe('First by me\nSecond by you\nThird by you');
    expect(await screen.findByText('다른 사람이 고친 내용을 이 글에 합쳤습니다.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('with the same paragraph changed twice: both versions stay and a sentence says so', async () => {
    const server = new Server(['a', 'Plan', 'We meet on Monday']);
    await open(server);
    act(() => { editor().commands.setContent(doc('We meet on Tuesday'), { emitUpdate: true }); });
    server.write('a', () => ({ bodyJson: doc('We meet on Friday') }));
    await pass(20_100);
    await waitFor(() => expect(server.text('a')).toContain('Tuesday'));
    expect(server.text('a')).toContain('Friday');
    expect(await screen.findByText(/다른 사람도 같은 문단을 고쳤습니다/)).toBeTruthy();
  });

  it('when the right to write is refused: the text stays, cannot be changed further and can be copied', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    type(' mine');
    server.answer = 'forbidden';
    await pass(20_100);
    expect(screenText()).toBe('One mine');
    expect(editor().isEditable).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: '저장하지 않은 내용 복사' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Plan\n\nOne mine'));
  });

  it('when another note is opened: the text is saved on the way, or the note comes back as a tab', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']);
    await open(server);
    type(' saved');
    await switchTo('b');
    await waitFor(() => expect(server.text('a')).toBe('One saved'));
    expect(screen.queryByRole('tab', { name: 'Plan' })).toBeNull();
    server.answer = 'forbidden';
    type(' refused');
    server.answer = 'ok';
    vi.spyOn(server, 'save').mockRejectedValueOnce(new ApiError('서버에 연결하지 못했습니다.', 'NETWORK'));
    await switchTo('a');
    expect(await screen.findByRole('tab', { name: 'Other' })).toBeTruthy();
    await pass(3_000);
    await waitFor(() => expect(server.text('b')).toBe('Two refused'));
  });

  it('in a new note: letters typed while it is being made go on under its real address', async () => {
    const server = new Server();
    const onLocationChange = await open(server, 'new:1');
    type('First');
    let answer!: () => void;
    server.gate = new Promise(resolve => { answer = resolve; });
    await pass(20_100);
    type(' words');
    const view = editor().view.dom;
    server.gate = undefined;
    await act(async () => { answer(); });
    await waitFor(() => expect(onLocationChange).toHaveBeenLastCalledWith({ spaceId: 'space', noteId: 'real-1', rightNoteId: null }));
    expect(editor().view.dom).toBe(view);
    await pass(20_100);
    expect(server.text('real-1')).toBe('First words');
    expect(server.notes.size).toBe(1);
  });
});

describe('the page of a note', () => {
  it('stays on the screen when it cannot be read again', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    server.answer = 'offline';
    await act(async () => { window.dispatchEvent(new Event('note-moved')); });
    await pass(10_000);
    expect(screenText()).toBe('One');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('still opens a note when the notes are read again meanwhile', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Notes', 'Two']);
    await open(server);
    let answer!: () => void;
    server.reading = new Promise(resolve => { answer = resolve; });
    act(() => { mounted!.openNote('b', { tab: 'new' }); });
    act(() => { window.dispatchEvent(new Event('note-moved')); });
    server.reading = undefined;
    await act(async () => { answer(); });
    await waitFor(() => expect(screenText()).toBe('Two'));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: /Notes.*닫기/ }).disabled).toBe(false));
  });

  it('leaves an empty new note alone', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server, 'new:1');
    await switchTo('a');
    await pass(30_000);
    expect(server.requests).toEqual([]);
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('puts the cursor into the title of a new note', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    await act(async () => { mounted!.openNote('new:2', { tab: 'current', focus: 'title' }); await vi.advanceTimersByTimeAsync(100); });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '페이지 제목' })));
  });

  it('keeps the cursor in the text when the first save gives a new note its address', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    const onLocationChange = await open(server);
    await act(async () => { mounted!.openNote('new:2', { tab: 'current', focus: 'title' }); await vi.advanceTimersByTimeAsync(100); });
    const title = screen.getByRole('textbox', { name: '페이지 제목' });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(document.querySelector('.note-save-status')).toBeNull();
    act(() => { fireEvent.change(title, { target: { value: 'Ideas' } }); fireEvent.keyDown(title, { key: 'Enter' }); });
    expect(document.activeElement).toBe(editor().view.dom);
    type('First');
    await pass(20_100);
    await waitFor(() => expect(onLocationChange).toHaveBeenLastCalledWith({ spaceId: 'space', noteId: 'real-2', rightNoteId: null }));
    act(() => { mounted!.openNote('real-2', { tab: 'current' }); });
    await pass(500);
    expect(document.activeElement).toBe(editor().view.dom);
  });

  it('takes the cursor out of the note that is left', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Notes', 'Two']);
    await open(server);
    act(() => { editor().view.focus(); });
    expect(document.activeElement).toBe(editor().view.dom);
    act(() => { mounted!.openNote('b', { tab: 'current' }); });
    expect(document.activeElement).toBe(document.body);
  });

  it('shows the row of tabs from the second one on, and never on the phone', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']);
    await open(server);
    expect(screen.queryByRole('tablist')).toBeNull();
    await switchTo('b', 'new');
    expect(within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Plan', 'Other']);
    await close();
    phone = true;
    await open(server);
    await switchTo('b', 'new');
    expect(screen.queryByRole('tablist')).toBeNull();
  });

  it('keeps the menu short, in groups, and offers the source code of the editor', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    const item = (id: string, label: string, more = {}) => ({ id, label, onSelect: vi.fn(), ...more });
    await open(server, 'a', {}, { noteActions: {
      onToggleFavorite: vi.fn(), onShare: vi.fn(),
      getExtraMenuItems: () => [item('find', 'Find', { icon: 'find', first: true }), item('trash', 'Trash', { icon: 'trash', tone: 'danger' }), item('sub', 'Subpage'), item('copy', 'Copy'), item('icon', 'Icon')],
    } });
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getAllByRole('menuitem').map(entry => entry.textContent)).toEqual(['Find', '즐겨찾기에 추가', 'Subpage', 'Copy', 'Icon', '인쇄·내보내기', 'Trash']);
    expect(within(menu).getByRole('link', { name: '편집기 소스 코드 (AGPL)' }).getAttribute('href')).toMatch(/source\.html$/);
  });

  it('keeps the menu of the phone at seven entries and puts the rest one step deeper', async () => {
    phone = true;
    const server = new Server(['a', 'Plan', 'One']);
    const item = (id: string, label: string, more = {}) => ({ id, label, onSelect: vi.fn(), ...more });
    await open(server, 'a', { assistant: { mountDocumentAssistant: () => () => {} } }, { noteActions: {
      onToggleFavorite: vi.fn(), onShare: vi.fn(),
      getExtraMenuItems: () => [item('find', 'Find', { icon: 'find', first: true }), item('sub', 'Subpage'), item('copy', 'Copy', { phone: 'more' }), item('icon', 'Icon', { phone: 'more' }), item('trash', 'Trash', { tone: 'danger' })],
    } });
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    const names = (menu: HTMLElement) => within(menu).getAllByRole('menuitem').map(entry => entry.textContent);
    expect(names(await screen.findByRole('menu'))).toEqual(['Find', 'AI 작성 보조', '공유', '댓글, 기록, 정보', 'Subpage', '더 보기', 'Trash']);
    fireEvent.click(screen.getByRole('menuitem', { name: '더 보기' }));
    expect(names(screen.getByRole('menu'))).toEqual(['뒤로', '즐겨찾기에 추가', 'Copy', 'Icon', '인쇄', 'Markdown 내보내기 (.md)', 'HTML 내보내기 (.html)']);
  });

  it('says in an empty note how to begin, and only to those who may write', async () => {
    const hint = () => document.querySelector('.ProseMirror:not(.page-title .ProseMirror) [data-placeholder]')?.getAttribute('data-placeholder');
    const server = new Server();
    await open(server, 'new:1');
    expect(hint()).toBe('여기에 글을 쓰거나 / 를 눌러 블록을 넣으세요');
    type('A');
    expect(hint()).toBeUndefined();
  });

  it('puts a dropped or pasted file into a new note after saving the note', async () => {
    const server = new Server();
    await open(server, 'new:1');
    type('Before');
    const file = new File(['png'], 'shot.png', { type: 'image/png' });
    fireEvent.paste(editor().view.dom, { clipboardData: { types: ['Files'], files: [file], items: [], getData: () => '' } });
    await waitFor(() => expect(server.files).toEqual([['real-1', 'shot.png']]));
    await waitFor(() => expect(editor().getJSON().content!.map(node => [node.type, node.attrs?.fileId ?? null])).toEqual([['paragraph', null], ['image', 'file-1'], ['paragraph', null]]));
    expect(words(editor().getJSON())).toBe('Before');
  });

  it('writes at the place of the click also when the key comes before the editor heard of the click', async () => {
    const server = new Server(['a', 'Plan', 'One', 'Two', 'Three']);
    await open(server);
    const { view } = editor();
    act(() => { view.focus(); });
    const second = view.dom.querySelectorAll('p')[1];
    window.getSelection()!.collapse(second.firstChild, 3);
    fireEvent.keyDown(view.dom, { key: 'Enter', code: 'Enter' });
    expect(editor().getJSON().content!.map(node => words(node))).toEqual(['One', 'Two', '', 'Three']);
  });

  it('takes the cursor at once after a click below the text, so the first letters are not lost', async () => {
    const server = new Server(['a', 'Plan', 'One', 'Two']);
    await open(server);
    const { dom } = editor().view;
    expect(document.activeElement).not.toBe(dom);
    fireEvent.click(dom.closest('.mantine-Container-root')!, { clientY: 500 });
    expect(document.activeElement).toBe(dom);
    expect(editor().state.selection.$from.parent.textContent).toBe('Two');
  });

  it('does not call a pasted picture left out when it was inserted', async () => {
    const server = new Server();
    await open(server, 'new:1');
    const file = new File(['png'], 'shot.png', { type: 'image/png' });
    const data: Record<string, string> = { 'text/html': '<img src="https://example.com/shot.png">' };
    fireEvent.paste(editor().view.dom, { clipboardData: { types: ['text/html', 'Files'], files: [file], items: [], getData: (type: string) => data[type] ?? '' } });
    await waitFor(() => expect(server.files).toEqual([['real-1', 'shot.png']]));
    expect(document.querySelector('.note-editor-notice')).toBeNull();
  });
});
