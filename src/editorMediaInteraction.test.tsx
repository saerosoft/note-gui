// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { Editor, JSONContent } from '@tiptap/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeAutoSavePreference } from './draftCache';
import { ApiError, createNoteAccess } from './access';
import { DocmostPaneProvider } from './docmost/DocmostPaneProvider';
import { docmostI18n } from './docmost/i18n';
import { validateDocument } from './docmost/validateDocument';
import { documentSchema } from './editor/documentSchema';
import { computeClampedToolbarTop, normalizeImageSize, stopMediaNodeEvent } from './editor/mediaNode';
import { NoteHostProvider } from './hostRuntime';
import { mountNoteCoreGui, type MountedNoteGui } from './index';
import type { Note, NoteCoreApi } from './model';
import { FullEditor } from './vendor/docmost/client/features/editor/full-editor';

let mounted: MountedNoteGui | undefined;

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: vi.fn(() => null) });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test-image') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: IntersectionObserverCallback) {}
    observe(target: Element) {
      this.cb([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
    }
    unobserve() {}
    disconnect() {}
  });
  window.history.replaceState(null, '', '/notes?space=space-1&note=note-1');
});

afterEach(async () => {
  mounted?.unmount();
  mounted = undefined;
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  localStorage.clear(); writeAutoSavePreference({ enabled: false });
  await act(() => docmostI18n.changeLanguage('ko-KR'));
});

function makeNote(bodyJson: JSONContent, canEdit = true): Note {
  return {
    id: 'note-1',
    spaceId: 'space-1',
    title: 'Media Note',
    revision: 2,
    bodyJson,
    visibility: 'SPACE',
    canEdit,
    parentId: null,
  };
}

function makeApi(note: Note, overrides: Partial<NoteCoreApi> = {}): NoteCoreApi {
  return {
    spaces: vi.fn().mockResolvedValue([{ id: 'space-1', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' }]),
    tree: vi.fn().mockResolvedValue({
      items: [{ id: note.id, spaceId: note.spaceId, title: note.title, visibility: note.visibility, hasChildren: false }],
      nextCursor: null,
    }),
    ancestors: vi.fn().mockResolvedValue([]),
    note: vi.fn().mockImplementation(async () => structuredClone(note)),
    findNotes: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(note),
    save: vi.fn().mockImplementation(async (_id, input) => ({
      ...note,
      title: input.title,
      bodyJson: structuredClone(input.bodyJson),
      revision: note.revision + 1,
    })),
    move: vi.fn().mockResolvedValue(undefined),
    history: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    restore: vi.fn().mockResolvedValue(note),
    comments: vi.fn().mockResolvedValue({ items: [], nextCursor: null }),
    comment: vi.fn().mockResolvedValue(undefined),
    properties: vi.fn().mockResolvedValue([]),
    setProperties: vi.fn().mockResolvedValue(undefined),
    deleteProperty: vi.fn().mockResolvedValue(undefined),
    files: vi.fn().mockResolvedValue({
      items: [
        { id: 'img-1', fileName: 'img-one.png', mediaType: 'image/png', byteSize: 120, checksum: 'a'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:00:00Z' },
        { id: 'img-2', fileName: 'img-two.png', mediaType: 'image/png', byteSize: 140, checksum: 'b'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:00:00Z' },
        { id: 'att-1', fileName: 'sample-doc.txt', mediaType: 'text/plain', byteSize: 42, checksum: 'c'.repeat(64), revision: 1, previousId: null, createdAt: '2026-10-25T04:00:00Z' },
      ],
      nextCursor: null,
    }),
    upload: vi.fn().mockResolvedValue({ attachmentId: 'f-1', revision: 1, name: 'ok.txt', mimeType: 'text/plain' }),
    attachment: vi.fn().mockResolvedValue(new Blob(['img-bytes'], { type: 'image/png' })),
    deleteAttachment: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

/**
 * Simulates the real Android WebView tap sequence captured in Q19SmokeA316-Media323.jsonl:
 * pointerdown -> touchstart -> touchend -> mousedown (which focuses .ProseMirror unless prevented) -> click.
 */
function simulatePhoneTap(target: Element, proseMirror: HTMLElement) {
  fireEvent.pointerDown(target, { pointerType: 'touch', button: 0 });
  const touchStart = new Event('touchstart', { bubbles: true, cancelable: true });
  target.dispatchEvent(touchStart);
  const touchEnd = new Event('touchend', { bubbles: true, cancelable: true });
  target.dispatchEvent(touchEnd);
  const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 });
  const notPrevented = target.dispatchEvent(mouseDown);
  if (notPrevented) {
    // Browser default action on unprevented mousedown inside contenteditable="true" focuses .ProseMirror before click.
    proseMirror.focus();
  }
  fireEvent.mouseUp(target, { button: 0 });
  fireEvent.click(target, { button: 0 });
  return { touchStart, mouseDown };
}

describe('embedded image and attachment tap focus and sizing', () => {
  it('prevents mousedown editor focus on phone tap for embedded images and attachments while keeping preview, text focus, scroll, and drag', async () => {
    const onOpenAttachment = vi.fn().mockResolvedValue(true);
    const body: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { fileId: 'img-1', title: 'img-one.png', alt: 'img-one.png' } },
        { type: 'attachment', attrs: { fileId: 'att-1', title: 'sample-doc.txt', alt: '' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'Editable body text' }] },
      ],
    };
    const api = makeApi(makeNote(body));
    let editor: Editor | null = null;
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor
                showMobileToolbar
                api={api}
                pageId="note-1"
                title="Media"
                content={body}
                editable
                onTitleChange={vi.fn()}
                onChange={vi.fn()}
                onInvalid={vi.fn()}
                onEditorReady={ed => { editor = ed; }}
              />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(editor).not.toBeNull());
    const img = await screen.findByAltText('img-one.png');
    const attachmentLabel = screen.getByText('sample-doc.txt');
    const proseMirror = editor!.view.dom as HTMLElement;
    const focusInSpy = vi.fn();
    proseMirror.addEventListener('focusin', focusInSpy);

    // Ensure cold state (no editor focus)
    (document.activeElement as HTMLElement | null)?.blur?.();
    expect(document.activeElement).not.toBe(proseMirror);

    // 1. Cold tap on embedded image: no mousedown focus, touchstart not cancelled (scroll preserved), toolbar opens
    const imgTap = simulatePhoneTap(img, proseMirror);
    expect(imgTap.touchStart.defaultPrevented).toBe(false);
    expect(imgTap.mouseDown.defaultPrevented).toBe(true);
    expect(focusInSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(proseMirror);
    expect(screen.getByRole('toolbar', { name: '이미지 크기' })).toBeTruthy();

    // 2. Cold tap on embedded attachment: no focus, preview callback fires, image toolbar dismisses
    const attTap = simulatePhoneTap(attachmentLabel, proseMirror);
    expect(attTap.touchStart.defaultPrevented).toBe(false);
    expect(attTap.mouseDown.defaultPrevented).toBe(true);
    expect(focusInSpy).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(proseMirror);
    expect(onOpenAttachment).toHaveBeenCalledWith({ id: 'att-1', fileName: 'sample-doc.txt', byteSize: undefined, onProgress: expect.any(Function) });
    expect(screen.queryByRole('toolbar', { name: '이미지 크기' })).toBeNull();

    // 3. Positive control: tapping normal editable text still allows normal editor focus
    const paragraph = screen.getByText('Editable body text');
    const textTap = simulatePhoneTap(paragraph, proseMirror);
    expect(textTap.mouseDown.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(proseMirror);

    // 4. Touch scroll over image while editor is focused does NOT cancel scroll or blur focus
    const scrollStart = new Event('touchstart', { bubbles: true, cancelable: true });
    const scrollMove = new Event('touchmove', { bubbles: true, cancelable: true });
    img.dispatchEvent(scrollStart);
    img.dispatchEvent(scrollMove);
    expect(scrollStart.defaultPrevented).toBe(false);
    expect(scrollMove.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(proseMirror);

    // 5. Warm tap (editor already focused / IME open) on image blurs editor focus
    simulatePhoneTap(img, proseMirror);
    expect(document.activeElement).not.toBe(proseMirror);
    expect(screen.getByRole('toolbar', { name: '이미지 크기' })).toBeTruthy();

    // 6. Warm tap on attachment blurs editor focus and opens preview, once the first request is answered
    await act(async () => {});
    proseMirror.focus();
    expect(document.activeElement).toBe(proseMirror);
    onOpenAttachment.mockClear();
    simulatePhoneTap(attachmentLabel, proseMirror);
    expect(document.activeElement).not.toBe(proseMirror);
    expect(onOpenAttachment).toHaveBeenCalledTimes(1);

    // 7. stopMediaNodeEvent lets drag/drop/clipboard events through to ProseMirror while stopping tap/mouse events
    expect(stopMediaNodeEvent({ event: new Event('dragstart') })).toBe(false);
    expect(stopMediaNodeEvent({ event: new Event('dragover') })).toBe(false);
    expect(stopMediaNodeEvent({ event: new Event('drop') })).toBe(false);
    expect(stopMediaNodeEvent({ event: new Event('copy') })).toBe(false);
    expect(stopMediaNodeEvent({ event: new MouseEvent('mousedown', { button: 0, cancelable: true }) })).toBe(true);
    expect(stopMediaNodeEvent({ event: new Event('click') })).toBe(true);
    expect(stopMediaNodeEvent({ event: new Event('touchstart') })).toBe(true);
  });

  it('offers localized 4-option image size selector in KO and EN, updates widths with active state, supports single undo/redo, dismissal, keyboard, and removal', async () => {
    const onChange = vi.fn();
    const body: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { fileId: 'img-1', title: 'img-one.png', alt: 'img-one.png' } },
        { type: 'image', attrs: { fileId: 'img-2', title: 'img-two.png', alt: 'img-two.png' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'After images' }] },
      ],
    };
    const api = makeApi(makeNote(body));
    let editor: Editor | null = null;
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor
                showMobileToolbar
                api={api}
                pageId="note-1"
                title="Resize"
                content={body}
                editable
                onTitleChange={vi.fn()}
                onChange={onChange}
                onInvalid={vi.fn()}
                onEditorReady={ed => { editor = ed; }}
              />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(editor).not.toBeNull());
    const img1 = await screen.findByAltText('img-one.png');
    const img2 = await screen.findByAltText('img-two.png');
    const proseMirror = editor!.view.dom as HTMLElement;

    // Legacy missing/null size keeps original legacy display (no data-image-size or inline width override)
    const wrapper1 = img1.closest('[data-node-view-wrapper]')!.querySelector('[data-image-size]') as HTMLElement | null;
    expect(wrapper1).toBeNull();
    const legacyImageBox = img1.closest('button')!.parentElement!;
    expect(legacyImageBox.style.width).toBe('');

    // Tap img1 opens compact 4-option KO selector
    simulatePhoneTap(img1, proseMirror);
    const toolbar = screen.getByRole('toolbar', { name: '이미지 크기' });
    const expectedKo: Array<[string, 'large' | 'medium' | 'small' | 'full', string]> = [
      ['크게', 'large', '75%'],
      ['중간', 'medium', '50%'],
      ['작게', 'small', '25%'],
      ['전체 너비', 'full', '100%'],
    ];

    for (const [label, preset, width] of expectedKo) {
      const btn = within(toolbar).getByRole('button', { name: label });
      expect(btn.getAttribute('aria-pressed')).toBe('false');
      const beforeCalls = onChange.mock.calls.length;
      const tap = simulatePhoneTap(btn, proseMirror);
      expect(tap.mouseDown.defaultPrevented).toBe(true);
      expect(document.activeElement).not.toBe(proseMirror);
      expect(onChange.mock.calls.length).toBe(beforeCalls + 1);
      expect(editor!.getJSON().content![0].attrs?.size).toBe(preset);
      expect(editor!.getJSON().content![1].attrs?.size).toBeNull();
      await waitFor(() => {
        expect(legacyImageBox.getAttribute('data-image-size')).toBe(preset);
        expect(legacyImageBox.style.width).toBe(width);
        expect(btn.getAttribute('aria-pressed')).toBe('true');
      });

      // Re-tapping the already-active preset does not create a redundant update
      simulatePhoneTap(btn, proseMirror);
      expect(onChange.mock.calls.length).toBe(beforeCalls + 1);
    }

    // Undo steps back through each size change cleanly (including back to legacy null) and redo reapplies
    act(() => { editor!.commands.undo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('small');
    await waitFor(() => expect(legacyImageBox.style.width).toBe('25%'));
    act(() => { editor!.commands.undo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('medium');
    act(() => { editor!.commands.undo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('large');
    act(() => { editor!.commands.undo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBeNull();
    await waitFor(() => {
      expect(legacyImageBox.getAttribute('data-image-size')).toBeNull();
      expect(legacyImageBox.style.width).toBe('');
    });
    act(() => { editor!.commands.redo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('large');
    act(() => { editor!.commands.redo(); });
    act(() => { editor!.commands.redo(); });
    act(() => { editor!.commands.redo(); });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('full');
    await waitFor(() => expect(legacyImageBox.style.width).toBe('100%'));

    // Switch locale to en-US and verify localized EN labels
    await act(() => docmostI18n.changeLanguage('en-US'));
    const enToolbar = screen.getByRole('toolbar', { name: 'Image size' });
    expect(within(enToolbar).getByRole('button', { name: 'Large' })).toBeTruthy();
    expect(within(enToolbar).getByRole('button', { name: 'Medium' })).toBeTruthy();
    expect(within(enToolbar).getByRole('button', { name: 'Small' })).toBeTruthy();
    expect(within(enToolbar).getByRole('button', { name: 'Full width' }).getAttribute('aria-pressed')).toBe('true');

    // Tapping a second image dismisses the first toolbar and opens the second
    simulatePhoneTap(img2, proseMirror);
    expect(screen.getAllByRole('toolbar', { name: 'Image size' })).toHaveLength(1);
    const img2Toolbar = screen.getByRole('toolbar', { name: 'Image size' });
    simulatePhoneTap(within(img2Toolbar).getByRole('button', { name: 'Medium' }), proseMirror);
    expect(editor!.getJSON().content![1].attrs?.size).toBe('medium');

    // Escape dismisses the open toolbar
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('toolbar', { name: 'Image size' })).toBeNull();

    // Keyboard accessibility: focus img2 trigger, open with click/Enter, remove via Remove image button
    const img2Trigger = screen.getByRole('button', { name: 'Image size: img-two.png' });
    img2Trigger.focus();
    fireEvent.click(img2Trigger);
    const removeBtn = screen.getByRole('button', { name: 'Remove image' });
    fireEvent.click(removeBtn);
    await waitFor(() => expect(editor!.getJSON().content!.filter(node => node.type === 'image')).toHaveLength(1));
  });

  it('persists image.attrs.size across save and reload, renders read-only without writes, and handles deleted images safely', async () => {
    const initialBody: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { fileId: 'img-1', title: 'img-one.png', alt: 'img-one.png' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
      ],
    };
    let persisted = makeNote(initialBody, true);
    const api = makeApi(persisted, {
      note: vi.fn().mockImplementation(async () => structuredClone(persisted)),
      save: vi.fn().mockImplementation(async (_id, input) => {
        persisted = { ...persisted, title: input.title, bodyJson: structuredClone(input.bodyJson), revision: persisted.revision + 1 };
        return structuredClone(persisted);
      }),
    });

    const container = document.createElement('div');
    document.body.appendChild(container);
    mounted = mountNoteCoreGui(container, {
      api,
      locale: 'ko-KR',
      appearance: { chrome: 'embedded', colorScheme: 'light' },
      host: { access: createNoteAccess(), destinations: {} },
    });

    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
    // Legacy note opens clean (not dirty)
    expect(mounted.getActiveDraft()?.dirty).toBe(false);

    const img = await screen.findByAltText('img-one.png');
    const proseMirror = document.querySelector<HTMLElement>('[data-note-editor="body"]')!;
    simulatePhoneTap(img, proseMirror);
    simulatePhoneTap(screen.getByRole('button', { name: '작게' }), proseMirror);

    await waitFor(() => expect(mounted?.getActiveDraft()?.dirty).toBe(true));
    expect(document.activeElement).not.toBe(proseMirror);

    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(api.save).toHaveBeenCalledTimes(1));
    const savedBody = vi.mocked(api.save).mock.calls[0][1].bodyJson;
    expect(validateDocument(savedBody, documentSchema())).toBe(true);
    expect(savedBody.content![0].attrs?.size).toBe('small');
    await waitFor(() => expect(mounted?.getActiveDraft()?.dirty).toBe(false));

    // Unmount and remount in read-only mode with saved note: displays persisted width, taps do not write or open selector
    mounted.unmount();
    mounted = undefined;
    document.body.innerHTML = '';

    persisted = { ...persisted, canEdit: false };
    const roContainer = document.createElement('div');
    document.body.appendChild(roContainer);
    mounted = mountNoteCoreGui(roContainer, {
      api,
      locale: 'ko-KR',
      appearance: { chrome: 'embedded', colorScheme: 'light' },
      host: { access: createNoteAccess(), destinations: {} },
    });

    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
    expect(mounted.getActiveDraft()?.dirty).toBe(false);
    const roImg = await screen.findByAltText('img-one.png');
    const roWrapper = roImg.closest('[data-image-size]') as HTMLElement;
    expect(roWrapper).not.toBeNull();
    expect(roWrapper.getAttribute('data-image-size')).toBe('small');
    expect(roWrapper.style.width).toBe('25%');

    const roProseMirror = document.querySelector<HTMLElement>('[data-note-editor="body"]')!;
    const roTap = simulatePhoneTap(roImg, roProseMirror);
    expect(roTap.mouseDown.defaultPrevented).toBe(true);
    expect(screen.queryByRole('toolbar', { name: '이미지 크기' })).toBeNull();
    expect(mounted.getActiveDraft()?.dirty).toBe(false);
    expect(api.save).toHaveBeenCalledTimes(1);

    // Deleted image does not open resize selector or raise keyboard focus, and preserves remove action
    mounted.unmount();
    mounted = undefined;
    document.body.innerHTML = '';

    const deletedApi = makeApi(makeNote(initialBody, true), {
      attachment: vi.fn().mockRejectedValue(new ApiError('Not found', 'NOT_FOUND')),
    });
    const onDeletedChange = vi.fn();
    let delEditor: Editor | null = null;
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={deletedApi} host={{ access: createNoteAccess(), destinations: {} }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor
                api={deletedApi}
                pageId="note-1"
                title="Deleted"
                content={{
                  type: 'doc',
                  content: [
                    { type: 'image', attrs: { fileId: 'missing-1', title: 'gone.png', alt: 'gone.png', size: 'large' } },
                    { type: 'paragraph' },
                  ],
                }}
                editable
                onTitleChange={vi.fn()}
                onChange={onDeletedChange}
                onInvalid={vi.fn()}
                onEditorReady={ed => { delEditor = ed; }}
              />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(delEditor).not.toBeNull());
    const deletedBadge = await screen.findByText('삭제된 파일');
    const delProseMirror = delEditor!.view.dom as HTMLElement;
    const delTap = simulatePhoneTap(deletedBadge, delProseMirror);
    expect(delTap.mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(delProseMirror);
    expect(screen.queryByRole('toolbar', { name: '이미지 크기' })).toBeNull();
    expect(onDeletedChange).not.toHaveBeenCalled();

    // Keyboard-accessible removal still works on deleted image
    fireEvent.click(screen.getByRole('button', { name: '첨부 제거' }));
    await waitFor(() => expect(delEditor!.getJSON().content!.some(node => node.type === 'image')).toBe(false));
  });

  it('normalizes image size values safely and supports keyboard activation on embedded attachments', async () => {
    expect(normalizeImageSize('large')).toBe('large');
    expect(normalizeImageSize('MEDIUM')).toBe('medium');
    expect(normalizeImageSize(' small ')).toBe('small');
    expect(normalizeImageSize('full')).toBe('full');
    expect(normalizeImageSize(null)).toBeNull();
    expect(normalizeImageSize(undefined)).toBeNull();
    expect(normalizeImageSize('giant')).toBeNull();
    expect(normalizeImageSize(42)).toBeNull();

    const onOpenAttachment = vi.fn().mockResolvedValue(true);
    const body: JSONContent = {
      type: 'doc',
      content: [
        { type: 'attachment', attrs: { fileId: 'att-1', title: 'sample-doc.txt', alt: '' } },
        { type: 'paragraph' },
      ],
    };
    const api = makeApi(makeNote(body));
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor api={api} pageId="note-1" title="Att" content={body} editable onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()} />
            </section>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    const opener = await screen.findByRole('button', { name: '첨부파일 열기: sample-doc.txt' });
    opener.focus();
    fireEvent.keyDown(opener, { key: 'Enter' });
    expect(onOpenAttachment).toHaveBeenCalledTimes(1);
    // The row opens again once the first request is answered.
    await act(async () => {});
    fireEvent.keyDown(opener, { key: ' ' });
    expect(onOpenAttachment).toHaveBeenCalledTimes(2);
  });

  it('clamps image size toolbar top inside visible tall/bottom images and flips cleanly for short or small landscape images without covering next blocks', () => {
    // Tall Web327 desktop image extending below docked formatting bar (y=735)
    expect(computeClampedToolbarTop({ top: 128, bottom: 828, height: 700 }, 95, 735, 42)).toBe(557);
    // Normal mobile image above an attachment stays inside image bounds (never overlaps attachment below)
    expect(computeClampedToolbarTop({ top: 188, bottom: 560, height: 372 }, 56, 787, 48)).toBe(316);
    // Small (25%) landscape image (93x52) above an attachment flips above (-6 - 48 = -54) rather than obscuring the attachment below
    expect(computeClampedToolbarTop({ top: 188, bottom: 240, height: 52 }, 56, 787, 48)).toBe(-54);
    // Short banner at bottom flips above (-54); short banner at very top places below (36 + 6 = 42)
    expect(computeClampedToolbarTop({ top: 740, bottom: 776, height: 36 }, 56, 787, 48)).toBe(-54);
    expect(computeClampedToolbarTop({ top: 60, bottom: 96, height: 36 }, 56, 787, 48)).toBe(42);
    // Top peeking sliver of tall image above bottom chrome flips above
    expect(computeClampedToolbarTop({ top: 745, bottom: 1245, height: 500 }, 56, 787, 48)).toBe(-54);
    // Zero-height unmeasured layout falls back to null (CSS bottom: 8px inside image)
    expect(computeClampedToolbarTop({ top: 0, bottom: 0, height: 0 }, 0, 768, 0)).toBeNull();
  });

  it('keeps tall image size toolbar inside clipped scroll bounds above docked chrome, updates on resize, and leaves adjacent attachment tappable without IME focus or scroll', async () => {
    const onOpenAttachment = vi.fn().mockResolvedValue(true);
    const body: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { fileId: 'img-1', title: 'tall.png', alt: 'tall.png', size: 'large' } },
        { type: 'attachment', attrs: { fileId: 'att-1', title: 'sample-doc.txt', alt: '' } },
        { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] },
      ],
    };
    const api = makeApi(makeNote(body));
    let editor: Editor | null = null;
    render(
      <MantineProvider env="test">
        <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
          <DocmostPaneProvider>
            <div style={{ overflowY: 'auto' }}>
              <FullEditor
                showToolbar
                api={api}
                pageId="note-1"
                title="Tall"
                content={body}
                editable
                onTitleChange={vi.fn()}
                onChange={vi.fn()}
                onInvalid={vi.fn()}
                onEditorReady={ed => { editor = ed; }}
              />
            </div>
          </DocmostPaneProvider>
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(editor).not.toBeNull());
    const img = await screen.findByAltText('tall.png');
    const proseMirror = editor!.view.dom as HTMLElement;
    const scrollBox = proseMirror.closest('div[style*="overflow-y"]') as HTMLElement;
    const dockedToolbar = await screen.findByRole('toolbar', { name: '편집기 도구 모음' });
    const imageBlock = img.closest('[data-node-view-wrapper]')!.firstElementChild as HTMLElement;

    let blockRect = new DOMRect(120, 128, 700, 700);
    const defaultRect = HTMLElement.prototype.getBoundingClientRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      if (this === scrollBox) return new DOMRect(0, 95, 1024, 685);
      if (this === dockedToolbar) return new DOMRect(0, 735, 1024, 45);
      if (this === imageBlock) return blockRect;
      if (this.getAttribute('data-image-size-toolbar') === 'true') return new DOMRect(0, 0, 300, 44);
      return defaultRect.call(this);
    });
    const scrollSpy = vi.mocked(HTMLElement.prototype.scrollIntoView);
    scrollSpy.mockClear();

    const tap = simulatePhoneTap(img, proseMirror);
    expect(tap.mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(proseMirror);

    const sizeToolbar = screen.getByRole('toolbar', { name: '이미지 크기' });
    await waitFor(() => {
      expect(sizeToolbar.style.top).toBe('555px');
      expect(sizeToolbar.style.bottom).toBe('auto');
    });
    expect(within(sizeToolbar).getByRole('button', { name: '크게' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(sizeToolbar).getByRole('button', { name: '이미지 제거' })).toBeTruthy();
    expect(scrollSpy).not.toHaveBeenCalled();

    // Shrinking image via '작게' immediately re-clamps toolbar inside the shorter image
    blockRect = new DOMRect(120, 128, 230, 230);
    simulatePhoneTap(within(sizeToolbar).getByRole('button', { name: '작게' }), proseMirror);
    await waitFor(() => {
      expect(sizeToolbar.style.top).toBe('178px');
      expect(sizeToolbar.style.bottom).toBe('auto');
    });
    expect(editor!.getJSON().content![0].attrs?.size).toBe('small');
    expect(document.activeElement).not.toBe(proseMirror);
    expect(scrollSpy).not.toHaveBeenCalled();

    // Adjacent attachment tap remains unobstructed and dismisses size toolbar without focusing editor
    const attTap = simulatePhoneTap(screen.getByText('sample-doc.txt'), proseMirror);
    expect(attTap.mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).not.toBe(proseMirror);
    expect(onOpenAttachment).toHaveBeenCalledWith({ id: 'att-1', fileName: 'sample-doc.txt', byteSize: undefined, onProgress: expect.any(Function) });
    expect(screen.queryByRole('toolbar', { name: '이미지 크기' })).toBeNull();
  });
});

// These cases save by hand; automatic saving has its own.
beforeEach(() => { writeAutoSavePreference({ enabled: false }); });
