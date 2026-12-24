// @vitest-environment jsdom
import { useEffect } from 'react';
import { useAtomValue } from 'jotai';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import type { JSONContent } from '@tiptap/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { NoteApi } from '../model';
import { clearAccess } from '../transport';
import { DocmostPaneProvider } from './DocmostPaneProvider';
import { FullEditor } from '../vendor/docmost/client/features/editor/full-editor';
import { pageEditorAtom, titleEditorAtom } from '../vendor/docmost/client/features/editor/atoms/editor-atoms';

const editors = new Map<string, { body: Editor; title: Editor }>();
function Capture({ id }: { id: string }) {
  const body = useAtomValue(pageEditorAtom);
  const title = useAtomValue(titleEditorAtom);
  useEffect(() => { if (body && title) editors.set(id, { body, title }); }, [body, title, id]);
  return null;
}
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); editors.clear(); vi.unstubAllGlobals(); });

function page(id: string, onChange = vi.fn(), onInvalid = vi.fn(), content: JSONContent = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original body' }] }] }, editable = true, client: NoteApi = api) {
  return <DocmostPaneProvider><section className="pane" aria-label={id}>
    <FullEditor showToolbar api={client} pageId="same-note" title="Original title" content={content} editable={editable} onTitleChange={vi.fn()} onChange={onChange} onInvalid={onInvalid}/>
    <Capture id={id}/>
  </section></DocmostPaneProvider>;
}

it('uses the actual toolbar and independent editor/title stores for the same note in two panes', async () => {
  const left = vi.fn(); const right = vi.fn();
  render(<>{page('left', left)}{page('right', right)}</>);
  await waitFor(() => expect(editors.size).toBe(2));
  const one = editors.get('left')!; const two = editors.get('right')!;
  expect(one.body).not.toBe(two.body); expect(one.title).not.toBe(two.title);
  act(() => { one.body.commands.setTextSelection({ from: 1, to: 9 }); });
  fireEvent.click(within(screen.getByRole('region', { name: 'left' })).getByRole('button', { name: '굵게' }));
  expect(left).toHaveBeenCalled(); expect(right).not.toHaveBeenCalled();
  expect(one.body.getJSON().content?.[0].content?.[0].marks?.[0].type).toBe('bold');
  expect(two.body.getJSON().content?.[0].content?.[0].marks).toBeUndefined();
});

it('emits an empty body to the revision draft and retains editable content when permissions change', async () => {
  const changed = vi.fn();
  const view = render(page('left', changed));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  act(() => { editor.commands.clearContent(true); });
  expect(changed.mock.lastCall?.[0]).toEqual(editor.getJSON());
  expect(editor.isEmpty).toBe(true);
  view.rerender(page('left', changed, vi.fn(), { type: 'doc', content: [{ type: 'paragraph' }] }, false));
  expect(editors.get('left')!.body).toBe(editor);
  expect(editor.isEditable).toBe(false);
});

it('fails closed for unknown node attributes instead of silently saving stripped content', async () => {
  const invalid = vi.fn(); const changed = vi.fn();
  const body = { type: 'doc', content: [{ type: 'paragraph', attrs: { unsupportedMeaning: 'retain me' }, content: [{ type: 'text', text: 'Protected body' }] }] };
  render(page('left', changed, invalid, body));
  await screen.findByRole('alert');
  expect(invalid).toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled();
  expect(body.content[0].attrs.unsupportedMeaning).toBe('retain me');
});

it('keeps the actual toolbar menu within the pane access boundary', async () => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  fireEvent.click(screen.getByRole('button', { name: '일반 텍스트' }));
  const menu = await screen.findByRole('menu');
  expect(menu.closest('.pane')).toBe(screen.getByRole('region', { name: 'left' }));
});

it('discards a late file upload after the pane access generation is revoked', async () => {
  let complete!: (value: { attachmentId: string; revision: number; name: string; mimeType: string }) => void;
  const upload = vi.fn(() => new Promise<{ attachmentId: string; revision: number; name: string; mimeType: string }>(resolve => { complete = resolve; }));
  const view = render(page('left', vi.fn(), vi.fn(), { type: 'doc', content: [{ type: 'paragraph' }] }, true, { ...api, upload }));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const input = view.container.querySelector('input[type="file"]'); expect(input).not.toBeNull();
  fireEvent.change(input!, { target: { files: [new File(['private'], 'private.txt', { type: 'text/plain' })] } });
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(1));
  act(() => clearAccess());
  await act(async () => { complete({ attachmentId: 'late-private-file', revision: 1, name: 'private.txt', mimeType: 'text/plain' }); });
  expect(JSON.stringify(editors.get('left')!.body.getJSON())).not.toContain('late-private-file');
});

it('uses the actual slash menu keyboard command only in its own pane and cleans up the popup', async () => {
  const view = render(<>{page('left')}{page('right')}</>);
  await waitFor(() => expect(editors.size).toBe(2));
  const left = editors.get('left')!.body;
  act(() => { left.commands.clearContent(); left.commands.focus(); left.commands.insertContent('/table'); });
  const menu = await screen.findByRole('listbox', { name: '슬래시 명령어' });
  expect(menu.closest('.pane')).toBe(screen.getByRole('region', { name: 'left' }));
  act(() => left.view.focus());
  await waitFor(() => expect(left.view.hasFocus()).toBe(true));
  fireEvent.keyDown(left.view.dom, { key: 'Enter' });
  await waitFor(() => expect(left.getJSON().content?.some(node => node.type === 'table')).toBe(true));
  expect(editors.get('right')!.body.getJSON().content?.some(node => node.type === 'table')).toBe(false);
  view.unmount(); expect(document.querySelector('[role="listbox"]')).toBeNull();
});

it.each([
  { filter: 'heading 1', node: 'heading', level: 1 },
  { filter: '제목 1', node: 'heading', level: 1 },
  { filter: 'heading 2', node: 'heading', level: 2 },
  { filter: '제목 2', node: 'heading', level: 2 },
  { filter: 'heading 3', node: 'heading', level: 3 },
  { filter: '제목 3', node: 'heading', level: 3 },
  { filter: 'horizontal rule', node: 'horizontalRule', level: undefined },
])('keeps the slash menu open for the filter "$filter" and runs the selected command on Enter', async ({ filter, node, level }) => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  act(() => { editor.commands.clearContent(); editor.commands.focus(); editor.commands.insertContent('/'); });
  for (const character of filter) act(() => { editor.commands.insertContent(character); });
  const menu = await screen.findByRole('listbox', { name: '슬래시 명령어' });
  expect(within(menu).getAllByRole('option').length).toBeGreaterThan(0);
  act(() => editor.view.focus());
  await waitFor(() => expect(editor.view.hasFocus()).toBe(true));
  fireEvent.keyDown(editor.view.dom, { key: 'Enter' });
  await waitFor(() => expect(editor.getJSON().content?.some(value => value.type === node && (level === undefined || value.attrs?.level === level))).toBe(true));
  expect(editor.getText()).not.toContain(`/${filter}`);
  await waitFor(() => expect(screen.queryByRole('listbox', { name: '슬래시 명령어' })).toBeNull());
});

it('closes the slash menu for prose after a space and on Escape', async () => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  const listbox = () => screen.queryByRole('listbox', { name: '슬래시 명령어' });
  act(() => { editor.commands.clearContent(); editor.commands.focus(); editor.commands.insertContent('/'); });
  await waitFor(() => expect(listbox()).not.toBeNull());
  for (const character of ' and then') act(() => { editor.commands.insertContent(character); });
  await waitFor(() => expect(listbox()).toBeNull());
  act(() => { editor.commands.clearContent(); editor.commands.focus(); editor.commands.insertContent('/heading'); });
  await waitFor(() => expect(listbox()).not.toBeNull());
  for (const character of ' is next') act(() => { editor.commands.insertContent(character); });
  await waitFor(() => expect(listbox()).toBeNull());
  act(() => { editor.commands.clearContent(); editor.commands.focus(); editor.commands.insertContent('/heading 1'); });
  await waitFor(() => expect(listbox()).not.toBeNull());
  act(() => editor.view.focus());
  fireEvent.keyDown(editor.view.dom, { key: 'Escape' });
  await waitFor(() => expect(listbox()).toBeNull());
  expect(editor.getText()).toBe('/heading 1');
});

it('keeps the editor context menu open while it scrolls and places its measured height inside the viewport', async () => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return this.getAttribute('role') === 'menu' ? new DOMRect(0, 0, 240, 547) : measure.call(this);
  });
  fireEvent.contextMenu(editor.view.dom, { clientX: 200, clientY: window.innerHeight - 140 });
  const menu = await screen.findByRole('menu', { name: '편집기 작업' });
  await waitFor(() => expect(parseFloat(menu.style.top) + 547).toBeLessThanOrEqual(window.innerHeight - 8));
  expect(parseFloat(menu.style.top)).toBeGreaterThanOrEqual(8);
  fireEvent.scroll(menu);
  expect(screen.getByRole('menu', { name: '편집기 작업' })).toBe(menu);
  fireEvent.scroll(window);
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());
});

it('keeps the first diagram when a second one is inserted right after it from the slash menu', async () => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  act(() => { editor.commands.clearContent(); editor.commands.focus(); });
  for (const filter of ['/mermaid', '/drawio']) {
    act(() => { editor.commands.insertContent(filter); });
    await screen.findByRole('listbox', { name: '슬래시 명령어' });
    act(() => editor.view.focus());
    fireEvent.keyDown(editor.view.dom, { key: 'Enter' });
    await waitFor(() => expect(screen.queryByRole('listbox', { name: '슬래시 명령어' })).toBeNull());
  }
  expect(editor.getJSON().content?.map(node => node.type)).toEqual(['mermaid', 'drawio', 'paragraph']);
});

it('moves through the editor context menu with arrow keys without closing it and returns focus to the editor on Escape', async () => {
  render(page('left'));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  fireEvent.contextMenu(editor.view.dom, { clientX: 200, clientY: 200 });
  const menu = await screen.findByRole('menu', { name: '편집기 작업' });
  await waitFor(() => expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: '붙여넣기' })));
  fireEvent.keyDown(document.activeElement!, { key: 'End' });
  expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: '파일 첨부' }));
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: 'Mermaid 다이어그램' }));
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
  expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: '붙여넣기' }));
  expect(screen.getByRole('menu', { name: '편집기 작업' })).toBe(menu);
  act(() => menu.focus());
  fireEvent.keyDown(menu, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(within(menu).getByRole('menuitem', { name: '파일 첨부' }));
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());
  expect(editor.view.hasFocus()).toBe(true);
});

function selectEditorText(editor: Editor, substring: string) {
  const walker = document.createTreeWalker(editor.view.dom, NodeFilter.SHOW_TEXT);
  let node: Node | null;
  while ((node = walker.nextNode())) {
    const index = (node.textContent ?? '').indexOf(substring);
    if (index >= 0) {
      const range = document.createRange();
      range.setStart(node, index);
      range.setEnd(node, index + substring.length);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      return;
    }
  }
  throw new Error(`Expected text "${substring}" in editor`);
}

function createContextMenuEvent(init: { pointerType?: string; firesTouchEvents?: boolean; button?: number; buttons?: number; clientX?: number; clientY?: number } = {}) {
  const event = new MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    button: init.button ?? 2,
    buttons: init.buttons ?? 0,
    clientX: init.clientX ?? 198,
    clientY: init.clientY ?? 250,
  });
  if (init.pointerType !== undefined) {
    Object.defineProperty(event, 'pointerType', { configurable: true, value: init.pointerType });
  }
  if (init.firesTouchEvents !== undefined) {
    Object.defineProperty(event, 'sourceCapabilities', {
      configurable: true,
      value: { firesTouchEvents: init.firesTouchEvents },
    });
  }
  return event;
}

function dispatchPointerDown(target: EventTarget, pointerType: string) {
  const event = new MouseEvent('pointerdown', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'pointerType', { configurable: true, value: pointerType });
  target.dispatchEvent(event);
}

it('preserves native touch long-press selection toolbar and handles without opening custom menus or stealing focus in editable and read-only modes', async () => {
  const onChange = vi.fn();
  const view = render(page('left', onChange));
  await waitFor(() => expect(editors.has('left')).toBe(true));
  const editor = editors.get('left')!.body;
  const editorContainer = editor.view.dom.closest('.editor-container') as HTMLElement;

  // 1. Direct touch contextmenu (without prior pointerdown) sets local touch modality before sync and suppresses both menus.
  act(() => { selectEditorText(editor, 'Original'); });
  const activeBefore = document.activeElement;
  const touchPointerEvent = createContextMenuEvent({ pointerType: 'touch', firesTouchEvents: true });
  act(() => { editor.view.dom.dispatchEvent(touchPointerEvent); });
  expect(touchPointerEvent.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('Original');
  expect(document.activeElement).toBe(activeBefore);

  // Wait past TipTap BubbleMenu default updateDelay (250ms) and verify floating formatting bubble does NOT obscure touch handles.
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)); });
  expect(within(editorContainer).queryByRole('button', { name: '굵게' })).toBeNull();

  // Docked toolbar still formats the touch-synced selection cleanly.
  fireEvent.click(within(screen.getByRole('region', { name: 'left' })).getByRole('button', { name: '굵게' }));
  expect(onChange).toHaveBeenCalled();
  expect(editor.getJSON().content?.[0].content?.[0].marks?.[0].type).toBe('bold');

  // 2. Mouse-compatible touch contextmenu (empty pointerType, sourceCapabilities.firesTouchEvents=true)
  const compatTouchEvent = createContextMenuEvent({ pointerType: '', firesTouchEvents: true });
  act(() => { editor.view.dom.dispatchEvent(compatTouchEvent); });
  expect(compatTouchEvent.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();

  // 3. Local touch fallback when neither pointerType nor sourceCapabilities is populated
  act(() => {
    dispatchPointerDown(editor.view.dom, 'touch');
    selectEditorText(editor, 'body');
  });
  const fallbackTouchEvent = createContextMenuEvent();
  act(() => { editor.view.dom.dispatchEvent(fallbackTouchEvent); });
  expect(fallbackTouchEvent.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('body');

  // 4. Read-only note body preserves native long-press without opening custom menu or forcing focus
  view.rerender(page('left', onChange, vi.fn(), { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Readonly body' }] }] }, false));
  await waitFor(() => expect(editor.isEditable).toBe(false));
  act(() => {
    dispatchPointerDown(editor.view.dom, 'touch');
    selectEditorText(editor, 'Readonly');
  });
  const readonlyEvent = createContextMenuEvent({ pointerType: 'touch', firesTouchEvents: true });
  act(() => { editor.view.dom.dispatchEvent(readonlyEvent); });
  expect(readonlyEvent.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('Readonly');
});

it('isolates touch modality per pane and retains desktop mouse, pen, DeX right-click, keyboard contextmenu, and mouse bubble menu', async () => {
  render(<>{page('left')}{page('right')}</>);
  await waitFor(() => expect(editors.size).toBe(2));
  const left = editors.get('left')!.body;
  const right = editors.get('right')!.body;
  const leftContainer = left.view.dom.closest('.editor-container') as HTMLElement;

  // Touching the left pane does not affect right-click or bubble menu in the independent right pane.
  act(() => { dispatchPointerDown(left.view.dom, 'touch'); });
  const rightContextMenu = createContextMenuEvent();
  act(() => { right.view.dom.dispatchEvent(rightContextMenu); });
  expect(rightContextMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  // Mouse right-click in the touched left pane resets modality, opens Editor actions, and restores mouse bubble menu.
  act(() => { dispatchPointerDown(left.view.dom, 'mouse'); });
  const mouseContextMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false });
  act(() => { left.view.dom.dispatchEvent(mouseContextMenu); });
  expect(mouseContextMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());
  act(() => { left.commands.setTextSelection({ from: 1, to: 9 }); });
  await waitFor(() => expect(within(leftContainer).getByRole('button', { name: '굵게' })).toBeTruthy());

  // Pen right-click and keyboard ContextMenu after touch both still open Editor actions.
  act(() => { dispatchPointerDown(left.view.dom, 'touch'); });
  const penContextMenu = createContextMenuEvent({ pointerType: 'pen', firesTouchEvents: false });
  act(() => { left.view.dom.dispatchEvent(penContextMenu); });
  expect(penContextMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  act(() => {
    dispatchPointerDown(left.view.dom, 'touch');
    fireEvent.keyDown(left.view.dom, { key: 'ContextMenu' });
  });
  const keyboardContextMenu = createContextMenuEvent({ pointerType: '' });
  act(() => { left.view.dom.dispatchEvent(keyboardContextMenu); });
  expect(keyboardContextMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
});

it('preserves native handle-drag contextmenu after touch long press while keeping real mouse right-clicks and keyboard contextmenu', async () => {
  const doc = {
    type: 'doc',
    content: [{ type: 'paragraph', content: [{ type: 'text', text: '测试间词语并拖动扩展选区' }] }],
  };
  render(<>{page('left', vi.fn(), vi.fn(), doc)}{page('right', vi.fn(), vi.fn(), doc)}</>);
  await waitFor(() => expect(editors.size).toBe(2));
  const left = editors.get('left')!.body;
  const right = editors.get('right')!.body;
  const leftContainer = left.view.dom.closest('.editor-container') as HTMLElement;

  // 1. Real APK238 V3 trace: touch long press selects '间' -> touch contextmenu button=-1 buttons=0.
  act(() => {
    dispatchPointerDown(left.view.dom, 'touch');
    selectEditorText(left, '间');
  });
  const initialTouchMenu = createContextMenuEvent({ pointerType: 'touch', firesTouchEvents: true, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(initialTouchMenu); });
  expect(initialTouchMenu.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(left.state.doc.textBetween(left.state.selection.from, left.state.selection.to)).toBe('间');

  // 2. Native right-handle drag extends '间' -> '间词语并拖' with NO intervening pointerdown/keydown,
  // firing WebView synthetic contextmenu(pointerType='mouse', button=-1, buttons=0, firesTouchEvents=false).
  act(() => { selectEditorText(left, '间词语并拖'); });
  const activeBeforeDrag = document.activeElement;
  const dragFollowupMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(dragFollowupMenu); });
  expect(dragFollowupMenu.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(left.state.doc.textBetween(left.state.selection.from, left.state.selection.to)).toBe('间词语并拖');
  expect(document.activeElement).toBe(activeBeforeDrag);

  // 3. Repeated handle drag extends further to '间词语并拖动' and stays native (no timers, no bubble overlay).
  act(() => { selectEditorText(left, '间词语并拖动'); });
  const secondDragMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(secondDragMenu); });
  expect(secondDragMenu.defaultPrevented).toBe(false);
  expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull();
  expect(left.state.doc.textBetween(left.state.selection.from, left.state.selection.to)).toBe('间词语并拖动');
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 320)); });
  expect(within(leftContainer).queryByRole('button', { name: '굵게' })).toBeNull();

  // 4. Independent right pane has no touch state, so even a no-button mouse contextmenu with active selection opens custom menu there.
  act(() => { selectEditorText(right, '间词语并拖'); });
  const rightNoButtonMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { right.view.dom.dispatchEvent(rightNoButtonMenu); });
  expect(rightNoButtonMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  // 5. Real mouse/DeX right-click (button=2) on left pane STILL opens custom menu even without prior pointerdown after touch.
  const realMouseRightClick = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: 2, buttons: 2 });
  act(() => { left.view.dom.dispatchEvent(realMouseRightClick); });
  expect(realMouseRightClick.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  // 6. After a new touch selection, collapsed selection (no active selection) does NOT treat no-button mouse contextmenu as handle drag.
  act(() => {
    dispatchPointerDown(left.view.dom, 'touch');
    left.view.dom.ownerDocument.getSelection()?.removeAllRanges();
    left.commands.setTextSelection(1);
  });
  const collapsedNoButtonMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(collapsedNoButtonMenu); });
  expect(collapsedNoButtonMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  // 7. New mouse pointerdown or keyboard keydown clears pane-local touch state even with active selection.
  act(() => {
    dispatchPointerDown(left.view.dom, 'touch');
    selectEditorText(left, '间词语并拖');
    dispatchPointerDown(left.view.dom, 'mouse');
  });
  const afterMouseDownMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(afterMouseDownMenu); });
  expect(afterMouseDownMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('menu', { name: '편집기 작업' })).toBeNull());

  act(() => {
    dispatchPointerDown(left.view.dom, 'touch');
    selectEditorText(left, '间词语并拖');
    fireEvent.keyDown(left.view.dom, { key: 'ContextMenu' });
  });
  const afterKeyboardMenu = createContextMenuEvent({ pointerType: 'mouse', firesTouchEvents: false, button: -1, buttons: 0 });
  act(() => { left.view.dom.dispatchEvent(afterKeyboardMenu); });
  expect(afterKeyboardMenu.defaultPrevented).toBe(true);
  expect(await screen.findByRole('menu', { name: '편집기 작업' })).toBeTruthy();
});
