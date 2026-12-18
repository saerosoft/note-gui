// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { docmostI18n } from './docmost/i18n';
import shellKorean from './locales/ko-KR/shell.json';
import relationsKorean from './locales/ko-KR/relations.json';
import { SpaceSidebar } from './vendor/docmost/client/features/space/components/sidebar/space-sidebar';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(async () => {
  cleanup();
  vi.unstubAllGlobals();
  await act(() => docmostI18n.changeLanguage('ko-KR'));
});

function renderSidebar() {
  render(<MantineProvider><SpaceSidebar spaces={[]} spaceId="space" onSpaceChange={() => {}} settingsHref="/settings"
    sourceHref="/source" onNavigate={() => {}} onSearch={() => {}} split target="left" onTargetChange={() => {}}>{null}</SpaceSidebar></MantineProvider>);
}

it('renders the workspace sidebar in English for en-US and Korean for ko-KR', async () => {
  renderSidebar();
  expect(screen.getByRole('button', { name: '워크스페이스 선택' })).toBeTruthy();
  expect(screen.getByText('워크스페이스 설정')).toBeTruthy();
  await act(() => docmostI18n.changeLanguage('en-US'));
  expect(screen.getByRole('button', { name: 'Select workspace' })).toBeTruthy();
  expect(screen.getByText('Workspace configuration')).toBeTruthy();
  expect(screen.getByText('Left pane')).toBeTruthy();
  expect(screen.queryByText('워크스페이스 설정')).toBeNull();
});

it('calls the product unit a workspace in every locale', async () => {
  const shownKeys = [...Object.keys(shellKorean), ...Object.keys(relationsKorean)].filter(key => /\bspaces?\b/i.test(key));
  expect(shownKeys.length).toBeGreaterThan(0);
  for (const key of shownKeys) expect(docmostI18n.t(key), key).not.toMatch(/공간/);
  await act(() => docmostI18n.changeLanguage('en-US'));
  for (const key of shownKeys) expect(docmostI18n.t(key), key).not.toMatch(/(?<!work)spaces?\b/i);
});
