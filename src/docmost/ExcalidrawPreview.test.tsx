// @vitest-environment jsdom
import { useEffect } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { NodeViewProps } from '@tiptap/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DocmostPaneProvider } from './DocmostPaneProvider';
import { ExcalidrawPreview } from './ExcalidrawPreview';
import ExcalidrawView from '../vendor/docmost/client/features/editor/components/excalidraw/excalidraw-view';
import { loadExcalidraw, renderExcalidrawPreview } from './excalidraw';
import { useDiagramSource } from './useDiagramSource';
import { clearAccess } from '../transport';
import { createAssistantController, NoteAssistantContext, NotePaneMetaContext } from '../assistantRuntime';
import type { NoteDiagramModalContext } from '../host';
import { MantineProvider } from '@mantine/core';
import { QuestionDialog } from '../ask';
import { answer, question } from '../test/answer';

vi.mock('./excalidraw', async importOriginal => ({
  ...await importOriginal<typeof import('./excalidraw')>(),
  loadExcalidraw: vi.fn(), renderExcalidrawPreview: vi.fn(),
}));
vi.mock('./useDiagramSource', () => ({ useDiagramSource: vi.fn() }));
vi.mock('@tiptap/react', () => ({ NodeViewWrapper: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

const scene = '{"type":"excalidraw","elements":[],"appState":{},"files":{}}';
const output = { svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="40" height="20"/></svg>', empty: false, omittedExternalMedia: false };
const OriginalURL = URL;
const createUrl = vi.fn();
const revokeUrl = vi.fn();
const saveData = vi.fn();
const parseScene = vi.fn();
let liveElements: Array<Record<string, unknown>> = [{ id: 'rectangle', version: 2 }];
let liveAppState: Record<string, unknown> = {};
let liveFiles: Record<string, unknown> = {};
const updateScene = vi.fn(({ elements, appState }: { elements?: Array<Record<string, unknown>>; appState?: Record<string, unknown> }) => {
  if (elements) liveElements = elements;
  if (appState) liveAppState = { ...liveAppState, ...appState };
});
const scrollToContent = vi.fn();
const canvasApi = {
  getSceneElements: () => liveElements,
  getAppState: () => liveAppState,
  getFiles: () => liveFiles,
  updateScene,
  scrollToContent,
};
interface CanvasProps {
  langCode?: string; viewModeEnabled?: boolean;
  excalidrawAPI: (api: typeof canvasApi) => void;
  onChange: (elements: { version: number }[], state: object, files: object) => void;
}
function Canvas({ langCode, viewModeEnabled, excalidrawAPI, onChange }: CanvasProps) {
  useEffect(() => { excalidrawAPI(canvasApi); onChange([{ version: 1 }], {}, {}); }, [excalidrawAPI]);
  return <section aria-label="Canvas"><span>{langCode}</span>
    <input aria-label="Canvas text" readOnly={viewModeEnabled}/>
    <button type="button" disabled={viewModeEnabled} onClick={() => onChange([{ version: 2 }], {}, {})}>Change drawing</button>
  </section>;
}
beforeEach(() => {
  liveElements = [{ id: 'rectangle', version: 2 }]; liveAppState = {}; liveFiles = {};
  updateScene.mockClear(); scrollToContent.mockReset();
  createUrl.mockReset().mockReturnValue('blob:authorized-preview'); revokeUrl.mockReset();
  saveData.mockReset().mockResolvedValue(true); parseScene.mockReset().mockResolvedValue({ elements: [], appState: {}, files: {} });
  vi.mocked(loadExcalidraw).mockReset().mockResolvedValue({
    Excalidraw: Canvas, loadFromBlob: parseScene, serializeAsJSON: () => 'edited scene bytes',
  } as unknown as Awaited<ReturnType<typeof loadExcalidraw>>);
  vi.mocked(renderExcalidrawPreview).mockReset().mockResolvedValue(output);
  vi.mocked(useDiagramSource).mockReturnValue({
    container: { current: null }, source: scene, loaded: true, error: '', busy: false, saveData, editable: true,
  });
  vi.stubGlobal('URL', class extends OriginalURL { static createObjectURL = createUrl; static revokeObjectURL = revokeUrl; });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const props = { editor: { isDestroyed: false }, selected: false } as unknown as NodeViewProps;
function preview(value = scene) { return <DocmostPaneProvider><ExcalidrawPreview source={value} theme="light"/></DocmostPaneProvider>; }
function view() { return <DocmostPaneProvider><ExcalidrawView {...props}/></DocmostPaneProvider>; }

it('renders the stored scene as an isolated SVG image without changing or uploading its source', async () => {
  render(preview());
  const image = await screen.findByRole('img', { name: 'Excalidraw 다이어그램 미리보기' });
  expect(image.getAttribute('src')).toBe('blob:authorized-preview');
  expect(renderExcalidrawPreview).toHaveBeenCalledExactlyOnceWith(scene, 'light');
  expect(createUrl.mock.calls[0][0].type).toBe('image/svg+xml');
  expect(saveData).not.toHaveBeenCalled();
});

it('revokes an already rendered preview and removes it when access is lost', async () => {
  render(preview()); await screen.findByRole('img');
  act(() => clearAccess());
  expect(screen.queryByRole('img')).toBeNull();
  expect(revokeUrl).toHaveBeenCalledWith('blob:authorized-preview');
});

it('does not create an image URL when rendering completes after access is lost', async () => {
  let finish!: (value: typeof output) => void;
  vi.mocked(renderExcalidrawPreview).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(preview()); await screen.findByRole('status');
  act(() => clearAccess());
  await act(async () => finish(output));
  expect(screen.queryByRole('img')).toBeNull(); expect(createUrl).not.toHaveBeenCalled();
});

it('ignores a previous scene render after the attachment source changes', async () => {
  let finish!: (value: typeof output) => void;
  vi.mocked(renderExcalidrawPreview).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const rendered = render(preview());
  rendered.rerender(preview('new scene'));
  await screen.findByRole('img');
  await act(async () => finish(output));
  expect(createUrl).toHaveBeenCalledTimes(1);
  expect(renderExcalidrawPreview).toHaveBeenLastCalledWith('new scene', 'light');
});

it('distinguishes empty scenes from failures and retries the unchanged stored source', async () => {
  vi.mocked(renderExcalidrawPreview).mockRejectedValueOnce(new Error('Export failed'))
    .mockResolvedValueOnce({ svg: '', empty: true, omittedExternalMedia: false });
  render(preview());
  await screen.findByText('다이어그램 미리보기를 불러오지 못했습니다. 원본 파일은 보존됩니다.');
  fireEvent.click(screen.getByRole('button', { name: '미리보기 다시 읽기' }));
  await screen.findByText('빈 다이어그램입니다.');
  expect(renderExcalidrawPreview).toHaveBeenLastCalledWith(scene, 'light');
  expect(saveData).not.toHaveBeenCalled();
});

it('uses the GUI language and reserves Escape for canvas editing while guarding explicit exit', async () => {
  render(<>{view()}<MantineProvider><QuestionDialog/></MantineProvider></>);
  fireEvent.click(await screen.findByRole('button', { name: '드로잉 편집' }));
  await screen.findByText('ko-KR');
  fireEvent.click(await screen.findByRole('button', { name: 'Change drawing' }));
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Canvas text' }), { key: 'Escape', code: 'Escape', bubbles: true });
  expect(question()).toBeNull();
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^취소$/ }));
  await waitFor(() => expect(question()?.textContent).toContain('여기서 바꾼 내용은 아직 노트에 들어가지 않았습니다.'));
  await answer('취소');
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '노트에 저장' }));
  await waitFor(() => expect(saveData).toHaveBeenCalledExactlyOnceWith('edited scene bytes'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('keeps an authorized read-only preview visible and disables drawing writes', async () => {
  vi.mocked(useDiagramSource).mockReturnValue({
    container: { current: null }, source: scene, loaded: true, error: '', busy: false, saveData, editable: false,
  });
  render(view()); await screen.findByRole('img');
  fireEvent.click(screen.getByRole('button', { name: '드로잉 보기' }));
  await screen.findByRole('dialog');
  expect(screen.getByRole('button', { name: '노트에 저장' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('textbox', { name: 'Canvas text' }).hasAttribute('readonly')).toBe(true);
  expect(saveData).not.toHaveBeenCalled();
});

it('does not reopen an editor from a parse result completed after revocation', async () => {
  let finish!: (value: { elements: never[]; appState: object; files: object }) => void;
  parseScene.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(view()); await screen.findByRole('img');
  fireEvent.click(screen.getByRole('button', { name: '드로잉 편집' }));
  await waitFor(() => expect(parseScene).toHaveBeenCalledTimes(1));
  act(() => clearAccess());
  await act(async () => finish({ elements: [], appState: {}, files: {} }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByRole('img')).toBeNull();
});

it('awaits async Excalidraw assistant apply, serializes only persisted state, and guards failure or revocation', async () => {
  const initialScene = '{"type":"excalidraw","version":2,"elements":[{"id":"b1","type":"rectangle"}],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}';
  const appliedScene = '{"type":"excalidraw","version":2,"elements":[{"id":"b1","type":"rectangle"},{"id":"b2","type":"rectangle"}],"appState":{"viewBackgroundColor":"#ffffff"},"files":{}}';
  liveElements = [{ id: 'b1', type: 'rectangle' }];
  liveAppState = { viewBackgroundColor: '#ffffff', scrollX: 0, offsetTop: 100 };
  scrollToContent.mockImplementation(() => { liveAppState = { ...liveAppState, scrollX: -42, offsetTop: 184 }; });
  const serializeAsJSON = vi.fn((elements: unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) =>
    JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements,
      appState: { viewBackgroundColor: appState.viewBackgroundColor ?? '#ffffff' },
      files,
    }));
  parseScene.mockImplementation(async (blob: Blob) => {
    const raw = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsText(blob);
    });
    return JSON.parse(raw);
  });
  vi.mocked(loadExcalidraw).mockResolvedValue({
    Excalidraw: Canvas,
    loadFromBlob: parseScene,
    serializeAsJSON,
  } as unknown as Awaited<ReturnType<typeof loadExcalidraw>>);
  vi.mocked(useDiagramSource).mockReturnValue({
    container: { current: null }, source: initialScene, loaded: true, error: '', busy: false, saveData, editable: true,
  });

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
      <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'note-1' }}>
        <DocmostPaneProvider><ExcalidrawView {...props}/></DocmostPaneProvider>
      </NotePaneMetaContext.Provider>
    </NoteAssistantContext.Provider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: '드로잉 편집' }));
  await screen.findByRole('region', { name: 'Canvas' });
  fireEvent.click(screen.getByRole('button', { name: 'AI 다이어그램 보조' }));
  await waitFor(() => expect(captured).toBeDefined());

  // Before apply, getSource uses serializeAsJSON (ignoring volatile scrollX/offsetTop).
  const beforeSource = captured!.getSource();
  expect(beforeSource).toBe(initialScene);
  expect(beforeSource).not.toContain('scrollX');
  expect(beforeSource).not.toContain('offsetTop');

  // Deferred apply resolves only after loadFromBlob + updateScene + scrollToContent complete.
  let finishApply!: (value: unknown) => void;
  parseScene.mockImplementationOnce(() => new Promise(resolve => { finishApply = resolve; }));
  let applyOutcome: unknown;
  let pending!: Promise<unknown>;
  act(() => {
    pending = Promise.resolve(captured!.applyDraftSource(appliedScene)).then(value => { applyOutcome = value; return value; });
  });
  await waitFor(() => expect(finishApply).toBeTypeOf('function'));
  expect(applyOutcome).toBeUndefined();
  expect(captured!.getSource()).toBe(beforeSource);

  await act(async () => {
    finishApply(JSON.parse(appliedScene));
    await pending;
  });
  expect(applyOutcome).toBe(true);
  expect(updateScene).toHaveBeenCalledTimes(1);
  expect(scrollToContent).toHaveBeenCalledTimes(1);
  const afterApply = captured!.getSource();
  expect(afterApply).toBe(appliedScene);

  // Subsequent volatile viewport mutation does not alter serialized getSource().
  liveAppState = { ...liveAppState, scrollX: 250, offsetTop: 320, hoveredElementIds: { b2: true } };
  expect(captured!.getSource()).toBe(afterApply);

  // Invalid scene or loadFromBlob rejection returns false and preserves the current source.
  let badOutcome: unknown;
  await act(async () => { badOutcome = await Promise.resolve(captured!.applyDraftSource('{invalid')); });
  expect(badOutcome).toBe(false);
  expect(captured!.getSource()).toBe(afterApply);

  parseScene.mockRejectedValueOnce(new Error('parse failed'));
  let failOutcome: unknown;
  await act(async () => { failOutcome = await Promise.resolve(captured!.applyDraftSource(initialScene)); });
  expect(failOutcome).toBe(false);
  expect(captured!.getSource()).toBe(afterApply);

  // Direct restore back to beforeSource succeeds cleanly.
  let restoreOutcome: unknown;
  await act(async () => { restoreOutcome = await Promise.resolve(captured!.applyDraftSource(beforeSource)); });
  expect(restoreOutcome).toBe(true);
  expect(captured!.getSource()).toBe(beforeSource);

  // Revocation while an async apply is in flight fails closed without updating the scene.
  let finishRevoked!: (value: unknown) => void;
  parseScene.mockImplementationOnce(() => new Promise(resolve => { finishRevoked = resolve; }));
  const callsBeforeRevoke = updateScene.mock.calls.length;
  let revokedOutcome: unknown;
  let revokedPending!: Promise<unknown>;
  act(() => {
    revokedPending = Promise.resolve(captured!.applyDraftSource(appliedScene)).then(value => { revokedOutcome = value; return value; });
  });
  await waitFor(() => expect(finishRevoked).toBeTypeOf('function'));
  act(() => clearAccess());
  await act(async () => {
    finishRevoked(JSON.parse(appliedScene));
    await revokedPending;
  });
  expect(revokedOutcome).toBe(false);
  expect(updateScene).toHaveBeenCalledTimes(callsBeforeRevoke);
  expect(captured!.getSource()).toBe(beforeSource);
});

it('renders Excalidraw modal header with direct title/actions/close children, non-filled aria-pressed AI toggle, and single primary Save CTA', async () => {
  const controller = createAssistantController(
    { mountDiagramAssistant: () => () => {} },
    vi.fn(),
  );
  render(
    <NoteAssistantContext.Provider value={controller}>
      <NotePaneMetaContext.Provider value={{ paneId: 'Left', spaceId: 'space-1', noteId: 'note-1' }}>
        <DocmostPaneProvider><ExcalidrawView {...props}/></DocmostPaneProvider>
      </NotePaneMetaContext.Provider>
    </NoteAssistantContext.Provider>,
  );

  fireEvent.click(await screen.findByRole('button', { name: '드로잉 편집' }));
  await screen.findByRole('region', { name: 'Canvas' });

  const dialog = screen.getByRole('dialog', { name: 'Excalidraw' });
  const header = dialog.querySelector<HTMLElement>('.drawio-dialog-header');
  expect(header).not.toBeNull();
  const titleEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-title');
  const actionsEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-header-actions');
  const closeEl = header!.querySelector<HTMLElement>(':scope > .drawio-dialog-close');
  expect(titleEl?.textContent).toBe('Excalidraw');
  expect(actionsEl).not.toBeNull();
  expect(closeEl?.getAttribute('aria-label')).toBe('Excalidraw 닫기');

  const aiBtn = screen.getByRole('button', { name: 'AI 다이어그램 보조' });
  const cancelBtn = screen.getByRole('button', { name: '취소' });
  const saveBtn = screen.getByRole('button', { name: '노트에 저장' });
  expect(actionsEl!.contains(aiBtn)).toBe(true);
  expect(actionsEl!.contains(cancelBtn)).toBe(true);
  expect(actionsEl!.contains(saveBtn)).toBe(true);
  expect(actionsEl!.contains(closeEl!)).toBe(false);

  expect(aiBtn.classList.contains('drawio-dialog-assistant-btn')).toBe(true);
  expect(aiBtn.getAttribute('aria-pressed')).toBe('false');
  expect(aiBtn.getAttribute('data-variant')).toBe('light');
  expect(aiBtn.hasAttribute('data-active')).toBe(false);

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
});
