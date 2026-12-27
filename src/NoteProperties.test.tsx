// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Note, NoteApi, PropertyValue } from './model';
import { ApiError } from './access';
import { UndoToast } from './undoable';
import { NoteProperties } from './NoteProperties';

beforeEach(() => {
  Object.defineProperty(window, 'matchMedia', { configurable: true, value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
function fixture() {
  const note: Note = { id: 'note', spaceId: 'space', title: 'Title', revision: 4, bodyOrigin: 'HUMAN', bodyJson: { type: 'doc', content: [{ type: 'paragraph' }] }, visibility: 'PRIVATE', parentId: null, canEdit: true };
  const property: PropertyValue = { id: 'property', key: 'Owner', valueType: 'TEXT', value: 'Alice' };
  const properties = vi.fn().mockResolvedValue([property]);
  const deleteProperty = vi.fn().mockResolvedValue(undefined);
  const setProperties = vi.fn().mockResolvedValue(undefined);
  const api = { properties, deleteProperty, note: vi.fn().mockResolvedValue({ ...note, revision: 5 }), setProperties } as unknown as NoteApi;
  const onRevision = vi.fn();
  return { note, property, setProperties, properties, deleteProperty, api, onRevision };
}
function show(value: ReturnType<typeof fixture>, dirty = false) {
  return render(<MantineProvider><NoteProperties api={value.api} note={value.note} dirty={dirty} onRevision={value.onRevision}/><UndoToast/></MantineProvider>);
}
async function write(name: string, text: string) {
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^${name} 바꾸기`) }));
  const field = screen.getByRole('textbox', { name });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
}
it('deletes at once, sends the saved property identity, reloads the note revision and can take it back', async () => {
  const value = fixture(); show(value);
  const button = await screen.findByRole('button', { name: 'Owner 속성 삭제' });
  value.properties.mockResolvedValue([]);
  fireEvent.click(button);
  await screen.findByText('아직 속성이 없습니다.');
  expect(value.deleteProperty).toHaveBeenCalledExactlyOnceWith('note', 'property', 4);
  expect(value.onRevision).toHaveBeenCalledWith(expect.objectContaining({ revision: 5 }));
  expect(screen.getByText('“Owner” 속성을 삭제했습니다')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: '실행 취소' }));
  await waitFor(() => expect(value.setProperties).toHaveBeenCalledExactlyOnceWith('note', [{ key: 'Owner', valueType: 'TEXT', value: 'Alice' }], 5));
});
it('retains the property when deletion is refused', async () => {
  const value = fixture(); value.deleteProperty.mockRejectedValue(new Error('삭제할 수 없습니다.')); show(value);
  fireEvent.click(await screen.findByRole('button', { name: 'Owner 속성 삭제' }));
  await screen.findByText('삭제할 수 없습니다.');
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Owner' }).value).toBe('Alice');
  expect(value.onRevision).not.toHaveBeenCalled();
});
it('does not repeat an accepted delete when reloading fails', async () => {
  const value = fixture(); show(value);
  const button = await screen.findByRole('button', { name: 'Owner 속성 삭제' });
  value.properties.mockRejectedValueOnce(new Error('다시 읽기 실패')).mockResolvedValue([]);
  fireEvent.click(button);
  await screen.findByText('다시 읽기 실패');
  fireEvent.click(await screen.findByRole('button', { name: '속성 다시 읽기' }));
  await screen.findByText('아직 속성이 없습니다.');
  await waitFor(() => expect(screen.queryByText('다시 읽기 실패')).toBeNull());
  expect(value.deleteProperty).toHaveBeenCalledTimes(1);
});
it('disables property changes while the note body is dirty', async () => {
  const value = fixture(); show(value, true);
  const button = await screen.findByRole('button', { name: 'Owner 속성 삭제' });
  await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(true));
  expect(value.deleteProperty).not.toHaveBeenCalled();
});
it('writes a value in its line and saves it when the field is left', async () => {
  const value = fixture(); show(value);
  value.setProperties.mockImplementation(async (_id: string, [saved]: PropertyValue[]) => { value.properties.mockResolvedValue([saved]); });
  await write('Owner', 'Bob');
  await waitFor(() => expect(value.setProperties).toHaveBeenCalledExactlyOnceWith('note', [{ id: 'property', key: 'Owner', valueType: 'TEXT', value: 'Bob' }], 4));
  expect(await screen.findByRole('button', { name: 'Owner 바꾸기: Bob' })).toBeTruthy();
  expect(value.onRevision).toHaveBeenCalledWith(expect.objectContaining({ revision: 5 }));
});
it('says a wrong value at its own line and saves the others meanwhile', async () => {
  const value = fixture();
  value.properties.mockResolvedValue([value.property, { id: 'cost', key: 'Cost', valueType: 'NUMBER', value: '3' }]);
  show(value);
  await write('Cost', '1,2,3');
  expect(await screen.findByText('숫자를 입력하세요. 예: 12.5')).toBeTruthy();
  expect(value.setProperties).not.toHaveBeenCalled();
  await write('Owner', 'Bob');
  await waitFor(() => expect(value.setProperties).toHaveBeenCalledExactlyOnceWith('note', [expect.objectContaining({ key: 'Owner', value: 'Bob' })], 4));
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Cost' }).value).toBe('1,2,3');
  expect(within(screen.getByRole('group', { name: 'Cost' })).getAllByRole('option').map(option => option.textContent)).toEqual(['텍스트', '숫자', '예/아니요', '날짜']);
});
it('keeps a refused value with its reason and goes on after a version that did not touch the property', async () => {
  const value = fixture(); show(value);
  value.setProperties.mockRejectedValueOnce(new Error('저장하지 못했습니다.'));
  await write('Owner', 'Bob');
  expect(await screen.findByText('저장하지 못했습니다.')).toBeTruthy();
  value.setProperties.mockReset().mockRejectedValueOnce(new ApiError('다른 변경이 먼저 저장되었습니다.', 'CONFLICT')).mockResolvedValue(undefined);
  fireEvent.blur(screen.getByRole('textbox', { name: 'Owner' }));
  await waitFor(() => expect(value.setProperties.mock.calls.map(call => call[2])).toEqual([4, 5]));
});
it('does not write over what somebody else put into the same property without saying so', async () => {
  const value = fixture(); show(value);
  await screen.findByRole('button', { name: 'Owner 바꾸기: Alice' });
  value.properties.mockResolvedValue([{ ...value.property, value: 'Carol' }]);
  value.setProperties.mockRejectedValueOnce(new ApiError('다른 변경이 먼저 저장되었습니다.', 'CONFLICT'));
  await write('Owner', 'Bob');
  expect(await screen.findByText(/다른 사람이 이 값을 “Carol”/)).toBeTruthy();
  expect(value.setProperties).toHaveBeenCalledOnce();
  expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Owner' }).value).toBe('Bob');
});
it('keeps the value that is being written when the host gives the property another id', async () => {
  const value = fixture(), view = show(value);
  fireEvent.click(await screen.findByRole('button', { name: /^Owner 바꾸기/ }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Owner' }), { target: { value: 'Bob' } });
  value.properties.mockResolvedValue([{ ...value.property, id: 'from-server' }]);
  view.rerender(<MantineProvider><NoteProperties api={value.api} note={{ ...value.note, revision: 5 }} dirty={false} onRevision={value.onRevision}/><UndoToast/></MantineProvider>);
  await waitFor(() => expect(value.properties).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Owner' }).value).toBe('Bob'));
  fireEvent.blur(screen.getByRole('textbox', { name: 'Owner' }));
  await waitFor(() => expect(value.setProperties).toHaveBeenCalledExactlyOnceWith('note', [expect.objectContaining({ key: 'Owner', value: 'Bob' })], 5));
});
it('adds a property from an empty line and refuses a name that is there already', async () => {
  const value = fixture(); show(value);
  fireEvent.click(await screen.findByRole('button', { name: '속성 추가' }));
  const name = screen.getByRole('textbox', { name: '속성 이름' }), field = screen.getByRole('textbox', { name: '값' });
  fireEvent.change(name, { target: { value: 'Owner' } }); fireEvent.change(field, { target: { value: 'x' } }); fireEvent.blur(field);
  expect(await screen.findByText('같은 이름의 속성이 이미 있습니다.')).toBeTruthy();
  expect(value.setProperties).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('textbox', { name: '속성 이름' }), { target: { value: 'Place' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: '값' }), { key: 'Enter' });
  await waitFor(() => expect(value.setProperties).toHaveBeenCalledExactlyOnceWith('note', [{ key: 'Place', valueType: 'TEXT', value: 'x' }], 4));
});

it('recovers an uncertain NETWORK write by reading instead of replaying it on blur', async () => {
  const value = fixture();
  value.setProperties.mockRejectedValueOnce(new ApiError('Ack lost after commit', 'NETWORK'));
  show(value);
  await screen.findByRole('button', { name: 'Owner 바꾸기: Alice' });
  fireEvent.click(screen.getByRole('button', { name: '속성 추가' }));
  fireEvent.change(screen.getByRole('textbox', { name: '속성 이름' }), { target: { value: 'Region' } });
  fireEvent.change(screen.getByRole('textbox', { name: '값' }), { target: { value: 'Seoul' } });
  fireEvent.keyDown(screen.getByRole('textbox', { name: '값' }), { key: 'Enter' });
  expect((await screen.findByRole('alert')).textContent).toContain('Ack lost after commit');
  value.properties.mockResolvedValue([value.property, { id: 'region', key: 'Region', valueType: 'TEXT', value: 'Seoul' }]);
  fireEvent.blur(screen.getByRole('textbox', { name: '값' }));
  fireEvent.click(screen.getByRole('button', { name: '속성 다시 읽기' }));
  expect(await screen.findByRole('button', { name: 'Region 바꾸기: Seoul' })).toBeTruthy();
  expect(value.setProperties).toHaveBeenCalledTimes(1);
  expect(value.onRevision).toHaveBeenCalledWith(expect.objectContaining({ revision: 5 }));
});

it('reconciles and saves in one Enter press after an uncertain NETWORK write when the first write did not land', async () => {
  const value = fixture();
  value.setProperties
    .mockRejectedValueOnce(new ApiError('Ack lost', 'NETWORK'))
    .mockImplementationOnce(async (_id: string, [saved]: PropertyValue[]) => {
      value.properties.mockResolvedValue([value.property, { ...saved, id: 'region-saved' }]);
    });
  show(value);
  await screen.findByRole('button', { name: 'Owner 바꾸기: Alice' });
  fireEvent.click(screen.getByRole('button', { name: '속성 추가' }));
  fireEvent.change(screen.getByRole('textbox', { name: '속성 이름' }), { target: { value: 'Region' } });
  const field = screen.getByRole('textbox', { name: '값' });
  fireEvent.change(field, { target: { value: 'Busan' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  expect((await screen.findByRole('alert')).textContent).toContain('Ack lost');

  // Press Enter once after network recovers: reads consistent state, sees write never landed, saves in the same step.
  fireEvent.keyDown(screen.getByRole('textbox', { name: '값' }), { key: 'Enter' });
  expect(await screen.findByRole('button', { name: 'Region 바꾸기: Busan' })).toBeTruthy();
  expect(value.setProperties).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('retries a torn readback snapshot when the note revision advances during properties read', async () => {
  const value = fixture();
  let revision = 4;
  let torn = false;
  value.api.note = vi.fn().mockImplementation(async () => ({ ...value.note, revision }));
  value.properties.mockImplementation(async () => {
    if (torn) {
      torn = false;
      const stale = [{ ...value.property, value: 'Mine' }];
      revision = 6;
      return stale;
    }
    return [{ ...value.property, value: revision === 6 ? 'Concurrent' : 'Alice' }];
  });
  value.setProperties.mockImplementation(async () => { revision = 5; torn = true; });
  show(value);
  await write('Owner', 'Mine');
  expect(await screen.findByRole('button', { name: 'Owner 바꾸기: Concurrent' })).toBeTruthy();
  expect(value.onRevision).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 6 }));
});

it('handles property keys matching Object.prototype members without crashing or polluting prototypes', async () => {
  const value = fixture();
  const protoProps: PropertyValue[] = [
    { id: 'p-to-string', key: 'toString', valueType: 'TEXT', value: 'alpha' },
    { id: 'p-constructor', key: 'constructor', valueType: 'TEXT', value: 'beta' },
    { id: 'p-proto', key: '__proto__', valueType: 'TEXT', value: 'gamma' },
  ];
  value.properties.mockResolvedValue(protoProps);
  value.setProperties
    .mockRejectedValueOnce(new ApiError('Ack lost', 'NETWORK'))
    .mockImplementation(async (_id: string, [saved]: PropertyValue[]) => {
      value.properties.mockResolvedValue(protoProps.map(item => item.key === saved.key ? saved : item));
    });
  show(value);

  expect(await screen.findByRole('button', { name: 'toString 바꾸기: alpha' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'constructor 바꾸기: beta' })).toBeTruthy();
  expect(screen.getByRole('button', { name: '__proto__ 바꾸기: gamma' })).toBeTruthy();

  // Trigger an uncertain NETWORK write on __proto__ and reconcile via reload without polluting Object.prototype.
  await write('__proto__', 'delta');
  expect((await screen.findByRole('alert')).textContent).toContain('Ack lost');
  expect(({} as Record<string, unknown>).saving).toBeUndefined();
  expect(Object.prototype.toString).toBeTypeOf('function');

  // Re-press Enter to reconcile and save __proto__.
  fireEvent.keyDown(screen.getByRole('textbox', { name: '__proto__' }), { key: 'Enter' });
  expect(await screen.findByRole('button', { name: '__proto__ 바꾸기: delta' })).toBeTruthy();
  expect(value.setProperties).toHaveBeenCalledTimes(2);
  expect(({} as Record<string, unknown>).saving).toBeUndefined();
});
