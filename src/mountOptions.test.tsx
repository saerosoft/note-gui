// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createNoteAccess } from './access';
import { mountNoteCoreGui, type MountedNoteGui } from './index';
import type { NoteCoreApi } from './model';
import { createNoteDateTimeFormatter, NoteDateTimeContext, NoteTimeZoneContext } from './dateTime';
import { docmostI18n } from './docmost/i18n';
import { NoteDrawioOriginContext, useDrawioOrigin } from './docmost/diagramFiles';
import HistoryItem from './vendor/docmost/client/features/page-history/components/history-item';
import CommentListItem from './vendor/docmost/client/features/comment/components/comment-list-item';

const coreApi = { spaces: async () => [] } as unknown as NoteCoreApi;
let container: HTMLDivElement;
let mounted: MountedNoteGui | undefined;

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  container = document.createElement('div');
  document.body.append(container);
});

afterEach(() => {
  if (mounted) { act(() => mounted!.unmount()); mounted = undefined; }
  container.remove();
  cleanup();
  void docmostI18n.changeLanguage('ko-KR');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function mount(options: Record<string, unknown> = {}) {
  return mountNoteCoreGui(container, { api: coreApi, host: { access: createNoteAccess(), destinations: {} }, ...options });
}

it('applies the host locale at mount and switches it in place', async () => {
  await act(async () => { mounted = mount({ locale: 'en-US' }); });
  expect(docmostI18n.language).toBe('en-US');
  expect(docmostI18n.t('Insert diagram')).toBe('Insert diagram');
  await act(async () => { mounted!.setLocale('ko-KR'); });
  expect(docmostI18n.language).toBe('ko-KR');
  expect(docmostI18n.t('Insert diagram')).toBe('다이어그램 삽입');
  expect(() => mounted!.setLocale('fr-FR' as 'ko-KR')).toThrow(RangeError);
});

it('rejects an unsupported locale or a non-origin Draw.io address before mounting', () => {
  expect(() => mount({ locale: 'ja-JP' })).toThrow(RangeError);
  expect(() => mount({ drawioOrigin: 'http://drawio.example.test' })).toThrow(RangeError);
  expect(() => mount({ drawioOrigin: 'https://drawio.example.test/editor' })).toThrow(RangeError);
  expect(container.childElementCount).toBe(0);
});

it('prefers the host Draw.io origin over the build-time setting and respects explicit null disable', () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://build.example.test');
  function Probe() { return <output>{useDrawioOrigin() ?? 'none'}</output>; }
  render(<>
    <section aria-label="host"><NoteDrawioOriginContext.Provider value="https://drawio.example.test"><Probe/></NoteDrawioOriginContext.Provider></section>
    <section aria-label="disabled"><NoteDrawioOriginContext.Provider value={null}><Probe/></NoteDrawioOriginContext.Provider></section>
    <section aria-label="build"><Probe/></section>
  </>);
  expect(within(screen.getByRole('region', { name: 'host' })).getByText('https://drawio.example.test')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'disabled' })).getByText('none')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'build' })).getByText('https://build.example.test')).toBeTruthy();
});

it('disables Draw.io capture on initial disableDrawio and updates mounted sessions via setDrawioOrigin without build-time fallback', async () => {
  vi.stubEnv('VITE_DRAWIO_ORIGIN', 'https://drawio-knowledge-engine.saerosoft.com');
  const validXml = '<mxfile><diagram name="P1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="API" vertex="1" parent="1"><mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>';

  // Legacy contract preserved: passing null as drawioOrigin still throws RangeError.
  expect(() => mount({ drawioOrigin: null })).toThrow(RangeError);

  // 1. Cold offline mount with additive disableDrawio: true never throws and never falls back to VITE_DRAWIO_ORIGIN.
  await act(async () => { mounted = mount({ drawioOrigin: undefined, disableDrawio: true }); });
  const coldResult = await mounted!.captureDiagram('drawio', validXml);
  expect(coldResult.ok).toBe(true);
  expect(coldResult.visualCaptureAvailable).toBe(false);
  expect(coldResult.visualCaptureReason).toBe('DRAWIO_ORIGIN_UNCONFIGURED');
  expect(document.querySelector('iframe[title="Draw.io capture frame"]')).toBeNull();

  // 2. Switching origin online -> offline -> invalid -> legacy undefined updates capture in place.
  const startCaptureAndCheckIframe = async (expectedOrigin: string) => {
    const pending = mounted!.captureDiagram('drawio', validXml);
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Draw.io capture frame"]');
    expect(frame).not.toBeNull();
    expect(new URL(frame!.src).origin).toBe(expectedOrigin);
    act(() => {
      window.dispatchEvent(new MessageEvent('message', {
        origin: expectedOrigin,
        source: frame!.contentWindow,
        data: JSON.stringify({ event: 'export', data: 'data:image/svg+xml;base64,PHN2Zy8+' }),
      }));
    });
    const res = await pending;
    expect(res.svg).toBe('data:image/svg+xml;base64,PHN2Zy8+');
  };

  act(() => { mounted!.setDrawioOrigin?.('https://online.example.test', { disabled: false }); });
  await startCaptureAndCheckIframe('https://online.example.test');

  // Invalid non-undefined origin throws RangeError and preserves previous origin.
  expect(() => mounted!.setDrawioOrigin?.('http://insecure.example.test')).toThrow(RangeError);
  expect(() => mounted!.setDrawioOrigin?.('https://online.example.test/path')).toThrow(RangeError);
  await startCaptureAndCheckIframe('https://online.example.test');

  // Explicit disabled: true disables capture without falling back to VITE_DRAWIO_ORIGIN.
  act(() => { mounted!.setDrawioOrigin?.(undefined, { disabled: true }); });
  const offlineResult = await mounted!.captureDiagram('drawio', validXml);
  expect(offlineResult.visualCaptureAvailable).toBe(false);
  expect(offlineResult.visualCaptureReason).toBe('DRAWIO_ORIGIN_UNCONFIGURED');
  expect(document.querySelector('iframe[title="Draw.io capture frame"]')).toBeNull();

  // Passing undefined without disabled restores legacy build-time VITE_DRAWIO_ORIGIN fallback.
  act(() => { mounted!.setDrawioOrigin?.(undefined, { disabled: false }); });
  await startCaptureAndCheckIframe('https://drawio-knowledge-engine.saerosoft.com');
});

it('formats dates in the requested locale', () => {
  expect(createNoteDateTimeFormatter('Asia/Seoul', 'en-US')('2026-10-27T00:00:00Z')).toBe('Oct 27, 2026, 9:00 AM (Asia/Seoul)');
});

it('shows history and comment times on the host workspace clock', () => {
  const instant = '2026-10-27T00:00:00Z';
  const full = '2026. 10. 26. 오후 8:00 (America/New_York)';
  render(<MantineProvider env="test"><NoteTimeZoneContext.Provider value="America/New_York"><NoteDateTimeContext.Provider value={createNoteDateTimeFormatter('America/New_York')}>
    <HistoryItem historyItem={{ id: 'r1', revision: 3, title: 'Plan', createdAt: instant, bodyJson: { type: 'doc' } }} index={0} onSelect={vi.fn()}
      isActive={false} compareMode={false} isChecked={false} isCheckboxDisabled={false} canCompare={false} onToggleCompare={vi.fn()} onStartCompare={vi.fn()}/>
    <CommentListItem comment={{ id: 'c1', body: '', createdAt: instant, authorName: 'Kim' }}/>
  </NoteDateTimeContext.Provider></NoteTimeZoneContext.Provider></MantineProvider>);
  expect(screen.getAllByText(full)).toHaveLength(1);
  expect(screen.getByTitle(full).textContent).toContain('10월 26일');
});
