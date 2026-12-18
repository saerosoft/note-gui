// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { createStore, Provider } from 'jotai';
import { I18nextProvider } from 'react-i18next';
import { afterEach, expect, it, vi } from 'vitest';
import { docmostI18n } from './docmost/i18n';
import { titleEditorAtom } from './vendor/docmost/client/features/editor/atoms/editor-atoms';
import { TitleEditor } from './vendor/docmost/client/features/editor/title-editor';

afterEach(cleanup);

it('refuses an inline title edit past 240 characters with an announced message instead of cutting it', async () => {
  const store = createStore();
  const onChange = vi.fn();
  render(<I18nextProvider i18n={docmostI18n}><Provider store={store}>
    <TitleEditor pageId="note" title={'a'.repeat(239)} editable onChange={onChange}/>
  </Provider></I18nextProvider>);
  const editor = store.get(titleEditorAtom)!;
  act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'bc'); });
  expect(editor.getText()).toBe('a'.repeat(239));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.getByRole('alert').textContent).toBe('제목은 240자까지 쓸 수 있어 이번 입력은 반영하지 않았습니다.');
  act(() => { editor.commands.insertContentAt(editor.state.doc.content.size - 1, 'b'); });
  expect(editor.getText()).toBe(`${'a'.repeat(239)}b`);
  expect(onChange).toHaveBeenLastCalledWith(`${'a'.repeat(239)}b`);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('still loads and shortens a stored title that is already longer than the limit', () => {
  const store = createStore();
  render(<I18nextProvider i18n={docmostI18n}><Provider store={store}>
    <TitleEditor pageId="legacy" title={'z'.repeat(250)} editable onChange={() => {}}/>
  </Provider></I18nextProvider>);
  const editor = store.get(titleEditorAtom)!;
  expect(editor.getText()).toHaveLength(250);
  act(() => { editor.commands.deleteRange({ from: 1, to: 3 }); });
  expect(editor.getText()).toHaveLength(248);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('cancels typed or inserted text that would push the inline title past 240 characters before the browser applies it', () => {
  const store = createStore();
  render(<I18nextProvider i18n={docmostI18n}><Provider store={store}>
    <TitleEditor pageId="typed" title={'a'.repeat(240)} editable onChange={() => {}}/>
  </Provider></I18nextProvider>);
  const editor = store.get(titleEditorAtom)!;
  const typed = new InputEvent('beforeinput', { inputType: 'insertText', data: 'b', bubbles: true, cancelable: true });
  act(() => { editor.view.dom.dispatchEvent(typed); });
  expect(typed.defaultPrevented).toBe(true);
  expect(screen.getByRole('alert')).toBeTruthy();
  act(() => { editor.commands.setTextSelection({ from: 1, to: 3 }); });
  const replacing = new InputEvent('beforeinput', { inputType: 'insertText', data: 'b', bubbles: true, cancelable: true });
  act(() => { editor.view.dom.dispatchEvent(replacing); });
  expect(replacing.defaultPrevented).toBe(false);
});
