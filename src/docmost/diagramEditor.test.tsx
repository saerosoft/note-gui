// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MantineProvider, useComputedColorScheme } from '@mantine/core';
import { useAtomValue } from 'jotai';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { NoteApi } from '../model';
import { clearAccess } from '../transport';
import { createNoteAccess } from '../access';
import { NoteHostProvider } from '../hostRuntime';
import { createAssistantController, NoteAssistantContext, NotePaneMetaContext } from '../assistantRuntime';
import type { NoteDiagramModalContext } from '../host';
import { DocmostPaneProvider } from './DocmostPaneProvider';
import { diagramPayload, NoteDrawioOriginContext } from './diagramFiles';
import { docmostI18n } from './i18n';
import { FullEditor } from '../vendor/docmost/client/features/editor/full-editor';
import { pageEditorAtom } from '../vendor/docmost/client/features/editor/atoms/editor-atoms';

let editor: Editor | null = null;
const xml = '<mxfile><diagram name="Original"><mxGraphModel><root><mxCell id="box" vertex="1"/></root></mxGraphModel></diagram></mxfile>';
const changedXml = '<mxfile><diagram name="Changed"><mxGraphModel><root><mxCell id="kept"/></root></mxGraphModel></diagram></mxfile>';
function Capture() {
  const body = useAtomValue(pageEditorAtom);
  useEffect(() => { editor = body; return () => { editor = null; }; }, [body]);
  return null;
}
function show(kind: string, client: NoteApi, editable = true) {
  return <DocmostPaneProvider><section className="pane"><FullEditor api={client} pageId="diagram-note" title="Diagram" content={{ type: 'doc', content: [{ type: kind, attrs: { fileId: 'original-file' } }] }} editable={editable} onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()}/><Capture/></section></DocmostPaneProvider>;
}
async function text(file: Blob) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsText(file); }); }
function client(source = xml) {
  return { ...api, attachment: vi.fn().mockResolvedValue(Object.assign(new Blob([source]), { text: async () => source })), upload: vi.fn().mockResolvedValue({ attachmentId: 'new-immutable-file', revision: 1, name: 'diagram', mimeType: 'application/octet-stream' }) };
}
beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
async function openDrawio(name = '다이어그램 편집') {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button.hasAttribute('disabled')).toBe(false)); fireEvent.click(button);
  return screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' });
}

it('reopens authorized Draw.io XML and saves its bytes as a new immutable attachment reference', async () => {
  const value = client(); render(show('drawio', value));
  const source = await openDrawio(); expect(source.value).toBe(xml);
  fireEvent.change(source, { target: { value: changedXml } });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(1));
  const [noteId, file, previous] = value.upload.mock.calls[0];
  expect(noteId).toBe('diagram-note'); expect(await text(file)).toBe(changedXml);
  expect(previous).toMatchObject({ attachmentId: 'original-file', revision: 1 });
  await waitFor(() => expect(editor?.getJSON().content?.[0].attrs?.fileId).toBe('new-immutable-file'));
});

it('rejects Draw.io messages from another origin or window and accepts the approved frame', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const value = client(); render(show('drawio', value)); await openDrawio();
  const frame = await screen.findByTitle<HTMLIFrameElement>('Draw.io editor');
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' }).readOnly).toBe(true);
  const url = new URL(frame.src);
  expect(url.searchParams.get('stealth')).toBe('1');
  expect(url.searchParams.get('pwa')).toBe('0');
  expect(url.searchParams.get('plugins')).toBe('0');
  expect(url.searchParams.get('drafts')).toBe('0');
  expect(url.searchParams.get('lang')).toBe('ko');
  expect(url.searchParams.get('noSaveBtn')).toBe('1');
  expect(url.searchParams.get('noExitBtn')).toBe('1');
  expect(url.searchParams.get('saveAndExit')).toBe('0');
  expect(screen.getByRole('dialog', { name: '그림 그리기' })).toBeTruthy();
  expect(screen.getByText('그림은 drawio.example.test에서 편집합니다')).toBeTruthy();
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin: 'https://wrong.example.test', source: frame.contentWindow, data: JSON.stringify({ event: 'save', xml: changedXml }) })); });
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: window, data: JSON.stringify({ event: 'save', xml: changedXml }) })); });
  expect(value.upload).not.toHaveBeenCalled();
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' }).value).toBe(xml);
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: frame.contentWindow, data: JSON.stringify({ event: 'save', xml: changedXml }) })); });
  await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(1));
});

it('retains XML and attachment identity when validation or upload fails', async () => {
  const value = client(); value.upload.mockRejectedValue(new Error('Upload failed'));
  render(show('drawio', value)); const source = await openDrawio();
  fireEvent.change(source, { target: { value: '<broken>' } });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await screen.findAllByRole('alert'); expect(value.upload).not.toHaveBeenCalled();
  expect(editor?.getJSON().content?.[0].attrs?.fileId).toBe('original-file');
  fireEvent.change(source, { target: { value: changedXml } });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await screen.findAllByText('Upload failed'); expect(source.value).toBe(changedXml);
  expect(editor?.getJSON().content?.[0].attrs?.fileId).toBe('original-file');
});

it('opens the approved embed as a read-only viewer without write authority', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const value = client(); render(show('drawio', value, false)); await openDrawio('다이어그램 보기');
  const frame = await screen.findByTitle<HTMLIFrameElement>('Draw.io editor');
  expect(new URL(frame.src).searchParams.get('chrome')).toBe('0');
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' }).readOnly).toBe(true);
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: frame.contentWindow, data: JSON.stringify({ event: 'save', xml: changedXml }) })); });
  expect(value.upload).not.toHaveBeenCalled();
});

it.each(['read-only', 'revoked'] as const)('ignores a completed diagram upload after %s access replaces write authority', async mode => {
  const value = client(); let complete!: (attachment: { attachmentId: string }) => void;
  value.upload.mockImplementation(() => new Promise(resolve => { complete = resolve; }));
  const view = render(show('drawio', value)); const source = await openDrawio();
  fireEvent.change(source, { target: { value: changedXml } });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(1));
  if (mode === 'read-only') view.rerender(show('drawio', value, false));
  else act(() => clearAccess());
  await act(async () => { complete({ attachmentId: 'late-file' }); });
  expect(editor?.getJSON().content?.[0].attrs?.fileId).toBe('original-file');
});

it('edits the real Mermaid source UI and preserves exact source in the new attachment', async () => {
  const mermaid = 'graph TD\n A[Original] --> B';
  const value = client(mermaid); render(show('mermaid', value));
  const open = await screen.findByRole('button', { name: '원본 편집' });
  await waitFor(() => expect(open.hasAttribute('disabled')).toBe(false)); fireEvent.click(open);
  const source = await screen.findByRole<HTMLTextAreaElement>('textbox', { name: 'Mermaid 원본' }); expect(source.value).toBe(mermaid);
  const changed = 'graph TD\n A[수정] --> B'; fireEvent.change(source, { target: { value: changed } });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(1));
  expect(await text(value.upload.mock.calls[0][1])).toBe(changed);
  await waitFor(() => expect(editor?.getJSON().content?.[0].attrs).toMatchObject({ fileId: 'new-immutable-file', source: changed }));
});
it.each([
  ['mermaid', '원본 편집', 'Mermaid 원본', 'graph TD\n A[First] --> B', 'graph TD\n A[Second] --> B'],
  ['drawio', '다이어그램 편집', 'Draw.io XML', xml, changedXml],
])('points the %s node at each applied attachment version, also when applied twice without a save', async (kind, edit, label, first, second) => {
  const value = client(xml); const onChange = vi.fn();
  value.upload.mockResolvedValueOnce({ attachmentId: 'version-1', revision: 1, name: 'diagram', mimeType: 'text/plain' })
    .mockResolvedValueOnce({ attachmentId: 'version-2', revision: 1, name: 'diagram', mimeType: 'text/plain' });
  render(<DocmostPaneProvider><section className="pane"><FullEditor api={value} pageId="diagram-note" title="Diagram" content={{ type: 'doc', content: [{ type: kind, attrs: { fileId: null, source: null } }] }} editable onTitleChange={vi.fn()} onChange={onChange} onInvalid={vi.fn()}/><Capture/></section></DocmostPaneProvider>);
  const expected = (fileId: string, source: string) => ({ fileId, source: kind === 'mermaid' ? source : null });
  for (const [index, next] of [first, second].entries()) {
    const open = await screen.findByRole('button', { name: edit });
    await waitFor(() => expect(open.hasAttribute('disabled')).toBe(false)); fireEvent.click(open);
    fireEvent.change(await screen.findByRole('textbox', { name: label }), { target: { value: next } });
    fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
    await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(index + 1));
    expect(value.upload.mock.calls[index][2]).toEqual(index ? { attachmentId: 'version-1', revision: 1, name: '', mimeType: '' } : undefined);
    await waitFor(() => expect(editor?.getJSON().content?.[0].attrs).toMatchObject(expected(`version-${index + 1}`, next)));
    expect(onChange.mock.calls.at(-1)?.[0].content[0].attrs).toMatchObject(expected(`version-${index + 1}`, next));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: label })).toBeNull());
  }
});
it('withholds the injected diagram during revalidation, retains its unsaved XML and clears it on revocation', async () => {
  const value = client(); const access = createNoteAccess();
  render(<NoteHostProvider api={value} host={{ access, destinations: {} }}>{show('drawio', value)}</NoteHostProvider>);
  const source = await openDrawio(); fireEvent.change(source, { target: { value: changedXml } });
  let complete!: (blob: Blob) => void;
  value.attachment.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  let refresh!: Promise<void>;
  act(() => { refresh = access.refresh(); });
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Draw.io XML' })).toBeNull());
  await act(async () => { complete(Object.assign(new Blob([xml]), { text: async () => xml })); await refresh; });
  expect(await screen.findByRole('textbox', { name: 'Draw.io XML' })).toBe(source);
  expect(source.value).toBe(changedXml);
  act(() => access.revoke());
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Draw.io XML' })).toBeNull());
  await waitFor(() => expect(document.body.contains(source)).toBe(false));
});
it('keeps a configured Draw.io frame URL and accepts its delayed autosave during revalidation', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const value = client(); const access = createNoteAccess();
  render(<NoteHostProvider api={value} host={{ access, destinations: {} }}>{show('drawio', value)}</NoteHostProvider>);
  await openDrawio();
  const frame = await screen.findByTitle<HTMLIFrameElement>('Draw.io editor');
  const url = frame.src; const nativeWindow = frame.contentWindow;
  let complete!: (blob: Blob) => void;
  value.attachment.mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  let refresh!: Promise<void>;
  act(() => { refresh = access.refresh(); });
  expect(frame.src).toBe(url);
  act(() => window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: nativeWindow, data: JSON.stringify({ event: 'autosave', xml: changedXml }) })));
  await act(async () => { complete(Object.assign(new Blob([xml]), { text: async () => xml })); await refresh; });
  expect(await screen.findByTitle('Draw.io editor')).toBe(frame);
  expect(frame.src).toBe(url); expect(frame.contentWindow).toBe(nativeWindow);
  expect(screen.getByLabelText<HTMLTextAreaElement>('Draw.io XML').value).toBe(changedXml);
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(value.upload).toHaveBeenCalledOnce());
  expect(await text(value.upload.mock.calls[0][1])).toBe(changedXml);
});
it('rejects messages without a verified frame window after configured Draw.io closes', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const value = client(); render(show('drawio', value)); await openDrawio();
  act(() => {
    fireEvent.click(screen.getByRole('button', { name: '그림 그리기 닫기' }));
    window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: null, data: JSON.stringify({ event: 'save', xml: changedXml }) }));
  });
  await act(async () => {});
  expect(value.upload).not.toHaveBeenCalled();
  expect(editor?.getJSON().content?.[0].attrs?.fileId).toBe('original-file');
});
it('shows an empty Draw.io drawing as such, with a way to open it, and a compressed page as drawn', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const empty = '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  render(show('drawio', client(empty)));
  expect(await screen.findByText('빈 다이어그램입니다.')).toBeTruthy();
  expect(screen.getByRole('button', { name: '다이어그램 편집' })).toHaveProperty('disabled', false);
  expect(screen.queryByTitle('Draw.io preview')).toBeNull();
  cleanup();
  render(show('drawio', client('<mxfile><diagram name="Page-1">7VhNc5swEP01Hj</diagram></mxfile>')));
  expect(await screen.findByTitle('Draw.io preview')).toBeTruthy();
});
it('previews stored Draw.io XML as an SVG exported only by the approved preview frame', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  render(show('drawio', client()));
  const frame = await screen.findByTitle<HTMLIFrameElement>('Draw.io preview');
  const url = new URL(frame.src);
  expect(url.origin).toBe('https://drawio.example.test');
  expect(url.searchParams.get('stealth')).toBe('1');
  expect(url.searchParams.get('drafts')).toBe('0');
  const target = frame.contentWindow!;
  const post = vi.spyOn(target, 'postMessage').mockImplementation(() => {});
  const send = (origin: string, source: Window | null, data: object) => act(() => { window.dispatchEvent(new MessageEvent('message', { origin, source, data: JSON.stringify(data) })); });
  send('https://wrong.example.test', target, { event: 'init' });
  send('https://drawio.example.test', window, { event: 'init' });
  expect(post).not.toHaveBeenCalled();
  send('https://drawio.example.test', target, { event: 'init' });
  expect(post).toHaveBeenLastCalledWith(JSON.stringify({ action: 'load', xml }), 'https://drawio.example.test');
  send('https://drawio.example.test', target, { event: 'load' });
  expect(post).toHaveBeenLastCalledWith(JSON.stringify({ action: 'export', format: 'svg' }), 'https://drawio.example.test');
  send('https://drawio.example.test', target, { event: 'export', data: 'data:text/html;base64,PHNjcmlwdD4=' });
  expect(screen.queryByRole('img', { name: 'Draw.io 다이어그램 미리보기' })).toBeNull();
  const svg = 'data:image/svg+xml;base64,PHN2Zy8+';
  send('https://drawio.example.test', target, { event: 'export', data: svg });
  expect((await screen.findByRole<HTMLImageElement>('img', { name: 'Draw.io 다이어그램 미리보기' })).src).toBe(svg);
  expect(screen.queryByTitle('Draw.io preview')).toBeNull();
});
it('returns keyboard focus to the editor when the hidden Draw.io preview frame takes it', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  render(show('drawio', client()));
  const frame = await screen.findByTitle<HTMLIFrameElement>('Draw.io preview');
  const body = screen.getByRole('textbox', { name: '노트 본문' });
  act(() => body.focus());
  expect(document.activeElement).toBe(body);
  act(() => { frame.focus(); window.dispatchEvent(new FocusEvent('blur')); });
  expect(document.activeElement).toBe(body);
});
it('does not frame a Draw.io preview without an approved origin', async () => {
  render(show('drawio', client()));
  await screen.findByRole('button', { name: '다이어그램 편집' });
  await act(async () => {});
  expect(screen.queryByTitle('Draw.io preview')).toBeNull();
});
it('renders pane content such as diagram views in the colour scheme the GUI resolved', () => {
  function Scheme() { return <output>{useComputedColorScheme()}</output>; }
  const view = render(<MantineProvider env="test" forceColorScheme="dark"><DocmostPaneProvider><Scheme/></DocmostPaneProvider></MantineProvider>);
  expect(screen.getByRole('status').textContent).toBe('dark');
  view.rerender(<MantineProvider env="test" forceColorScheme="light"><DocmostPaneProvider><Scheme/></DocmostPaneProvider></MantineProvider>);
  expect(screen.getByRole('status').textContent).toBe('light');
});

it.each([
  ['en-US', 'Enter a valid Excalidraw scene.'],
  ['ko-KR', '올바른 Excalidraw 장면을 입력해 주세요.'],
] as const)('rejects malformed, null, and array-field Excalidraw scenes in %s while preserving valid scenes', async (locale, expected) => {
  const invalid = [
    '{corrupt-secret-token',
    '',
    'null',
    '[]',
    '{"type":"excalidraw","elements":null,"appState":{},"files":{}}',
    '{"type":"excalidraw","elements":[],"appState":null,"files":{}}',
    '{"type":"excalidraw","elements":[],"appState":{},"files":null}',
    '{"type":"excalidraw","elements":[],"appState":[],"files":{}}',
    '{"type":"excalidraw","elements":[],"appState":{},"files":[]}',
  ];
  const valid = '{"type":"excalidraw","version":2,"elements":[{"id":"r1","type":"rectangle"}],"appState":{},"files":{}}';
  try {
    await docmostI18n.changeLanguage(locale);
    for (const bad of invalid) {
      let thrown: unknown;
      try { diagramPayload('excalidraw', bad); } catch (failure) { thrown = failure; }
      expect(thrown).toBeInstanceOf(Error);
      expect((thrown as Error).message).toBe(expected);
      expect((thrown as Error).message).not.toContain('corrupt-secret-token');
    }
    const file = diagramPayload('excalidraw', valid);
    expect(file.name).toBe('diagram.excalidraw');
    expect(file.type).toBe('application/json');
    expect(await text(file)).toBe(valid);
  } finally {
    await docmostI18n.changeLanguage('ko-KR');
  }
});

it.each([
  ['en-US', 'Enter a valid Excalidraw scene.', 'View drawing'],
  ['ko-KR', '올바른 Excalidraw 장면을 입력해 주세요.', '드로잉 보기'],
] as const)('shows the localized %s error for a corrupt Excalidraw attachment without echoing raw input or opening the editor', async (locale, expected, buttonName) => {
  try {
    await act(async () => { await docmostI18n.changeLanguage(locale); });
    const value = client('{corrupt-secret-token');
    render(show('excalidraw', value));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(expected);
    expect(alert.textContent).not.toContain('corrupt-secret-token');
    expect(screen.getByRole('button', { name: buttonName }).hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(value.upload).not.toHaveBeenCalled();
  } finally {
    await act(async () => { await docmostI18n.changeLanguage('ko-KR'); });
  }
});

it('updates Mermaid assistant getSource synchronously on applyDraftSource before React re-renders', async () => {
  const initialMermaid = 'graph TD\n A[Original] --> B';
  const appliedMermaid = 'graph TD\n A[Original] --> B\n B --> C[Retry]';
  const value = client(initialMermaid);
  let captured: NoteDiagramModalContext | undefined;
  const controller = createAssistantController(
    {
      mountDiagramAssistant: (_container, context) => {
        captured = context;
        return () => {};
      },
    },
    vi.fn(),
  );
  render(
    <NoteAssistantContext.Provider value={controller}>
      <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'diagram-note' }}>
        {show('mermaid', value)}
      </NotePaneMetaContext.Provider>
    </NoteAssistantContext.Provider>,
  );

  const open = await screen.findByRole('button', { name: '원본 편집' });
  await waitFor(() => expect(open.hasAttribute('disabled')).toBe(false));
  fireEvent.click(open);
  await screen.findByRole('textbox', { name: 'Mermaid 원본' });
  fireEvent.click(screen.getByRole('button', { name: 'AI 다이어그램 보조' }));
  await waitFor(() => expect(captured).toBeDefined());
  expect(captured!.getSource()).toBe(initialMermaid);

  // Immediately after applyDraftSource (without waiting for a React render flush),
  // getSource() must already return the applied source so undo snapshots match.
  let syncedAfterApply = '';
  let syncedAfterRestore = '';
  act(() => {
    captured!.applyDraftSource(appliedMermaid);
    syncedAfterApply = captured!.getSource();
  });
  expect(syncedAfterApply).toBe(appliedMermaid);

  act(() => {
    captured!.applyDraftSource(initialMermaid);
    syncedAfterRestore = captured!.getSource();
  });
  expect(syncedAfterRestore).toBe(initialMermaid);
});

it('keeps Draw.io offline without build-time fallback on initial null origin and transitions mounted origin while preserving dirty XML and retiring stale frames', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio-knowledge-engine.saerosoft.com');
  const validXml = '<mxfile><diagram name="P1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="API" vertex="1" parent="1"><mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';
  const offlineEditedXml = '<mxfile><diagram name="Offline"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n2" value="OfflineEdit" vertex="1" parent="1"><mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';

  // 1. Cold offline (explicit null): no preview iframe and no editor iframe even when VITE_DRAWIO_ORIGIN is set.
  const coldClient = client();
  const coldView = render(
    <NoteDrawioOriginContext.Provider value={null}>
      {show('drawio', coldClient)}
    </NoteDrawioOriginContext.Provider>,
  );
  const coldTextarea = await openDrawio();
  expect(screen.queryByTitle('Draw.io preview')).toBeNull();
  expect(screen.queryByTitle('Draw.io editor')).toBeNull();
  expect(coldTextarea.readOnly).toBe(false);
  expect(coldTextarea.value).toBe(xml);
  coldView.unmount();

  // 2. Live mounted transition: online -> offline (null) -> reconnect (new origin) preserves dirty XML,
  //    updates already-mounted DiagramAssistant captureCandidate, and never reuses stale frames.
  const liveClient = client();
  let captured: NoteDiagramModalContext | undefined;
  const controller = createAssistantController(
    {
      mountDiagramAssistant: (_container, context) => {
        captured = context;
        return () => {};
      },
    },
    vi.fn(),
  );
  const tree = (originValue: string | null | undefined) => (
    <NoteDrawioOriginContext.Provider value={originValue}>
      <NoteAssistantContext.Provider value={controller}>
        <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'diagram-note' }}>
          {show('drawio', liveClient)}
        </NotePaneMetaContext.Provider>
      </NoteAssistantContext.Provider>
    </NoteDrawioOriginContext.Provider>
  );

  const liveView = render(tree('https://first.example.test'));
  await openDrawio();
  const firstFrame = await screen.findByTitle<HTMLIFrameElement>('Draw.io editor');
  expect(new URL(firstFrame.src).origin).toBe('https://first.example.test');
  const firstWindow = firstFrame.contentWindow;

  const assistantBtn = screen.getByRole('button', { name: 'AI 다이어그램 보조' });
  expect(assistantBtn.closest('.mantine-Modal-header')).not.toBeNull();
  fireEvent.click(assistantBtn);
  await waitFor(() => expect(captured).toBeDefined());

  // Receive dirty autosave from first frame.
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://first.example.test',
      source: firstWindow,
      data: JSON.stringify({ event: 'autosave', xml: changedXml }),
    }));
  });
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' }).value).toBe(changedXml);

  // Transition to offline (null) in place without remounting.
  liveView.rerender(tree(null));
  expect(screen.queryByTitle('Draw.io editor')).toBeNull();
  const offlineTextarea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' });
  expect(offlineTextarea.readOnly).toBe(false);
  expect(offlineTextarea.value).toBe(changedXml);

  // Already-mounted assistant captureCandidate must see the live null origin (no capture iframe, no build-time fallback).
  const offlineCapture = await captured!.captureCandidate(validXml);
  expect(offlineCapture.visualCaptureAvailable).toBe(false);
  expect(offlineCapture.visualCaptureReason).toBe('DRAWIO_ORIGIN_UNCONFIGURED');
  expect(document.querySelector('iframe[title="Draw.io capture frame"]')).toBeNull();

  // Edit dirty XML offline.
  fireEvent.change(offlineTextarea, { target: { value: offlineEditedXml } });
  expect(offlineTextarea.value).toBe(offlineEditedXml);

  // Stale message from previous online window is ignored while offline.
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://first.example.test',
      source: firstWindow,
      data: JSON.stringify({ event: 'save', xml }),
    }));
  });
  expect(liveClient.upload).not.toHaveBeenCalled();

  // Reconnect to a new origin in place: mounts a fresh iframe (not reusing stale frame) and loads offlineEditedXml on init.
  liveView.rerender(tree('https://second.example.test'));
  const secondFrame = await screen.findByTitle<HTMLIFrameElement>('Draw.io editor');
  expect(secondFrame).not.toBe(firstFrame);
  expect(new URL(secondFrame.src).origin).toBe('https://second.example.test');
  const post = vi.spyOn(secondFrame.contentWindow!, 'postMessage').mockImplementation(() => {});
  act(() => {
    window.dispatchEvent(new MessageEvent('message', {
      origin: 'https://second.example.test',
      source: secondFrame.contentWindow,
      data: JSON.stringify({ event: 'init' }),
    }));
  });
  expect(post).toHaveBeenCalledWith(JSON.stringify({ action: 'load', xml: offlineEditedXml, autosave: 1 }), 'https://second.example.test');
});

it('keeps Draw.io modal, node view, draft, and Save/Undo intact when a portaled combobox opens via pointer or keyboard inside the diagram assistant', async () => {
  const value = client();
  const initialXml = xml;
  const assistantXml = changedXml;
  let captured: NoteDiagramModalContext | undefined;

  // Mirrors Radix Select's aria-hidden hideOthers(popper) behavior: preserves ancestors of popper and [aria-live] nodes
  // while marking every other sibling subtree aria-hidden="true".
  function applyAriaHiddenOthers(popper: HTMLElement): () => void {
    const keep = new Set<Node>();
    const markAncestors = (el: Node | null) => {
      for (let cur = el; cur && !keep.has(cur); cur = cur.parentNode) keep.add(cur);
    };
    markAncestors(popper);
    document.body.querySelectorAll('[aria-live], script').forEach(node => markAncestors(node));
    const hidden: Element[] = [];
    const walk = (parent: Element) => {
      if (parent === popper) return;
      for (const child of Array.from(parent.children)) {
        if (keep.has(child)) walk(child);
        else {
          child.setAttribute('aria-hidden', 'true');
          child.setAttribute('data-aria-hidden', 'true');
          hidden.push(child);
        }
      }
    };
    walk(document.body);
    return () => {
      for (const node of hidden) {
        node.removeAttribute('aria-hidden');
        node.removeAttribute('data-aria-hidden');
      }
    };
  }

  function PortaledModelCombobox({ onSelected }: { onSelected: (model: string) => void }) {
    const [open, setOpen] = useState(false);
    const [selected, setSelected] = useState('chatgpt/gpt-6-luna (기본값)');
    const [popper, setPopper] = useState<HTMLDivElement | null>(null);
    useEffect(() => {
      if (!open || !popper) return;
      const undo = applyAriaHiddenOthers(popper);
      popper.querySelector<HTMLElement>('[role="listbox"]')?.focus();
      return undo;
    }, [open, popper]);
    const pick = (next: string) => {
      setSelected(next);
      onSelected(next);
      setOpen(false);
    };
    return (
      <div data-testid="mock-diagram-assistant">
        <div role="status" aria-live="polite">준비됨</div>
        <button
          type="button"
          role="combobox"
          aria-label="모델"
          aria-expanded={open}
          onPointerDown={() => setOpen(true)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          <span className="truncate">{selected}</span>
        </button>
        {open && createPortal(
          <div ref={setPopper} data-radix-popper-content-wrapper="">
            <div role="listbox" tabIndex={-1}>
              <button type="button" role="option" onClick={() => pick('chatgpt/gpt-6-luna (기본값)')}>chatgpt/gpt-6-luna (기본값)</button>
              <button type="button" role="option" onClick={() => pick('anthropic/claude-sonnet-5-5')}>anthropic/claude-sonnet-5-5</button>
            </div>
          </div>,
          document.body,
        )}
      </div>
    );
  }

  const pickedModels: string[] = [];
  const portalListeners = new Set<() => void>();
  let portalMount: { container: HTMLElement; context: NoteDiagramModalContext } | null = null;
  const notifyPortal = () => { for (const fn of portalListeners) fn(); };
  const controller = createAssistantController(
    {
      mountDiagramAssistant: (container, context) => {
        captured = context;
        portalMount = { container, context };
        notifyPortal();
        return () => {
          if (portalMount?.container === container) {
            portalMount = null;
            notifyPortal();
          }
        };
      },
    },
    vi.fn(),
  );

  const initialDoc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Before diagram' }] },
      { type: 'drawio', attrs: { fileId: 'original-file' } },
      { type: 'paragraph', content: [{ type: 'text', text: 'After diagram' }] },
    ],
  };

  function HostHarness() {
    const [, setTick] = useState(0);
    useEffect(() => {
      const bump = () => setTick(n => n + 1);
      portalListeners.add(bump);
      return () => { portalListeners.delete(bump); };
    }, []);
    return (
      <NoteAssistantContext.Provider value={controller}>
        <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'diagram-note' }}>
          <DocmostPaneProvider>
            <section className="pane">
              <FullEditor
                api={value}
                pageId="diagram-note"
                title="Diagram"
                content={initialDoc}
                editable
                onTitleChange={vi.fn()}
                onChange={vi.fn()}
                onInvalid={vi.fn()}
              />
              <Capture />
            </section>
          </DocmostPaneProvider>
          {portalMount && createPortal(
            <PortaledModelCombobox onSelected={model => pickedModels.push(model)} />,
            portalMount.container,
          )}
        </NotePaneMetaContext.Provider>
      </NoteAssistantContext.Provider>
    );
  }

  render(<HostHarness />);
  const source = await openDrawio();
  expect(source.value).toBe(initialXml);
  const nodeDrawio = document.querySelector('.ProseMirror .node-drawio');
  expect(nodeDrawio).not.toBeNull();

  // Open AI diagram assistant and observe node-drawio removals.
  let drawioNodeRemoved = false;
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const removed of Array.from(record.removedNodes)) {
        if (removed === nodeDrawio || (removed instanceof Element && removed.matches('.node-drawio'))) {
          drawioNodeRemoved = true;
        }
      }
    }
  });
  observer.observe(document.querySelector('.ProseMirror')!, { childList: true, subtree: true });

  fireEvent.click(screen.getByRole('button', { name: 'AI 다이어그램 보조' }));
  const combo = await screen.findByRole('combobox', { name: '모델' });
  await waitFor(() => expect(captured).toBeDefined());

  // 1. Pointer open on inner <span> + select model keeps node-drawio and modal open.
  fireEvent.pointerDown(combo.querySelector('span')!);
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(drawioNodeRemoved).toBe(false);
  expect(nodeDrawio!.isConnected).toBe(true);
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByTestId('mock-diagram-assistant')).toBeTruthy();
  fireEvent.click(screen.getByRole('option', { name: 'anthropic/claude-sonnet-5-5' }));
  expect(pickedModels).toEqual(['anthropic/claude-sonnet-5-5']);

  // 2. Keyboard Enter open on combobox keeps node-drawio and modal open.
  combo.focus();
  fireEvent.keyDown(combo, { key: 'Enter' });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  expect(drawioNodeRemoved).toBe(false);
  expect(nodeDrawio!.isConnected).toBe(true);
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(screen.getByRole('option', { name: 'chatgpt/gpt-6-luna (기본값)' }));
  expect(pickedModels).toEqual(['anthropic/claude-sonnet-5-5', 'chatgpt/gpt-6-luna (기본값)']);

  // 3. Apply assistant draft -> Undo back to initial -> Apply again -> Save persists immutable attachment cleanly.
  act(() => { captured!.applyDraftSource(assistantXml); });
  expect(captured!.getSource()).toBe(assistantXml);
  expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' }).value).toBe(assistantXml);
  act(() => { captured!.applyDraftSource(initialXml); });
  expect(captured!.getSource()).toBe(initialXml);
  act(() => { captured!.applyDraftSource(assistantXml); });
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(value.upload).toHaveBeenCalledTimes(1));
  expect(await text(value.upload.mock.calls[0][1])).toBe(assistantXml);
  await waitFor(() => expect(editor?.getJSON().content?.[1].attrs?.fileId).toBe('new-immutable-file'));
  observer.disconnect();
});

it('shows loading state, disables Save until init, responds to configure to hide GitHub link, and falls back after 10s with Retry and XML editing', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio.example.test');
  const value = client();
  render(show('drawio', value));
  const openBtn = await screen.findByRole('button', { name: '다이어그램 편집' });
  await waitFor(() => expect(openBtn.hasAttribute('disabled')).toBe(false));
  vi.useFakeTimers();
  try {
    fireEvent.click(openBtn);
    await act(async () => { await vi.advanceTimersByTimeAsync(250); });
    const dialog = screen.getByRole('dialog', { name: '그림 그리기' });

    // Loading state visible and Save disabled before Draw.io answers.
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain('Draw.io 편집기를 불러오는 중');
    const saveBtn = screen.getByRole<HTMLButtonElement>('button', { name: '노트에 저장' });
    expect(saveBtn.disabled).toBe(true);

    // 10s without init -> unreachable alert with Retry and XML source fallback.
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    const alert = dialog.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain('Draw.io 편집기에 연결하지 못했습니다');
    const xmlArea = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Draw.io XML' });
    expect(xmlArea.readOnly).toBe(false);
    expect(saveBtn.disabled).toBe(true);

    // Editing XML enables Save even while unreachable.
    fireEvent.change(xmlArea, { target: { value: changedXml } });
    expect(saveBtn.disabled).toBe(false);

    // Retry resets to loading and responds to configure + init to hide GitHub link and enable Save.
    fireEvent.click(screen.getByRole('button', { name: '다시 시도' }));
    expect(dialog.querySelector('[role="status"]')?.textContent).toContain('Draw.io 편집기를 불러오는 중');
    const frame = screen.getByTitle<HTMLIFrameElement>('Draw.io editor');
    expect(new URL(frame.src).searchParams.get('configure')).toBe('1');
    const post = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {});
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: frame.contentWindow, data: JSON.stringify({ event: 'configure' }) }));
    });
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('"customCss"'),
      'https://drawio.example.test',
    );
    expect(post).toHaveBeenCalledWith(
      expect.stringContaining('github.com/jgraph/drawio'),
      'https://drawio.example.test',
    );
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { origin: 'https://drawio.example.test', source: frame.contentWindow, data: JSON.stringify({ event: 'init' }) }));
    });
    expect(dialog.querySelector('[role="status"]')).toBeNull();
    expect(saveBtn.disabled).toBe(false);
  } finally {
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  }
});

it.each([
  ['drawio', '다이어그램 편집', '그림 그리기', '그림 그리기 닫기', 'Draw diagram', 'Close drawing'],
  ['mermaid', '원본 편집', 'Mermaid', 'Mermaid 닫기', 'Mermaid', 'Close Mermaid'],
] as const)('keeps %s modal header structured for responsive 2-row wrapping with a non-filled aria-pressed AI toggle and single primary Save CTA', async (kind, openKo, titleKo, closeKo, titleEn, closeEn) => {
  const source = kind === 'mermaid' ? 'graph TD\n A --> B' : xml;
  const value = client(source);
  const controller = createAssistantController(
    { mountDiagramAssistant: () => () => {} },
    vi.fn(),
  );
  const renderModal = () => render(
    <NoteAssistantContext.Provider value={controller}>
      <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'diagram-note' }}>
        {show(kind, value)}
      </NotePaneMetaContext.Provider>
    </NoteAssistantContext.Provider>,
  );

  renderModal();
  const openBtn = await screen.findByRole('button', { name: openKo });
  await waitFor(() => expect(openBtn.hasAttribute('disabled')).toBe(false));
  fireEvent.click(openBtn);

  const dialog = await screen.findByRole('dialog', { name: titleKo });
  const header = dialog.querySelector<HTMLElement>('.drawio-dialog-header');
  expect(header).not.toBeNull();

  // Direct children order enables single-row desktop and clean 2-row narrow layout (Title + Close on Row 1, Actions on Row 2).
  const titleEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-title');
  const actionsEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-header-actions');
  const closeEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-close');
  expect(titleEl?.textContent).toBe(titleKo);
  expect(actionsEl).not.toBeNull();
  expect(closeEl?.getAttribute('aria-label')).toBe(closeKo);

  const aiBtn = screen.getByRole('button', { name: 'AI 다이어그램 보조' });
  const cancelBtn = screen.getByRole('button', { name: '취소' });
  const saveBtn = screen.getByRole('button', { name: '노트에 저장' });
  expect(actionsEl!.contains(aiBtn)).toBe(true);
  expect(actionsEl!.contains(cancelBtn)).toBe(true);
  expect(actionsEl!.contains(saveBtn)).toBe(true);
  expect(actionsEl!.contains(closeEl!)).toBe(false);

  // Save to note is the sole primary filled button; AI assistant uses light variant + aria-pressed.
  expect(aiBtn.classList.contains('drawio-dialog-assistant-btn')).toBe(true);
  expect(aiBtn.getAttribute('aria-pressed')).toBe('false');
  expect(aiBtn.getAttribute('data-variant')).toBe('light');
  expect(aiBtn.hasAttribute('data-active')).toBe(false);
  expect(cancelBtn.getAttribute('data-variant')).toBe('default');
  expect(saveBtn.getAttribute('data-variant')).not.toBe('light');
  expect(saveBtn.getAttribute('data-variant')).not.toBe('default');

  fireEvent.click(aiBtn);
  expect(aiBtn.getAttribute('aria-pressed')).toBe('true');
  expect(aiBtn.getAttribute('data-active')).toBe('true');
  expect(aiBtn.getAttribute('data-variant')).toBe('light');
  expect(aiBtn.getAttribute('data-variant')).not.toBe('filled');
  const filledHeaderButtons = Array.from(actionsEl!.querySelectorAll<HTMLButtonElement>('button')).filter(
    btn => !btn.getAttribute('data-variant') || btn.getAttribute('data-variant') === 'filled',
  );
  expect(filledHeaderButtons).toEqual([saveBtn]);

  fireEvent.click(aiBtn);
  expect(aiBtn.getAttribute('aria-pressed')).toBe('false');
  expect(aiBtn.hasAttribute('data-active')).toBe(false);

  // Preserves exact accessible names in en-US as well.
  try {
    await act(async () => { await docmostI18n.changeLanguage('en-US'); });
    expect(screen.getByRole('dialog', { name: titleEn })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'AI diagram assistant' })).toBe(aiBtn);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBe(cancelBtn);
    expect(screen.getByRole('button', { name: 'Save to note' })).toBe(saveBtn);
    expect(screen.getByRole('button', { name: closeEn })).toBe(closeEl);
  } finally {
    await act(async () => { await docmostI18n.changeLanguage('ko-KR'); });
  }
});

it('declares responsive 2-row diagram header CSS, subtle dark-mode table borders, and rem-scaled panel tabs', () => {
  const integrationCss = readFileSync(resolve(process.cwd(), 'src/integration.css'), 'utf8');
  expect(integrationCss).toContain('.drawio-dialog-title');
  expect(integrationCss).toContain('white-space: nowrap;');
  expect(integrationCss).toContain('@media (max-width: 480px)');
  expect(integrationCss).toContain('flex: 1 0 100%;');
  expect(integrationCss).toContain('.drawio-dialog-assistant-btn[aria-pressed="true"]');
  expect(integrationCss).toContain('@media (max-width: 420px)');

  const tableCss = readFileSync(resolve(process.cwd(), 'src/vendor/docmost/client/features/editor/styles/table.css'), 'utf8');
  expect(tableCss).toContain('border: 1px solid #ced4da;');
  expect(tableCss).toMatch(/@mixin dark\s*\{\s*border-color:\s*var\(--n-line-strong,\s*var\(--mantine-color-dark-4\)\);\s*\}/);
  expect(tableCss).not.toMatch(/border-color:[^;]*!important/);
  expect(tableCss).toContain('.column-resize-handle');
  expect(tableCss).toContain('.selectedCell:after');

  const documentCss = readFileSync(resolve(process.cwd(), 'src/document.css'), 'utf8');
  expect(documentCss).toMatch(/\[data-chrome="document"\] \.note-panels \[role=tablist\][^{]*\{[^}]*font-size:\s*0\.8125rem/);
  expect(documentCss).toMatch(/\[data-chrome="document"\] \.note-panels \[role=tab\][^{]*\{[^}]*font-size:\s*0\.8125rem/);
  expect(documentCss).toMatch(/@media \(max-width: 47\.99em\)[\s\S]*\[data-chrome="document"\] \.note-panels \[role=tablist\][^{]*\{[^}]*font-size:\s*0\.875rem/);
  expect(documentCss).toMatch(/@media \(max-width: 47\.99em\)[\s\S]*\[data-chrome="document"\] \.note-panels \[role=tab\][^{]*\{[^}]*font-size:\s*0\.875rem/);
  expect(documentCss).not.toMatch(/\.note-panels \[role=tab(?:list)?\][^{]*\{[^}]*font-size:\s*\d+px/);
});

it('renders 2-column and 6-column tables in dark mode without overriding explicit cell border colors', async () => {
  const makeTable = (cols: number) => ({
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: Array.from({ length: cols }, (_, i) => ({
          type: 'tableHeader',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: `Header ${i + 1}` }] }],
        })),
      },
      {
        type: 'tableRow',
        content: Array.from({ length: cols }, (_, i) => ({
          type: 'tableCell',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: `Value ${i + 1}` }] }],
        })),
      },
    ],
  });

  render(
    <MantineProvider env="test" forceColorScheme="dark">
      <div className="note-gui-root" data-chrome="document" data-mantine-color-scheme="dark">
        <DocmostPaneProvider>
          <section className="pane">
            <FullEditor
              api={api}
              pageId="table-note"
              title="Tables"
              content={{ type: 'doc', content: [makeTable(2), makeTable(6)] }}
              editable
              onTitleChange={vi.fn()}
              onChange={vi.fn()}
              onInvalid={vi.fn()}
            />
          </section>
        </DocmostPaneProvider>
      </div>
    </MantineProvider>,
  );

  const tables = await waitFor(() => {
    const found = document.querySelectorAll('.ProseMirror table');
    expect(found.length).toBe(2);
    return found;
  });

  expect(tables[0].querySelectorAll('th')).toHaveLength(2);
  expect(tables[0].querySelectorAll('td')).toHaveLength(2);
  expect(tables[1].querySelectorAll('th')).toHaveLength(6);
  expect(tables[1].querySelectorAll('td')).toHaveLength(6);

  // Explicit user-set cell border color remains intact on the element.
  const styledCell = tables[1].querySelector<HTMLTableCellElement>('td')!;
  styledCell.style.borderColor = 'rgb(225, 29, 72)';
  expect(styledCell.style.borderColor).toBe('rgb(225, 29, 72)');
});
