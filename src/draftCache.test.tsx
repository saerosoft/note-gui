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
    editor: {
      title: string;
      content: Note['bodyJson'];
      onTitleChange: (title: string) => void;
      onChange: (body: Note['bodyJson']) => void;
      byline?: React.ReactNode;
    };
  }) => (
    <>
      {header}
      <input
        aria-label="Mock title editor"
        value={editor.title}
        onChange={event => editor.onTitleChange(event.currentTarget.value)}
      />
      <textarea
        aria-label="Mock body editor"
        value={editor.content?.content?.[0]?.content?.[0]?.text ?? ''}
        onChange={event => editor.onChange({
          type: 'doc',
          content: [{ type: 'paragraph', content: event.currentTarget.value ? [{ type: 'text', text: event.currentTarget.value }] : [] }],
        })}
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

const docWithText = (text: string): Note['bodyJson'] => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }],
});

function makeRevisionedApi(initialNotes: Record<string, Note>) {
  const store: Record<string, Note> = Object.fromEntries(
    Object.entries(initialNotes).map(([id, value]) => [id, structuredClone(value)]),
  );
  const saveCalls: { id: string; title: string; bodyJson: Note['bodyJson']; expectedRevision: number; idempotencyKey: string }[] = [];
  const api: NoteCoreApi = {
    ...makeApi(),
    note: async id => {
      const found = store[id];
      if (!found) throw new ApiError('Not found', 'NOT_FOUND');
      return structuredClone(found);
    },
    save: async (id, input) => {
      saveCalls.push({ id, title: input.title, bodyJson: structuredClone(input.bodyJson), expectedRevision: input.expectedRevision, idempotencyKey: input.idempotencyKey });
      const current = store[id];
      if (!current) throw new ApiError('Not found', 'NOT_FOUND');
      if (input.expectedRevision !== current.revision) {
        throw new ApiError('다른 변경이 먼저 저장되었습니다. 내 내용을 보존하고 최신 버전을 확인해 주세요.', 'CONFLICT');
      }
      const next: Note = {
        ...current,
        title: input.title,
        bodyJson: structuredClone(input.bodyJson),
        revision: current.revision + 1,
      };
      store[id] = structuredClone(next);
      return next;
    },
  };
  return { api, store, saveCalls };
}

it('retains cached baseRevision r2 over server r3 across repeated remounts, rejects stale save with expectedRevision 2, keeps edits stale, and resets on explicit server load + merge r4', async () => {
  const noteId = 'note-stale-r2';
  const serverR3: Note = {
    ...baseNote,
    id: noteId,
    title: 'Server R3 Title',
    revision: 3,
    bodyJson: docWithText('웹 저장'),
  };
  const { api, store, saveCalls } = makeRevisionedApi({ [noteId]: serverR3 });
  const initialUpdatedAt = '2026-12-20T01:02:03.000Z';
  const cachedDraft = {
    spaceId: 'space-draft',
    noteId,
    title: 'App Draft Title',
    body: docWithText('앱 초안'),
    baseRevision: 2,
    updatedAt: initialUpdatedAt,
  };
  writeCachedDraft(cachedDraft);

  const access = createNoteAccess();
  const host = { access, destinations: {} };
  const mountPane = () => render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId={noteId} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  // Remount #1: cached r2 retains baseRevision 2 over server r3 and shows latest server changes immediately.
  const first = mountPane();
  const title1 = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  expect(title1.value).toBe('App Draft Title');
  expect((screen.getByLabelText('Mock body editor') as HTMLTextAreaElement).value).toBe('앱 초안');
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
  expect(screen.getByText(/서버 버전 3 · Server R3 Title/)).toBeTruthy();
  expect(document.body.textContent).toContain('웹 저장');
  expect(readCachedDraft('space-draft', noteId)).toEqual(cachedDraft);

  // Remount #2: stored draft and baseRevision anchor remain unchanged across repeated remounts.
  first.unmount();
  const second = mountPane();
  await screen.findByLabelText('Mock title editor');
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
  expect(screen.getByText(/서버 버전 3 · Server R3 Title/)).toBeTruthy();
  expect(readCachedDraft('space-draft', noteId)).toEqual(cachedDraft);

  // Even pagehide flush preserves baseRevision 2.
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);
  expect(readCachedDraft('space-draft', noteId)?.title).toBe('App Draft Title');

  // Remount #3: still anchored at r2 with visible latest changes.
  second.unmount();
  mountPane();
  await screen.findByLabelText('Mock title editor');
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
  expect(screen.getByText(/서버 버전 3 · Server R3 Title/)).toBeTruthy();
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);

  // Real stale Save #1 sends expectedRevision 2 and is refused by server CAS without overwriting r3.
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveCalls).toHaveLength(1));
  expect(saveCalls[0].expectedRevision).toBe(2);
  expect(store[noteId].revision).toBe(3);
  await screen.findByText(/다른 변경이 먼저 저장되었습니다/);
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);

  // Keep my edits dismisses the banner but stays stale at r2, survives edits + access refresh, and still sends expectedRevision 2.
  fireEvent.click(screen.getByRole('button', { name: '내 편집 계속' }));
  expect(screen.queryByText(/서버 버전 3 · Server R3 Title/)).toBeNull();
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);

  fireEvent.change(screen.getByLabelText('Mock body editor'), { target: { value: '앱 초안 추가' } });
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');

  await act(async () => { await access.refresh(); });
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);

  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveCalls).toHaveLength(2));
  expect(saveCalls[1].expectedRevision).toBe(2);
  expect(saveCalls[1].idempotencyKey).not.toBe(saveCalls[0].idempotencyKey);
  expect(store[noteId].revision).toBe(3);

  // Check latest version reveals server r3 again; explicit Open server version resets cleanly to r3.
  fireEvent.click(screen.getByRole('button', { name: '최신 버전 확인' }));
  await screen.findByText(/서버 버전 3 · Server R3 Title/);

  vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByRole('button', { name: '서버 버전 열기' }));
  expect(readCachedDraft('space-draft', noteId)).toBeNull();
  expect(screen.queryByText(/서버 버전 3 · Server R3 Title/)).toBeNull();
  expect((screen.getByLabelText('Mock title editor') as HTMLInputElement).value).toBe('Server R3 Title');
  expect((screen.getByLabelText('Mock body editor') as HTMLTextAreaElement).value).toBe('웹 저장');
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 3');
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
  expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', true);

  // Explicit merge onto r3 commits r4 with expectedRevision 3 and clears the cache.
  fireEvent.change(screen.getByLabelText('Mock body editor'), { target: { value: '웹 저장 + 앱 초안' } });
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(3);
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveCalls).toHaveLength(3));
  expect(saveCalls[2].expectedRevision).toBe(3);
  await waitFor(() => expect(screen.getByTestId('mock-byline').textContent).toContain('버전 4'));
  expect(store[noteId].revision).toBe(4);
  expect(readCachedDraft('space-draft', noteId)).toBeNull();
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
});

it('keeps same-revision cached draft clean of conflict banners, clears cache on clean revert or already-matching hydrate, and saves cleanly', async () => {
  const noteId = 'note-same-r2';
  const serverR2: Note = {
    ...baseNote,
    id: noteId,
    title: 'Server R2 Title',
    revision: 2,
    bodyJson: docWithText('Server R2 Body'),
  };
  const { api, saveCalls } = makeRevisionedApi({ [noteId]: serverR2 });
  const updatedAt = '2026-12-20T02:00:00.000Z';
  writeCachedDraft({
    spaceId: 'space-draft',
    noteId,
    title: 'Edited R2 Title',
    body: docWithText('Server R2 Body'),
    baseRevision: 2,
    updatedAt,
  });

  const host = { access: createNoteAccess(), destinations: {} };
  const first = render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId={noteId} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  const input = await screen.findByLabelText('Mock title editor') as HTMLInputElement;
  expect(input.value).toBe('Edited R2 Title');
  expect(screen.queryByText(/서버 버전/)).toBeNull();
  expect(readCachedDraft('space-draft', noteId)?.updatedAt).toBe(updatedAt);
  expect(readCachedDraft('space-draft', noteId)?.baseRevision).toBe(2);

  // Reverting hydrated same-revision draft back to saved server r2 removes the cached draft.
  fireEvent.change(input, { target: { value: 'Server R2 Title' } });
  expect(readCachedDraft('space-draft', noteId)).toBeNull();
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
  expect(screen.getByRole('button', { name: '저장' })).toHaveProperty('disabled', true);
  first.unmount();

  // A redundant same-revision cached entry already matching server r2 opens clean and is removed.
  writeCachedDraft({
    spaceId: 'space-draft',
    noteId,
    title: 'Server R2 Title',
    body: docWithText('Server R2 Body'),
    baseRevision: 2,
    updatedAt,
  });
  const second = render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId={noteId} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await screen.findByLabelText('Mock title editor');
  expect(readCachedDraft('space-draft', noteId)).toBeNull();
  expect(screen.getByRole('tab').getAttribute('data-dirty')).toBeNull();
  second.unmount();

  // Normal save of a dirty same-revision cached draft sends expectedRevision 2 and succeeds.
  writeCachedDraft({
    spaceId: 'space-draft',
    noteId,
    title: 'Committed From Cache',
    body: docWithText('Server R2 Body'),
    baseRevision: 2,
    updatedAt,
  });
  render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId={noteId} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await screen.findByLabelText('Mock title editor');
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveCalls).toHaveLength(1));
  expect(saveCalls[0].expectedRevision).toBe(2);
  await waitFor(() => expect(screen.getByTestId('mock-byline').textContent).toContain('버전 3'));
  expect(readCachedDraft('space-draft', noteId)).toBeNull();
});

it('isolates stale cached draft state and latest-version banners across notes with no cross-note leakage', async () => {
  const noteA: Note = { ...baseNote, id: 'note-a', title: 'A Server R3', revision: 3, bodyJson: docWithText('A Web R3') };
  const noteB: Note = { ...baseNote, id: 'note-b', title: 'B Server R1', revision: 1, bodyJson: docWithText('B Body R1') };
  const noteC: Note = { ...baseNote, id: 'note-c', title: 'C Server R1', revision: 1, bodyJson: docWithText('C Body R1') };
  const { api, saveCalls } = makeRevisionedApi({ 'note-a': noteA, 'note-b': noteB, 'note-c': noteC });

  writeCachedDraft({
    spaceId: 'space-draft',
    noteId: 'note-a',
    title: 'A Stale Draft',
    body: docWithText('A Local R2'),
    baseRevision: 2,
    updatedAt: '2026-12-20T03:00:00.000Z',
  });
  writeCachedDraft({
    spaceId: 'space-draft',
    noteId: 'note-c',
    title: 'C Local Draft',
    body: docWithText('C Local R1'),
    baseRevision: 1,
    updatedAt: '2026-12-20T03:01:00.000Z',
  });

  const host = { access: createNoteAccess(), destinations: {} };
  const view = render(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-a" requestSeq={1} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );

  await screen.findByText(/서버 버전 3 · A Server R3/);
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');

  // Open clean Note B: no stale banner leaks, and Note A's cached anchor stays intact.
  view.rerender(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-b" requestSeq={2} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await waitFor(() => expect((screen.getByLabelText('Mock title editor') as HTMLInputElement).value).toBe('B Server R1'));
  expect(screen.queryByText(/서버 버전/)).toBeNull();
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 1');
  expect(readCachedDraft('space-draft', 'note-a')?.baseRevision).toBe(2);

  // Open same-revision cached Note C and save it: only Note C's cache clears, Note A remains anchored at r2.
  view.rerender(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-c" requestSeq={3} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await waitFor(() => expect((screen.getByLabelText('Mock title editor') as HTMLInputElement).value).toBe('C Local Draft'));
  expect(screen.queryByText(/서버 버전/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  await waitFor(() => expect(saveCalls).toHaveLength(1));
  expect(saveCalls[0].id).toBe('note-c');
  expect(saveCalls[0].expectedRevision).toBe(1);
  expect(readCachedDraft('space-draft', 'note-c')).toBeNull();
  expect(readCachedDraft('space-draft', 'note-a')?.baseRevision).toBe(2);

  // Switch back to Note A: its stale base r2 and server r3 banner are still present and isolated.
  view.rerender(
    <MantineProvider env="test">
      <NoteHostProvider api={api} host={host}>
        <Pane api={api} paneId="Main" requestedId="note-a" requestSeq={4} onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
      </NoteHostProvider>
    </MantineProvider>,
  );
  await waitFor(() => expect((screen.getByLabelText('Mock title editor') as HTMLInputElement).value).toBe('A Stale Draft'));
  expect(screen.getByText(/서버 버전 3 · A Server R3/)).toBeTruthy();
  expect(screen.getByTestId('mock-byline').textContent).toContain('버전 2');
});
