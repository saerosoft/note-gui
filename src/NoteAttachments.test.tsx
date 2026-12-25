// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from './test/legacyRender';
import { afterEach, expect, it, vi } from 'vitest';
import type { NoteApi, NoteFile, Page } from './model';
import { formatByteSize, NoteAttachments } from './NoteAttachments';
import { clearAccess, refreshAccess } from './transport';
import { docmostI18n } from './docmost/i18n';
import { createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import { render as rtlRender } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';

afterEach(cleanup);
const file = (id: string, revision = 1): NoteFile => ({
  id, fileName: `${id}.pdf`, mediaType: 'application/pdf', byteSize: 248710446,
  checksum: 'a'.repeat(64), revision, previousId: null, createdAt: '2026-10-25T04:00:00Z',
});
const page = (items: NoteFile[], nextCursor: string | null = null): Page<NoteFile> => ({ items, nextCursor });
function fixture() {
  const files = vi.fn().mockResolvedValue(page([]));
  const attachment = vi.fn();
  return { files, attachment, api: { files, attachment } as unknown as NoteApi };
}

it('lists immutable file revisions with native authorized download links and exact metadata', async () => {
  const value = fixture();
  value.files.mockResolvedValue(page([
    { ...file('old', 1), fileName: '같은 자료.pdf' },
    { ...file('current', 2), fileName: '같은 자료.pdf', previousId: 'old' },
  ]));
  render(<NoteAttachments api={value.api} noteId="note" revision={3}/>);
  const links = await screen.findAllByRole('link', { name: '같은 자료.pdf' });
  expect(links.map(link => link.getAttribute('href'))).toEqual(['/api/files/old', '/api/files/current']);
  expect(links.map(link => link.getAttribute('download'))).toEqual(['같은 자료.pdf', '같은 자료.pdf']);
  expect(screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '버전 1 · application/pdf · 237.2 MB')).toBeTruthy();
  expect(screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === '버전 2 · application/pdf · 237.2 MB')).toBeTruthy();
  expect(screen.getAllByTitle('248,710,446 바이트')).toHaveLength(2);
  expect(value.attachment).not.toHaveBeenCalled();
});

it('renders English labels in the en-US locale', async () => {
  await docmostI18n.changeLanguage('en-US');
  try {
    const value = fixture();
    value.files.mockResolvedValue(page([file('current', 2)]));
    render(<NoteAttachments api={value.api} noteId="note" revision={3}/>);
    expect(await screen.findByTitle('248,710,446 bytes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh attachments' })).toBeTruthy();
    expect(screen.getByText((_, element) => element?.tagName === 'P' && element.textContent === 'Version 2 · application/pdf · 237.2 MB')).toBeTruthy();
    expect(screen.getByText('Attachment page 1 · 1 files')).toBeTruthy();
  } finally { await docmostI18n.changeLanguage('ko-KR'); }
});

it.each(['file-49', ''])('replaces bounded pages using opaque attachment cursor %s without duplicating rows', async cursor => {
  const value = fixture();
  const first = Array.from({ length: 50 }, (_, index) => file(`file-${index}`));
  value.files.mockResolvedValueOnce(page(first, cursor))
    .mockResolvedValueOnce(page([file('last')]))
    .mockResolvedValueOnce(page(first, cursor));
  render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  await screen.findByRole('link', { name: 'file-0.pdf' });
  expect(screen.getAllByRole('link')).toHaveLength(50);
  fireEvent.click(screen.getByRole('button', { name: '다음 첨부' }));
  await screen.findByRole('link', { name: 'last.pdf' });
  expect(value.files).toHaveBeenLastCalledWith('note', cursor);
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByRole('link', { name: 'file-0.pdf' })).toBeNull();
  expect(screen.getByRole('button', { name: '다음 첨부' }).getAttribute('disabled')).toBe('');
  fireEvent.click(screen.getByRole('button', { name: '이전 첨부' }));
  await screen.findByRole('link', { name: 'file-0.pdf' });
  expect(value.files).toHaveBeenLastCalledWith('note', null);
  expect(screen.getAllByRole('link')).toHaveLength(50);
  expect(screen.queryByRole('link', { name: 'last.pdf' })).toBeNull();
});

it('shows read failures, retries and accepts an authoritative empty page', async () => {
  const value = fixture();
  value.files.mockRejectedValueOnce(new Error('Attachment read failed'));
  render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  await screen.findByText('Attachment read failed');
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '첨부 다시 읽기' }));
  await screen.findByText('현재 볼 수 있는 첨부파일이 없습니다.');
  expect(screen.queryByRole('alert')).toBeNull();
});

it('does not display a late attachment page after switching to another note', async () => {
  const value = fixture(); let finish!: (value: Page<NoteFile>) => void;
  value.files.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(page([file('other')]));
  const view = render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  view.rerender(<NoteAttachments api={value.api} noteId="other" revision={1}/>);
  await screen.findByRole('link', { name: 'other.pdf' });
  await act(async () => finish(page([file('private-old')])));
  expect(screen.queryByRole('link', { name: 'private-old.pdf' })).toBeNull();
  expect(value.files).toHaveBeenLastCalledWith('other', null);
});

it('removes download links on access loss and rejects a late pending page', async () => {
  const value = fixture(); let finish!: (value: Page<NoteFile>) => void;
  value.files.mockResolvedValueOnce(page([file('private')], 'private'))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  await screen.findByRole('link', { name: 'private.pdf' });
  fireEvent.click(screen.getByRole('button', { name: '다음 첨부' }));
  await waitFor(() => expect(value.files).toHaveBeenCalledTimes(2));
  act(() => clearAccess());
  await screen.findByText('접근 권한이 변경되었습니다. 노트를 다시 열어 주세요.');
  await act(async () => finish(page([file('late-private')])));
  expect(screen.queryByRole('link')).toBeNull();
  expect(screen.queryByRole('button', { name: '첨부 다시 읽기' })).toBeNull();
  expect(screen.getByRole('button', { name: '첨부 새로고침' }).getAttribute('disabled')).toBe('');
});

it('clears the previous access projection and cursor before refreshing authorization', async () => {
  const value = fixture(); let finish!: (value: Page<NoteFile>) => void;
  value.files.mockResolvedValueOnce(page([file('first')], 'first'))
    .mockResolvedValueOnce(page([file('second')]))
    .mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  await screen.findByRole('link', { name: 'first.pdf' });
  fireEvent.click(screen.getByRole('button', { name: '다음 첨부' }));
  await screen.findByRole('link', { name: 'second.pdf' });
  await act(async () => { await refreshAccess(); });
  expect(screen.queryByRole('link')).toBeNull();
  await waitFor(() => expect(value.files).toHaveBeenLastCalledWith('note', null));
  await act(async () => finish(page([])));
  await screen.findByText('현재 볼 수 있는 첨부파일이 없습니다.');
  expect(screen.getByRole('button', { name: '이전 첨부' }).getAttribute('disabled')).toBe('');
});

it('starts from the first page after a saved note revision changes', async () => {
  const value = fixture();
  value.files.mockResolvedValueOnce(page([file('first')], 'first'))
    .mockResolvedValueOnce(page([file('second')]))
    .mockResolvedValueOnce(page([file('new-upload')]));
  const view = render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
  await screen.findByRole('link', { name: 'first.pdf' });
  fireEvent.click(screen.getByRole('button', { name: '다음 첨부' }));
  await screen.findByRole('link', { name: 'second.pdf' });
  view.rerender(<NoteAttachments api={value.api} noteId="note" revision={2}/>);
  await screen.findByRole('link', { name: 'new-upload.pdf' });
  expect(screen.queryByRole('link', { name: 'second.pdf' })).toBeNull();
  expect(value.files).toHaveBeenLastCalledWith('note', null);
  expect(screen.getByRole('button', { name: '이전 첨부' }).getAttribute('disabled')).toBe('');
});

it('formats attachment byte sizes into human-readable units to one decimal place', () => {
  expect(formatByteSize(0)).toBe('0 B');
  expect(formatByteSize(-10)).toBe('0 B');
  expect(formatByteSize(Number.NaN)).toBe('0 B');
  expect(formatByteSize(512)).toBe('512 B');
  expect(formatByteSize(1023)).toBe('1023 B');
  expect(formatByteSize(1023.6)).toBe('1.0 KB');
  expect(formatByteSize(1024)).toBe('1.0 KB');
  expect(formatByteSize(12345)).toBe('12.1 KB');
  expect(formatByteSize(1024 * 1024 - 1)).toBe('1.0 MB');
  expect(formatByteSize(1536 * 1024)).toBe('1.5 MB');
  expect(formatByteSize(248710446)).toBe('237.2 MB');
  expect(formatByteSize(2 * 1024 * 1024 * 1024)).toBe('2.0 GB');
  expect(formatByteSize(1024 ** 4 - 1)).toBe('1.0 TB');
});

it('invokes host.onOpenAttachment when clicking an attachment in NoteAttachments', async () => {
  const value = fixture();
  value.files.mockResolvedValue(page([file('evisa-doc', 1)]));
  const onOpenAttachment = vi.fn().mockResolvedValue(true);
  rtlRender(
    <MantineProvider env="test">
      <NoteHostProvider api={value.api} host={{ access: createNoteAccess(), destinations: {}, onOpenAttachment }}>
        <NoteAttachments api={value.api} noteId="note" revision={1}/>
      </NoteHostProvider>
    </MantineProvider>,
  );
  const openBtn = await screen.findByRole('button', { name: 'evisa-doc.pdf' });
  fireEvent.click(openBtn);
  await waitFor(() => expect(onOpenAttachment).toHaveBeenCalledWith(expect.objectContaining({
    id: 'evisa-doc',
    fileName: 'evisa-doc.pdf',
    mediaType: 'application/pdf',
  })));
  expect(value.attachment).not.toHaveBeenCalled();
});

it('gives a file to the note for deletion, hides it meanwhile and shows it again when that is undone', async () => {
  const files = vi.fn().mockResolvedValue(page([file('old-doc', 1), file('keep-doc', 1)]));
  const api = { files, attachment: vi.fn(), deleteAttachment: vi.fn() } as unknown as NoteApi;
  const onRemove = vi.fn();
  const list = (removed?: string) => <NoteAttachments api={api} noteId="note" revision={1} canEdit onRemove={onRemove} removed={removed}/>;
  const view = render(list());
  await screen.findByRole('link', { name: 'old-doc.pdf' });
  fireEvent.click(screen.getAllByRole('button', { name: '첨부 삭제' })[0]);
  expect(onRemove).toHaveBeenCalledExactlyOnceWith({ id: 'old-doc', name: 'old-doc.pdf' });
  view.rerender(list('old-doc'));
  expect(screen.queryByRole('link', { name: 'old-doc.pdf' })).toBeNull();
  expect(screen.getByRole('link', { name: 'keep-doc.pdf' })).toBeTruthy();
  view.rerender(list());
  expect(screen.getByRole('link', { name: 'old-doc.pdf' })).toBeTruthy();
  act(() => { window.dispatchEvent(new CustomEvent('note-attachment-deleted', { detail: { fileId: 'old-doc' } })); });
  expect(screen.queryByRole('link', { name: 'old-doc.pdf' })).toBeNull();
});

it('hides the delete button only when NoteFile.canDelete is explicitly false', async () => {
  const deleteAttachment = vi.fn().mockResolvedValue(undefined);
  const files = vi.fn().mockResolvedValue(page([
    { ...file('admin-only', 1), canDelete: false },
    { ...file('member-own', 1), canDelete: true },
    file('default-allowed', 1),
  ]));
  const attachment = vi.fn();
  const api = { files, attachment, deleteAttachment } as unknown as NoteApi;
  render(<NoteAttachments api={api} noteId="note" revision={1} canEdit={true} onRemove={vi.fn()}/>);
  const adminArticle = (await screen.findByRole('link', { name: 'admin-only.pdf' })).closest('article')!;
  const memberArticle = screen.getByRole('link', { name: 'member-own.pdf' }).closest('article')!;
  const defaultArticle = screen.getByRole('link', { name: 'default-allowed.pdf' }).closest('article')!;
  expect(adminArticle.querySelector('button[aria-label="첨부 삭제"]')).toBeNull();
  expect(memberArticle.querySelector('button[aria-label="첨부 삭제"]')).not.toBeNull();
  expect(defaultArticle.querySelector('button[aria-label="첨부 삭제"]')).not.toBeNull();
});

it('polls pending attachment extraction status until settled and then stops polling', async () => {
  vi.useFakeTimers();
  try {
    const value = fixture();
    value.files
      .mockResolvedValueOnce(page([{ ...file('doc', 1), reading: 'WAITING' }]))
      .mockResolvedValueOnce(page([{ ...file('doc', 1), reading: 'READING' }]))
      .mockResolvedValueOnce(page([{ ...file('doc', 1), reading: 'READ' }]));
    render(<NoteAttachments api={value.api} noteId="note" revision={1}/>);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(screen.getByText('텍스트 읽기 대기 중')).toBeTruthy();
    expect(value.files).toHaveBeenCalledTimes(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    expect(screen.getByText('텍스트를 읽는 중')).toBeTruthy();
    expect(value.files).toHaveBeenCalledTimes(2);

    await act(async () => { await vi.advanceTimersByTimeAsync(2_600); });
    expect(screen.getByText('검색에 반영됨')).toBeTruthy();
    expect(value.files).toHaveBeenCalledTimes(3);

    // Settled: advancing further must not poll again.
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(value.files).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});
