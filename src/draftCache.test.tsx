// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pane } from './Pane';
import { createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import {
  listCachedDraftNoteIds,
  readCachedDraft,
  writeAutoSavePreference,
} from './draftCache';
import type { Note, NoteCoreApi } from './model';

vi.mock('./vendor/docmost/client/pages/page/page', () => ({
  default: ({ header, editor }: {
    header: React.ReactNode;
    editor: { title: string; onTitleChange: (title: string) => void; byline?: React.ReactNode };
  }) => (
    <>
      {header}
      <input
        aria-label="Mock title editor"
        value={editor.title}
        onChange={event => editor.onTitleChange(event.currentTarget.value)}
      />
      <div data-testid="mock-byline">{editor.byline}</div>
    </>
  ),
}));

const baseNote: Note = {
  id: 'note-draft-1',
  spaceId: 'space-draft',
  title: 'Original Title',
  revision: 1,
  bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Original body' }] }] },
  visibility: 'SPACE',
  canEdit: true,
  parentId: null,
};

function makeApi(saveSpy?: (id: string, input: unknown) => void): NoteCoreApi {
  return {
    spaces: async () => [{ id: 'space-draft', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' }],
    tree: async () => ({ items: [], nextCursor: null }),
    ancestors: async () => [],
    note: async () => baseNote,
    findNotes: async () => [],
    create: async () => baseNote,
    save: async (id, input) => {
      saveSpy?.(id, input);
      return { ...baseNote, title: input.title, bodyJson: input.bodyJson, revision: baseNote.revision + 1 };
    },
    move: async () => {},
    history: async () => ({ items: [], nextCursor: null }),
    restore: async () => baseNote,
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
  vi.useRealTimers();
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('persists unsaved edits in local draft cache across unmount/remount, highlights dirty tab, and clears on save', async () => {
  const saveSpy = vi.fn();
  const api = makeApi(saveSpy);
  const host = { access: createNoteAccess(), destinations: {} };

  const view = render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-draft-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  const input = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  expect(input.value).toBe('Original Title');

  fireEvent.change(input, { target: { value: 'Unsaved Draft Title' } });

  // Draft cache is written immediately and tab gets amber dirty highlight.
  expect(readCachedDraft('space-draft', 'note-draft-1')?.title).toBe('Unsaved Draft Title');
  expect(listCachedDraftNoteIds('space-draft')).toContain('note-draft-1');
  const tab = screen.getByRole('tab');
  expect(tab.getAttribute('data-dirty')).toBe('true');
  expect(tab.querySelector('.note-gui-tab-dirty-dot')).not.toBeNull();

  // Simulate closing and reopening the app (unmount + remount).
  view.unmount();

  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-draft-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  const restoredInput = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  expect(restoredInput.value).toBe('Unsaved Draft Title');
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBe('true');

  // Saving clears both the cached draft and the dirty tab highlight.
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
  expect(readCachedDraft('space-draft', 'note-draft-1')).toBeNull();
  expect(listCachedDraftNoteIds('space-draft')).not.toContain('note-draft-1');
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
});

it('auto-saves dirty edits after the configured idle minutes when auto-save is enabled', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  writeAutoSavePreference({ enabled: true, delayMinutes: 3 });

  const saveSpy = vi.fn();
  const api = makeApi(saveSpy);
  const host = { access: createNoteAccess(), destinations: {} };

  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-draft-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  const input = await screen.findByLabelText('Mock title editor');
  fireEvent.change(input, { target: { value: 'Auto-saved Title' } });

  // Before 3 minutes elapse, save must not fire.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(2 * 60_000);
  });
  expect(saveSpy).not.toHaveBeenCalled();

  // Once 3 minutes elapse after last edit, auto-save fires automatically.
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_500);
  });
  await waitFor(() => expect(saveSpy).toHaveBeenCalledTimes(1));
  expect(readCachedDraft('space-draft', 'note-draft-1')).toBeNull();
});
