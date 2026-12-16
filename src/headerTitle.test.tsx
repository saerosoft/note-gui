// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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

describe('Pane header titlePlacement', () => {
  it('renders an editable title input in the page header and hides the redundant inline title when titlePlacement is header', async () => {
    window.localStorage.clear();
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
});
