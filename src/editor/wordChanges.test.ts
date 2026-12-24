import { ChangeSet } from '@tiptap/pm/changeset';
import { Transform } from '@tiptap/pm/transform';
import { expect, it } from 'vitest';
import { recreateTransform } from '../vendor/docmost/editor-ext/recreate-transform';
import { documentSchema } from './documentSchema';
import { unchangedRuns, wordChanges } from './wordChanges';

const doc = (...texts: string[]) => documentSchema().nodeFromJSON({ type: 'doc', content: texts.map(text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] })) });
function compare(before: string[], after: string[]) {
  const a = doc(...before), b = doc(...after);
  const tr: Transform = recreateTransform(a, b, { complexSteps: false, wordDiffs: true, simplifyDiff: true });
  const changes = wordChanges(ChangeSet.create(a).addSteps(tr.doc, tr.mapping.maps, []).changes, a, b);
  return { b, changes, words: changes.map(({ fromA, toA, fromB, toB }) => [a.textBetween(fromA, toA, '|'), b.textBetween(fromB, toB, '|')]) };
}

it.each([
  ['첫째', '둘째', [['첫째', '둘째']]],
  ['오늘 첫째 안건', '오늘 둘째 안건', [['첫째', '둘째']]],
  ['회의는 금요일에 합니다', '회의는 목요일에 합니다', [['금요일에', '목요일에']]],
  ['the quick fox', 'the quack fox', [['quick', 'quack']]],
  ['hello world', 'hello big world', [['', 'big ']]],
  ['hello big world', 'hello world', [['big ', '']]],
  ['회의', '회의록', [['회의', '회의록']]],
  ['ab cd', 'abcd', [['ab cd', 'abcd']]],
  ['same', 'same', []],
])('marks whole words from "%s" to "%s"', (before, after, words) => {
  const found = compare([before], [after]).words;
  expect(found.map(pair => pair.map(text => text.trim()))).toEqual(words.map(pair => pair.map(text => text.trim())));
});

it('keeps two changed words apart', () => {
  expect(compare(['가나 다라 마바'], ['가너 다라 마버']).words).toEqual([['가나', '가너'], ['마바', '마버']]);
});

it('folds a long unchanged part and keeps the paragraph beside a change', () => {
  const lines = Array.from({ length: 12 }, (_, index) => `줄 ${index}`);
  const { b, changes } = compare(lines, lines.map((line, index) => index === 6 ? '다른 말' : line));
  const runs = unchangedRuns(changes, b);
  expect(runs.map(run => run.blocks.map(({ from, to }) => b.textBetween(from, to)))).toEqual([lines.slice(0, 5), lines.slice(8)]);
  expect(unchangedRuns([], b)).toEqual([]);
});
