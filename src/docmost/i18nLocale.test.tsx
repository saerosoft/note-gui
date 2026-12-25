// @vitest-environment jsdom
import { useEffect } from 'react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/react';
import { useAtomValue } from 'jotai';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { SkipToMain } from '../vendor/docmost/client/components/ui/skip-to-main';
import { pageEditorAtom } from '../vendor/docmost/client/features/editor/atoms/editor-atoms';
import CommandList from '../vendor/docmost/client/features/editor/components/slash-menu/command-list';
import { getSuggestionItems } from '../vendor/docmost/client/features/editor/components/slash-menu/menu-items';
import { FullEditor } from '../vendor/docmost/client/features/editor/full-editor';
import { DocmostPaneProvider } from './DocmostPaneProvider';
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
  Object.defineProperty(Range.prototype, 'getClientRects', {
    configurable: true,
    value: () => [],
  });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(),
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
  const basicGroup = within(listbox).getByRole('group', { name: '텍스트 · 목록' });
  expect(basicGroup).toBeTruthy();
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
  expect(listboxText).toContain('텍스트 · 목록');
  expect(listboxText).toContain('그림 · 수식 · 파일');
  expect(listboxText).not.toMatch(/\bbasic\b/i);
  for (const item of flatItems) {
    expect(listboxText).not.toContain(item.title);
  }

  const statuses = Array.from(listbox.querySelectorAll('[role="status"]'));
  expect(statuses.some((node) => node.textContent?.includes(`명령 ${flatItems.length}개`))).toBe(true);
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
    ...new Set([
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
      // Slash menu categories, toolbar, code block, attachment, page break (R16-02)
      ...Object.keys(getSuggestionItems({ query: '' })),
      'basic',
      'Editor toolbar',
      'auto',
      'attachment',
      'Page break',
    ]),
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

it('renders Korean labels for mounted FullEditor toolbar, code block placeholder, page break, and untitled attachment while preserving stored values', async () => {
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );

  let capturedEditor: Editor | null = null;
  function CaptureEditor() {
    const editor = useAtomValue(pageEditorAtom);
    useEffect(() => {
      capturedEditor = editor;
    }, [editor]);
    return null;
  }

  const onChange = vi.fn();
  render(
    <I18nextProvider i18n={docmostI18n}>
      <MantineProvider env="test">
        <DocmostPaneProvider>
          <section className="pane">
            <FullEditor
              showToolbar
              api={api}
              pageId="i18n-mounted-editor"
              title="테스트 노트"
              content={{
                type: 'doc',
                content: [
                  {
                    type: 'codeBlock',
                    attrs: { language: null },
                    content: [{ type: 'text', text: 'const x = 1;' }],
                  },
                  { type: 'pageBreak' },
                  { type: 'attachment', attrs: { fileId: 'att-1', title: '', alt: '' } },
                ],
              }}
              editable
              onTitleChange={vi.fn()}
              onChange={onChange}
              onInvalid={vi.fn()}
            />
            <CaptureEditor />
          </section>
        </DocmostPaneProvider>
      </MantineProvider>
    </I18nextProvider>,
  );

  await waitFor(() => expect(capturedEditor).not.toBeNull());

  expect(screen.getByRole('toolbar', { name: '편집기 도구 모음' })).toBeTruthy();
  expect(screen.queryByRole('toolbar', { name: 'Editor toolbar' })).toBeNull();

  const languageSelect = screen.getByRole('combobox', { name: '코드 언어' });
  expect(languageSelect.getAttribute('placeholder')).toBe('자동');
  expect(languageSelect.getAttribute('placeholder')).not.toBe('auto');

  const initialCodeBlock = capturedEditor!
    .getJSON()
    .content?.find((node) => node.type === 'codeBlock');
  expect(initialCodeBlock?.attrs?.language).toBeNull();

  fireEvent.click(languageSelect);
  const tsOption = await screen.findByRole('option', { name: 'typescript' });
  await act(async () => {
    fireEvent.click(tsOption);
  });

  await waitFor(() => {
    const updatedCodeBlock = capturedEditor!
      .getJSON()
      .content?.find((node) => node.type === 'codeBlock');
    expect(updatedCodeBlock?.attrs?.language).toBe('typescript');
  });
  expect(document.querySelector('pre code')?.className).toContain('language-typescript');

  const pageBreakEl = document.querySelector('.ProseMirror [data-type="pageBreak"]');
  expect(pageBreakEl).not.toBeNull();
  expect(pageBreakEl?.getAttribute('data-label')).toBe('페이지 나누기');

  expect(screen.getByText('첨부파일')).toBeTruthy();
  expect(screen.queryByText('attachment')).toBeNull();
  expect(screen.getByRole('button', { name: '복사' })).toBeTruthy();

  try {
    await act(async () => { await docmostI18n.changeLanguage('en-US'); });
    expect(document.querySelector('.ProseMirror [data-type="pageBreak"]')?.getAttribute('data-label')).toBe('Page break');
    expect(screen.getByRole('textbox', { name: 'Note body' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    await act(async () => { await docmostI18n.changeLanguage('ko-KR'); });
    expect(document.querySelector('.ProseMirror [data-type="pageBreak"]')?.getAttribute('data-label')).toBe('페이지 나누기');
    expect(screen.getByRole('textbox', { name: '노트 본문' })).toBeTruthy();
  } finally {
    await docmostI18n.changeLanguage('ko-KR');
  }
});

it('uses Code block translation for slash /code and /codeblock while keeping inline Code unchanged', () => {
  for (const query of ['code', 'codeblock']) {
    const items = Object.values(getSuggestionItems({ query })).flat();
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Code block');
    expect(docmostI18n.t(items[0].title, { lng: 'ko-KR' })).toBe('코드 블록');
    expect(docmostI18n.t(items[0].title, { lng: 'en-US' })).toBe('Code block');
    expect(docmostI18n.t(items[0].description, { lng: 'ko-KR' })).toBe('코드 블록 삽입.');
  }

  // Executing the slash item toggles codeBlock, and true inline Code translation stays intact.
  const toggleCodeBlock = vi.fn(() => ({ run: vi.fn() }));
  const deleteRange = vi.fn(() => ({ toggleCodeBlock }));
  const focus = vi.fn(() => ({ deleteRange }));
  const mockEditor = {
    chain: vi.fn(() => ({ focus })),
    view: { hasFocus: () => false, dom: document.createElement('div') },
  } as unknown as Editor;

  const groups = getSuggestionItems({ query: 'code' });
  const codeBlockItem = Object.values(groups).flat()[0];
  codeBlockItem.command({ editor: mockEditor, range: { from: 0, to: 5 } });
  expect(toggleCodeBlock).toHaveBeenCalledTimes(1);
  expect(docmostI18n.t('Code', { lng: 'ko-KR' })).toBe('인라인 코드');

  render(
    <I18nextProvider i18n={docmostI18n}>
      <MantineProvider env="test">
        <CommandList
          items={groups}
          command={vi.fn()}
          editor={mockEditor}
          listId="test-slash-codeblock"
          range={{ from: 0, to: 5 }}
        />
      </MantineProvider>
    </I18nextProvider>,
  );

  const option = screen.getByRole('option');
  expect(option.textContent).toContain('코드 블록');
  expect(option.textContent).toContain('코드 블록 삽입.');
  expect(option.textContent).not.toContain('인라인 코드');
});
