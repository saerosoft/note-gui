// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { useEffect } from 'react';
import { useAtomValue } from 'jotai';
import type { Editor, JSONContent } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
import { docmostI18n } from './docmost/i18n';
import { FullEditor } from './vendor/docmost/client/features/editor/full-editor';
import { pageEditorAtom } from './vendor/docmost/client/features/editor/atoms/editor-atoms';
import { NoteAttachments } from './NoteAttachments';
import { NotePanels } from './NotePanels';
import { Pane } from './Pane';
import type { Note, NoteCoreApi, NoteFile } from './model';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: IntersectionObserverCallback) {}
    observe(target: Element) { this.cb([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    unobserve() {}
    disconnect() {}
  });
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await act(() => docmostI18n.changeLanguage('ko-KR'));
});

const baseNote: Note = {
  id: 'note-1',
  spaceId: 'space-1',
  title: 'Test Note',
  revision: 2,
  bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Body' }] }] },
  visibility: 'SPACE',
  canEdit: true,
  parentId: null,
};

function makeApi(overrides: Partial<NoteCoreApi> = {}): NoteCoreApi {
  return {
    spaces: vi.fn().mockResolvedValue([{ id: 'space-1', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' }]),
    tree: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    ancestors: vi.fn().mockResolvedValue([]),
    note: vi.fn().mockResolvedValue(baseNote),
    findNotes: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(baseNote),
    save: vi.fn().mockResolvedValue({ ...baseNote, revision: 3 }),
    move: vi.fn().mockResolvedValue(undefined),
    history: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    restore: vi.fn().mockResolvedValue(baseNote),
    comments: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    comment: vi.fn().mockResolvedValue(undefined),
    properties: vi.fn().mockResolvedValue([]),
    setProperties: vi.fn().mockResolvedValue(undefined),
    deleteProperty: vi.fn().mockResolvedValue(undefined),
    files: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    upload: vi.fn().mockResolvedValue({ attachmentId: 'f-1', revision: 1, name: 'ok.txt', mimeType: 'text/plain' }),
    attachment: vi.fn().mockResolvedValue(new Blob(['hello'])),
    deleteAttachment: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('editor links, attachments, and comments', () => {
  it('opens a saved link in a new tab on Ctrl/Cmd+click and via the link menu while plain click keeps cursor and unsafe links stay refused', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const api = makeApi();
    const content = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'SafeLink', marks: [{ type: 'link', attrs: { href: 'https://example.com/' } }] },
          { type: 'text', text: ' ' },
          { type: 'text', text: 'UnsafeLink', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
        ],
      }],
    };
    let readyEditor: import('@tiptap/react').Editor | null = null;
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor api={api} pageId="note-1" title="Links" content={content} editable
                onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()}
                onEditorReady={ed => { readyEditor = ed; }} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(readyEditor).not.toBeNull());
    const safeAnchor = screen.getByText('SafeLink').closest('a')!;
    expect(safeAnchor).not.toBeNull();

    // Plain click does not open a new tab
    fireEvent.click(safeAnchor);
    expect(openSpy).not.toHaveBeenCalled();

    // Ctrl+click opens safe link in a new tab
    fireEvent.click(safeAnchor, { ctrlKey: true });
    expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');

    // Cmd+click also opens safe link in a new tab
    openSpy.mockClear();
    fireEvent.click(safeAnchor, { metaKey: true });
    expect(openSpy).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');

    // Moving cursor inside the safe link surfaces a visible Open link action
    act(() => { readyEditor!.commands.setTextSelection(3); });
    const openLink = await screen.findByRole('link', { name: /링크 열기/ });
    expect(openLink.getAttribute('href')).toBe('https://example.com/');
    expect(openLink.getAttribute('target')).toBe('_blank');
    expect(openLink.getAttribute('rel')).toContain('noopener');

    // Unsafe protocol link must never be opened via Ctrl+click
    openSpy.mockClear();
    const unsafeAnchor = screen.getByText('UnsafeLink').closest('a');
    if (unsafeAnchor) {
      fireEvent.click(unsafeAnchor, { ctrlKey: true });
      expect(openSpy).not.toHaveBeenCalled();
    }
  });

  it('shows a clear deleted-file state for deleted attachments and images without rewriting the document', async () => {
    const onOpenAttachment = vi.fn().mockResolvedValue(true);
    const onChange = vi.fn();
    const api = makeApi({
      files: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
      attachment: vi.fn().mockRejectedValue(new ApiError('요청한 정보를 찾을 수 없습니다.', 'NOT_FOUND')),
    });
    const content = {
      type: 'doc',
      content: [
        { type: 'attachment', attrs: { fileId: 'deleted-file-1', title: 'plain.txt', alt: '' } },
        { type: 'image', attrs: { fileId: 'deleted-img-1', title: 'photo.png', alt: 'photo.png' } },
        { type: 'paragraph' },
      ],
    };

    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor api={api} pageId="note-1" title="Media" content={content} editable
                onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(screen.getAllByText('삭제된 파일')).toHaveLength(2));
    // Clicking the deleted attachment block must NOT invoke host.onOpenAttachment
    fireEvent.click(screen.getByText('plain.txt'));
    expect(onOpenAttachment).not.toHaveBeenCalled();
    // Document must NOT be silently rewritten
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows in the row of a file how far it is loaded, and why it could not be opened', async () => {
    const api = makeApi({ files: vi.fn().mockResolvedValue({ items: [{ id: 'far-file', fileName: 'far.pdf', mediaType: 'application/pdf', byteSize: 1234, checksum: 'a'.repeat(64), revision: 1, previousId: null, createdAt: '2026-12-24T00:00:00Z' }], nextCursor: null }) });
    const content = { type: 'doc', content: [{ type: 'attachment', attrs: { fileId: 'far-file', title: 'far.pdf', alt: '' } }, { type: 'paragraph' }] };
    let request: { onProgress?: (percent: number) => void } = {}, fail: (reason: Error) => void = () => {};
    const onOpenAttachment = vi.fn((value: typeof request) => { request = value; return new Promise<boolean>((_resolve, reject) => { fail = reject; }); });
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor api={api} pageId="note-1" title="Media" content={content} editable
                onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );
    fireEvent.click(await screen.findByText('far.pdf'));
    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledTimes(1));
    act(() => request.onProgress!(40));
    expect(screen.getByText('40 %')).toBeTruthy();
    await act(async () => { fail(new Error('No network')); });
    expect(screen.getByText('No network')).toBeTruthy();
    expect(screen.queryByText('40 %')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledTimes(2));
    await act(async () => { fail(new Error('No network')); });
    act(() => { window.dispatchEvent(new Event('note-attachments-reachable')); });
    expect(screen.queryByText('No network')).toBeNull();
  });

  it('surfaces inline error alerts on failed slash /file and mobile toolbar uploads without unhandled rejections', async () => {
    const upload = vi.fn().mockRejectedValue(new ApiError('입력한 값을 확인해 주세요.', 'INVALID_INPUT'));
    const api = makeApi({ upload });
    const unhandled: unknown[] = [];
    const onUnhandled = (event: PromiseRejectionEvent) => { unhandled.push(event.reason); };
    window.addEventListener('unhandledrejection', onUnhandled);
    try {
      const { container } = render(
        <MantineProvider env="test">
          <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
            <DocmostPaneProvider>
              <section className="pane">
                <FullEditor showMobileToolbar api={api} pageId="note-1" title="Upload" content={baseNote.bodyJson} editable
                  onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()} />
              </section>
            </DocmostPaneProvider>
          </NoteHostProvider>
        </MantineProvider>,
      );

      // One picker for every way: that of the tools went away with them while the file was on its way, and with it every message.
      const inputs = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
      expect(inputs.length).toBe(1);

      const toolbar = screen.getByRole('toolbar', { name: '모바일 편집 툴바' });
      const expectAlertDockedAboveToolbar = (alert: HTMLElement) => {
        expect(alert.parentElement).toBe(toolbar.parentElement);
        expect(alert.compareDocumentPosition(toolbar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(alert.closest('article, .ProseMirror')).toBeNull();
      };

      // Slash /file input failure
      fireEvent.change(inputs[0], { target: { files: [new File([], 'empty.txt', { type: 'text/plain' })] } });
      const slashAlert = await screen.findByRole('alert');
      expect(slashAlert.textContent).toContain('입력한 값을 확인해 주세요.');
      expectAlertDockedAboveToolbar(slashAlert);
      fireEvent.click(within(slashAlert).getByRole('button', { name: '닫기' }));
      await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());

      // Mobile toolbar file input failure
      upload.mockRejectedValueOnce(new ApiError('업로드할 수 없는 파일 형식입니다.', 'INVALID_INPUT'));
      const picked = vi.spyOn(inputs[0], 'click');
      fireEvent.click(screen.getByRole('button', { name: '블록 추가' }));
      fireEvent.click(await screen.findByRole('button', { name: '파일 첨부' }));
      expect(picked).toHaveBeenCalledOnce();
      fireEvent.change(inputs[0], { target: { files: [new File(['gif'], 'bad.gif', { type: 'image/gif' })] } });
      await waitFor(() => expect(upload).toHaveBeenCalledTimes(2));
      const mobileAlert = await screen.findByRole('alert');
      expect(mobileAlert.textContent).toContain('업로드할 수 없는 파일 형식입니다.');
      expectAlertDockedAboveToolbar(mobileAlert);
      expect(unhandled).toHaveLength(0);
    } finally {
      window.removeEventListener('unhandledrejection', onUnhandled);
    }
  });

  it.each(['desktop', 'mobile'] as const)('keeps every attachment when files are inserted one after another with the %s tools', async toolbar => {
    let next = 0;
    const upload = vi.fn(async (_noteId: string, file: File) => ({ attachmentId: `file-${++next}`, revision: 1, name: file.name, mimeType: file.type }));
    const api = makeApi({ upload });
    const onChange = vi.fn();
    const { container } = render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor showToolbar={toolbar === 'desktop'} showMobileToolbar={toolbar === 'mobile'} api={api} pageId="note-1" title="Upload" content={{ type: 'doc', content: [{ type: 'paragraph' }] }} editable
                onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );
    const [input] = container.querySelectorAll<HTMLInputElement>('input[type="file"]');
    const pdf = (name: string) => new File(['%PDF'], name, { type: 'application/pdf' });
    const png = (name: string) => new File(['png'], name, { type: 'image/png' });
    const blocks = () => (onChange.mock.lastCall?.[0]?.content ?? []).filter((node: { type: string }) => node.type === 'attachment' || node.type === 'image').map((node: { attrs: { fileId: string } }) => node.attrs.fileId);
    const steps = [[pdf('a.pdf')], [pdf('b.pdf')], [png('c.png')], [pdf('d.pdf'), pdf('e.pdf')]];
    let expected = 0;
    for (const files of steps) {
      fireEvent.change(input, { target: { files } });
      expected += files.length;
      await waitFor(() => expect(blocks()).toHaveLength(expected));
    }
    expect(blocks()).toEqual(Array.from({ length: expected }, (_, index) => `file-${index + 1}`));
  });

  it('uploads every allowed file of a multi-file pick and names each refused file in the alert docked above the toolbar', async () => {
    let next = 0;
    const upload = vi.fn(async (_noteId: string, file: File) => {
      if (file.size === 0) throw new ApiError('빈 파일은 업로드할 수 없습니다.', 'INVALID_INPUT');
      if (file.name.endsWith('.html')) throw new ApiError('업로드할 수 없는 파일 형식입니다.', 'INVALID_INPUT');
      return { attachmentId: `file-${++next}`, revision: 1, name: file.name, mimeType: file.type };
    });
    const api = makeApi({ upload });
    const onChange = vi.fn();
    const { container } = render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor showToolbar api={api} pageId="note-1" title="Upload" content={{ type: 'doc', content: [{ type: 'paragraph' }] }} editable
                onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );
    const toolbarInput = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(toolbarInput.multiple).toBe(true);
    const files = [new File([], 'empty.txt', { type: 'text/plain' }), new File(['<p>'], 'sample.html', { type: 'text/html' }), new File(['jpg'], 'photo.jpg', { type: 'image/jpeg' }), new File(['memo'], 'memo.txt', { type: 'text/plain' })];
    fireEvent.change(toolbarInput, { target: { files } });
    const alert = await screen.findByText('empty.txt: 빈 파일은 업로드할 수 없습니다. sample.html: 업로드할 수 없는 파일 형식입니다.');
    const dockedAlert = alert.closest<HTMLElement>('[role="alert"]')!;
    const toolbar = screen.getByRole('toolbar', { name: '편집기 도구 모음' });
    expect(dockedAlert.closest('[role="toolbar"]')).toBeNull();
    expect(dockedAlert.nextElementSibling).toBe(toolbar);
    expect(upload.mock.calls.map(([, file]) => file.name)).toEqual(['empty.txt', 'sample.html', 'photo.jpg', 'memo.txt']);
    const titles = () => (onChange.mock.lastCall?.[0]?.content ?? []).filter((node: { type: string }) => node.type === 'attachment' || node.type === 'image').map((node: { attrs: { title: string } }) => node.attrs.title);
    await waitFor(() => expect(titles()).toEqual(['photo.jpg', 'memo.txt']));
  });

  it('docks the rejected slash upload alert directly above the desktop toolbar instead of the document flow', async () => {
    const upload = vi.fn().mockRejectedValue(new ApiError('빈 파일은 업로드할 수 없습니다.', 'INVALID_INPUT'));
    const api = makeApi({ upload });
    const { container } = render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor showToolbar api={api} pageId="note-1" title="Upload" content={baseNote.bodyJson} editable
                onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );
    const toolbar = await screen.findByRole('toolbar', { name: '편집기 도구 모음' });
    fireEvent.change(container.querySelector<HTMLInputElement>('input[type="file"]')!, { target: { files: [new File([], 'empty.txt', { type: 'text/plain' })] } });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('빈 파일은 업로드할 수 없습니다.');
    expect(alert.nextElementSibling).toBe(toolbar);
    expect(alert.parentElement!.className).toMatch(/bottomDock/);
    expect(alert.closest('.ProseMirror')).toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: '닫기' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });

  it('shows an error message on FORBIDDEN attachment deletion without revoking workspace access or wiping the editor', async () => {
    const fileItem: NoteFile = {
      id: 'admin-file', fileName: 'photo.png', mediaType: 'image/png', byteSize: 512,
      checksum: 'a'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:00:00Z',
    };
    const deleteAttachment = vi.fn().mockRejectedValue(new ApiError('이 작업을 할 수 있는 권한이 없습니다.', 'FORBIDDEN'));
    const api = makeApi({
      files: vi.fn().mockResolvedValue({ items: [fileItem], nextCursor: null }),
      deleteAttachment,
    });
    const access = createNoteAccess();
    const lost = vi.fn();
    access.onAccessLost(lost);
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access, destinations: {} }}>
          <Pane api={api} paneId="Main" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    await screen.findByRole('textbox', { name: '노트 본문' });
    fireEvent.click(screen.getByRole('button', { name: '댓글 및 노트 상세' }));
    fireEvent.click(await screen.findByRole('tab', { name: '첨부' }));
    const deleteBtn = await screen.findByRole('button', { name: '첨부 삭제' });
    fireEvent.click(deleteBtn);
    expect(await screen.findByText(/^삭제함: /)).toBeTruthy();
    // The time to undo is over at the latest when the page is left.
    act(() => { window.dispatchEvent(new Event('pagehide')); });

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('이 작업을 할 수 있는 권한이 없습니다.'));
    expect(lost).not.toHaveBeenCalled();
    // Editor content must remain mounted and NOT replaced by the access-lost screen
    expect(screen.queryByText('접근 권한을 확인해 주세요. 열린 노트가 삭제되었습니다.')).toBeNull();
    expect(screen.getByRole('textbox', { name: '노트 본문' })).toBeTruthy();

    // Real identity loss (UNAUTHENTICATED) still revokes workspace access and retires content
    deleteAttachment.mockRejectedValueOnce(new ApiError('다시 로그인해 주세요.', 'UNAUTHENTICATED'));
    fireEvent.click(await screen.findByRole('button', { name: '첨부 삭제' }));
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitFor(() => expect(screen.getByText('접근 권한을 확인해 주세요. 열린 노트가 삭제되었습니다.')).toBeTruthy());
    expect(screen.queryByRole('textbox', { name: '노트 본문' })).toBeNull();
  });

  it('updates CommentEditor placeholder when switching locale from ko-KR to en-US', async () => {
    const api = makeApi();
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <NotePanels api={api} note={baseNote} dirty={false} onRestore={vi.fn()} onOpen={vi.fn()} onRevision={vi.fn()} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    const textbox = await screen.findByRole('textbox', { name: '댓글' });
    await waitFor(() => expect(textbox.querySelector('[data-placeholder="댓글"]')).not.toBeNull());

    await act(() => docmostI18n.changeLanguage('en-US'));
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Comment' })).toBeTruthy());
    const enTextbox = screen.getByRole('textbox', { name: 'Comment' });
    expect(enTextbox.querySelector('[data-placeholder="Comment"]')).not.toBeNull();
    expect(enTextbox.querySelector('[data-placeholder="댓글"]')).toBeNull();
  });

  it.each([
    { supplied: false, before: '20+', after: '23' },
    { supplied: true, before: '22', after: '23' },
  ])('counts comments ($before) and shows a comment posted beyond the first page in view (total supplied: $supplied)', async ({ supplied, before, after }) => {
    const stored = Array.from({ length: 22 }, (_, index) => ({ id: `c${index + 1}`, body: `comment ${index + 1}`, createdAt: '2026-10-25T04:00:00Z', authorName: 'Member' }));
    const comments = vi.fn(async (_id: string, cursor: string | null) => {
      const offset = cursor === null ? 0 : Number(cursor);
      return { items: stored.slice(offset, offset + 20), nextCursor: offset + 20 < stored.length ? String(offset + 20) : null, ...(supplied ? { total: stored.length } : {}) };
    });
    const comment = vi.fn(async (_id: string, input: { body: string }) => { stored.push({ id: `c${stored.length + 1}`, body: input.body, createdAt: '2026-10-25T05:00:00Z', authorName: 'Member' }); });
    const note = vi.fn().mockResolvedValue({ ...baseNote, revision: 3 });
    const scrolled: Element[] = [];
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { scrolled.push(this); });
    try {
      const api = makeApi({ comments, comment, note });
      render(
        <MantineProvider env="test">
          <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
            <NotePanels api={api} note={baseNote} dirty={false} onRestore={vi.fn()} onOpen={vi.fn()} onRevision={vi.fn()} />
          </NoteHostProvider>
        </MantineProvider>,
      );
      const tab = await screen.findByRole('tab', { name: '댓글 목록' });
      await waitFor(() => expect(tab.textContent).toContain(before));
      expect(screen.queryByText('comment 21')).toBeNull();
      const composer = screen.getByRole('textbox', { name: '댓글' });
      await waitFor(() => expect(composer.getAttribute('contenteditable')).toBe('true'));
      composer.textContent = 'newest comment'; fireEvent.input(composer);
      const post = screen.getByRole('button', { name: '댓글 남기기' });
      await waitFor(() => expect(post.hasAttribute('disabled')).toBe(false));
      fireEvent.click(post);
      const posted = await screen.findByText('newest comment', { selector: '[data-comment-id] *' });
      const items = document.querySelectorAll('[data-comment-id]');
      expect(items[items.length - 1].getAttribute('data-comment-id')).toBe('c23');
      expect(posted.closest('[data-comment-id]')).toBe(items[items.length - 1]);
      expect(scrolled.at(-1)).toBe(items[items.length - 1]);
      expect(tab.textContent).toContain(after);
      expect(tab.textContent).not.toContain('+');
      await waitFor(() => expect(screen.getByRole('textbox', { name: '댓글' }).textContent).toBe(''));
    } finally {
      scrollIntoView.mockRestore();
    }
  });

  it('guards against rapid double-click comment submission so only one mutation fires', async () => {
    let resolveComment!: () => void;
    const comment = vi.fn().mockImplementation(() => new Promise<void>(resolve => { resolveComment = resolve; }));
    const api = makeApi({ comment });
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <NotePanels api={api} note={baseNote} dirty={false}
            commentDraft={{ body: 'Rapid double click comment', busy: false }}
            onCommentDraftChange={vi.fn()}
            onRestore={vi.fn()} onOpen={vi.fn()} onRevision={vi.fn()} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    const postBtn = await screen.findByRole('button', { name: '댓글 남기기' });
    await waitFor(() => expect((postBtn as HTMLButtonElement).disabled).toBe(false));

    // Two synchronous clicks before React re-renders disabled state
    act(() => {
      postBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      postBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(comment).toHaveBeenCalledTimes(1);
    await act(async () => { resolveComment(); });
  });

  it('hides delete in attachments tab when canDelete is false while keeping inline block remove button', async () => {
    const adminFile: NoteFile = {
      id: 'admin-file', fileName: 'admin-owned.bin', mediaType: 'application/octet-stream', byteSize: 1024,
      checksum: 'b'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:00:00Z', canDelete: false,
    };
    const memberFile: NoteFile = {
      id: 'member-file', fileName: 'member-owned.bin', mediaType: 'application/octet-stream', byteSize: 256,
      checksum: 'c'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:01:00Z', canDelete: true,
    };
    const noteWithAttachment: Note = {
      ...baseNote,
      bodyJson: {
        type: 'doc',
        content: [
          { type: 'attachment', attrs: { fileId: 'admin-file', title: 'admin-owned.bin' } },
          { type: 'paragraph' },
        ],
      },
    };
    const api = makeApi({
      note: vi.fn().mockResolvedValue(noteWithAttachment),
      files: vi.fn().mockResolvedValue({ items: [adminFile, memberFile], nextCursor: null }),
    });
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment: vi.fn().mockResolvedValue(true) }}>
          <Pane api={api} paneId="Main" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    await screen.findByRole('textbox', { name: '노트 본문' });
    // Inline block still offers "remove from document" because it only edits the document
    expect(await screen.findByRole('button', { name: '첨부 제거' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '댓글 및 노트 상세' }));
    fireEvent.click(await screen.findByRole('tab', { name: '첨부' }));
    const adminBtn = await screen.findByRole('button', { name: 'admin-owned.bin' });
    const memberBtn = await screen.findByRole('button', { name: 'member-owned.bin' });
    expect(adminBtn.closest('article')!.querySelector('button[aria-label="첨부 삭제"]')).toBeNull();
    expect(memberBtn.closest('article')!.querySelector('button[aria-label="첨부 삭제"]')).not.toBeNull();
  });
});

describe('mobile block sheet', () => {
  let editor: Editor | null = null;
  function Capture() {
    const body = useAtomValue(pageEditorAtom);
    useEffect(() => { editor = body; return () => { editor = null; }; }, [body]);
    return null;
  }
  function renderMobile(content: JSONContent, onChange = vi.fn()) {
    const api = makeApi();
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor showMobileToolbar api={api} pageId="note-1" title="Mobile" content={content} editable onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()} />
              <Capture />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );
    return onChange;
  }
  const insertFromSheet = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: '블록 추가' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: '블록 추가' })).getByRole('button', { name }));
  };

  it('wraps the current paragraph in a callout, like the desktop info box', async () => {
    const onChange = renderMobile({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'mobile text' }] }] });
    await waitFor(() => expect(editor).not.toBeNull());
    act(() => { editor!.commands.focus('end'); });
    insertFromSheet('콜아웃');
    await waitFor(() => expect(onChange.mock.lastCall?.[0].content[0]).toEqual(
      { type: 'callout', attrs: expect.objectContaining({ type: 'info' }), content: [{ type: 'paragraph', attrs: { textAlign: null }, content: [{ type: 'text', text: 'mobile text' }] }] },
    ));
    expect(onChange.mock.lastCall?.[0].content.slice(1).every((node: JSONContent) => node.type === 'paragraph' && !node.content)).toBe(true);
  });

  it('keeps each diagram when several are inserted one after another', async () => {
    const onChange = renderMobile({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'before' }] }] });
    await waitFor(() => expect(editor).not.toBeNull());
    act(() => { editor!.commands.focus('end'); });
    for (const name of ['Mermaid 다이어그램', 'Excalidraw 드로잉', 'Draw.io 다이어그램']) insertFromSheet(name);
    act(() => { editor!.commands.insertContent('after'); });
    await waitFor(() => expect(onChange.mock.lastCall?.[0].content.map((node: JSONContent) => node.type)).toEqual(['paragraph', 'mermaid', 'excalidraw', 'drawio', 'paragraph']));
    expect(onChange.mock.lastCall?.[0].content.at(-1).content).toEqual([{ type: 'text', text: 'after' }]);
  });

  it('adds a block without replacing the block a note starts with', async () => {
    const onChange = renderMobile({ type: 'doc', content: [{ type: 'mermaid', attrs: { fileId: 'first' } }, { type: 'paragraph', content: [{ type: 'text', text: 'text' }] }] });
    await waitFor(() => expect(editor).not.toBeNull());
    expect(editor!.state.selection.constructor.name).toBe('TextSelection');
    insertFromSheet('Mermaid 다이어그램');
    await waitFor(() => expect(onChange.mock.lastCall?.[0].content.filter((node: JSONContent) => node.type === 'mermaid')).toHaveLength(2));
    expect(onChange.mock.lastCall?.[0].content.find((node: JSONContent) => node.attrs?.fileId === 'first')).toBeTruthy();
  });

  it.each([
    { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'const value = 42;' }] },
    { type: 'mermaid', attrs: { fileId: null, source: 'graph TD; A-->B' } },
    { type: 'pageBreak' },
  ])('continues in the trailing paragraph after a click in the empty editor area below a final $type', async block => {
    const onChange = renderMobile({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'intro' }] }, block] });
    await waitFor(() => expect(editor).not.toBeNull());
    act(() => { editor!.commands.blur(); editor!.commands.setTextSelection(1); });
    const area = document.querySelector('.editor-container')!.parentElement!;
    vi.spyOn(document.querySelector('.editor-container')!, 'getBoundingClientRect').mockReturnValue({ bottom: 200 } as DOMRect);
    fireEvent.click(area, { clientY: 150 });
    expect(editor!.state.selection.from).toBe(1);
    fireEvent.click(area, { clientY: 260 });
    expect(editor!.state.selection.from).toBe(editor!.state.doc.content.size - 1);
    expect(editor!.state.doc.lastChild!.type.name).toBe('paragraph');
    act(() => { editor!.commands.insertContent('typed after'); });
    await waitFor(() => expect(onChange.mock.lastCall?.[0].content.map((node: JSONContent) => node.type)).toEqual(['paragraph', block.type, 'paragraph']));
    expect(onChange.mock.lastCall?.[0].content.at(-1).content).toEqual([{ type: 'text', text: 'typed after' }]);
  });

  it('offers no undo right after a note opens', async () => {
    renderMobile({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'saved text' }] }] });
    await waitFor(() => expect(editor).not.toBeNull());
    await act(async () => {});
    expect(screen.getByRole('button', { name: '실행 취소' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: '다시 실행' })).toHaveProperty('disabled', true);
  });
});
