// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { render } from './test/legacyRender';
import { afterEach, expect, it, vi } from 'vitest';
import type { Note, NoteApi, NoteAccumulation } from './model';
import { NoteKnowledgeContext } from './NoteKnowledgeContext';
import { docmostI18n } from './docmost/i18n';

afterEach(cleanup);

const note: Note = { id: 'note-a', spaceId: 'space', title: 'Human notes', revision: 4, bodyOrigin: 'HUMAN', bodyJson: { type: 'doc' }, visibility: 'SPACE', parentId: null, canEdit: true };
const item: NoteAccumulation = {
  id: 'item', spaceId: 'space', changeSetId: 'change', kind: 'APPEND_NOTE', title: 'Meeting follow-up',
  preview: 'The date is tentative and needs confirmation.', appliedAt: '2026-10-23T08:00:00Z', actorName: 'Editor',
  automatic: false, reviewerName: 'Reviewer', resultRevision: 4, evidenceCount: 2,
  evidence: [
    { id: 'proof', revisionId: 'source', spaceId: 'space', title: 'Personal memo', locator: 'paragraph 2', quote: 'Tentative date', quoteTruncated: true, occurredAt: '2026-10-22T08:00:00Z', effectiveAt: null, visibility: 'PRIVATE' },
    { id: 'restricted', revisionId: 'admin-source', spaceId: 'space', title: 'Restricted memo', locator: 'paragraph 3', quote: 'Needs confirmation', quoteTruncated: false, occurredAt: null, effectiveAt: null, visibility: 'ADMINISTRATORS' },
  ],
  rules: [{ rulesetId: 'rules', versionId: 'v2', name: 'Update policy', versionNumber: 2 }],
};

function fixture() {
  const accumulations = vi.fn().mockResolvedValue({ items: [item], nextCursor: null });
  const accumulationChange = vi.fn().mockResolvedValue({
    operationBody: 'Append the tentative date.', before: { revision: 3, title: 'Before', body: 'Original human text' },
    after: { revision: 4, title: 'After', body: 'Original human text\nTentative date' },
    preserveHumanFields: true, requireEvidence: true, excludePrivateExamples: true, reviewPolicy: 'REVIEW', allowedDocumentTypes: ['text/plain'],
  });
  const provenance = vi.fn().mockResolvedValue({ sources: [], rules: [], reviews: [], actions: [] });
  return { accumulations, accumulationChange, api: { accumulations, accumulationChange, provenance } as unknown as NoteApi };
}

function NoteContext({ api, note }: { api: NoteApi; note: Note }) {
  return <NoteKnowledgeContext api={api} note={note}/>;
}

function show(api: NoteApi, value = note) {
  return render(<NoteContext api={api} note={value}/>);
}

it('shows recorded knowledge, source visibility and distinct source and application times beside the human editor', async () => {
  const value = fixture(); show(value.api);
  expect(await screen.findByText(item.preview)).toBeTruthy();
  fireEvent.click(screen.getByText('버전 4', { exact: true }).closest('summary')!);
  expect(screen.getByRole('heading', { name: '새 소스 반영 기준' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: '누적 이력' })).toBeTruthy();
  expect(screen.getByText('본인만')).toBeTruthy();
  expect(screen.getByText('관리자 전용')).toBeTruthy();
  expect(screen.getAllByText(/효력 시점 미상/)).toHaveLength(2);
  expect(within(screen.getByRole('region', { name: '누적 이력' })).getAllByText(/원본 발생/)).toHaveLength(2);
  expect(screen.getByText(/반영 시각/)).toBeTruthy();
  expect(screen.getByText(/원문 일부/)).toBeTruthy();
  expect(screen.getByRole('link', { name: 'Personal memo' }).getAttribute('href')).toContain('/spaces/space/source-revisions/source');
  expect(screen.getByRole('link', { name: '갱신 검토·미결' }).getAttribute('href')).toContain('/knowledge/conflicts?note=note-a');
  expect(value.accumulationChange).not.toHaveBeenCalled();
});

it('loads the saved comparison and actual rule conditions only when opened', async () => {
  const value = fixture(); show(value.api);
  await screen.findByText(item.preview);
  const summary = screen.getByText('버전 4', { exact: true }).closest('summary');
  expect(summary?.closest('details')?.open).toBe(false);
  fireEvent.click(summary!);
  expect(summary?.closest('details')?.open).toBe(true);
  fireEvent.click(await screen.findByRole('button', { name: '변경 전후·반영 기준 보기' }));
  expect(await screen.findByText('Original human text')).toBeTruthy();
  expect(screen.getByText('Original human text\nTentative date', { exact: true, normalizer: value => value })).toBeTruthy();
  expect(screen.getByText('사람 편집 보존')).toBeTruthy();
  expect(screen.getByText('근거 필수')).toBeTruthy();
  expect(screen.getByText('반영 정책: 검토 후 반영')).toBeTruthy();
  expect(value.accumulationChange).toHaveBeenCalledExactlyOnceWith('item');
});

it('replaces a bounded page and permits a failed read to be retried', async () => {
  const value = fixture(); value.accumulations.mockRejectedValueOnce(new Error('Read unavailable'));
  show(value.api);
  expect(await screen.findByText('Read unavailable')).toBeTruthy();
  value.accumulations.mockResolvedValueOnce({ items: [item], nextCursor: '20' });
  fireEvent.click(screen.getByRole('button', { name: '누적 이력 다시 읽기' }));
  await screen.findByText(item.preview);
  value.accumulations.mockResolvedValueOnce({ items: [{ ...item, id: 'second', title: 'Older update' }], nextCursor: null });
  fireEvent.click(screen.getByRole('button', { name: '다음 반영 내역' }));
  await screen.findByText('Older update');
  expect(screen.queryByText('Meeting follow-up')).toBeNull();
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', '20');
});

it('ignores a late response from the previously selected note', async () => {
  const value = fixture();
  let finish!: (page: { items: NoteAccumulation[]; nextCursor: null }) => void;
  value.accumulations.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  value.accumulations.mockResolvedValueOnce({ items: [], nextCursor: null });
  const view = show(value.api);
  view.rerender(<NoteContext api={value.api} note={{ ...note, id: 'note-b' }}/>);
  await screen.findByText('반영된 정리가 없습니다.');
  finish({ items: [item], nextCursor: null });
  await waitFor(() => expect(within(screen.getByRole('region', { name: '누적 이력' })).queryByText(item.preview)).toBeNull());
});

it.each(['page:next', '0007', '0', ''])('preserves opaque accumulation cursor %s through forward, retry and previous navigation', async cursor => {
  const value = fixture();
  const first = { items: [{ ...item, title: 'First supplied history page' }], nextCursor: cursor };
  const second = { items: [{ ...item, title: 'Second supplied history page' }], nextCursor: 'page:last' };
  const last = { items: [{ ...item, title: 'Last supplied history page' }], nextCursor: null };
  value.accumulations.mockReset().mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    .mockRejectedValueOnce(new Error('Last history page unavailable')).mockResolvedValueOnce(last)
    .mockResolvedValueOnce(second).mockResolvedValueOnce(first);
  show(value.api);
  await screen.findByText('First supplied history page');
  fireEvent.click(screen.getByRole('button', { name: '다음 반영 내역' }));
  await screen.findByText('Second supplied history page');
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', cursor);
  expect(screen.queryByText('First supplied history page')).toBeNull();
  expect(screen.getByText('2쪽')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '다음 반영 내역' }));
  await screen.findByText('Last history page unavailable');
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', 'page:last');
  fireEvent.click(screen.getByRole('button', { name: '누적 이력 다시 읽기' }));
  await screen.findByText('Last supplied history page');
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', 'page:last');
  fireEvent.click(screen.getByRole('button', { name: '이전 반영 내역' }));
  await screen.findByText('Second supplied history page');
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', cursor);
  fireEvent.click(screen.getByRole('button', { name: '이전 반영 내역' }));
  await screen.findByText('First supplied history page');
  expect(value.accumulations).toHaveBeenLastCalledWith('note-a', null);
  expect(screen.getByRole('button', { name: '이전 반영 내역' })).toHaveProperty('disabled', true);
});

it.each([
  ['APPEND_NOTE', '추가 제안 반영'],
  ['REPLACE_NOTE', '교체 제안 반영'],
])('keeps historical %s proposals distinct from the saved current content', async (kind, label) => {
  const value = fixture();
  value.accumulations.mockResolvedValue({ items: [{ ...item, kind }], nextCursor: null });
  value.accumulationChange.mockResolvedValue({
    operationBody: 'The earlier delivery date was Monday.',
    before: { revision: 3, title: 'Delivery', body: 'Human instructions. Current delivery is Friday.' },
    after: { revision: 4, title: 'Delivery', body: 'Human instructions. Current delivery is Friday.' },
    preserveHumanFields: true, requireEvidence: true, excludePrivateExamples: true, reviewPolicy: 'REVIEW', allowedDocumentTypes: ['text/plain'],
  });
  show(value.api);
  const summary = (await screen.findByText(label)).closest('summary')!;
  expect(summary.textContent).toContain(label + ' · 버전 4 · ');
  expect(screen.queryByText('현재 정리 갱신')).toBeNull();
  expect(screen.getByText(/과거 자료는 현재 정리를 바꾸지 않고 이력에만/)).toBeTruthy();
  fireEvent.click(summary);
  expect(screen.getByRole('link', { name: '반영 기록' }).getAttribute('href')).toContain('/spaces/space/reviews?changeSet=change&operation=item');
  expect(screen.getByRole('link', { name: 'Personal memo' }).getAttribute('href')).toContain('/spaces/space/source-revisions/source');
  fireEvent.click(screen.getByRole('button', { name: '변경 전후·반영 기준 보기' }));
  expect(await screen.findByRole('heading', { name: '반영한 제안 내용' })).toBeTruthy();
  expect(screen.getByText('The earlier delivery date was Monday.')).toBeTruthy();
  expect(screen.getAllByText('Human instructions. Current delivery is Friday.')).toHaveLength(2);
  expect(value.accumulationChange).toHaveBeenCalledExactlyOnceWith('item');
});

it('renders English knowledge labels in the en-US locale', async () => {
  await docmostI18n.changeLanguage('en-US');
  try {
    show(fixture().api);
    expect(await screen.findByText(item.preview)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Criteria for applying new sources' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Accumulation history' })).toBeTruthy();
    expect(screen.getByText('Only me')).toBeTruthy();
    expect(screen.getByText('Reviewer', { exact: false }).textContent).toContain('Applied after review by Reviewer');
  } finally { await docmostI18n.changeLanguage('ko-KR'); }
});
