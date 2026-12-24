// @vitest-environment jsdom
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../api';
import { AttachmentContext } from '../editor/attachmentContext';
import { clearAccess } from '../transport';
import { printLoaded } from '../printing';
import { useAuthorizedFile } from './useAuthorizedFile';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('revokes a displayed core file object URL immediately when access is lost', async () => {
  const create = vi.fn(() => 'blob:protected-file'); const revoke = vi.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revoke });
  const client = { ...api, attachment: vi.fn().mockResolvedValue(new Blob(['private'])) };
  const value = renderHook(() => useAuthorizedFile('file'), { wrapper: ({ children }) => <AttachmentContext.Provider value={{ api: client, noteId: 'note', editable: true }}>{children}</AttachmentContext.Provider> });
  await waitFor(() => expect(value.result.current.url).toBe('blob:protected-file'));
  act(() => clearAccess());
  expect(value.result.current.url).toBeUndefined(); expect(revoke).toHaveBeenCalledExactlyOnceWith('blob:protected-file');
});

it('does not create an object URL for a core file read completed after access loss', async () => {
  const create = vi.fn(() => 'blob:late-private-file');
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: create });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  let complete!: (blob: Blob) => void;
  const client = { ...api, attachment: vi.fn(() => new Promise<Blob>(resolve => { complete = resolve; })) };
  const value = renderHook(() => useAuthorizedFile('file'), { wrapper: ({ children }) => <AttachmentContext.Provider value={{ api: client, noteId: 'note', editable: true }}>{children}</AttachmentContext.Provider> });
  await waitFor(() => expect(client.attachment).toHaveBeenCalledTimes(1));
  act(() => clearAccess()); await act(async () => { complete(new Blob(['private'])); });
  expect(value.result.current.url).toBeUndefined(); expect(create).not.toHaveBeenCalled();
});

it('prints after the pictures below the screen have been loaded', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} });
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:picture') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
  const client = { ...api, attachment: vi.fn().mockResolvedValue(new Blob(['picture'])) };
  function Picture() { const file = useAuthorizedFile('file'); return <div ref={file.container}>{file.url}</div>; }
  const view = render(<AttachmentContext.Provider value={{ api: client, noteId: 'note', editable: true }}><div data-print><Picture/></div></AttachmentContext.Provider>);
  const printed: string[] = [];
  vi.stubGlobal('print', () => printed.push(view.container.textContent ?? ''));
  expect(client.attachment).not.toHaveBeenCalled();
  act(() => { void printLoaded(); });
  await waitFor(() => expect(printed).toEqual(['blob:picture']), { timeout: 3000 });
});
