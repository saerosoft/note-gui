// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNoteAccess, mountNoteCoreGui, type NoteDocumentAssistantContext, type NoteCoreApi } from './index';

function makeApi(): NoteCoreApi {
  return {
    spaces: vi.fn().mockResolvedValue([{ id: 'space-1', name: 'Workspace', myRole: 'OWNER' }]),
    tree: vi.fn().mockResolvedValue({ items: [{ id: 'note-1', spaceId: 'space-1', title: 'Architecture', visibility: 'SPACE', hasChildren: false }], nextCursor: null }),
    ancestors: vi.fn().mockResolvedValue([]),
    note: vi.fn().mockResolvedValue({
      id: 'note-1',
      spaceId: 'space-1',
      title: 'Architecture',
      bodyJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Initial body' }] }] },
      visibility: 'SPACE',
      revision: 1,
      canEdit: true,
      updatedAt: '2026-12-13T00:00:00Z',
    }),
    findNotes: vi.fn().mockResolvedValue([]),
    create: vi.fn(),
    save: vi.fn(),
    move: vi.fn(),
    history: vi.fn().mockResolvedValue([]),
    restore: vi.fn(),
    comments: vi.fn().mockResolvedValue([]),
    comment: vi.fn(),
    properties: vi.fn().mockResolvedValue([]),
    setProperties: vi.fn(),
    deleteProperty: vi.fn(),
    files: vi.fn().mockResolvedValue([]),
    upload: vi.fn().mockResolvedValue({ attachmentId: 'att-mmd-1', revision: 1, name: 'diagram.mmd', mimeType: 'text/plain' }),
    attachment: vi.fn().mockResolvedValue(new Blob(['graph TD\n  A --> B'], { type: 'text/plain' })),
  };
}

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  Object.defineProperty(Range.prototype, 'getClientRects', { configurable: true, value: () => [] });
  Object.defineProperty(Range.prototype, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect() });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  window.history.replaceState(null, '', '/notes?space=space-1&note=note-1');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('Note GUI assistant bridge', () => {
  it('mounts host document assistant portal, applies draft patches with diagram uploads, and cleans up on access revocation', async () => {
    const api = makeApi();
    const access = createNoteAccess();
    const container = document.createElement('div');
    document.body.appendChild(container);
    let mountedContext: NoteDocumentAssistantContext | undefined;
    const cleanupSpy = vi.fn();

    const mounted = mountNoteCoreGui(container, {
      api,
      locale: 'en-US',
      appearance: { chrome: 'embedded', colorScheme: 'light' },
      host: { access, destinations: {} },
      assistant: {
        mountDocumentAssistant(slot, context) {
          mountedContext = context;
          slot.textContent = 'Host AI Assistant Mounted';
          return () => {
            slot.textContent = '';
            cleanupSpy();
          };
        },
      },
    });

    await waitFor(() => expect(mounted.getActiveDraft()?.noteId).toBe('note-1'));
    expect(mounted.getActiveDraft()?.title).toBe('Architecture');

    const aiButton = await screen.findByRole('button', { name: 'AI assistant' });
    fireEvent.click(aiButton);
    await waitFor(() => expect(screen.getByText('Host AI Assistant Mounted')).toBeTruthy());
    expect(mountedContext?.noteId).toBe('note-1');

    const applied = await act(async () => mounted.applyDraftPatch({
      title: 'Updated Architecture',
      body: {
        type: 'doc',
        content: [
          { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
          { type: 'mermaid', attrs: { fileId: null, source: null } },
        ],
      },
      diagrams: [{ kind: 'mermaid', source: 'graph LR\n  API --> DB' }],
    }));

    expect(applied).toBe(true);
    expect(api.upload).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      const snap = mounted.getActiveDraft();
      expect(snap?.title).toBe('Updated Architecture');
      expect(snap?.dirty).toBe(true);
      const mermaidNode = snap?.body.content?.find(node => node.type === 'mermaid');
      expect(mermaidNode?.attrs?.fileId).toBe('att-mmd-1');
    });

    act(() => { access.revoke(); });
    await waitFor(() => expect(cleanupSpy).toHaveBeenCalled());
    expect(mounted.getActiveDraft()).toBeNull();

    mounted.unmount();
  });
});
