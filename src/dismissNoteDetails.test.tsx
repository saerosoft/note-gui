// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNoteAccess } from './access';
import { ask } from './ask';
import { mountNoteCoreGui, type MountedNoteGui } from './index';
import type { Note, NoteCoreApi, NoteKnowledgeContextApi } from './model';
import { docmostI18n } from './docmost/i18n';
import { readCachedDraft } from './draftCache';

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
    spaces: vi.fn(async () => [{ id: 'space-1', name: 'Workspace', accessEpoch: 1, myRole: 'OWNER' as const }]),
    tree: vi.fn(async () => ({
      items: Object.values(notes).map(n => ({ id: n.id, parentId: null, title: n.title, hasChildren: false, revision: n.revision })),
      nextCursor: null,
    })),
    ancestors: vi.fn(async () => []),
    note: vi.fn(async (id: string) => {
      const found = notes[id];
      if (!found) throw new Error(`Missing note ${id}`);
      return structuredClone(found);
    }),
    findNotes: vi.fn(async () => []),
    create: vi.fn(),
    save: vi.fn(),
    move: vi.fn(),
    history: vi.fn(async () => ({ items: [], nextCursor: null })),
    restore: vi.fn(),
    comments: vi.fn(async () => ({ items: [], nextCursor: null })),
    comment: vi.fn(),
    properties: vi.fn(async () => [{ id: 'prop-1', key: 'status', valueType: 'TEXT' as const, value: 'draft' }]),
    setProperties: vi.fn(),
    deleteProperty: vi.fn(),
    files: vi.fn(async () => ({ items: [], nextCursor: null })),
    upload: vi.fn(),
    attachment: vi.fn(),
  };
}

function makeKnowledgeContext(): NoteKnowledgeContextApi {
  return {
    provenance: vi.fn(async () => ({ sources: [], rules: [], reviews: [], actions: [] })),
    accumulations: vi.fn(async () => ({ items: [], nextCursor: null })),
    currentKnowledge: vi.fn(async (id: string) => ({ noteId: id, revision: 1, bodyOrigin: 'HUMAN' as const, items: [], nextCursor: null })),
    accumulationChange: vi.fn(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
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
  window.localStorage.clear();
  void docmostI18n.changeLanguage('ko-KR');
  vi.unstubAllGlobals();
});

describe('MountedNoteGui.dismissNoteDetails', () => {
  it('closes visible Note Details aside synchronously while preserving pending edits, focus, peer tabs, and dirty state', async () => {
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

    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
    await act(async () => { mounted!.openNote('note-2', { spaceId: 'space-1' }); });
    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-2'));

    // Edit note-2 without saving so dirty state + cached draft exist alongside peer tab note-1.
    await act(async () => { await mounted!.applyDraftPatch({ title: 'Beta Edited' }); });
    await waitFor(() => expect(mounted?.hasUnsavedChanges()).toBe(true));
    expect(readCachedDraft('space-1', 'note-2')?.title).toBe('Beta Edited');

    // No aside open yet -> dismissNoteDetails returns false.
    expect(mounted!.dismissNoteDetails?.()).toBe(false);

    // Open Note Details (Properties) from the page menu and confirm properties loaded.
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Properties' }));
    const aside = await waitFor(() => {
      const el = container.querySelector('aside[aria-label="Page context"]') as HTMLElement | null;
      expect(el).not.toBeNull();
      expect(el!.hidden).toBe(false);
      return el!;
    });
    expect(await within(aside).findByText('status')).toBeTruthy();

    // Place focus on an outside control so we can verify dismissNoteDetails preserves focus without stealing it to the editor.
    const outsideButton = document.createElement('button');
    outsideButton.type = 'button';
    outsideButton.textContent = 'Host control';
    document.body.append(outsideButton);
    outsideButton.focus();
    expect(document.activeElement).toBe(outsideButton);

    // Synchronous dismiss returns true once and false on immediate repeat.
    let firstResult = false;
    let secondResult = true;
    act(() => {
      firstResult = Boolean(mounted!.dismissNoteDetails?.());
      secondResult = Boolean(mounted!.dismissNoteDetails?.());
    });
    expect(firstResult).toBe(true);
    expect(secondResult).toBe(false);

    // Aside is now hidden; focus, note selection, peer tabs, dirty state, and cached draft are all preserved.
    expect(aside.hidden).toBe(true);
    expect(document.activeElement).toBe(outsideButton);
    expect(mounted!.getActiveDraft()).toMatchObject({ noteId: 'note-2', title: 'Beta Edited', dirty: true });
    expect(mounted!.hasUnsavedChanges()).toBe(true);
    expect(readCachedDraft('space-1', 'note-2')?.title).toBe('Beta Edited');
    expect(screen.getAllByRole('tab').map(tab => tab.textContent)).toEqual(['Alpha Note', 'Beta Edited •']);

    // Also verify a pending unsaved property draft on a clean peer tab survives dismissNoteDetails + reopen.
    await act(async () => { mounted!.openNote('note-1', { spaceId: 'space-1' }); });
    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Properties' }));
    fireEvent.click(await within(aside).findByRole('button', { name: /^Change status/ }));
    const valueInput = within(aside).getByRole<HTMLInputElement>('textbox', { name: 'status' });
    fireEvent.change(valueInput, { target: { value: 'in_progress' } });
    expect(valueInput.value).toBe('in_progress');
    expect(mounted!.hasUnsavedChanges()).toBe(true);

    let propDismissed = false;
    act(() => { propDismissed = Boolean(mounted!.dismissNoteDetails?.()); });
    expect(propDismissed).toBe(true);
    expect(aside.hidden).toBe(true);
    expect(mounted!.hasUnsavedChanges()).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Properties' }));
    expect(aside.hidden).toBe(false);
    // The menu took the focus out of the line, which saves it.
    await waitFor(() => expect(api.setProperties).toHaveBeenCalledWith('note-1', [expect.objectContaining({ key: 'status', value: 'in_progress' })], expect.any(Number)));

    outsideButton.remove();
    act(() => { mounted!.unmount(); });
    expect(mounted!.dismissNoteDetails?.()).toBe(false);
    mounted = undefined;
  });

  it('respects assistant, knowledge, and dialog precedence and never closes Note Details underneath an open dialog', async () => {
    const api = makeApi({ 'note-1': makeNote('note-1', 'Alpha Note', 'Body') });

    await act(async () => {
      mounted = mountNoteCoreGui(container, {
        api,
        knowledgeContext: makeKnowledgeContext(),
        host: { access: createNoteAccess(), destinations: {} },
        appearance: { chrome: 'embedded', colorScheme: 'light' },
        locale: 'en-US',
        assistant: {
          mountDocumentAssistant(slot) {
            slot.textContent = 'Assistant panel';
            return () => { slot.textContent = ''; };
          },
        },
      });
    });

    await waitFor(() => expect(mounted?.getActiveDraft()?.noteId).toBe('note-1'));

    // Assistant aside open -> dismissNoteDetails returns false and keeps assistant open.
    fireEvent.click(await screen.findByRole('button', { name: 'AI assistant' }));
    const aside = await waitFor(() => {
      const el = container.querySelector('aside[aria-label="Page context"]') as HTMLElement | null;
      expect(el?.hidden).toBe(false);
      return el!;
    });
    expect(mounted!.dismissNoteDetails?.()).toBe(false);
    expect(aside.hidden).toBe(false);

    // Knowledge info aside open -> dismissNoteDetails returns false and keeps knowledge info open.
    fireEvent.click(screen.getByRole('button', { name: 'Knowledge info' }));
    expect(mounted!.dismissNoteDetails?.()).toBe(false);
    expect(aside.hidden).toBe(false);

    // Switch to Note Details (Properties) and open its a question of the product above it.
    fireEvent.click(screen.getByRole('button', { name: 'Page menu' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Properties' }));
    await within(aside).findByRole('button', { name: /Delete|삭제/i });
    act(() => { void ask({ title: 'Sure?', confirm: 'Go on' }); });
    await screen.findByRole('dialog');

    // While dialog is open, dismissNoteDetails must yield (return false) and keep Note Details open.
    expect(mounted!.dismissNoteDetails?.()).toBe(false);
    expect(aside.hidden).toBe(false);

    // Close the inner dialog, then dismissNoteDetails consumes and closes Note Details.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    let dismissed = false;
    act(() => { dismissed = Boolean(mounted!.dismissNoteDetails?.()); });
    expect(dismissed).toBe(true);
    expect(aside.hidden).toBe(true);
  });

  it('closes only the active pane visible Note Details aside in split view', async () => {
    window.history.replaceState(null, '', '/?space=space-1&note=note-1&right=note-2');
    const api = makeApi({
      'note-1': makeNote('note-1', 'Left Note', 'Left body'),
      'note-2': makeNote('note-2', 'Right Note', 'Right body'),
    });

    await act(async () => {
      mounted = mountNoteCoreGui(container, {
        api,
        host: { access: createNoteAccess(), destinations: {} },
        appearance: { chrome: 'embedded', colorScheme: 'light' },
        locale: 'en-US',
      });
    });

    const panes = await waitFor(() => {
      const found = Array.from(container.querySelectorAll('section.note-gui-pane')) as HTMLElement[];
      expect(found).toHaveLength(2);
      return found;
    });
    const [leftPane, rightPane] = panes;
    await waitFor(() => {
      expect(within(leftPane).getByRole('tab', { name: 'Left Note' })).toBeTruthy();
      expect(within(rightPane).getByRole('tab', { name: 'Right Note' })).toBeTruthy();
    });

    // Open Note Details in Left pane.
    fireEvent.click(within(leftPane).getByRole('button', { name: 'Comments and note details' }));
    const leftAside = await waitFor(() => {
      const el = leftPane.querySelector('aside[aria-label="Page context"]') as HTMLElement | null;
      expect(el?.hidden).toBe(false);
      return el!;
    });

    // Activate Right pane (where Note Details is closed): dismissNoteDetails returns false and leaves Left aside open.
    fireEvent.pointerDown(rightPane);
    expect(mounted!.dismissNoteDetails?.()).toBe(false);
    expect(leftAside.hidden).toBe(false);

    // Open Note Details in active Right pane -> dismissNoteDetails closes only Right aside.
    fireEvent.click(within(rightPane).getByRole('button', { name: 'Comments and note details' }));
    const rightAside = await waitFor(() => {
      const el = rightPane.querySelector('aside[aria-label="Page context"]') as HTMLElement | null;
      expect(el?.hidden).toBe(false);
      return el!;
    });

    let dismissed = false;
    act(() => { dismissed = Boolean(mounted!.dismissNoteDetails?.()); });
    expect(dismissed).toBe(true);
    expect(rightAside.hidden).toBe(true);
    expect(leftAside.hidden).toBe(false);
  });
});
