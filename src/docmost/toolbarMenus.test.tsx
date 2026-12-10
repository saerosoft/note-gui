// @vitest-environment jsdom
import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { DocmostPaneProvider } from './DocmostPaneProvider';
import { FullEditor } from '../vendor/docmost/client/features/editor/full-editor';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens the toolbar insert menus with fixed positioning so the scrolling toolbar cannot clip them', async () => {
  let ready = false;
  function Ready() { useEffect(() => { ready = true; }, []); return null; }
  render(<MantineProvider env="test"><DocmostPaneProvider><section className="pane">
    <FullEditor showToolbar api={api} pageId="menu-note" title="Menus" content={{ type: 'doc', content: [{ type: 'paragraph' }] }} editable
      onTitleChange={vi.fn()} onChange={vi.fn()} onInvalid={vi.fn()}/>
    <Ready/>
  </section></DocmostPaneProvider></MantineProvider>);
  await waitFor(() => expect(ready).toBe(true));
  for (const name of ['다이어그램 삽입', '미디어 삽입']) {
    fireEvent.click(await screen.findByRole('button', { name }));
    const menu = await screen.findByRole('menu');
    // Mantine positions a dropdown with data-fixed via position: fixed, outside the toolbar's overflow clip.
    expect(menu.hasAttribute('data-fixed')).toBe(true);
    fireEvent.keyDown(menu, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  }
});
