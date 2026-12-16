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
