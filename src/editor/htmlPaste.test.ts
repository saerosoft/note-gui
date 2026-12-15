// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { DOMParser as PmDOMParser } from '@tiptap/pm/model';
import { editorExtensions } from './extensions';
import { normalizeCssColor, normalizePastedHtml } from './htmlPaste';

const editors: Editor[] = [];
function createEditor() {
  const editor = new Editor({
    extensions: editorExtensions(),
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    enableContentCheck: true,
  });
  editors.push(editor);
  return editor;
}

function pasteHtml(editor: Editor, rawHtml: string): JSONContent {
  const normalized = normalizePastedHtml(rawHtml);
  const container = document.createElement('div');
  container.innerHTML = normalized;
  const parsed = PmDOMParser.fromSchema(editor.schema).parse(container);
  editor.commands.setContent(parsed.toJSON());
  return editor.getJSON() as JSONContent;
}

afterEach(() => editors.splice(0).forEach(e => e.destroy()));

describe('HTML style paste normalization & TipTap parsing', () => {
  it('normalizes safe CSS colors and rejects unsafe CSS payloads', () => {
    expect(normalizeCssColor('#F0A')).toBe('#ff00aa');
    expect(normalizeCssColor('rgb(224, 49, 49)')).toBe('#e03131');
    expect(normalizeCssColor('rgba(255, 243, 191, 1)')).toBe('#fff3bf');
    expect(normalizeCssColor('rgba(255, 243, 191, 0.5)')).toBe('rgba(255, 243, 191, 0.5)');
    expect(normalizeCssColor('rgba(0, 0, 0, 0)')).toBeNull();
    expect(normalizeCssColor('transparent')).toBeNull();
    expect(normalizeCssColor('red; background: url(javascript:alert(1))')).toBeNull();
    expect(normalizeCssColor('var(--secret)')).toBeNull();
  });

  it('preserves Google Docs inline styles without turning the whole document bold', () => {
    const pasted = `
      <b style="font-weight:normal;" id="docs-internal-guid-1234">
        <p style="text-align: center;">
          <span>Normal text </span>
          <span style="font-weight:700;font-style:italic;text-decoration:underline line-through;color:rgb(224, 49, 49);background-color:rgb(255, 243, 191);">
            Styled highlight
          </span>
          <span style="vertical-align:super;">2</span>
          <span style="vertical-align:sub;">n</span>
        </p>
      </b>
    `;
    const editor = createEditor();
    const json = pasteHtml(editor, pasted);

    const para = json.content?.[0];
    expect(para?.type).toBe('paragraph');
    expect(para?.attrs?.textAlign).toBe('center');

    const texts = para?.content ?? [];
    const normalNode = texts.find(n => n.text?.includes('Normal text'));
    expect(normalNode?.marks ?? []).toHaveLength(0);

    const styledNode = texts.find(n => n.text?.includes('Styled highlight'));
    const markTypes = (styledNode?.marks ?? []).map(m => m.type);
    expect(markTypes).toEqual(expect.arrayContaining(['bold', 'italic', 'underline', 'strike', 'textStyle', 'highlight']));
    expect(styledNode?.marks?.find(m => m.type === 'textStyle')?.attrs?.color).toBe('#e03131');
    expect(styledNode?.marks?.find(m => m.type === 'highlight')?.attrs?.color).toBe('#fff3bf');

    const supNode = texts.find(n => n.text === '2');
    expect(supNode?.marks?.map(m => m.type)).toContain('superscript');
    const subNode = texts.find(n => n.text === 'n');
    expect(subNode?.marks?.map(m => m.type)).toContain('subscript');

    // Round-trip through strict schema check + HTML rendering
    const second = createEditor();
    second.commands.setContent(json);
    expect(second.getJSON()).toEqual(json);
    expect(second.getHTML()).toContain('text-align: center');
    expect(second.getHTML()).toMatch(/color:\s*(#e03131|rgb\(224,\s*49,\s*49\))/);
    expect(second.getHTML()).toMatch(/background-color:\s*(#fff3bf|rgb\(255,\s*243,\s*191\))/);
  });

  it('preserves table cell background colors, alignment, colspan/rowspan, and legacy font tags', () => {
    const pasted = `
      <table>
        <tr bgcolor="#f1f5f9">
          <th align="center">Header</th>
          <th style="background-color: #dbeafe; text-align: right;">Value</th>
        </tr>
        <tr>
          <td colspan="2" style="text-align: center; background-color: rgb(254, 249, 195);">
            <font color="#1d4ed8">Blue cell text</font>
          </td>
        </tr>
      </table>
    `;
    const editor = createEditor();
    const json = pasteHtml(editor, pasted);

    const table = json.content?.[0];
    expect(table?.type).toBe('table');
    const headerRow = table?.content?.[0];
    expect(headerRow?.content?.[0]?.attrs?.backgroundColor).toBe('#f1f5f9');
    expect(headerRow?.content?.[0]?.attrs?.textAlign).toBe('center');
    expect(headerRow?.content?.[1]?.attrs?.backgroundColor).toBe('#dbeafe');
    expect(headerRow?.content?.[1]?.attrs?.textAlign).toBe('right');

    const bodyCell = table?.content?.[1]?.content?.[0];
    expect(bodyCell?.attrs?.colspan).toBe(2);
    expect(bodyCell?.attrs?.textAlign).toBe('center');
    expect(bodyCell?.attrs?.backgroundColor).toBe('#fef9c3');
    const cellText = bodyCell?.content?.[0]?.content?.[0];
    expect(cellText?.marks?.find(m => m.type === 'textStyle')?.attrs?.color).toBe('#1d4ed8');

    const second = createEditor();
    second.commands.setContent(json);
    expect(second.getJSON()).toEqual(json);
  });

  it('strips scripts, unsafe/relative links, white background noise, and external img tags safely', () => {
    const pasted = `
      <style>body { color: red; }</style>
      <script>alert('xss')</script>
      <div style="text-align: right; background-color: #ffffff;">
        <a href="/relative/path">Relative</a>
        <a href="javascript:alert(1)">BadLink</a>
        <a href="https://example.com/docs">GoodLink</a>
        <img src="https://evil.example/pixel.png" />
      </div>
    `;
    const editor = createEditor();
    const json = pasteHtml(editor, pasted);

    const para = json.content?.[0];
    expect(para?.type).toBe('paragraph');
    expect(para?.attrs?.textAlign).toBe('right');
    const children = para?.content ?? [];
    expect(children.some(n => n.type === 'image')).toBe(false);
    expect(children.find(n => n.text?.includes('Relative'))?.marks ?? []).toHaveLength(0);
    expect(children.find(n => n.text?.includes('BadLink'))?.marks ?? []).toHaveLength(0);
    expect(children.find(n => n.text?.includes('GoodLink'))?.marks?.[0]).toEqual({
      type: 'link',
      attrs: { href: 'https://example.com/docs', title: null },
    });
  });
});
