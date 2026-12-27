// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import { Pane } from './Pane';
import type { Note, NoteCoreApi } from './model';

vi.mock('./vendor/docmost/client/pages/page/page', () => ({
  default: ({ editor }: { editor: { pageId: string; title: string } }) => (
    <div data-testid="pane-page" data-page-id={editor.pageId}>{editor.title}</div>
  ),
}));

function makeNote(id: string, title: string): Note {
  return {
    id,
    spaceId: 'space-1',
    title,
    revision: 2,
    bodyJson: { type: 'doc', content: [{ type: 'paragraph' }] },
    visibility: 'SPACE',
    canEdit: true,
    parentId: null,
  };
}

function makeApi(notes: Map<string, Note>): NoteCoreApi {
  return {
    spaces: async () => [{ id: 'space-1', name: 'Work', accessEpoch: 1, myRole: 'OWNER' }],
    tree: async () => ({ items: [], nextCursor: null }),
    ancestors: async () => [],
    note: async (id: string) => {
      const found = notes.get(id);
      if (!found) throw new Error(`Missing note ${id}`);
      return found;
    },
    findNotes: async () => [],
    create: async () => [...notes.values()][0],
    save: async (id, input) => ({ ...notes.get(id)!, title: input.title, revision: 3 }),
    move: async () => {},
    history: async () => ({ items: [], nextCursor: null }),
    restore: async id => notes.get(id)!,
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
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Pane prototype-safe note maps', () => {
  it('opens notes whose ids match Object.prototype keys without colliding with inherited members', async () => {
    const notes = new Map<string, Note>([
      ['toString', makeNote('toString', 'ToString Note')],
      ['__proto__', makeNote('__proto__', 'Proto Note')],
      ['constructor', makeNote('constructor', 'Constructor Note')],
    ]);
    const api = makeApi(notes);
    const access = createNoteAccess();
    const view = render(
      <MantineProvider>
        <NoteHostProvider api={api} host={{ access, destinations: {} }}>
          <Pane api={api} paneId="Left" requestedId="toString" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('pane-page').getAttribute('data-page-id')).toBe('toString');
      expect(screen.getByTestId('pane-page').textContent).toBe('ToString Note');
    });

    view.rerender(
      <MantineProvider>
        <NoteHostProvider api={api} host={{ access, destinations: {} }}>
          <Pane api={api} paneId="Left" requestedId="__proto__" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
        </NoteHostProvider>
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('pane-page').getAttribute('data-page-id')).toBe('__proto__');
      expect(screen.getByTestId('pane-page').textContent).toBe('Proto Note');
    });

    expect(Object.prototype.toString).toBeTypeOf('function');
    expect(({} as Record<string, unknown>).title).toBeUndefined();
  });
});
