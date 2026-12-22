// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor, type JSONContent } from '@tiptap/core';
import { editorExtensions } from './extensions';
import { approvedDrawioOrigin, diagramPayload } from '../docmost/diagramFiles';
import { continueAfterInsertedBlock } from './continueAfterInsertedBlock';

const editors: Editor[] = [];
function create(content: JSONContent) {
  const editor = new Editor({ extensions: editorExtensions(), content, enableContentCheck: true });
  editors.push(editor); return editor;
}
afterEach(() => editors.splice(0).forEach(editor => editor.destroy()));
const blocks = (editor: Editor) => (editor.getJSON().content as JSONContent[]).map(node => [node.type, node.content?.[0]?.text]);
describe('independent ProseMirror editor contexts', () => {
  it('isolates document, selection and undo across two instances of the same note', () => {
    const content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Shared initial content' }] }] };
    const left = create(content); const right = create(content);
    left.commands.setTextSelection(1);
    left.commands.insertContent('LEFT ');
    expect(left.getText()).toContain('LEFT');
    expect(right.getText()).toBe('Shared initial content');
    right.commands.setTextSelection(5);
    expect(left.state.selection.from).not.toBe(right.state.selection.from);
    left.commands.undo();
    expect(left.getText()).toBe('Shared initial content');
    expect(right.getText()).toBe('Shared initial content');
  });
  it('round trips task lists, tables, code, links, attachments and diagram references', () => {
    const body: JSONContent = { type: 'doc', content: [
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Task' }] }] }] },
      { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [{ type: 'paragraph' }] }] }] },
      { type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: 'const value = 1;' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Reference', marks: [{ type: 'link', attrs: { href: 'https://example.com', title: null } }] }] },
      { type: 'attachment', attrs: { fileId: 'file-1', title: 'Document', alt: '' } },
      { type: 'image', attrs: { fileId: 'file-2', title: 'Image', alt: 'Description' } },
      { type: 'image', attrs: { fileId: 'file-3', title: 'Sized', alt: 'Sized', size: 'medium' } },
      ...['mermaid', 'drawio', 'excalidraw'].map(type => ({ type, attrs: { fileId: `${type}-revision-2` } })),
    ] };
    const one = create(body); const two = create(one.getJSON());
    expect(two.getJSON()).toEqual(one.getJSON());
    const images = two.getJSON().content!.filter(node => node.type === 'image');
    expect(images.map(node => [node.attrs?.fileId, node.attrs?.size])).toEqual([
      ['file-2', null],
      ['file-3', 'medium'],
    ]);
    const diagrams = two.getJSON().content!.filter(node => ['drawio', 'mermaid', 'excalidraw'].includes(node.type!));
    expect(diagrams.map(node => node.attrs?.fileId)).toEqual(['mermaid-revision-2', 'drawio-revision-2', 'excalidraw-revision-2']);
  });
  it('supports image.attrs.size presets large, medium, small, full and legacy null/missing in schema and JSON', () => {
    const body: JSONContent = {
      type: 'doc',
      content: [
        { type: 'image', attrs: { fileId: 'legacy-missing', title: 'a.png', alt: 'a.png' } },
        { type: 'image', attrs: { fileId: 'legacy-null', title: 'b.png', alt: 'b.png', size: null } },
        { type: 'image', attrs: { fileId: 's-large', title: 'c.png', alt: 'c.png', size: 'large' } },
        { type: 'image', attrs: { fileId: 's-medium', title: 'd.png', alt: 'd.png', size: 'medium' } },
        { type: 'image', attrs: { fileId: 's-small', title: 'e.png', alt: 'e.png', size: 'small' } },
        { type: 'image', attrs: { fileId: 's-full', title: 'f.png', alt: 'f.png', size: 'full' } },
      ],
    };
    const editor = create(body);
    const images = editor.getJSON().content!.filter(node => node.type === 'image');
    expect(images.map(node => node.attrs?.size)).toEqual([null, null, 'large', 'medium', 'small', 'full']);
    const html = editor.getHTML();
    expect(html).toContain('data-size="large"');
    expect(html).toContain('data-size="medium"');
    expect(html).toContain('data-size="small"');
    expect(html).toContain('data-size="full"');
  });
  it('initializes newly inserted blank diagram nodes with a string source for host richBody validation', () => {
    for (const type of ['mermaid', 'drawio', 'excalidraw']) {
      const editor = create({ type: 'doc', content: [{ type: 'paragraph' }] });
      editor.commands.insertContent({ type });
      const node = editor.getJSON().content!.find(item => item.type === type);
      expect(node).toBeDefined();
      expect(node!.attrs?.fileId ?? null).toBeNull();
      expect(typeof node!.attrs?.source).toBe('string');
      expect(node!.attrs?.source).toBe('');
    }
  });
  it('places the caret in a paragraph after an inserted page break so typing keeps the break', () => {
    const editor = create({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'before' }] }] });
    editor.commands.setTextSelection(7);
    editor.commands.setPageBreak();
    expect(editor.state.selection.empty).toBe(true);
    editor.commands.insertContent('after');
    expect(blocks(editor)).toEqual([
      ['paragraph', 'before'], ['pageBreak', undefined], ['paragraph', 'after'],
    ]);
  });
  it('keeps following content after a page break inserted between paragraphs', () => {
    const editor = create({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'one' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'two' }] },
    ] });
    editor.commands.setTextSelection(4);
    editor.commands.setPageBreak();
    editor.commands.insertContent('x');
    expect(blocks(editor)).toEqual([
      ['paragraph', 'one'], ['pageBreak', undefined], ['paragraph', 'xtwo'],
    ]);
  });
});
describe('block insertion caret', () => {
  it.each([
    { type: 'attachment', attrs: { fileId: 'file-1', title: 'a.pdf' } },
    { type: 'image', attrs: { fileId: 'file-1', alt: 'a.png' } },
    { type: 'mermaid', attrs: {} },
    { type: 'drawio', attrs: {} },
    { type: 'excalidraw', attrs: {} },
  ])('keeps an inserted $type when another block is inserted or text is typed next', ({ type, attrs }) => {
    const editor = create({ type: 'doc', content: [{ type: 'paragraph' }] });
    editor.commands.setTextSelection(1);
    editor.chain().insertContent({ type, attrs }).command(continueAfterInsertedBlock).run();
    editor.chain().insertContent({ type: 'attachment', attrs: { fileId: 'file-2', title: 'b.pdf' } }).command(continueAfterInsertedBlock).run();
    editor.commands.insertContent('after');
    expect(blocks(editor).map(([name]) => name)).toEqual([type, 'attachment', 'paragraph']);
    expect(blocks(editor).at(-1)).toEqual(['paragraph', 'after']);
  });
  it('puts the caret in a new paragraph when the inserted block is followed by another block', () => {
    const editor = create({ type: 'doc', content: [{ type: 'paragraph' }, { type: 'attachment', attrs: { fileId: 'existing', title: 'x.pdf' } }] });
    editor.commands.setTextSelection(1);
    editor.chain().insertContent({ type: 'attachment', attrs: { fileId: 'new', title: 'n.pdf' } }).command(continueAfterInsertedBlock).run();
    editor.chain().insertContent({ type: 'attachment', attrs: { fileId: 'newer', title: 'm.pdf' } }).command(continueAfterInsertedBlock).run();
    expect(editor.getJSON().content?.filter(node => node.type === 'attachment').map(node => node.attrs?.fileId)).toEqual(['new', 'newer', 'existing']);
  });
});
describe('editable diagram source preservation', () => {
  it('preserves Draw.io XML, Excalidraw scene and Mermaid text bytes', async () => {
    const xml = '<mxfile><diagram name="One"><mxGraphModel><root/></mxGraphModel></diagram></mxfile>';
    const scene = '{"type":"excalidraw","elements":[{"id":"one","type":"rectangle"}],"appState":{},"files":{}}';
    const mermaid = 'graph TD\n A[한국어] --> B';
    async function read(file: File) { return new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsText(file); }); }
    expect(await read(diagramPayload('drawio', xml))).toBe(xml);
    expect(await read(diagramPayload('excalidraw', scene))).toBe(scene);
    expect(await read(diagramPayload('mermaid', mermaid))).toBe(mermaid);
    expect(() => diagramPayload('drawio', '<!DOCTYPE a><mxfile/>')).toThrow();
  });
  it('requires an explicitly configured HTTPS origin', () => {
    expect(approvedDrawioOrigin(undefined)).toBeNull();
    expect(approvedDrawioOrigin('https://embed.diagrams.net/')).toBe('https://embed.diagrams.net');
    expect(approvedDrawioOrigin('https://user:password@example.com/')).toBeNull();
    expect(approvedDrawioOrigin('https://example.com/foreign/path')).toBeNull();
    expect(approvedDrawioOrigin('http://example.com/')).toBeNull();
  });
});
describe('task item accessibility', () => {
  it('labels each to-do checkbox in the editor language with only its own item text', () => {
    const editor = create({ type: 'doc', content: [{ type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Todo1' }] },
      { type: 'taskList', content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Todo2' }] }] }] },
    ] }, { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }] }] });
    const labels = [...editor.view.dom.querySelectorAll('input[type="checkbox"]')].map(input => input.getAttribute('aria-label'));
    expect(labels).toEqual(['할 일 항목 체크박스: Todo1', '할 일 항목 체크박스: Todo2', '할 일 항목 체크박스: 빈 항목']);
  });
});
