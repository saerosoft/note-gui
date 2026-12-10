// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { docmostI18n } from './docmost/i18n';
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

it('renders the space sidebar in English for en-US and Korean for ko-KR', async () => {
  renderSidebar();
  expect(screen.getByRole('button', { name: '공간 선택' })).toBeTruthy();
  expect(screen.getByText('공간 설정')).toBeTruthy();
  await act(() => docmostI18n.changeLanguage('en-US'));
  expect(screen.getByRole('button', { name: 'Select space' })).toBeTruthy();
  expect(screen.getByText('Space configuration')).toBeTruthy();
  expect(screen.getByText('Left pane')).toBeTruthy();
  expect(screen.queryByText('공간 설정')).toBeNull();
});
