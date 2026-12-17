// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createNoteAccess, mountNoteCoreGui, type Note, type NoteCoreApi } from './index';

beforeAll(() => {
  if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
  if (!globalThis.ResizeObserver) {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

function createStubApi(): NoteCoreApi {
  const notes: Record<string, Note> = {
    'note-1': {
      id: 'note-1',
      spaceId: 'sp-1',
      title: 'Border Crossing Checklist',
      bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Present e-Visa PDF' }] }] },
      revision: 3,
      visibility: 'SPACE',
      canEdit: true,
      parentId: null,
    },
    'note-2': {
      id: 'note-2',
      spaceId: 'sp-1',
      title: 'Hiring Notes',
      bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Interview rubric' }] }] },
      revision: 2,
      visibility: 'SPACE',
      canEdit: true,
      parentId: null,
    },
  };
  return {
    spaces: vi.fn(async () => [{ id: 'sp-1', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' as const }]),
    tree: vi.fn(async () => ({ items: [], nextCursor: null })),
    ancestors: vi.fn(async () => []),
    note: vi.fn(async id => notes[id]),
    create: vi.fn(async () => notes['note-1']),
    save: vi.fn(async id => notes[id]),
    move: vi.fn(async () => {}),
    findNotes: vi.fn(async () => []),
    history: vi.fn(async () => ({ items: [], nextCursor: null })),
    restore: vi.fn(async () => notes['note-1']),
    comments: vi.fn(async () => ({ items: [], nextCursor: null })),
    comment: vi.fn(async () => { throw new Error('unused'); }),
    properties: vi.fn(async () => []),
    setProperties: vi.fn(async () => {}),
    deleteProperty: vi.fn(async () => {}),
    files: vi.fn(async () => ({ items: [], nextCursor: null })),
    upload: vi.fn(async () => { throw new Error('unused'); }),
    attachment: vi.fn(async () => new Blob()),
  };
}

describe('note-gui v0.18.0 tabs, header controls, and context menus', () => {
  it('omits tab move < > buttons, renders Share/Favorite/extra items in the title header group, and supports tab & editor right-click menus', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const api = createStubApi();
    const access = createNoteAccess();
    const onShare = vi.fn();
    const onDelete = vi.fn();
    let favorited = false;
    const onToggleFavorite = vi.fn(() => { favorited = !favorited; });
    const onConvertFolder = vi.fn();

    const mounted = mountNoteCoreGui(container, {
      api,
      locale: 'en-US',
      appearance: { chrome: 'embedded', titlePlacement: 'header' },
      host: {
        access,
        destinations: {},
        noteActions: {
          isFavorite: () => favorited,
          onToggleFavorite,
          onShare,
          onDelete,
          getExtraMenuItems: () => [
            { id: 'convert-folder', label: 'Convert to folder', icon: 'folder', onSelect: onConvertFolder },
          ],
          getPropertySchema: () => [{ key: 'Verified', valueType: 'BOOLEAN' }],
        },
      },
    });

    mounted.openNote('note-1');
    await waitFor(() => {
      expect(screen.getByDisplayValue('Border Crossing Checklist')).toBeTruthy();
    });

    mounted.openNote('note-2');
    await waitFor(() => {
      expect(screen.getByDisplayValue('Hiring Notes')).toBeTruthy();
    });

    // 1. No < or > move-tab buttons even with 2 open tabs
    expect(screen.queryByLabelText('Move tab left')).toBeNull();
    expect(screen.queryByLabelText('Move tab right')).toBeNull();

    // 2. Unified Share, Favorite, and Delete buttons sit right in the note header action group
    fireEvent.click(screen.getByLabelText('Share'));
    expect(onShare).toHaveBeenCalledWith('note-2');
    fireEvent.click(screen.getByLabelText('Add to favorites'));
    expect(onToggleFavorite).toHaveBeenCalledWith('note-2');
    expect(screen.getByLabelText('Remove from favorites')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Move to trash'));
    expect(onDelete).toHaveBeenCalledWith('note-2');

    // 2b. Host closeNote force-closes the tab without prompting and activates the previous tab
    mounted.closeNote('note-2');
    await waitFor(() => {
      expect(screen.getByDisplayValue('Border Crossing Checklist')).toBeTruthy();
      expect(screen.queryByRole('tab', { name: /Hiring Notes/ })).toBeNull();
    });
    mounted.openNote('note-2');
    await waitFor(() => {
      expect(screen.getByDisplayValue('Hiring Notes')).toBeTruthy();
    });

    // 3. Right-click on a note tab opens Tab actions context menu
    const tab = screen.getByRole('tab', { name: /Border Crossing Checklist/ });
    fireEvent.contextMenu(tab, { clientX: 120, clientY: 80 });
    expect(await screen.findByRole('menu', { name: 'Tab actions' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Close other tabs' })).toBeTruthy();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to folder' }));
    expect(onConvertFolder).toHaveBeenCalledWith('note-1');

    // 4. Right-click inside the editor body opens Editor actions context menu
    const body = container.querySelector('[data-note-editor="body"]')!;
    fireEvent.contextMenu(body, { clientX: 200, clientY: 220 });
    expect(await screen.findByRole('menu', { name: 'Editor actions' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Mermaid diagram' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Draw.io diagram' })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: 'Attach file' })).toBeTruthy();

    mounted.unmount();
    container.remove();
  });
});
