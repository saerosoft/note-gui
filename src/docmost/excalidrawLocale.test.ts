// @vitest-environment jsdom
// Collect the real pinned SDK as a suite fixture, before timed behavior checks.
// The production loader still performs its setup inside the test below.
import * as pinnedSdk from '@excalidraw/excalidraw';
import { expect, it } from 'vitest';
import { excalidrawLanguageCode, loadExcalidraw } from './excalidraw';
import { docmostI18n } from './i18n';

it('makes the real configured GUI locale selectable by the pinned SDK before editor initialization', async () => {
  // No SDK or i18n mock: the installed SDK otherwise filters Korean out of its
  // public languages list and InitializeApp silently chooses English instead.
  const sdk = await loadExcalidraw();
  expect(sdk.Excalidraw).toBe(pinnedSdk.Excalidraw);
  expect(sdk.languages).toBe(pinnedSdk.languages);
  const language = excalidrawLanguageCode(docmostI18n.resolvedLanguage || docmostI18n.language);
  expect(language).toBe('ko-KR');
  const selected = sdk.languages.find(candidate => candidate.code === language) || sdk.defaultLang;
  expect(selected).toEqual({ code: 'ko-KR', label: '한국어' });
  expect(sdk.languages.some(candidate => candidate.code === sdk.defaultLang.code)).toBe(true);
  await loadExcalidraw();
  expect(sdk.languages.filter(candidate => candidate.code === language)).toHaveLength(1);
});

it.each(['ko', 'ko-KR', 'ko-kr'])('maps Korean GUI language %s to the bundled SDK locale', language => {
  expect(excalidrawLanguageCode(language)).toBe('ko-KR');
  expect(excalidrawLanguageCode('en')).toBe('en');
  expect(excalidrawLanguageCode('ja-JP')).toBe('ja-JP');
});

it('has Korean words for the panel that finds text, which the pinned SDK lacks', async () => {
  const [load] = Object.values(import.meta.glob<{ default: { search?: Record<string, string> } }>('../../node_modules/@excalidraw/excalidraw/dist/prod/locales/ko-KR-*.js'));
  expect((await load()).default.search).toMatchObject({ title: '캔버스에서 찾기', placeholder: '캔버스의 글자 찾기…' });
});
