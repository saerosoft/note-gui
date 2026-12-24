// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { documentSchema } from './documentSchema';
import { findText } from './findText';

const p = (text: string, marks?: { type: string }[]) => ({ type: 'paragraph', content: [{ type: 'text', text, marks }] });
const doc = documentSchema().nodeFromJSON({ type: 'doc', content: [
  p('첫 문단입니다.'),
  { type: 'paragraph', content: [{ type: 'text', text: '배포는 ' }, { type: 'text', text: '매주 목요일', marks: [{ type: 'bold' }] }, { type: 'text', text: '에 합니다.' }] },
] });
const at = (quote: string) => { const place = findText(doc, quote); return place && doc.textBetween(place.from, place.to); };

describe('findText', () => {
  it('finds a quote across marks and other white space', () => { expect(at('배포는\n매주  목요일에')).toBe('배포는 매주 목요일에'); });
  it('finds the beginning of a quote that goes on differently', () => { expect(at('배포는 매주 목요일에 합니다. 그리고 다른 문장')).toContain('배포는 매주'); });
  it('finds nothing for a text that is not there', () => { expect(at('회의록은 여기에 없습니다')).toBeNull(); });
});
