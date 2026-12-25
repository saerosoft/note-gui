// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { render } from './test/legacyRender';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Note, NoteApi, Page, Relation, RelationEvidence } from './model';
import { NoteRelations } from './NoteRelations';
import { ApiError, clearAccess } from './transport';
import { createNoteAccess } from './access';
import { NoteHostProvider } from './hostRuntime';
import { QuestionDialog } from './ask';
import { UndoToast } from './undoable';
import { answer, question } from './test/answer';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
function fixture(canEdit = true) {
  const note: Note = { id: 'note', spaceId: 'space', title: 'Title', revision: 4, bodyOrigin: 'HUMAN', bodyJson: { type: 'doc', content: [{ type: 'paragraph' }] }, visibility: 'SPACE', parentId: null, canEdit };
  const proposed: Relation = {
    id: 'relation', targetNoteId: 'target', title: 'Contract', predicate: 'SUPERSEDES', legacyPredicate: null, kind: 'INFERRED',
    reviewState: 'PROPOSED', revision: 1, validFrom: '2026-01-01T00:00:00Z', validTo: null, evidenceCount: 2, provenance: 'source-revision:raw', actorLabel: 'Relation author', direction: 'OUTGOING',
  };
  const legacy: Relation = { ...proposed, id: 'legacy', predicate: 'RELATED_TO', legacyPredicate: 'DEPENDS_ON', kind: 'RECORDED', reviewState: 'ACCEPTED', validFrom: null, evidenceCount: 0 };
  const relations = vi.fn().mockResolvedValue({ items: [proposed, legacy], nextCursor: null });
  const decideRelation = vi.fn().mockResolvedValue(undefined);
  const relate = vi.fn().mockResolvedValue(undefined);
  const findNotes = vi.fn().mockResolvedValue([{ id: 'note', title: 'Title' }, { id: 'target', title: 'Target note' }]);
  const findRelationNotes = vi.fn().mockResolvedValue({ noteId: 'note', total: 1, items: [{ id: 'target', title: 'Target note' }], nextCursor: null });
  const api = { relations, decideRelation, relate, findNotes, findRelationNotes, note: vi.fn().mockResolvedValue({ ...note, revision: 5 }) } as unknown as NoteApi;
  const onRevision = vi.fn();
  return { note, api, relations, decideRelation, relate, findNotes, findRelationNotes, onRevision };
}
function show(value: ReturnType<typeof fixture>) {
  return render(<MantineProvider><NoteRelations api={value.api} note={value.note} onOpen={vi.fn()} onRevision={value.onRevision}/><QuestionDialog/></MantineProvider>);
}
it('passes an empty continuation through the relation list load-more control', async () => {
  const value = fixture(); const rows = (await value.relations()).items;
  value.relations.mockReset().mockResolvedValueOnce({ items: [rows[0]], nextCursor: '' })
    .mockResolvedValueOnce({ items: [{ ...rows[1], title: 'Next opaque relation' }], nextCursor: null });
  show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 더 보기' }));
  await screen.findByRole('button', { name: 'Next opaque relation' });
  expect(value.relations).toHaveBeenLastCalledWith('note', '');
});

it('passes an empty continuation through supporting evidence and returns to its first page', async () => {
  const value = fixture();
  const first = { items: [], nextCursor: '' };
  const relationEvidence = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce({ items: [{ id: 'proof', sourceRevisionId: 'original', sourceRevision: 1, spaceId: 'space', sourceTitle: 'Later proof', locator: 'line:1', excerpt: 'Opaque continuation proof', excerptTruncated: false }], nextCursor: null }).mockResolvedValueOnce(first);
  Object.assign(value.api, { relationEvidence }); show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 근거 보기' }));
  await screen.findByText('현재 볼 수 있는 근거가 없습니다.');
  expect(screen.getByRole('button', { name: '다음 근거' })).toHaveProperty('disabled', false);
  fireEvent.click(screen.getByRole('button', { name: '다음 근거' }));
  await screen.findByText('Opaque continuation proof');
  expect(relationEvidence).toHaveBeenLastCalledWith('relation', '');
  fireEvent.click(screen.getByRole('button', { name: '이전 근거' }));
  await screen.findByText('현재 볼 수 있는 근거가 없습니다.');
  expect(relationEvidence).toHaveBeenLastCalledWith('relation', null);
});
it('shows the recorded provenance and author of the relation', async () => {
  const value = fixture();
  Object.assign(value.api, { relations: vi.fn().mockResolvedValue({ items: [{ ...((await value.relations()).items[0]), actorLabel: 'Relation author', direction: 'OUTGOING' }], nextCursor: null }) });
  show(value);
  expect(await screen.findByText('원본에서 추출')).toBeTruthy();
  expect(screen.queryByText(/source-revision/)).toBeNull();
  expect(screen.getByText(/Relation author/)).toBeTruthy();
});
it('recovers a failed supported relation read without an empty success or a mutation', async () => {
  const value = fixture(); value.relations.mockRejectedValueOnce(new ApiError('Relations unavailable', 'NETWORK'));
  show(value);
  expect((await screen.findByRole('alert')).textContent).toBe('Relations unavailable');
  expect(screen.queryByText('아직 관계가 없습니다.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '관계 다시 읽기' }));
  expect(await screen.findAllByText('원본에서 추출')).toHaveLength(2);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(value.relate).not.toHaveBeenCalled(); expect(value.decideRelation).not.toHaveBeenCalled();
});
it('retries an unavailable supporting proof in the open panel without replaying a relation write', async () => {
  const value = fixture();
  const relationEvidence = vi.fn().mockRejectedValueOnce(new ApiError('Proof unavailable', 'NETWORK')).mockResolvedValue({ items: [{ id: 'span', sourceRevisionId: 'original', sourceRevision: 2, spaceId: 'space', sourceTitle: 'Recovered original', locator: 'paragraph:3', excerpt: 'Recovered supporting proof', excerptTruncated: false }], nextCursor: null });
  Object.assign(value.api, { relationEvidence }); show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 근거 보기' }));
  expect((await screen.findByRole('alert')).textContent).toBe('Proof unavailable');
  fireEvent.click(screen.getByRole('button', { name: '근거 다시 읽기' }));
  await screen.findByText('Recovered supporting proof');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(value.relate).not.toHaveBeenCalled(); expect(value.decideRelation).not.toHaveBeenCalled();
});
it('opens the actual source proof only when requested', async () => {
  const value = fixture();
  const relationEvidence = vi.fn().mockResolvedValue({ items: [{ id: 'span', sourceRevisionId: 'original', sourceRevision: 2, spaceId: 'space', sourceTitle: '계약서 원문', locator: 'transcript:turn:3', excerpt: '서명된 계약서가 초안을 대체합니다.', excerptTruncated: false }], nextCursor: null });
  Object.assign(value.api, { relationEvidence });
  show(value);
  await screen.findAllByRole('button', { name: 'Contract' });
  expect(relationEvidence).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '관계 근거 보기' }));
  expect(await screen.findByText('서명된 계약서가 초안을 대체합니다.')).toBeTruthy();
  expect(screen.getByText('원본 버전 2 · 3번째 발언')).toBeTruthy();
  expect(screen.getByRole('link', { name: '계약서 원문' }).getAttribute('href')).toContain('/spaces/space/source-revisions/original');
  expect(relationEvidence).toHaveBeenCalledExactlyOnceWith('relation', null);
});
it('discards a late supporting original after its panel is closed', async () => {
  const value = fixture();
  let finish!: (page: Page<RelationEvidence>) => void;
  Object.assign(value.api, { relationEvidence: vi.fn().mockImplementation(() => new Promise<Page<RelationEvidence>>(resolve => { finish = resolve; })) });
  show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 근거 보기' }));
  fireEvent.click(screen.getByRole('button', { name: '관계 근거 접기' }));
  await act(async () => { finish({ items: [{ id: 'late', sourceRevisionId: 'original', sourceRevision: 1, spaceId: 'space', sourceTitle: 'Late original', locator: 'paragraph:0', excerpt: 'Late secret quote', excerptTruncated: false }], nextCursor: null }); });
  expect(screen.queryByText('Late secret quote')).toBeNull();
});
it('removes opened supporting originals on access loss and rejects a late refresh', async () => {
  const value = fixture();
  const first: Page<RelationEvidence> = { items: [{ id: 'span', sourceRevisionId: 'original', sourceRevision: 1, spaceId: 'space', sourceTitle: 'Restricted original', locator: 'paragraph:0', excerpt: 'Previously readable quote', excerptTruncated: false }], nextCursor: null };
  let finish!: (page: Page<RelationEvidence>) => void;
  const relationEvidence = vi.fn().mockResolvedValueOnce(first).mockImplementation(() => new Promise<Page<RelationEvidence>>(resolve => { finish = resolve; }));
  Object.assign(value.api, { relationEvidence });
  show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 근거 보기' }));
  await screen.findByText('Previously readable quote');
  fireEvent.click(screen.getByRole('button', { name: '근거 새로고침' }));
  act(() => clearAccess());
  expect(screen.queryByText('Previously readable quote')).toBeNull();
  await act(async () => { finish(first); });
  expect(screen.queryByText('Previously readable quote')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('접근 권한이 변경되었습니다.');
});
it('says the relation in words and its state only while it is not settled', async () => {
  show(fixture());
  expect(await screen.findByText(/이 노트로 대체됨 · Relation author · 추론 · 검토 대기/)).toBeTruthy();
  expect(screen.getByText(/근거 2건/)).toBeTruthy();
  expect(screen.getByText('관련 노트 · Relation author')).toBeTruthy();
});
it('decides a proposed relation against its revision with the given reason', async () => {
  const value = fixture(); show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 확정' }));
  await answer('관계 확정', '계약서로 확인');
  await waitFor(() => expect(value.decideRelation).toHaveBeenCalledExactlyOnceWith('relation', 1, 'ACCEPTED', '계약서로 확인'));
  await waitFor(() => expect(value.relations).toHaveBeenCalledTimes(2));
});
it('records a typed relation to a note picked by title with its validity and refreshes the note revision', async () => {
  const value = fixture(); show(value);
  expect(await screen.findByRole('button', { name: '관계 추가' })).toHaveProperty('disabled', true);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('note', 'Tar', null);
  expect(value.findNotes).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Title' })).toBeNull();
  fireEvent.change(screen.getByLabelText('효력 시작'), { target: { value: '2026-03-01' } });
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  await waitFor(() => expect(value.relate).toHaveBeenCalledExactlyOnceWith('note', 'target', 'RELATED_TO', { validFrom: '2026-03-01T00:00:00.000Z', validTo: null }));
  await waitFor(() => expect(value.onRevision).toHaveBeenCalledWith(expect.objectContaining({ revision: 5 })));
});
it('offers no decisions to a reader', async () => {
  show(fixture(false));
  await screen.findByText(/이 노트로 대체됨 · Relation author · 추론 · 검토 대기/);
  expect(screen.queryByRole('button', { name: '관계 확정' })).toBeNull();
  expect(screen.queryByRole('button', { name: '관계 추가' })).toBeNull();
});

it('binds a stale target rejection to the selected note and preserves the other relationship inputs', async () => {
  const value = fixture();
  value.relate.mockRejectedValueOnce(new ApiError('입력한 값을 확인해 주세요.', 'INVALID_INPUT', 'toNoteId'));
  show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.change(screen.getByLabelText('효력 시작'), { target: { value: '2026-03-01' } });
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  expect(await screen.findByText('연결할 노트를 다시 선택해 주세요. 입력한 값을 확인해 주세요.')).toBeTruthy();
  expect(screen.getByLabelText('효력 시작')).toHaveProperty('value', '2026-03-01');
  expect(screen.getByRole('button', { name: '관계 추가' })).toHaveProperty('disabled', true);
  expect(value.onRevision).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '다시 선택' }));
  expect(screen.getByRole('textbox', { name: '연결할 노트' })).toBeTruthy();
  expect(screen.queryByText('연결할 노트를 다시 선택해 주세요. 입력한 값을 확인해 주세요.')).toBeNull();
});
it('says that the relation exists already and keeps the form with its choices', async () => {
  const value = fixture();
  value.relate.mockRejectedValueOnce(new ApiError('입력한 값을 확인해 주세요.', 'INVALID_INPUT', 'predicate'));
  show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  expect(await screen.findByText('이미 같은 관계가 있습니다.')).toBeTruthy();
  expect(screen.getByRole('alert').textContent).toBe('이미 같은 관계가 있습니다.');
  expect(screen.getByText('Target note')).toBeTruthy();
  expect(screen.getByRole('button', { name: '관계 추가' })).toHaveProperty('disabled', false);
  expect(value.relations).toHaveBeenCalledOnce();
});
it('addresses a private anchor through the same server selector without supplying a client-chosen owner or visibility', async () => {
  const value = fixture();
  value.note = { ...value.note, visibility: 'PRIVATE' };
  show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  expect(value.findRelationNotes).toHaveBeenLastCalledWith('note', 'Tar', null);
  expect(value.findNotes).not.toHaveBeenCalled();
});

function expectRevokedRelationPanel() {
  expect(screen.getByRole('alert').textContent).toBe('접근 권한이 변경되었습니다. 노트를 다시 열어 주세요.');
  expect(screen.queryByRole('button', { name: 'Contract' })).toBeNull();
  expect(screen.queryByText('원본에서 추출')).toBeNull();
  expect(screen.queryByText('Target note')).toBeNull();
  expect(screen.queryByRole('textbox', { name: '연결할 노트' })).toBeNull();
  expect(screen.queryByLabelText('효력 시작')).toBeNull();
  expect(screen.queryByLabelText('효력 종료')).toBeNull();
  expect(screen.queryByRole('button', { name: '관계 추가' })).toBeNull();
  expect(screen.queryByRole('button', { name: '관계 확정' })).toBeNull();
}
it('latches access loss for the entire relation panel and blocks stale form and decision handlers', async () => {
  const value = fixture();
  const view = show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.change(screen.getByLabelText('효력 시작'), { target: { value: '2026-03-01' } });
  fireEvent.change(screen.getByLabelText('효력 종료'), { target: { value: '2026-04-01' } });
  const form = screen.getByRole('button', { name: '관계 추가' }).closest('form')!;
  const decide = screen.getByRole('button', { name: '관계 확정' });
  const reads = value.relations.mock.calls.length;
  act(() => { clearAccess(); fireEvent.submit(form); fireEvent.click(decide); });
  expectRevokedRelationPanel();
  expect(value.relate).not.toHaveBeenCalled();
  expect(value.decideRelation).not.toHaveBeenCalled();
  expect(question()).toBeNull();
  view.rerender(<MantineProvider><NoteRelations api={value.api} note={{ ...value.note, revision: 5 }} onOpen={vi.fn()} onRevision={value.onRevision}/><QuestionDialog/></MantineProvider>);
  expectRevokedRelationPanel();
  expect(value.relations).toHaveBeenCalledTimes(reads);
});
it('does not render a relation list that arrives after access loss', async () => {
  const value = fixture();
  const retained: Page<Relation> = await value.relations();
  let finish!: (page: Page<Relation>) => void;
  value.relations.mockReset().mockImplementation(() => new Promise<Page<Relation>>(resolve => { finish = resolve; }));
  show(value);
  await waitFor(() => expect(value.relations).toHaveBeenCalledOnce());
  act(() => clearAccess());
  await act(async () => { finish(retained); });
  expectRevokedRelationPanel();
  expect(screen.queryByRole('status')).toBeNull();
});
it('stops relation-creation follow-up reads when access is lost before the write acknowledgement', async () => {
  const value = fixture();
  let finish!: () => void;
  value.relate.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  await waitFor(() => expect(value.relate).toHaveBeenCalledOnce());
  act(() => clearAccess());
  await act(async () => { finish(); });
  expectRevokedRelationPanel();
  expect(value.relations).toHaveBeenCalledOnce();
  expect(value.api.note).not.toHaveBeenCalled();
  expect(value.onRevision).not.toHaveBeenCalled();
});
it('does not deliver a late note refresh to the parent after access has been lost', async () => {
  const value = fixture();
  let finish!: (note: Note) => void;
  vi.mocked(value.api.note).mockImplementation(() => new Promise<Note>(resolve => { finish = resolve; }));
  show(value);
  fireEvent.change(await screen.findByRole('textbox', { name: '연결할 노트' }), { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  await waitFor(() => expect(value.api.note).toHaveBeenCalledOnce());
  act(() => clearAccess());
  await act(async () => { finish({ ...value.note, revision: 5 }); });
  expectRevokedRelationPanel();
  expect(value.onRevision).not.toHaveBeenCalled();
});
it('stops decision follow-up reads when access is lost while approval is pending', async () => {
  const value = fixture();
  let finish!: () => void;
  value.decideRelation.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; }));
  show(value);
  fireEvent.click(await screen.findByRole('button', { name: '관계 확정' }));
  await answer('관계 확정', 'Verified before permission changed');
  await waitFor(() => expect(value.decideRelation).toHaveBeenCalledOnce());
  act(() => clearAccess());
  await act(async () => { finish(); });
  expectRevokedRelationPanel();
  expect(value.relations).toHaveBeenCalledOnce();
  expect(value.onRevision).not.toHaveBeenCalled();
});
it('says in plain words who linked a note and offers to take the link back', async () => {
  const value = fixture();
  const settled = { ...(await value.relations()).items[1], legacyPredicate: null, provenance: 'Human-authored note relation', actorLabel: 'Local member', createdAt: '2025-03-02T03:00:00Z' };
  value.relations.mockResolvedValue({ items: [settled], nextCursor: null });
  const removeRelation = vi.fn().mockResolvedValue(undefined);
  Object.assign(value.api, { removeRelation });
  render(<MantineProvider><NoteRelations api={value.api} note={value.note} onOpen={vi.fn()} onRevision={value.onRevision}/><UndoToast/></MantineProvider>);
  expect(await screen.findByText('관련 노트 · Local member, 2025년 3월 2일')).toBeTruthy();
  expect(screen.queryByText(/Human-authored/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Contract 연결 해제' }));
  expect(screen.queryByRole('button', { name: 'Contract' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '실행 취소' }));
  expect(screen.getByRole('button', { name: 'Contract' })).toBeTruthy();
  expect(removeRelation).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Contract 연결 해제' }));
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(removeRelation).toHaveBeenCalledExactlyOnceWith('legacy', 1);
});

it('disables unlinking offline with a short reason and shows a sentence when a delayed unlink fails', async () => {
  const value = fixture();
  const settled = { ...(await value.relations()).items[1], legacyPredicate: null, provenance: 'Human-authored note relation', actorLabel: 'Local member', createdAt: '2025-03-02T03:00:00Z' };
  value.relations.mockResolvedValue({ items: [settled], nextCursor: null });
  let offline = true;
  const removeRelation = vi.fn().mockRejectedValueOnce('네트워크 연결을 확인해 주세요.');
  Object.assign(value.api, { removeRelation });
  const access = createNoteAccess();
  render(
    <MantineProvider>
      <NoteHostProvider api={value.api} relations={value.api} host={{ access, destinations: {}, isOffline: () => offline }}>
        <NoteRelations api={value.api} note={value.note} onOpen={vi.fn()} onRevision={value.onRevision}/>
        <UndoToast/>
      </NoteHostProvider>
    </MantineProvider>,
  );
  const unlink = await screen.findByRole('button', { name: 'Contract 연결 해제' });
  expect(unlink).toHaveProperty('disabled', true);
  expect(screen.getByText('온라인에서 연결을 해제할 수 있습니다')).toBeTruthy();

  offline = false;
  act(() => { window.dispatchEvent(new Event('note-host-controls-changed')); });
  expect(unlink).toHaveProperty('disabled', false);
  expect(screen.queryByText('온라인에서 연결을 해제할 수 있습니다')).toBeNull();

  fireEvent.click(unlink);
  expect(screen.queryByRole('button', { name: 'Contract' })).toBeNull();
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect(await screen.findByRole('button', { name: 'Contract' })).toBeTruthy();
  expect((await screen.findByRole('alert')).textContent).toBe('네트워크 연결을 확인해 주세요.');
});

it('shows the delayed unlink failure alert in the toast when the relations panel has closed', async () => {
  const value = fixture();
  const settled = { ...(await value.relations()).items[1], legacyPredicate: null, provenance: 'Human-authored note relation', actorLabel: 'Local member', createdAt: '2025-03-02T03:00:00Z' };
  value.relations.mockResolvedValue({ items: [settled], nextCursor: null });
  const removeRelation = vi.fn().mockRejectedValueOnce('');
  Object.assign(value.api, { removeRelation });
  const view = render(<MantineProvider><NoteRelations api={value.api} note={value.note} onOpen={vi.fn()} onRevision={value.onRevision}/><UndoToast key="toast"/></MantineProvider>);
  fireEvent.click(await screen.findByRole('button', { name: 'Contract 연결 해제' }));
  view.rerender(<MantineProvider>{null}<UndoToast key="toast"/></MantineProvider>);
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  expect((await screen.findByRole('alert')).textContent).toContain('“Contract” 연결을 해제하지 못했습니다.');
});

it('surfaces the delayed unlink failure toast when the relations panel stays mounted inside a hidden drawer', async () => {
  const value = fixture();
  const settled = { ...(await value.relations()).items[1], legacyPredicate: null, provenance: 'Human-authored note relation', actorLabel: 'Local member', createdAt: '2025-03-02T03:00:00Z' };
  value.relations.mockResolvedValue({ items: [settled], nextCursor: null });
  const removeRelation = vi.fn().mockRejectedValueOnce(new Error('Offline failure'));
  Object.assign(value.api, { removeRelation });
  const view = render(
    <MantineProvider>
      <div hidden={false}>
        <NoteRelations api={value.api} note={value.note} panelVisible={true} onOpen={vi.fn()} onRevision={value.onRevision}/>
      </div>
      <UndoToast key="toast"/>
    </MantineProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Contract 연결 해제' }));
  view.rerender(
    <MantineProvider>
      <div hidden={true}>
        <NoteRelations api={value.api} note={value.note} panelVisible={false} onOpen={vi.fn()} onRevision={value.onRevision}/>
      </div>
      <UndoToast key="toast"/>
    </MantineProvider>,
  );
  act(() => { window.dispatchEvent(new Event('pagehide')); });
  await waitFor(() => {
    const toast = document.querySelector('.note-closed-tab[role="alert"]');
    expect(toast?.textContent).toContain('Offline failure');
  });
});

it('clears the picker query after adding a relation so the same target can be searched again', async () => {
  const value = fixture();
  show(value);
  const input = await screen.findByRole<HTMLInputElement>('textbox', { name: '연결할 노트' });
  fireEvent.change(input, { target: { value: 'Tar' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Target note' }));
  fireEvent.click(screen.getByRole('button', { name: '관계 추가' }));
  await waitFor(() => expect(value.relate).toHaveBeenCalledTimes(1));
  const reopenedInput = await screen.findByRole<HTMLInputElement>('textbox', { name: '연결할 노트' });
  expect(reopenedInput.value).toBe('');
});
