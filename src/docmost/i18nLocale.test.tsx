// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MantineProvider } from '@mantine/core';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SkipToMain } from '../vendor/docmost/client/components/ui/skip-to-main';
import CommandList from '../vendor/docmost/client/features/editor/components/slash-menu/command-list';
import { getSuggestionItems } from '../vendor/docmost/client/features/editor/components/slash-menu/menu-items';
import { docmostI18n } from './i18n';

function collectTsFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(fullPath));
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

it('resolves every slash-menu item title and description to Korean in ko-KR', () => {
  const groups = getSuggestionItems({ query: '' });
  const items = Object.values(groups).flat();

  expect(items.length).toBeGreaterThanOrEqual(13);
  expect(items.map((item) => item.title)).toEqual(
    expect.arrayContaining(['To-do list', 'Bullet list', 'Numbered list']),
  );

  for (const item of items) {
    for (const key of [item.title, item.description]) {
      expect(docmostI18n.exists(key, { lng: 'ko-KR' }), `Missing ko-KR key: ${key}`).toBe(true);
      const translated = docmostI18n.t(key, { lng: 'ko-KR' });
      expect(translated).toMatch(/[\uAC00-\uD7A3]/);
      expect(translated).not.toBe(key);
    }
  }
});

it('renders translated Korean titles, descriptions, and live status in CommandList', () => {
  const items = getSuggestionItems({ query: '' });
  const flatItems = Object.values(items).flat();
  const mockEditor = {
    view: {
      hasFocus: () => false,
      dom: document.createElement('div'),
    },
  } as unknown as Editor;

  render(
    <I18nextProvider i18n={docmostI18n}>
      <MantineProvider env="test">
        <CommandList
          items={items}
          command={vi.fn()}
          editor={mockEditor}
          listId="test-slash"
          range={{ from: 0, to: 1 }}
        />
      </MantineProvider>
    </I18nextProvider>,
  );

  const listbox = screen.getByRole('listbox', { name: '슬래시 명령어' });
  const options = within(listbox).getAllByRole('option');
  expect(options).toHaveLength(flatItems.length);

  flatItems.forEach((item, index) => {
    const optionText = options[index].textContent ?? '';
    const koTitle = docmostI18n.t(item.title, { lng: 'ko-KR' });
    const koDescription = docmostI18n.t(item.description, { lng: 'ko-KR' });
    expect(optionText).toContain(koTitle);
    expect(optionText).toContain(koDescription);
    expect(optionText).not.toContain(item.title);
  });

  const listboxText = listbox.textContent ?? '';
  for (const item of flatItems) {
    expect(listboxText).not.toContain(item.title);
  }

  const statuses = Array.from(listbox.querySelectorAll('[role="status"]'));
  expect(statuses.some((node) => node.textContent?.includes('사용 가능한 명령 13개'))).toBe(true);
});

it('renders SkipToMain with Korean translation', () => {
  expect(docmostI18n.exists('Skip to main content', { lng: 'ko-KR' })).toBe(true);
  const translated = docmostI18n.t('Skip to main content', { lng: 'ko-KR' });
  expect(translated).toMatch(/[\uAC00-\uD7A3]/);
  expect(translated).not.toBe('Skip to main content');

  render(
    <I18nextProvider i18n={docmostI18n}>
      <SkipToMain />
    </I18nextProvider>,
  );

  const link = screen.getByRole('link');
  expect(link.getAttribute('href')).toBe('#main-content');
  expect(link.textContent).toBe('본문으로 건너뛰기');
  expect(link.textContent).not.toBe('Skip to main content');
});

it('resolves all literal and dynamic vendor editor translation keys in ko-KR', () => {
  const vendorClientDir = join(process.cwd(), 'src/vendor/docmost/client');
  const files = collectTsFiles(vendorClientDir);
  // Matches literal t("...") / i18n.t("...") calls (excluding dynamic i18n.t(term) search aliases in menu-items.ts).
  const callPattern =
    /(?<![A-Za-z0-9_$.])(?:i18n\.)?t\(\s*(["'])((?:\\.|(?!\1)[\s\S])*?)\1(\s*,\s*\{[\s\S]*?\})?/g;

  const extracted: Array<{ file: string; key: string; hasCount: boolean }> = [];
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(callPattern)) {
      const key = match[2];
      const optionsArg = match[3] ?? '';
      extracted.push({
        file,
        key,
        hasCount: /\bcount\b/.test(optionsArg),
      });
    }
  }

  expect(extracted.length).toBeGreaterThanOrEqual(95);

  for (const { file, key, hasCount } of extracted) {
    if (hasCount) {
      expect(
        docmostI18n.exists(key, { lng: 'ko-KR', count: 1 }) ||
          docmostI18n.exists(`${key}_one`, { lng: 'ko-KR' }),
        `Missing ko-KR singular plural key for "${key}" from ${file}`,
      ).toBe(true);
      expect(
        docmostI18n.exists(key, { lng: 'ko-KR', count: 2 }) ||
          docmostI18n.exists(`${key}_other`, { lng: 'ko-KR' }),
        `Missing ko-KR plural key for "${key}" from ${file}`,
      ).toBe(true);
      expect(docmostI18n.t(key, { lng: 'ko-KR', count: 1 }).trim().length).toBeGreaterThan(0);
      expect(docmostI18n.t(key, { lng: 'ko-KR', count: 2 }).trim().length).toBeGreaterThan(0);
    } else {
      expect(
        docmostI18n.exists(key, { lng: 'ko-KR' }),
        `Missing ko-KR key "${key}" from ${file}`,
      ).toBe(true);
      expect(docmostI18n.t(key, { lng: 'ko-KR' }).trim().length).toBeGreaterThan(0);
    }
  }

  const dynamicKeys = [
    // BubbleMenu
    'Bold',
    'Italic',
    'Underline',
    'Strike',
    'Code',
    // ExcalidrawView
    'Edit drawing',
    'View drawing',
    'Double-click to edit Excalidraw diagram',
    'Double-click to view Excalidraw diagram',
  ];
  for (const key of dynamicKeys) {
    expect(docmostI18n.exists(key, { lng: 'ko-KR' }), `Missing dynamic ko-KR key "${key}"`).toBe(
      true,
    );
    const translated = docmostI18n.t(key, { lng: 'ko-KR' });
    expect(translated.trim().length).toBeGreaterThan(0);
    expect(translated).toMatch(/[\uAC00-\uD7A3]/);
  }
});
