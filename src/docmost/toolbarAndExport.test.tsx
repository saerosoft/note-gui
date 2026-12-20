// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pane } from '../Pane';
import { createNoteAccess } from '../access';
import { NoteHostProvider } from '../hostRuntime';
import { readGlobalToolbarVisibility, writeGlobalToolbarVisibility } from '../toolbarPreference';
import { noteToHtmlDocument, noteToMarkdown } from './exportNote';
import type { Note, NoteCoreApi } from '../model';
import type { JSONContent } from '@tiptap/core';
import { within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { NoteAppearanceContext } from '../appearance';
import { docmostI18n } from './i18n';

vi.mock('../vendor/docmost/client/pages/page/page', () => ({
  default: ({ header, editor }: { header: React.ReactNode; editor: { showToolbar?: boolean; showMobileToolbar?: boolean; title: string } }) => (
    <>
      {header}
      <div data-testid="toolbar-state" data-desktop={String(Boolean(editor.showToolbar))} data-mobile={String(Boolean(editor.showMobileToolbar))}>
        {editor.title}
      </div>
    </>
  ),
}));

const sampleNote: Note = {
  id: 'note-1',
  spaceId: 'space-1',
  title: 'Export Sample',
  revision: 2,
  bodyJson: {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Safe ' }, { type: 'text', text: 'bold', marks: [{ type: 'bold' }] }] },
      { type: 'attachment', attrs: { fileId: 'file-1', title: 'evisa.pdf' } },
    ],
  },
  visibility: 'SPACE',
  canEdit: true,
  parentId: null,
};

function makeApi(): NoteCoreApi {
  return {
    spaces: async () => [{ id: 'space-1', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' }],
    tree: async () => ({ items: [], nextCursor: null }),
    ancestors: async () => [],
    note: async () => sampleNote,
    findNotes: async () => [],
    create: async () => sampleNote,
    save: async () => sampleNote,
    move: async () => {},
    history: async () => ({ items: [], nextCursor: null }),
    restore: async () => sampleNote,
    comments: async () => ({ items: [], nextCursor: null }),
    comment: async () => {},
    properties: async () => [],
    setProperties: async () => {},
    deleteProperty: async () => {},
    files: async () => ({ items: [], nextCursor: null }),
    upload: async () => ({ attachmentId: 'f1', revision: 1, name: 'a.txt', mimeType: 'text/plain' }),
    attachment: async () => new Blob(['ok']),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: vi.fn(() => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('shows the formatting toolbar by default and syncs global hide/show across panes and reloads', async () => {
  expect(readGlobalToolbarVisibility()).toBe(true);
  const api = makeApi();
  const host = { access: createNoteAccess(), destinations: {} };

  const view = render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Left" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
        <Pane api={api} paneId="Right" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  const states = await screen.findAllByTestId('toolbar-state');
  expect(states).toHaveLength(2);
  expect(states[0].getAttribute('data-desktop')).toBe('true');
  expect(states[1].getAttribute('data-desktop')).toBe('true');

  // Hide formatting toolbar from the first pane's page menu -> both panes hide globally and persist!
  const menuButtons = screen.getAllByRole('button', { name: '페이지 메뉴' });
  fireEvent.click(menuButtons[0]);
  const menuItems = await screen.findAllByRole('menuitem');
  // Every single item in the page menu must have a leading SVG icon.
  for (const item of menuItems) {
    expect(item.querySelector('svg'), `Menu item missing icon: ${item.textContent}`).not.toBeNull();
  }
  expect(screen.getByRole('menuitem', { name: '인쇄' })).toBeTruthy();
  expect(screen.getByRole('menuitem', { name: 'Markdown 내보내기 (.md)' })).toBeTruthy();
  expect(screen.getByRole('menuitem', { name: 'HTML 내보내기 (.html)' })).toBeTruthy();

  fireEvent.click(screen.getByRole('menuitem', { name: '서식 도구 모음 숨기기' }));
  expect(readGlobalToolbarVisibility()).toBe(false);
  expect(states[0].getAttribute('data-desktop')).toBe('false');
  expect(states[1].getAttribute('data-desktop')).toBe('false');

  // Remounting reads the persisted global hidden state.
  view.unmount();
  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Left" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  const reloadedState = await screen.findByTestId('toolbar-state');
  expect(reloadedState.getAttribute('data-desktop')).toBe('false');

  act(() => {
    writeGlobalToolbarVisibility(true);
  });
  expect(reloadedState.getAttribute('data-desktop')).toBe('true');
});

it('invokes window.print and converts TipTap notes to safe Markdown and HTML exports', async () => {
  const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
  const api = makeApi();
  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
        <Pane api={api} paneId="Left" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await screen.findByTestId('toolbar-state');
  fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: '인쇄' }));
  expect(printSpy).toHaveBeenCalledOnce();

  const doc: JSONContent = {
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Section <1>' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Hello ' }, { type: 'text', text: 'world', marks: [{ type: 'bold' }] }] },
      { type: 'attachment', attrs: { fileId: 'f1', title: 'passport.pdf' } },
      { type: 'mermaid', attrs: { source: 'graph TD; A-->B' } },
    ],
  };
  const md = noteToMarkdown('Trip Plan', doc);
  expect(md).toContain('# Trip Plan');
  expect(md).toContain('## Section <1>');
  expect(md).toContain('Hello **world**');
  expect(md).toContain('[Attachment: passport.pdf]');
  expect(md).toContain('```mermaid\ngraph TD; A-->B\n```');

  const html = noteToHtmlDocument('Trip Plan', doc);
  expect(html).toContain('<h1>Trip Plan</h1>');
  expect(html).toContain('<h2>Section &lt;1&gt;</h2>');
  expect(html).toContain('<strong>world</strong>');
  expect(html).toContain('passport.pdf');
});

it('exports blank titles as untitled-note with localized headings while keeping nonempty sanitization and safe links', async () => {
  const exportNote: Note = {
    ...sampleNote,
    title: 'Initial Title',
    bodyJson: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Safe', marks: [{ type: 'link', attrs: { href: 'https://example.com/doc' } }] },
            { type: 'text', text: ' and ' },
            { type: 'text', text: 'Unsafe', marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }] },
          ],
        },
      ],
    },
  };
  const api: NoteCoreApi = { ...makeApi(), note: async () => exportNote };

  const blobUrls = new Map<string, Blob>();
  const downloads: Array<{ filename: string; type: string; content: string }> = [];
  let seq = 0;
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
    const url = `blob:export-${++seq}`;
    if (blob instanceof Blob) blobUrls.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    const blob = blobUrls.get(this.href);
    if (!blob) return;
    downloads.push({ filename: this.download, type: blob.type, content: '' });
  });

  async function flushDownloads(): Promise<Array<{ filename: string; type: string; content: string }>> {
    const out: Array<{ filename: string; type: string; content: string }> = [];
    for (let i = 0; i < downloads.length; i++) {
      const url = `blob:export-${i + 1}`;
      const blob = blobUrls.get(url);
      out.push({ filename: downloads[i].filename, type: downloads[i].type, content: blob ? await blob.text() : '' });
    }
    return out;
  }

  try {
    await act(async () => { await docmostI18n.changeLanguage('en-US'); });
    render(
      <I18nextProvider i18n={docmostI18n}>
        <MantineProvider env="test">
          <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'manual', hideTabs: false, titlePlacement: 'header' }}>
            <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
              <Pane api={api} paneId="Left" requestedId="note-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
            </NoteHostProvider>
          </NoteAppearanceContext.Provider>
        </MantineProvider>
      </I18nextProvider>,
    );

    await screen.findByTestId('toolbar-state');
    const titleInput = screen.getByLabelText('Page title');

    // 1. Blank title in en-US via Page menu and Tab context menu -> untitled-note.{md,html} with heading Untitled.
    fireEvent.change(titleInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export as Markdown (.md)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export as HTML (.html)' }));

    fireEvent.contextMenu(screen.getByRole('tab'));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Tab actions' })).getByRole('menuitem', { name: 'Export as Markdown (.md)' }));
    fireEvent.contextMenu(screen.getByRole('tab'));
    fireEvent.click(within(screen.getByRole('menu', { name: 'Tab actions' })).getByRole('menuitem', { name: 'Export as HTML (.html)' }));

    // 2. Literal nonempty "Untitled" title -> normal sanitization Untitled.{md,html}.
    fireEvent.change(titleInput, { target: { value: 'Untitled' } });
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export as Markdown (.md)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Export as HTML (.html)' }));

    // 3. Blank and whitespace-only titles in ko-KR -> untitled-note.{md,html} with localized KO heading "제목 없음".
    await act(async () => { await docmostI18n.changeLanguage('ko-KR'); });
    fireEvent.change(titleInput, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Markdown 내보내기 (.md)' }));
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'HTML 내보내기 (.html)' }));

    fireEvent.change(titleInput, { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Markdown 내보내기 (.md)' }));
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'HTML 내보내기 (.html)' }));

    // 4. Nonempty Korean title with forbidden filename chars and >80 chars -> sanitized max-80 basename and full heading.
    const longKoTitle = `한글:계획/안 ${'가'.repeat(80)}`;
    const expectedKoBase = `한글-계획-안 ${'가'.repeat(72)}`;
    expect(expectedKoBase).toHaveLength(80);
    fireEvent.change(titleInput, { target: { value: longKoTitle } });
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Markdown 내보내기 (.md)' }));
    fireEvent.click(screen.getByRole('button', { name: '페이지 메뉴' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'HTML 내보내기 (.html)' }));

    expect(clickSpy).toHaveBeenCalledTimes(12);
    const captured = await flushDownloads();

    // EN blank (Page menu)
    expect(captured[0].filename).toBe('untitled-note.md');
    expect(captured[0].type).toBe('text/markdown;charset=utf-8');
    expect(captured[0].content).toBe('# Untitled\n\n[Safe](https://example.com/doc) and Unsafe\n');
    expect(captured[0].content).not.toContain('javascript:');

    expect(captured[1].filename).toBe('untitled-note.html');
    expect(captured[1].type).toBe('text/html;charset=utf-8');
    expect(captured[1].content).toContain('<title>Untitled</title>');
    expect(captured[1].content).toContain('<h1>Untitled</h1>');
    expect(captured[1].content).toContain('<a href="https://example.com/doc" rel="noopener noreferrer">Safe</a> and Unsafe');
    expect(captured[1].content).not.toContain('javascript:');

    // EN blank (Tab context menu)
    expect(captured[2].filename).toBe('untitled-note.md');
    expect(captured[2].content.startsWith('# Untitled\n\n')).toBe(true);
    expect(captured[3].filename).toBe('untitled-note.html');
    expect(captured[3].content).toContain('<h1>Untitled</h1>');

    // Literal "Untitled"
    expect(captured[4].filename).toBe('Untitled.md');
    expect(captured[4].content.startsWith('# Untitled\n\n')).toBe(true);
    expect(captured[5].filename).toBe('Untitled.html');
    expect(captured[5].content).toContain('<title>Untitled</title>');

    // KO blank ""
    expect(captured[6].filename).toBe('untitled-note.md');
    expect(captured[6].content.startsWith('# 제목 없음\n\n')).toBe(true);
    expect(captured[7].filename).toBe('untitled-note.html');
    expect(captured[7].content).toContain('<title>제목 없음</title>');
    expect(captured[7].content).toContain('<h1>제목 없음</h1>');

    // KO whitespace-only "   "
    expect(captured[8].filename).toBe('untitled-note.md');
    expect(captured[8].content.startsWith('# 제목 없음\n\n')).toBe(true);
    expect(captured[9].filename).toBe('untitled-note.html');
    expect(captured[9].content).toContain('<title>제목 없음</title>');
    expect(captured[9].content).toContain('<h1>제목 없음</h1>');

    // Nonempty Korean >80 chars + unsafe link stripped
    expect(captured[10].filename).toBe(`${expectedKoBase}.md`);
    expect(captured[10].content).toBe(`# ${longKoTitle}\n\n[Safe](https://example.com/doc) and Unsafe\n`);
    expect(captured[11].filename).toBe(`${expectedKoBase}.html`);
    expect(captured[11].content).toContain(`<title>${longKoTitle}</title>`);
    expect(captured[11].content).toContain(`<h1>${longKoTitle}</h1>`);
    expect(captured[11].content).not.toContain('javascript:');
  } finally {
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    await act(async () => { await docmostI18n.changeLanguage('ko-KR'); });
  }
});
