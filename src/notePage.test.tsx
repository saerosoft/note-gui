// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Editor, JSONContent } from '@tiptap/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './access';
import { createNoteAccess, mountNoteCoreGui, type MountedNoteGui, type Note, type NoteCoreApi, type SaveNote } from './index';
import { answer, question } from './test/answer';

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
  answer: 'ok' | 'offline' | 'lost' | 'stale' | 'forbidden' = 'ok';
  accessEpoch = 1;
  filesNotFound = false;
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
    if (this.answer === 'stale') { this.answer = 'ok'; throw new ApiError('Access changed while loading.', 'STALE_ACCESS'); }
    return structuredClone(saved);
  }
  api(): NoteCoreApi {
    const page = { items: [], nextCursor: null };
    return {
      spaces: async () => { if (this.answer === 'offline') throw new ApiError('서버에 연결하지 못했습니다.', 'NETWORK'); return [{ id: 'space', name: 'Workspace', accessEpoch: this.accessEpoch, myRole: 'OWNER' }]; }, tree: async () => page, ancestors: async () => [], findNotes: async () => [],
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
      properties: async () => [], setProperties: vi.fn(), deleteProperty: vi.fn(),
      files: async (id: string) => {
        if (this.filesNotFound && !this.notes.has(id)) throw Object.assign(new Error('요청한 정보를 찾을 수 없습니다.'), { errors: [{ extensions: { code: 'NOT_FOUND' } }] });
        return page;
      },
      attachment: async () => new Blob(['x']),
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

describe('nothing hides, blocks or loses the rest of a note', () => {
  const unknown = { type: 'timeline', attrs: { zoom: 2 }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Kick-off' }] }] };
  const withBody = (server: Server, content: JSONContent[]) => server.write('a', () => ({ bodyJson: { type: 'doc', content } }));
  const plain = (text: string) => doc(text).content![0];

  it('shows formulas, and a block it does not know as a card, and saves the rest with the block unchanged', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    withBody(server, [{ type: 'paragraph', content: [{ type: 'text', text: 'Energy ' }, { type: 'inlineMath', attrs: { latex: 'E=mc^2' } }] }, { type: 'blockMath', attrs: { latex: '\\frac{a}{b}' } }, unknown, plain('End')]);
    await open(server);
    expect(screen.queryByText(/지원하지 않는 내용/)).toBeNull();
    await waitFor(() => expect(document.querySelectorAll('.ProseMirror .katex')).toHaveLength(2));
    expect(screen.getByText(/이 버전에서는 이 부분을 표시할 수 없습니다/)).toBeTruthy();
    expect(screen.getByText('Kick-off')).toBeTruthy();
    expect(mounted!.getActiveDraft()).toMatchObject({ dirty: false, editable: true });
    expect(mounted!.getActiveDraft()!.body.content![2]).toEqual(unknown);
    type(' and more');
    await pass(20_100);
    const saved = server.notes.get('a')!.bodyJson.content!;
    expect(saved.map(node => node.type)).toEqual(['paragraph', 'blockMath', 'timeline', 'paragraph']);
    expect(saved[2]).toEqual(unknown);
    expect(saved[0].content![1]).toMatchObject({ type: 'inlineMath', attrs: { latex: 'E=mc^2' } });
    expect(words(saved[3])).toBe('End and more');
  });

  it('copies a file that was pasted from another note to this note and saves the text', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    act(() => { editor().commands.insertContentAt(0, { type: 'attachment', attrs: { fileId: 'theirs', title: 'plan.pdf' } }); });
    type(' and more');
    await pass(20_100);
    await pass(3_000);
    expect(server.files).toEqual([['a', 'plan.pdf']]);
    expect(server.text('a')).toBe('One and more');
    expect(server.notes.get('a')!.bodyJson.content![0].attrs).toMatchObject({ fileId: 'file-1', title: 'plan.pdf' });
    // The server refuses a body with a file of another note, so none was sent.
    expect(JSON.stringify(server.requests)).not.toContain('theirs');
    expect(state()).toBe('saved');
  });

  it('sends a new drawing of this note with the first request after it is stored', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    withBody(server, [plain('One'), { type: 'mermaid', attrs: { source: 'graph TD\n  A --> B' } }]);
    await open(server);
    fireEvent.click(await screen.findByRole('button', { name: '원본 편집' }));
    fireEvent.change(await screen.findByRole('textbox', { name: 'Mermaid 원본' }), { target: { value: 'graph TD\n  A --> C' } });
    await pass(1_000);
    fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
    await pass(100);
    if (!server.files.length) fireEvent.click(within(question()!).getByRole('button', { name: '그래도 저장' }));
    await pass(3_000);
    expect(server.files).toEqual([['a', 'diagram.mmd']]);
    expect(server.requests.map(request => request.bodyJson.content![1]?.attrs?.fileId)).toEqual(['file-1']);
  }, 20_000);

  it('saves a block again that a request had to leave out, also when its file turns out to be of this note', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    let list = () => {};
    const files = vi.fn(async () => { await new Promise<void>(done => { list = done; }); return { items: [{ id: 'mine' }], nextCursor: null }; });
    await open(server, 'a', { api: { ...server.api(), files } as unknown as NoteCoreApi });
    let release = () => {};
    server.gate = new Promise(done => { release = done; });
    act(() => { editor().commands.insertContentAt(0, { type: 'attachment', attrs: { fileId: 'mine', title: 'plan.pdf' } }); });
    await pass(20_100);
    expect(server.requests).toHaveLength(1);
    expect(JSON.stringify(server.requests[0])).not.toContain('mine');
    await act(async () => { list(); }); await pass(10);
    release(); server.gate = undefined;
    await pass(3_000);
    expect(server.notes.get('a')!.bodyJson.content![0].attrs).toMatchObject({ fileId: 'mine' });
    expect(state()).toBe('saved');
  });

  it('leaves out a pasted file that may not be read there, says so and saves the rest', async () => {
    const server = new Server(['a', 'Plan', 'One']), api = server.api();
    const read = vi.fn(async () => { throw new ApiError('찾을 수 없습니다.', 'NOT_FOUND'); });
    await open(server, 'a', { api: { ...api, foreignAttachment: read } });
    act(() => { editor().commands.insertContentAt(0, { type: 'image', attrs: { fileId: 'theirs' } }); });
    type(' and more');
    await pass(20_100);
    await pass(3_000);
    expect(read).toHaveBeenCalledWith('theirs');
    expect(screen.getByText('붙여넣은 그림이나 파일 1개는 다른 노트에서 복사할 수 없어 뺐습니다.')).toBeTruthy();
    expect(server.text('a')).toBe('One and more');
    expect(JSON.stringify(editor().getJSON())).not.toContain('theirs');
    expect(state()).toBe('saved');
  });

  it('takes a file that is deleted in the list out of the text too, and brings both back', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    withBody(server, [plain('One'), { type: 'attachment', attrs: { fileId: 'mine', title: 'plan.pdf' } }, plain('Two')]);
    const deleteAttachment = vi.fn(async () => {}), file = { id: 'mine', fileName: 'plan.pdf', mediaType: 'application/pdf', byteSize: 3, checksum: 'c', revision: 1, previousId: null, createdAt: '2026-12-24T00:00:00Z' };
    await open(server, 'a', { api: { ...server.api(), deleteAttachment, files: async () => ({ items: [file], nextCursor: null }) } as unknown as NoteCoreApi });
    const kinds = () => editor().getJSON().content!.map(node => node.type);
    fireEvent.click(screen.getByRole('button', { name: '댓글 및 노트 상세' }));
    fireEvent.click(await screen.findByRole('tab', { name: '정보' }));
    fireEvent.click(await screen.findByRole('button', { name: '첨부 삭제' }));
    expect(kinds()).toEqual(['paragraph', 'paragraph']);
    fireEvent.click(screen.getByRole('button', { name: '실행 취소' }));
    expect(kinds()).toEqual(['paragraph', 'attachment', 'paragraph']);
    await pass(9_000);
    expect(deleteAttachment).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: '첨부 삭제' }));
    await pass(9_000);
    expect(deleteAttachment).toHaveBeenCalledExactlyOnceWith('mine');
    expect(server.text('a')).toBe('One\nTwo');
    expect(screen.queryByRole('button', { name: '실행 취소' })).toBeNull();
  });

  it('refuses a file that is too large, empty or of another kind before it is sent', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server, 'a', {}, { uploadLimits: { maxBytes: 2 * 1024 ** 2, mediaTypes: ['image/png'] } });
    const pick = async (file: File) => { await act(async () => { fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [file] } }); await vi.advanceTimersByTimeAsync(20); }); return screen.getByRole('alert').textContent; };
    expect(await pick(new File([new Uint8Array(2 * 1024 ** 2 + 1)], 'big.png', { type: 'image/png' }))).toContain('파일이 너무 큽니다. 2MB까지 올릴 수 있습니다.');
    expect(await pick(new File([], 'empty.png', { type: 'image/png' }))).toContain('빈 파일은 올릴 수 없습니다.');
    expect(await pick(new File(['x'], 'a.gif', { type: 'image/gif' }))).toContain('이 형식의 파일은 올릴 수 없습니다.');
    expect(server.files).toEqual([]);
  });

  it('saves with Ctrl+S wherever the page has the focus, and a finished change after a moment', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    type(' two');
    act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    expect(fireEvent.keyDown(document.body, { key: 's', code: 'KeyS', ctrlKey: true })).toBe(false);
    await pass(50);
    expect(server.text('a')).toBe('One two');
    type(' three');
    await pass(1_600);
    expect(server.text('a')).toBe('One two three');
  });
});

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
    expect(document.querySelector('.note-save-status')!.textContent).toBe('저장 안 됨');
    expect(mounted!.blocksLeaving()).toBe(true);
    await close();
    expect(server.text('a')).toBe('One');
    server.answer = 'ok';
    await open(server);
    expect(screenText()).toBe('One offline words');
    await pass(20_100);
    expect(server.text('a')).toBe('One offline words');
  });

  it('without a network: one quiet line says so, tries again, and goes with the first save that gets through', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    server.answer = 'offline';
    type(' offline words');
    await pass(20_100);
    await pass(30_000);
    const line = () => document.querySelectorAll<HTMLElement>('.note-connection');
    expect([...line()].map(item => item.firstChild!.textContent)).toEqual(['연결이 끊겼습니다. 쓴 글은 이 기기에 남아 있고 다시 연결되면 저장됩니다.']);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelector('[data-unkept]')).toBeNull();
    expect(screen.getAllByRole('button', { name: '다시 시도' })).toHaveLength(1);
    server.answer = 'ok';
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '다시 시도' })); });
    await pass(100);
    expect(server.text('a')).toBe('One offline words');
    await waitFor(() => expect(line()).toHaveLength(0));
    expect(state()).toBe('saved');
  });

  it('without a network and without room on the device: the line warns, because the text is only on the screen', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    server.answer = 'offline';
    type(' offline words');
    await pass(20_100);
    expect(document.querySelector('.note-connection[data-unkept]')!.firstChild!.textContent).toBe('연결이 끊겼고 이 기기에 글을 보관할 수 없습니다. 이 창을 닫지 마세요.');
    expect(document.querySelector('.note-save-status[data-unkept]')!.textContent).toBe('저장 안 됨');
    full.mockRestore();
  });

  it('speaks about the rights only when the server refuses them', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    const api = server.api(), spaces = api.spaces;
    let refuses = false;
    api.spaces = async () => { if (refuses) throw new ApiError('권한이 없습니다.', 'FORBIDDEN'); return spaces(); };
    await open(server, 'a', { api });
    refuses = true;
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect((await screen.findByRole('alert')).textContent).toContain('워크스페이스 접근 권한을');
    expect(document.querySelector('.note-connection')).toBeNull();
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

  it('when the rights are read again during a save: the answer is asked for once more, and nothing looks unsaved', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    server.answer = 'stale';
    type(' two');
    await pass(20_100);
    expect(state()).toBe('saved');
    expect(new Set(server.requests.map(request => request.idempotencyKey)).size).toBe(1);
    expect(server.notes.get('a')!.revision).toBe(2);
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

  it('takes the text of somebody else also when it comes under a version that is known already', async () => {
    const server = new Server(['a', 'Plan', 'One']); const access = createNoteAccess();
    await open(server, 'a', {}, { access });
    server.notes.set('a', { ...server.notes.get('a')!, bodyJson: doc('One, and two from the web') });
    await act(async () => { access.refresh(); await vi.advanceTimersByTimeAsync(50); });
    await waitFor(() => expect(screenText()).toBe('One, and two from the web'));
  });

  it('says that it saves only while it saves, and saves at once when a panel is opened', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    type(' and more');
    await pass(100);
    expect(document.querySelector('.note-save-status')!.textContent).toBe('변경됨');
    let done = () => {}; server.gate = new Promise(resolve => { done = resolve; });
    await act(async () => { expect(mounted!.showNoteHistory!()).toBe(true); await vi.advanceTimersByTimeAsync(20); });
    expect(server.requests).toHaveLength(1);
    expect(document.querySelector('.note-save-status')!.textContent).toBe('저장 중…');
    await act(async () => { done(); await vi.advanceTimersByTimeAsync(50); });
    await waitFor(() => expect(document.querySelector('.note-save-status')!.textContent).toBe('저장됨'));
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
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '노트 제목' })));
  });

  it('keeps the cursor in the text when the first save gives a new note its address', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    const onLocationChange = await open(server);
    await act(async () => { mounted!.openNote('new:2', { tab: 'current', focus: 'title' }); await vi.advanceTimersByTimeAsync(100); });
    const title = screen.getByRole('textbox', { name: '노트 제목' });
    await waitFor(() => expect(document.activeElement).toBe(title));
    expect(document.querySelector('.note-save-status')).toBeNull();
    act(() => { (title as HTMLElement & { editor: Editor }).editor.commands.insertContent('Ideas'); });
    act(() => { fireEvent.keyDown(title, { key: 'Enter' }); });
    expect(document.activeElement).toBe(editor().view.dom);
    type('First');
    await pass(20_100);
    await waitFor(() => expect(onLocationChange).toHaveBeenLastCalledWith({ spaceId: 'space', noteId: 'real-2', rightNoteId: null }));
    act(() => { mounted!.openNote('real-2', { tab: 'current' }); });
    await pass(500);
    expect(document.activeElement).toBe(editor().view.dom);
  });

  it('keeps the cursor in the title when the first save gives a new note its address', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    await act(async () => { mounted!.openNote('new:2', { tab: 'current', focus: 'title' }); await vi.advanceTimersByTimeAsync(100); });
    const title = screen.getByRole<HTMLElement & { editor: Editor }>('textbox', { name: '노트 제목' });
    act(() => { title.editor.commands.insertContent('Ideas'); });
    await pass(20_100);
    await waitFor(() => expect(server.notes.get('real-2')?.title).toBe('Ideas'));
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '노트 제목' }));
    act(() => { screen.getByRole<HTMLElement & { editor: Editor }>('textbox', { name: '노트 제목' }).editor.commands.insertContent(' for spring'); });
    await pass(20_100);
    expect(server.notes.get('real-2')?.title).toBe('Ideas for spring');
  });

  it('has its title as the heading of the text; Enter goes on into the text and adds no line', async () => {
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    const title = screen.getByRole<HTMLElement & { editor: Editor }>('textbox', { name: '노트 제목' });
    expect(title.closest('article')).toBe(editor().view.dom.closest('article'));
    expect(document.querySelector('.note-header-title-input')).toBeNull();
    act(() => { title.editor.commands.focus('end'); });
    act(() => { fireEvent.keyDown(title, { key: 'Enter' }); });
    expect(document.activeElement).toBe(editor().view.dom);
    expect(screenText()).toBe('One');
    act(() => { editor().commands.insertContent('Now '); });
    expect(screenText()).toBe('Now One');
  });

  it('names the note in the bar only while its heading is out of view', async () => {
    let seen!: (entries: { isIntersecting: boolean }[]) => void;
    vi.stubGlobal('IntersectionObserver', class { constructor(callback: typeof seen) { seen = callback; } observe() {} disconnect() {} });
    const server = new Server(['a', 'Plan', 'One']);
    await open(server);
    const inBar = () => document.querySelector('[data-page-header] .note-title-in-path')?.textContent;
    act(() => { seen([{ isIntersecting: true }]); });
    expect(inBar()).toBeUndefined();
    act(() => { seen([{ isIntersecting: false }]); });
    expect(inBar()).toBe('Plan');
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
    expect(within(menu).getAllByRole('menuitem').map(entry => entry.textContent)).toEqual(['Find', '즐겨찾기에 추가', 'Subpage', 'Copy', 'Icon', '인쇄', 'Markdown 내보내기 (.md)', 'HTML 내보내기 (.html)', 'Trash']);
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

describe('two notes side by side', () => {
  const panes = () => [...document.querySelectorAll<HTMLElement>('.note-gui-pane')];
  const texts = () => panes().map(pane => pane.querySelector('[data-note-editor="body"]')?.textContent);
  const both = async (server: Server, right = 'b') => {
    const container = document.body.appendChild(document.createElement('div'));
    act(() => {
      mounted = mountNoteCoreGui(container, {
        api: server.api(), locale: 'ko-KR', location: { spaceId: 'space', noteId: null }, onLocationChange: vi.fn(), userName: 'Me',
        appearance: { chrome: 'document', colorScheme: 'light', titlePlacement: 'header' }, host: { access: createNoteAccess(), destinations: {} },
      });
      mounted.openNote('a', { pane: 'left' });
      mounted.openNote(right, { pane: 'right' });
    });
    await waitFor(() => expect(document.querySelector('[data-note-editor="body"]')).toBeTruthy());
    await pass(100);
  };
  const oneWindow = () => within(panes()[1]).getByRole('button', { name: '한 창으로' });
  const typeRight = (text: string) => act(() => { const right = panes()[1].querySelector<HTMLElement & { editor: Editor }>('[data-note-editor="body"]')!.editor; right.commands.insertContentAt(right.state.doc.content.size - 1, text); });

  it('opens both notes that are asked for before the page is there', async () => {
    await both(new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']));
    await waitFor(() => expect(texts()).toEqual(['One', 'Two']));
  });

  it('opens the same note only once', async () => {
    await both(new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']), 'a');
    await waitFor(() => expect(texts()).toEqual(['One']));
    act(() => { mounted!.openNote('b', { pane: 'right' }); });
    await waitFor(() => expect(texts()).toEqual(['One', 'Two']));
    act(() => { mounted!.openNote('b', { pane: 'left' }); });
    await waitFor(() => expect(texts()).toEqual(['Two']));
  });

  it('saves the right note without a question when its side closes', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']);
    await both(server);
    typeRight(' and more');
    fireEvent.click(oneWindow());
    await waitFor(() => expect(texts()).toEqual(['One']));
    expect(server.text('b')).toBe('Two and more');
    expect(question()).toBeNull();
  });

  it('asks before it closes a side whose text could not be stored', async () => {
    const server = new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']);
    await both(server);
    server.answer = 'offline';
    typeRight(' and more');
    fireEvent.click(oneWindow());
    await answer('취소');
    expect(texts()).toEqual(['One', 'Two and more']);
    fireEvent.click(oneWindow());
    await answer('버리기');
    await waitFor(() => expect(texts()).toEqual(['One']));
    expect(server.text('b')).toBe('Two');
  });

  it('shows one panel at a time', async () => {
    await both(new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']));
    const open = () => panes().map(pane => pane.hasAttribute('data-panel'));
    const button = (index: number) => within(panes()[index]).getByRole('button', { name: '댓글 및 노트 상세' });
    fireEvent.click(button(0));
    await waitFor(() => expect(open()).toEqual([true, false]));
    fireEvent.click(button(1));
    await waitFor(() => expect(open()).toEqual([false, true]));
  });

  it('prints only the note whose menu was used', async () => {
    const printed: boolean[][] = [];
    vi.spyOn(window, 'print').mockImplementation(() => { printed.push(panes().map(pane => pane.hasAttribute('data-printing'))); window.dispatchEvent(new Event('afterprint')); });
    await both(new Server(['a', 'Plan', 'One'], ['b', 'Other', 'Two']));
    fireEvent.click(within(panes()[1]).getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: '인쇄' }));
    expect(printed).toEqual([[false, true]]);
    expect(panes().some(pane => pane.hasAttribute('data-printing'))).toBe(false);
  });
});

describe('the tabs of a note page', () => {
  it('says that the oldest tab was closed and opens it again', async () => {
    const ids = Array.from({ length: 13 }, (_, index) => `n${index}`);
    const server = new Server(...ids.map((id, index): [string, string, string] => [id, `Note ${index}`, `Text ${index}`]));
    await open(server, 'n0');
    for (const id of ids.slice(1, 12)) await switchTo(id, 'new');
    expect(screen.queryByText(/가장 오래된 탭을 닫았습니다/)).toBeNull();
    await switchTo('n12', 'new');
    const titles = () => within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent);
    expect(titles()).toHaveLength(12);
    expect(screen.getByText('가장 오래된 탭을 닫았습니다: Note 0')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '다시 열기' }));
    await waitFor(() => expect(titles()).toContain('Note 0'));
  });

  it('calls a note without a title the same in the tab as everywhere else', async () => {
    const server = new Server(['a', '', 'One'], ['b', 'Other', 'Two']);
    await open(server);
    await switchTo('b', 'new');
    expect(within(screen.getByRole('tablist')).getAllByRole('tab').map(tab => tab.textContent)).toEqual(['제목 없음', 'Other']);
  });
});

describe('when the right to read ends', () => {
  const words = () => document.body.textContent ?? '';
  it('takes the note away at once and offers what was written and not saved', async () => {
    const server = new Server(['a', 'Secret plan', 'Known secret']);
    const ended = vi.fn(); window.addEventListener('note-access-ended', ended);
    await open(server);
    server.answer = 'offline';
    act(() => { const { doc: body } = editor().state; editor().commands.insertContentAt(body.content.size, doc('My own words').content!); });
    await pass(2_000);
    server.answer = 'ok'; server.notes.delete('a');
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(20_000); });
    expect(await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).toBeTruthy();
    expect(words()).not.toContain('Secret plan'); expect(words()).not.toContain('Known secret');
    expect(words()).toContain('My own words');
    expect(ended).toHaveBeenCalled(); expect((ended.mock.calls[0][0] as CustomEvent).detail).toEqual({ noteId: 'a', words: 'My own words' });
    expect(JSON.stringify(localStorage)).not.toContain('Known secret');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: '저장하지 않은 내용 복사' }));
    await pass(50);
    expect(writeText).toHaveBeenCalledWith('My own words');
    window.removeEventListener('note-access-ended', ended);
  });
  it('with nothing unsaved leaves one button, to the note list', async () => {
    const server = new Server(['a', 'Secret plan', 'Known secret']);
    const onBack = vi.fn();
    await open(server, 'a', {}, { noteActions: { onBack } });
    await pass(60_000);
    server.notes.delete('a');
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(3_000); });
    const place = (await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).parentElement!;
    expect(within(place).getAllByRole('button').map(button => button.textContent)).toEqual(['노트 목록으로']);
    expect(words()).not.toContain('secret');
    fireEvent.click(within(place).getByRole('button'));
    expect(onBack).toHaveBeenCalled();
  });
  it('strips server text from an edited paragraph and never shows a false offline line when accessEpoch advances', async () => {
    const server = new Server(['a', 'Secret plan', 'Known secret']);
    const ended = vi.fn(); window.addEventListener('note-access-ended', ended);
    await open(server);
    type(' My appended note');
    server.notes.delete('a');
    server.filesNotFound = true;
    server.accessEpoch = 2;
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); await vi.advanceTimersByTimeAsync(100); });
    expect(await screen.findByRole('heading', { name: '이 노트를 더 이상 볼 수 없습니다' })).toBeTruthy();
    expect(words()).not.toContain('Known secret');
    expect(words()).toContain('My appended note');
    expect(document.querySelector('.note-connection')).toBeNull();
    expect(words()).not.toContain('연결이 끊겼습니다');
    expect(ended).toHaveBeenCalled();
    expect((ended.mock.calls[0][0] as CustomEvent).detail).toEqual({ noteId: 'a', words: 'My appended note' });
    window.removeEventListener('note-access-ended', ended);
  });
});

it('lists the headings of the text in the panel and goes to one', async () => {
  const server = new Server(['a', 'Plan', 'One']);
  server.write('a', () => ({ bodyJson: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Goals' }] }, doc('x').content![0], { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Dates' }] }] } }));
  await open(server);
  act(() => { fireEvent.click(screen.getByRole('button', { name: /노트 정보|댓글/ })); });
  fireEvent.click(await screen.findByRole('tab', { name: '목차' }));
  const outline = await screen.findByRole('navigation', { name: '목차' });
  expect(within(outline).getAllByRole('button').map(button => button.textContent)).toEqual(['Goals', 'Dates']);
  const went = vi.fn(); Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: function (this: HTMLElement) { went(this.textContent); } });
  fireEvent.click(within(outline).getByRole('button', { name: 'Dates' }));
  await pass(50);
  expect(went).toHaveBeenCalledWith('Dates');
});
