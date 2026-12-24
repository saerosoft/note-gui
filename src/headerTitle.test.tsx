// @vitest-environment jsdom
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeAutoSavePreference } from './draftCache';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { NoteAppearanceContext } from './appearance';
import { createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import { Pane } from './Pane';
import type { Note, NoteCoreApi } from './model';

const capturedHideInlineTitle: boolean[] = [];

vi.mock('./vendor/docmost/client/pages/page/page', () => ({
  default: ({ header, editor }: { header: React.ReactNode; editor: { hideInlineTitle?: boolean; title: string } }) => {
    capturedHideInlineTitle.push(Boolean(editor.hideInlineTitle));
    return (
      <div>
        <div data-testid="header-slot">{header}</div>
        <div data-testid="inline-title-hidden">{String(Boolean(editor.hideInlineTitle))}</div>
      </div>
    );
  },
}));

const sampleNote: Note = {
  id: 'note-recruiting',
  spaceId: 'space-1',
  title: 'Recruiting',
  revision: 3,
  bodyJson: { type: 'doc', content: [] },
  visibility: 'SPACE',
  canEdit: true,
  parentId: null,
};

function makeApi(): NoteCoreApi {
  return {
    spaces: async () => [{ id: 'space-1', name: 'Work', accessEpoch: 1, myRole: 'OWNER' }],
    tree: async () => ({ items: [], nextCursor: null }),
    ancestors: async () => [],
    note: async () => sampleNote,
    findNotes: async () => [],
    create: async () => sampleNote,
    save: async (_id, input) => ({ ...sampleNote, title: input.title, revision: 4 }),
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

afterEach(cleanup);

describe('Pane header titlePlacement', () => {
  it('renders an editable title input in the page header and hides the redundant inline title when titlePlacement is header', async () => {
    window.localStorage.clear(); writeAutoSavePreference({ enabled: false });
    capturedHideInlineTitle.length = 0;
    const api = makeApi();
    const access = createNoteAccess();

    render(
      <MantineProvider env="test">
        <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'mobile', hideTabs: false, titlePlacement: 'header' }}>
          <NoteHostProvider api={api} host={{ access, destinations: {} }}>
            <Pane api={api} paneId="Main" requestedId="note-recruiting" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
          </NoteHostProvider>
        </NoteAppearanceContext.Provider>
      </MantineProvider>,
    );

    const input = await screen.findByDisplayValue('Recruiting');
    expect(input.tagName).toBe('INPUT');
    expect(input.className).toContain('note-header-title-input');
    expect(screen.getByTestId('inline-title-hidden').textContent).toBe('true');

    fireEvent.change(input, { target: { value: 'Recruiting 2026' } });
    expect((input as HTMLInputElement).value).toBe('Recruiting 2026');
  });

  it('refuses a pasted header title over 240 characters with an announced message instead of cutting it', async () => {
    window.localStorage.clear(); writeAutoSavePreference({ enabled: false });
    const api = makeApi();
    render(
      <MantineProvider env="test">
        <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'mobile', hideTabs: false, titlePlacement: 'header' }}>
          <NoteHostProvider api={api} host={{ access: createNoteAccess(), destinations: {} }}>
            <Pane api={api} paneId="Main" requestedId="note-recruiting" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
          </NoteHostProvider>
        </NoteAppearanceContext.Provider>
      </MantineProvider>,
    );
    const input = await screen.findByDisplayValue<HTMLInputElement>('Recruiting');
    fireEvent.change(input, { target: { value: 'x'.repeat(240) } });
    expect(input.value).toHaveLength(240);
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(input, { target: { value: 'y'.repeat(241) } });
    expect(input.value).toBe('x'.repeat(240));
    expect((await screen.findByRole('alert')).textContent).toBe('제목은 240자까지 쓸 수 있어 이번 입력은 반영하지 않았습니다.');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(input, { target: { value: 'short' } });
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(input.value).toBe('short');
  });

  it('safely clears header title to empty string even under StrictMode deferred updaters', async () => {
    window.localStorage.clear(); writeAutoSavePreference({ enabled: false });
    const api = makeApi();
    const access = createNoteAccess();

    render(
      <MantineProvider env="test">
        <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'mobile', hideTabs: false, titlePlacement: 'header' }}>
          <NoteHostProvider api={api} host={{ access, destinations: {} }}>
            <StrictMode>
              <Pane api={api} paneId="Main" requestedId="note-recruiting" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
            </StrictMode>
          </NoteHostProvider>
        </NoteAppearanceContext.Provider>
      </MantineProvider>,
    );

    const input = await screen.findByDisplayValue('Recruiting');
    fireEvent.change(input, { target: { value: '' } });
    expect((input as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('button', { name: '저장' })).toBeTruthy();
  });

  it('saves via Ctrl/Cmd+S when dirty, ignores clean/read-only, and never saves twice', async () => {
    window.localStorage.clear(); writeAutoSavePreference({ enabled: false });
    let resolveSave!: (note: Note) => void;
    const save = vi.fn().mockImplementation((_id: string, input: { title: string }) => new Promise<Note>(resolve => {
      resolveSave = resolve;
      void input;
    }));
    const api: NoteCoreApi = { ...makeApi(), save };
    const access = createNoteAccess();

    const { unmount } = render(
      <MantineProvider env="test">
        <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'mobile', hideTabs: false, titlePlacement: 'header' }}>
          <NoteHostProvider api={api} host={{ access, destinations: {} }}>
            <Pane api={api} paneId="Main" requestedId="note-recruiting" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
          </NoteHostProvider>
        </NoteAppearanceContext.Provider>
      </MantineProvider>,
    );

    const input = await screen.findByDisplayValue('Recruiting');
    // Clean note: Ctrl+S prevents default and does not call save
    const cleanEvent = new KeyboardEvent('keydown', { key: 's', code: 'KeyS', ctrlKey: true, bubbles: true, cancelable: true });
    input.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(true);
    expect(save).not.toHaveBeenCalled();

    // Dirty note: rapid double Ctrl+S calls save exactly once
    fireEvent.change(input, { target: { value: 'Updated via shortcut' } });
    fireEvent.keyDown(input, { key: 's', code: 'KeyS', ctrlKey: true });
    fireEvent.keyDown(input, { key: 's', code: 'KeyS', metaKey: true });
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][1].title).toBe('Updated via shortcut');

    await act(async () => {
      resolveSave({ ...sampleNote, title: 'Updated via shortcut', revision: 4 });
    });
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: '저장' }).disabled).toBe(true));
    unmount();

    // Read-only note: Ctrl+S does not call save
    const roSave = vi.fn();
    const roApi: NoteCoreApi = {
      ...makeApi(),
      note: async () => ({ ...sampleNote, canEdit: false }),
      save: roSave,
    };
    render(
      <MantineProvider env="test">
        <NoteAppearanceContext.Provider value={{ chrome: 'embedded', toolbarMode: 'mobile', hideTabs: false, titlePlacement: 'header' }}>
          <NoteHostProvider api={roApi} host={{ access: createNoteAccess(), destinations: {} }}>
            <Pane api={roApi} paneId="Main" requestedId="note-recruiting" onLocation={() => {}} onDirty={() => {}} onActivate={() => {}} />
          </NoteHostProvider>
        </NoteAppearanceContext.Provider>
      </MantineProvider>,
    );
    const roInput = await screen.findByDisplayValue('Recruiting');
    fireEvent.keyDown(roInput, { key: 's', code: 'KeyS', ctrlKey: true });
    expect(roSave).not.toHaveBeenCalled();
  });
});

// These cases save by hand; automatic saving has its own.
beforeEach(() => { writeAutoSavePreference({ enabled: false }); });
