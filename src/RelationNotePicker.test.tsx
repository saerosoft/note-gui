// @vitest-environment jsdom
import { useState } from 'react';
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NoteApi, NoteSummary, RelationTargetPage } from './model';
import { NotePicker } from './NotePicker';
import { clearAccess } from './transport';
import { clearRecentNotes, recordRecentNote } from './recentNotes';

beforeEach(() => {
  vi.useFakeTimers();
  clearRecentNotes();
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); clearRecentNotes(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const firstPage: RelationTargetPage = {
  noteId: 'anchor', total: 174, nextCursor: '20',
  items: Array.from({ length: 20 }, (_, index) => ({ id: 'target-' + index, title: 'First page target ' + (index + 1) })),
};
function fixture(findRelationNotes = vi.fn().mockResolvedValue(firstPage)) {
  const findNotes = vi.fn().mockResolvedValue([{ id: 'self', title: 'Excluded generic note' }, { id: 'generic', title: 'Generic target' }]);
  const api = { findRelationNotes, findNotes } as unknown as NoteApi;
  const onSelect = vi.fn();
  return { api, findRelationNotes, findNotes, onSelect };
}
function show(value: ReturnType<typeof fixture>, noteId = 'anchor') {
  return render(<MantineProvider env="test"><NotePicker api={value.api} spaceId="space" relationNoteId={noteId} label="연결할 노트" selected={null} onSelect={value.onSelect}/></MantineProvider>);
}
async function settle() { await act(async () => { await vi.advanceTimersByTimeAsync(300); }); }

it('caps empty-query suggestions at 5 recently opened notes, prioritizes recent history, renders folder/icon rows, and caps search results at 8', async () => {
  recordRecentNote('space', 'target-12');
  recordRecentNote('space', 'target-7');
  const findRelationNotes = vi.fn().mockImplementation((_id: string, query: string, cursor: string | null) => {
    if (!query) {
      return Promise.resolve({
        noteId: 'anchor',
        total: 174,
        nextCursor: '20',
        items: Array.from({ length: 20 }, (_, index) => ({
          id: 'target-' + index,
          title: 'First page target ' + (index + 1),
          folder: index === 7 ? '설계 폴더' : undefined,
          icon: index === 7 ? '📘' : undefined,
        })),
      });
    }
    return Promise.resolve(cursor
      ? { noteId: 'anchor', total: 12, items: [{ id: 'last', title: 'Second page target', folder: '운영' }], nextCursor: null }
      : {
          noteId: 'anchor',
          total: 12,
          nextCursor: '8',
          items: Array.from({ length: 10 }, (_, index) => ({ id: 'hit-' + index, title: 'Search hit ' + (index + 1) })),
        });
  });
  const value = fixture(findRelationNotes);
  show(value); await settle();
  expect(value.findNotes).not.toHaveBeenCalled();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', '', null);
  expect(screen.queryByText(/연결 가능한 노트 174개/)).toBeNull();
  expect(screen.queryByRole('button', { name: '다음 대상' })).toBeNull();
  const initialRows = screen.getAllByRole('listitem');
  expect(initialRows).toHaveLength(5);
  expect(initialRows[0].textContent).toContain('First page target 8');
  expect(initialRows[0].textContent).toContain('설계 폴더');
  expect(initialRows[0].textContent).toContain('📘');
  expect(initialRows[1].textContent).toContain('First page target 13');

  fireEvent.change(screen.getByRole('textbox', { name: '연결할 노트' }), { target: { value: 'hit' } });
  await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'hit', null);
  expect(screen.getAllByRole('listitem')).toHaveLength(8);
  fireEvent.click(screen.getByRole('button', { name: '다음 대상' }));
  expect(screen.queryByRole('button', { name: 'Search hit 1' })).toBeNull();
  await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'hit', '8');
  expect(screen.getByRole('button', { name: '다음 대상' })).toHaveProperty('disabled', true);
  fireEvent.click(screen.getByRole('button', { name: /Second page target/ }));
  expect(value.onSelect).toHaveBeenCalledExactlyOnceWith({ id: 'last', title: 'Second page target', folder: '운영' });
});

it('resets paging for a new server search and rejects a late result from the previous page', async () => {
  let finish!: (page: RelationTargetPage) => void;
  const value = fixture(vi.fn().mockImplementation((_id: string, query: string, cursor: string | null) => {
    if (query === 'new') return Promise.resolve({ noteId: 'anchor', total: 1, items: [{ id: 'new', title: 'New search target' }], nextCursor: null });
    if (cursor) return new Promise<RelationTargetPage>(resolve => { finish = resolve; });
    return Promise.resolve(firstPage);
  }));
  show(value); await settle();
  fireEvent.change(screen.getByRole('textbox', { name: '연결할 노트' }), { target: { value: 'first' } }); await settle();
  fireEvent.click(screen.getByRole('button', { name: '다음 대상' })); await settle();
  fireEvent.change(screen.getByRole('textbox', { name: '연결할 노트' }), { target: { value: '  new  ' } }); await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'new', null);
  expect(screen.queryByRole('button', { name: '이전 대상' })).toBeNull();
  await act(async () => { finish({ noteId: 'anchor', total: 21, items: [{ id: 'old', title: 'Late previous target' }], nextCursor: null }); });
  expect(screen.getByRole('button', { name: 'New search target' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Late previous target' })).toBeNull();
});

it.each(['100000', '1e8', ''])('follows a numeric-looking opaque target cursor %s without imposing an offset limit', async cursor => {
  const first = { noteId: 'anchor', total: 3, items: [{ id: 'first', title: 'First supplied target' }], nextCursor: cursor };
  const second = { noteId: 'anchor', total: 3, items: [{ id: 'second', title: 'Second supplied target' }], nextCursor: 'page:last' };
  const last = { noteId: 'anchor', total: 3, items: [{ id: 'last', title: 'Last supplied target' }], nextCursor: null };
  const value = fixture(vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(first).mockResolvedValueOnce(second).mockResolvedValueOnce(last).mockResolvedValueOnce(second));
  show(value); await settle();
  fireEvent.change(screen.getByRole('textbox', { name: '연결할 노트' }), { target: { value: 'supplied' } }); await settle();
  fireEvent.click(screen.getByRole('button', { name: '다음 대상' })); await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'supplied', cursor);
  expect(screen.getByRole('button', { name: '다음 대상' })).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByRole('button', { name: '다음 대상' })); await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'supplied', 'page:last');
  expect(screen.getByRole('button', { name: 'Last supplied target' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '이전 대상' })); await settle();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('anchor', 'supplied', cursor);
  expect(screen.getByRole('button', { name: 'Second supplied target' })).toBeTruthy();
  expect(value.findNotes).not.toHaveBeenCalled();
});

it('clears a selected private title on access loss and ignores a pending page after revocation', async () => {
  let finish!: (page: RelationTargetPage) => void;
  const value = fixture(vi.fn().mockResolvedValueOnce({
    noteId: 'anchor', total: 1, items: [{ id: 'private', title: 'Private selected title' }], nextCursor: null,
  }).mockImplementation(() => new Promise<RelationTargetPage>(resolve => { finish = resolve; })));
  function Controlled() {
    const [selected, setSelected] = useState<NoteSummary | null>(null);
    return <NotePicker api={value.api} spaceId="space" relationNoteId="anchor" label="연결할 노트" selected={selected} onSelect={setSelected}/>;
  }
  render(<MantineProvider env="test"><Controlled/></MantineProvider>); await settle();
  fireEvent.click(screen.getByRole('button', { name: 'Private selected title' }));
  expect(screen.getByText('Private selected title')).toBeTruthy();
  act(() => clearAccess());
  expect(screen.queryByText('Private selected title')).toBeNull();
  expect(screen.queryByRole('textbox', { name: '연결할 노트' })).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('접근 권한이 변경되었습니다.');
  cleanup();

  show(value); await settle();
  act(() => clearAccess());
  await act(async () => { finish({ noteId: 'anchor', total: 1, items: [{ id: 'late', title: 'Late private target' }], nextCursor: null }); });
  expect(screen.queryByText('Late private target')).toBeNull();
});

it('clears old target rows when the addressed anchor changes', async () => {
  const value = fixture(vi.fn().mockImplementation((id: string) => Promise.resolve({
    noteId: id, total: 1, items: [{ id: id + '-target', title: id + ' target' }], nextCursor: null,
  })));
  const view = show(value);
  await settle(); expect(screen.getByRole('button', { name: 'anchor target' })).toBeTruthy();
  view.rerender(<MantineProvider env="test"><NotePicker api={value.api} spaceId="space" relationNoteId="other" label="연결할 노트" selected={null} onSelect={value.onSelect}/></MantineProvider>);
  expect(screen.queryByRole('button', { name: 'anchor target' })).toBeNull();
  await settle();
  expect(screen.getByRole('button', { name: 'other target' })).toBeTruthy();
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('other', '', null);
});

it('shows a lookup failure with an explicit retry instead of an empty result', async () => {
  const value = fixture(vi.fn().mockRejectedValueOnce(new Error('목록을 읽지 못했습니다.')).mockResolvedValueOnce({
    noteId: 'anchor', total: 0, items: [], nextCursor: null,
  }));
  show(value); await settle();
  expect(screen.getByRole('alert').textContent).toBe('목록을 읽지 못했습니다.');
  expect(screen.queryByText('연결 가능한 노트를 찾지 못했습니다.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '검색 다시 시도' })); await settle();
  expect(screen.getByText('연결 가능한 노트를 찾지 못했습니다.')).toBeTruthy();
  expect(value.findRelationNotes).toHaveBeenCalledTimes(2);
});

it('keeps the ordinary tree destination picker on its existing generic search contract', async () => {
  const value = fixture();
  render(<MantineProvider env="test"><NotePicker api={value.api} spaceId="destination" label="상위 노트" selected={null} onSelect={value.onSelect} exclude={['self']}/></MantineProvider>);
  await settle();
  expect(value.findNotes).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: '상위 노트' }), { target: { value: 'parent' } }); await settle();
  expect(value.findNotes).toHaveBeenCalledExactlyOnceWith('destination', 'parent');
  expect(value.findRelationNotes).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Excluded generic note' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Generic target' }));
  expect(value.onSelect).toHaveBeenCalledExactlyOnceWith({ id: 'generic', title: 'Generic target' });
});

it('shows recently updated caption before any note is opened, navigates with arrow keys and Enter, and resets query when resetKey advances', async () => {
  const value = fixture();
  const view = render(
    <MantineProvider env="test">
      <NotePicker api={value.api} spaceId="space" relationNoteId="anchor" label="연결할 노트" selected={null} onSelect={value.onSelect} resetKey={0}/>
    </MantineProvider>,
  );
  await settle();
  expect(screen.getByText('최근 수정된 노트')).toBeTruthy();

  const input = screen.getByRole<HTMLInputElement>('textbox', { name: '연결할 노트' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(value.onSelect).toHaveBeenCalledWith({ id: 'target-1', title: 'First page target 2' });

  fireEvent.change(input, { target: { value: 'keep-me' } });
  await settle();
  expect(input.value).toBe('keep-me');

  view.rerender(
    <MantineProvider env="test">
      <NotePicker api={value.api} spaceId="space" relationNoteId="anchor" label="연결할 노트" selected={null} onSelect={value.onSelect} resetKey={1}/>
    </MantineProvider>,
  );
  await settle();
  expect(input.value).toBe('');
});

it('moves focus from the search input into candidate buttons on ArrowDown/ArrowUp and refreshes candidates without clearing query on refreshKey', async () => {
  const value = fixture();
  const view = render(
    <MantineProvider env="test">
      <NotePicker api={value.api} spaceId="space" relationNoteId="anchor" label="연결할 노트" selected={null} onSelect={value.onSelect} refreshKey={0}/>
    </MantineProvider>,
  );
  await settle();
  const input = screen.getByRole<HTMLInputElement>('textbox', { name: '연결할 노트' });
  input.focus();
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  const firstBtn = screen.getByRole('button', { name: 'First page target 1' });
  expect(document.activeElement).toBe(firstBtn);
  fireEvent.keyDown(firstBtn, { key: 'ArrowDown' });
  const secondBtn = screen.getByRole('button', { name: 'First page target 2' });
  expect(document.activeElement).toBe(secondBtn);
  fireEvent.keyDown(secondBtn, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(firstBtn);
  fireEvent.keyDown(firstBtn, { key: 'ArrowUp' });
  expect(document.activeElement).toBe(input);

  const callsBefore = value.findRelationNotes.mock.calls.length;
  view.rerender(
    <MantineProvider env="test">
      <NotePicker api={value.api} spaceId="space" relationNoteId="anchor" label="연결할 노트" selected={null} onSelect={value.onSelect} refreshKey={1}/>
    </MantineProvider>,
  );
  await settle();
  expect(value.findRelationNotes.mock.calls.length).toBeGreaterThan(callsBefore);
});
