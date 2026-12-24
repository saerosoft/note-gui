// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { editorExtensions } from './extensions';
import { mergeDocuments, mergeTitles } from './mergeDocuments';
import { replaceContent } from './replaceContent';

const p = (text = ''): JSONContent => ({ type: 'paragraph', ...(text ? { content: [{ type: 'text', text }] } : {}) });
const doc = (...content: (JSONContent | string)[]): JSONContent => ({ type: 'doc', content: content.map(item => typeof item === 'string' ? p(item) : item) });
const list = (...items: string[]): JSONContent => ({ type: 'bulletList', content: items.map(text => ({ type: 'listItem', content: [p(text)] })) });
const table = (...rows: string[][]): JSONContent => ({ type: 'table', content: rows.map(cells => ({ type: 'tableRow', content: cells.map(text => ({ type: 'tableCell', content: [p(text)] })) })) });
const lines = (node: JSONContent): string[] => node.content?.some(child => child.content || child.type === 'paragraph') ? node.content.flatMap(lines) : [(node.content ?? []).map(item => item.text ?? '').join('')];
const merged = (base: JSONContent, mine: JSONContent, theirs: JSONContent) => { const result = mergeDocuments(base, mine, theirs); return { lines: lines(result.body), kept: result.kept }; };

describe('two versions of one note', () => {
  const base = doc('첫째 문단', '둘째 문단', '셋째 문단');
  it('takes the changes of both when they stand in different paragraphs', () => {
    expect(merged(base, doc('첫째 문단 나', '둘째 문단', '셋째 문단'), doc('첫째 문단', '둘째 문단', '셋째 문단 너'))).toEqual({ lines: ['첫째 문단 나', '둘째 문단', '셋째 문단 너'], kept: 0 });
  });
  it('takes the new paragraphs of both, also at the same place', () => {
    expect(merged(base, doc('첫째 문단', '내 문단', '둘째 문단', '셋째 문단'), doc('첫째 문단', '네 문단', '둘째 문단', '셋째 문단')).lines).toEqual(['첫째 문단', '네 문단', '내 문단', '둘째 문단', '셋째 문단']);
    expect(merged(doc('끝', p()), doc('끝', '내 것', p()), doc('끝', '네 것', p())).lines).toEqual(['끝', '네 것', '내 것', '']);
  });
  it('keeps an edit next to a paragraph that the other one added', () => {
    expect(merged(doc('하나 둘 셋'), doc('하나 둘 셋 넷'), doc('하나 둘 셋', '새 문단')).lines).toEqual(['하나 둘 셋 넷', '새 문단']);
  });
  it('joins different words of one paragraph', () => {
    expect(merged(doc('회의는 화요일 오후 세 시에 합니다'), doc('회의는 수요일 오후 세 시에 합니다'), doc('회의는 화요일 오후 네 시에 합니다'))).toEqual({ lines: ['회의는 수요일 오후 네 시에 합니다'], kept: 0 });
  });
  it('keeps both paragraphs when both changed the same words', () => {
    expect(merged(doc('회의는 화요일입니다'), doc('회의는 수요일입니다'), doc('회의는 목요일입니다'))).toEqual({ lines: ['회의는 목요일입니다', '회의는 수요일입니다'], kept: 1 });
  });
  it('keeps an edited paragraph that the other one removed', () => {
    expect(merged(base, doc('첫째 문단', '둘째 문단 고침', '셋째 문단'), doc('첫째 문단', '셋째 문단')).lines).toEqual(['첫째 문단', '둘째 문단 고침', '셋째 문단']);
    expect(merged(base, doc('첫째 문단', '셋째 문단'), doc('첫째 문단', '둘째 문단 고침', '셋째 문단')).lines).toEqual(['첫째 문단', '둘째 문단 고침', '셋째 문단']);
    expect(merged(base, doc('첫째 문단', '셋째 문단'), base).lines).toEqual(['첫째 문단', '셋째 문단']);
  });
  it('merges inside lists, tables and code', () => {
    expect(merged(doc(list('가', '나', '다')), doc(list('가', '나 하나', '다')), doc(list('가', '나', '다', '라'))).lines.slice(0, 4)).toEqual(['가', '나 하나', '다', '라']);
    expect(merged(doc(table(['가', '나'], ['다', '라'])), doc(table(['가 1', '나'], ['다', '라'])), doc(table(['가', '나'], ['다', '라 1'], ['마', '바']))).lines.slice(0, 6)).toEqual(['가 1', '나', '다', '라 1', '마', '바']);
    const code = (text: string) => doc({ type: 'codeBlock', attrs: { language: 'sql' }, content: [{ type: 'text', text }] });
    expect(merged(code('a\nb\nc'), code('a1\nb\nc'), code('a\nb\nc1')).lines[0]).toBe('a1\nb\nc1');
  });
  it('keeps both tables when one got another column', () => {
    const result = mergeDocuments(doc(table(['가', '나'])), doc(table(['가', '나', '새 칸'])), doc(table(['가', '나 고침'])));
    expect(result.kept).toBe(1);
    expect(lines(result.body)).toEqual(expect.arrayContaining(['새 칸', '나 고침']));
  });
  it('does not double my own text when an answer of the server was lost', () => {
    // The server holds what I had sent some letters ago.
    expect(merged(doc('첫째', p()), doc('첫째 문단을 씁니다', '둘째도 씁니다', p()), doc('첫째 문단', '둘째', p()))).toEqual({ lines: ['첫째 문단을 씁니다', '둘째도 씁니다', ''], kept: 0 });
  });
  it('drops no word of either side, whatever both add', () => {
    let seed = 7; const random = (below: number) => { seed = seed * 48271 % 2147483647; return seed % below; };
    for (let round = 0; round < 300; round++) {
      const start = Array.from({ length: random(6) }, (_, index) => `단락${round}x${index} 가운데 끝`);
      const change = (who: string) => {
        const own: string[] = [], result = start.map((text, index) => { if (random(3)) return text; const word = `${who}${round}w${index}`; own.push(word); const words = text.split(' '); words.splice(random(4), 0, word); return words.join(' '); });
        for (let add = random(3); add > 0; add--) { const word = `${who}${round}n${add}`; own.push(word); result.splice(random(result.length + 1), 0, `새 단락 ${word}`); }
        return { body: doc(...result, p()), own };
      };
      const mine = change('나'), theirs = change('너');
      const text = lines(mergeDocuments(doc(...start, p()), mine.body, theirs.body).body).join(' ');
      for (const word of [...mine.own, ...theirs.own, ...start.map(line => line.split(' ')[0])]) expect(text).toContain(word);
    }
  });
  it('lets my title win only when I changed it', () => {
    expect(mergeTitles('가', '가', '나')).toBe('나');
    expect(mergeTitles('가', '다', '나')).toBe('다');
  });
});

describe('the open document takes another text', () => {
  let editor: Editor | undefined;
  afterEach(() => editor?.destroy());
  const open = (body: JSONContent) => { editor = new Editor({ extensions: editorExtensions(), content: body }); return editor; };
  const place = (text: string) => { let at = 0; editor!.state.doc.descendants((node, pos) => { if (node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + text.length; }); return at; };
  it('keeps the cursor behind the same word and the undo steps of the writer', () => {
    open(doc('첫째 문단', list('가', '나'), '셋째 문단', p()));
    editor!.commands.setTextSelection(place('나'));
    editor!.commands.insertContent(' 내 글');
    replaceContent(editor!, doc('새로 온 문단', '첫째 문단 고침', list('가 고침', '나 내 글'), '셋째', p()));
    expect(lines(editor!.getJSON())).toEqual(['새로 온 문단', '첫째 문단 고침', '가 고침', '나 내 글', '셋째', '']);
    expect(editor!.state.selection.from).toBe(place('내 글'));
    editor!.commands.undo();
    expect(lines(editor!.getJSON())).toEqual(['새로 온 문단', '첫째 문단 고침', '가 고침', '나', '셋째', '']);
  });
  it('changes nothing for the same text', () => {
    open(doc('하나', p()));
    expect(replaceContent(editor!, editor!.getJSON())).toBe(false);
  });
});
