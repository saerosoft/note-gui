// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Pane } from './Pane';
import { ApiError, createNoteAccess, legacyAccess } from './access';
import { NoteHostProvider, createNoteSession } from './hostRuntime';
import { graphql } from './transport';
import {
  listCachedDraftNoteIds,
  readCachedDraft,
  writeAutoSavePreference,
  writeCachedDraft,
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

it('drops the cached draft and the dirty marks when edits return the note to its saved state', async () => {
  const api = makeApi();
  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
        <Pane api={api} paneId="Main" requestedId="note-draft-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  const input = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  fireEvent.change(input, { target: { value: 'Original Title!' } });
  expect(readCachedDraft('space-draft', 'note-draft-1')?.title).toBe('Original Title!');
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBe('true');
  fireEvent.change(input, { target: { value: 'Original Title' } });
  expect(readCachedDraft('space-draft', 'note-draft-1')).toBeNull();
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
  expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', true);
});

it('sends the current draft after the server refuses a save, and replays the same request only after an uncertain failure', async () => {
  const inputs: { title: string; idempotencyKey: string }[] = [];
  const failures = [new ApiError('입력한 값을 확인해 주세요.', 'INVALID_INPUT', 'richBody'), new ApiError('서버 응답을 확인하지 못했습니다.', 'NETWORK')];
  const api = makeApi();
  api.save = async (_id, input) => {
    inputs.push({ title: input.title, idempotencyKey: input.idempotencyKey });
    const failure = failures.shift();
    if (failure) throw failure;
    return { ...baseNote, title: input.title, bodyJson: input.bodyJson, revision: 2 };
  };
  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
        <Pane api={api} paneId="Main" requestedId="note-draft-1" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  const input = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  const save = async (count: number) => {
    await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: '저장' }));
    await waitFor(() => expect(inputs).toHaveLength(count));
  };
  fireEvent.change(input, { target: { value: 'Refused title' } });
  await save(1);
  await screen.findByText('입력한 값을 확인해 주세요.');
  fireEvent.change(input, { target: { value: 'Corrected title' } });
  await save(2);
  expect(inputs[1].title).toBe('Corrected title');
  expect(inputs[1].idempotencyKey).not.toBe(inputs[0].idempotencyKey);
  await screen.findByText('서버 응답을 확인하지 못했습니다.');
  fireEvent.change(input, { target: { value: 'Typed after the lost response' } });
  await save(3);
  expect(inputs[2]).toEqual(inputs[1]);
  await waitFor(() => expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', false));
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(inputs).toHaveLength(4));
  expect(inputs[3].title).toBe('Typed after the lost response');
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

function cacheDraftsInTwoSpaces() {
  const body = { type: 'doc', content: [] };
  writeCachedDraft({ spaceId: 'space-draft', noteId: 'mounted-note', title: 'Mounted', body, baseRevision: 1, updatedAt: '2026-01-01T00:00:00Z' });
  writeCachedDraft({ spaceId: 'other-space', noteId: 'other-note', title: 'Other', body, baseRevision: 1, updatedAt: '2026-01-01T00:00:00Z' });
}

it('clears only the cached drafts of the spaces this mount read when the host reports access loss', async () => {
  cacheDraftsInTwoSpaces();
  const access = createNoteAccess();
  const session = createNoteSession({ api: makeApi(), host: { access, destinations: {} } });
  session.connect();
  await session.api.spaces();
  access.revoke();
  expect(listCachedDraftNoteIds()).toEqual(['other-note']);
  session.dispose();
});

it.each([
  { code: 'FORBIDDEN', remaining: ['other-note'] },
  { code: 'ACCESS_DENIED', remaining: ['other-note'] },
  { code: 'UNAUTHENTICATED', remaining: [] },
  { code: 'UNAUTHORIZED', remaining: [] },
])('clears cached drafts by refusal scope after a core $code failure', async ({ code, remaining }) => {
  cacheDraftsInTwoSpaces();
  const api = { ...makeApi(), note: async () => { throw new ApiError('Refused', code); } };
  const session = createNoteSession({ api, host: { access: createNoteAccess(), destinations: {} } });
  session.connect();
  await session.api.spaces();
  await expect(session.api.note('mounted-note')).rejects.toMatchObject({ code });
  expect(listCachedDraftNoteIds()).toEqual(remaining);
  session.dispose();
});

it.each([
  { name: 'HTTP 401', reply: () => new Response('', { status: 401 }), remaining: [] },
  { name: 'GraphQL UNAUTHENTICATED', reply: () => new Response(JSON.stringify({ errors: [{ message: 'Signed out', extensions: { code: 'UNAUTHENTICATED' } }] })), remaining: [] },
  { name: 'HTTP 403', reply: () => new Response('', { status: 403 }), remaining: ['other-note'] },
])('clears every cached draft on a KMS transport sign-out signal and only the read spaces on access loss ($name)', async ({ reply, remaining }) => {
  cacheDraftsInTwoSpaces();
  document.cookie = 'XSRF-TOKEN=test-token';
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply()));
  const session = createNoteSession({ api: { ...makeApi(), note: () => graphql('query Note { knowledgeNote }') }, host: { access: legacyAccess, destinations: {} } });
  session.connect();
  await session.api.spaces();
  await expect(session.api.note('mounted-note')).rejects.toBeInstanceOf(ApiError);
  expect(listCachedDraftNoteIds()).toEqual(remaining);
  session.dispose();
  document.cookie = 'XSRF-TOKEN=;max-age=0';
});
