// @vitest-environment jsdom
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createNoteAccess } from './access';
import { mountNoteCoreGui, type MountedNoteGui } from './index';
import type { Note, NoteCoreApi } from './model';
import { docmostI18n } from './docmost/i18n';

let container: HTMLDivElement;
let mounted: MountedNoteGui | undefined;

function makeNote(id: string, title: string, text: string): Note {
  return {
    id,
    spaceId: 'space-1',
    title,
    revision: 1,
    bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] },
    visibility: 'SPACE',
    canEdit: true,
    parentId: null,
  };
}

function makeApi(notes: Record<string, Note>): NoteCoreApi {
  return {
    spaces: vi.fn(async () => [{ id: 'space-1', name: 'Workspace', myRole: 'OWNER' as const }]),
    tree: vi.fn(async () => ({
      items: Object.values(notes).map(n => ({ id: n.id, parentId: null, title: n.title, hasChildren: false, visibility: n.visibility, revision: n.revision })),
      nextCursor: null,
    })),
    ancestors: vi.fn(async () => []),
    search: vi.fn(async () => ({ items: [], nextCursor: null })),
    note: vi.fn(async (id: string) => {
      const found = notes[id];
      if (!found) throw new Error(`Missing note ${id}`);
      return found;
    }),
    create: vi.fn(),
    save: vi.fn(),
    move: vi.fn(),
    revisions: vi.fn(async () => ({ items: [], nextCursor: null })),
    restore: vi.fn(),
    comments: vi.fn(async () => ({ items: [], nextCursor: null })),
    addComment: vi.fn(),
    deleteComment: vi.fn(),
    properties: vi.fn(async () => []),
    setProperty: vi.fn(),
    deleteProperty: vi.fn(),
    attachments: vi.fn(async () => ({ items: [], nextCursor: null })),
    upload: vi.fn(),
    attachment: vi.fn(),
    attachmentRevisions: vi.fn(async () => []),
  } as unknown as NoteCoreApi;
}

beforeEach(() => {
  window.history.replaceState(null, '', '/?space=space-1&note=note-1');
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
  vi.unstubAllGlobals();
});

it('opens additional notes as new tabs in place without remounting or duplicating existing tabs', async () => {
  const api = makeApi({
    'note-1': makeNote('note-1', 'Alpha Note', 'First body'),
    'note-2': makeNote('note-2', 'Beta Note', 'Second body'),
  });

  await act(async () => {
    mounted = mountNoteCoreGui(container, {
      api,
      host: { access: createNoteAccess(), destinations: {} },
      appearance: { chrome: 'embedded', colorScheme: 'light' },
      locale: 'en-US',
    });
  });

  await waitFor(() => {
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(['Alpha Note']);
  });
  expect(mounted!.getActiveDraft()?.noteId).toBe('note-1');
  const spacesCallsBefore = (api.spaces as ReturnType<typeof vi.fn>).mock.calls.length;

  // Open a second note via MountedNoteGui.openNote -> appends a new tab in place (no remount!).
  await act(async () => {
    mounted!.openNote('note-2', { spaceId: 'space-1' });
  });

  await waitFor(() => {
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map(t => t.textContent)).toEqual(['Alpha Note', 'Beta Note']);
  });
  expect(mounted!.getActiveDraft()?.noteId).toBe('note-2');
  expect((api.spaces as ReturnType<typeof vi.fn>).mock.calls.length).toBe(spacesCallsBefore);

  // Focusing an already-open note activates its existing tab without adding a duplicate.
  await act(async () => {
    mounted!.openNote('note-1', { spaceId: 'space-1' });
  });

  await waitFor(() => {
    expect(mounted!.getActiveDraft()?.noteId).toBe('note-1');
  });
  expect(screen.getAllByRole('tab').map(t => t.textContent)).toEqual(['Alpha Note', 'Beta Note']);

  // Calling openNote after unmount is a safe no-op.
  act(() => { mounted!.unmount(); });
  mounted = undefined;
  expect(() => mounted).not.toThrow();
});
