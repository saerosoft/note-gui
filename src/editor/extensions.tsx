import { Extension, Mark, Node, mergeAttributes, type Attributes } from '@tiptap/core';
import { Plugin } from '@tiptap/pm/state';
import { StarterKit } from '@tiptap/starter-kit';
import { TaskList, TaskItem, OrderedList } from '@tiptap/extension-list';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { ReactNodeViewRenderer } from '@tiptap/react';
import { Link } from '@tiptap/extension-link';
import { Image } from '@tiptap/extension-image';
import { CodeBlockLowlight } from '@tiptap/extension-code-block-lowlight';
import { codeLowlight } from '../docmost/codeLanguages';
import { docmostI18n } from '../docmost/i18n';
import { linkHref } from '../docmost/safeLinkUrl';
import { isWhiteBackgroundNoise, normalizeCssColor, normalizeTextAlign } from './htmlPaste';
import { normalizeImageSize, stopMediaNodeEvent } from './mediaNode';
import MathView from './MathView';
import UnknownView from './UnknownView';
import { heldSource, UNKNOWN_BLOCK, UNKNOWN_INLINE } from './unknownContent';
import CodeBlockView from '../vendor/docmost/client/features/editor/components/code-block/code-block-view';
import { Attachment } from '../vendor/attachment/attachment';
import { Callout } from '../vendor/callout/callout';
import CalloutView from '../vendor/docmost/client/features/editor/components/callout/callout-view';
import { PageBreak } from '../vendor/page-break/page-break';
import AttachmentView from '../vendor/docmost/client/features/editor/components/attachment/attachment-view';
import ImageView from '../vendor/docmost/client/features/editor/components/image/image-view';
import DrawioView from '../vendor/docmost/client/features/editor/components/drawio/drawio-view';
import ExcalidrawView from '../vendor/docmost/client/features/editor/components/excalidraw/excalidraw-view';
import MermaidView from '../vendor/docmost/client/features/editor/components/code-block/mermaid-view';

function diagram(name: string, view: typeof DrawioView) {
  return Node.create({
    name, group: 'block', atom: true, draggable: true,
    addAttributes() { return { fileId: { default: null }, source: { default: '' }, title: { default: null }, alt: { default: null } }; },
    parseHTML() { return [{ tag: `div[data-type="${name}"]` }]; },
    renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-type': name })]; },
    addNodeView() { return ReactNodeViewRenderer(view); },
  });
}

const NoteLink = Node.create({
  name: 'noteLink', group: 'inline', inline: true, atom: true,
  addAttributes() { return { noteId: { default: null } }; },
  parseHTML() { return [{ tag: 'a[data-note-id]' }]; },
  renderHTML({ node }) { return ['a', { href: `?note=${encodeURIComponent(String(node.attrs.noteId))}`, 'data-note-id': node.attrs.noteId }, docmostI18n.t('Linked note')]; },
});

function formula(name: 'inlineMath' | 'blockMath') {
  const inline = name === 'inlineMath';
  return Node.create({
    name, group: inline ? 'inline' : 'block', inline, atom: true, draggable: true,
    addAttributes() { return { latex: { default: '', parseHTML: element => element.getAttribute('data-latex') ?? '', renderHTML: ({ latex }) => ({ 'data-latex': latex }) } }; },
    parseHTML() { return [{ tag: `[data-type="${name}"]` }]; },
    renderHTML({ node, HTMLAttributes }) { return [inline ? 'span' : 'div', mergeAttributes(HTMLAttributes, { 'data-type': name }), inline ? `$${node.attrs.latex}$` : `$$${node.attrs.latex}$$`]; },
    renderText({ node }) { return inline ? `$${node.attrs.latex}$` : `$$\n${node.attrs.latex}\n$$`; },
    addNodeView() { return ReactNodeViewRenderer(MathView); },
  });
}

function unknownContent(name: typeof UNKNOWN_BLOCK | typeof UNKNOWN_INLINE) {
  const inline = name === UNKNOWN_INLINE;
  return Node.create({
    name, group: inline ? 'inline' : 'block', inline, atom: true, draggable: !inline,
    addAttributes() { return { json: { default: '', parseHTML: element => element.getAttribute('data-json') ?? '', renderHTML: ({ json }) => ({ 'data-json': json }) } }; },
    parseHTML() { return [{ tag: `[data-type="${name}"]` }]; },
    renderHTML({ node, HTMLAttributes }) { return [inline ? 'span' : 'div', mergeAttributes(HTMLAttributes, { 'data-type': name }), heldSource(node.attrs.json).text]; },
    renderText({ node }) { return heldSource(node.attrs.json).text; },
    addNodeView() { return ReactNodeViewRenderer(UnknownView); },
  });
}

const TextStyle = Mark.create({
  name: 'textStyle',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: element => normalizeCssColor(element.style.color || element.getAttribute('color')),
        renderHTML: attributes => {
          const color = normalizeCssColor(attributes.color);
          return color ? { style: `color: ${color}` } : {};
        },
      },
    };
  },
  parseHTML() {
    return [
      {
        tag: 'span',
        getAttrs: node => {
          if (typeof node === 'string') return false;
          const color = normalizeCssColor(node.style.color);
          return color ? { color } : false;
        },
      },
      {
        tag: 'font[color]',
        getAttrs: node => {
          if (typeof node === 'string') return false;
          const color = normalizeCssColor(node.getAttribute('color') || node.style.color);
          return color ? { color } : false;
        },
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(HTMLAttributes), 0];
  },
});

const Highlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: element => {
          const fromData = normalizeCssColor(element.getAttribute('data-color'));
          if (fromData) return fromData;
          const fromBg = normalizeCssColor(element.style.backgroundColor || element.style.background);
          return fromBg && !isWhiteBackgroundNoise(fromBg) ? fromBg : null;
        },
        renderHTML: attributes => {
          const color = normalizeCssColor(attributes.color);
          return color ? { 'data-color': color, style: `background-color: ${color}` } : {};
        },
      },
    };
  },
  parseHTML() {
    return [
      { tag: 'mark' },
      {
        tag: 'span',
        getAttrs: node => {
          if (typeof node === 'string') return false;
          const bg = normalizeCssColor(node.style.backgroundColor);
          return bg && !isWhiteBackgroundNoise(bg) ? { color: bg } : false;
        },
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes), 0];
  },
});

const Subscript = Mark.create({
  name: 'subscript',
  excludes: 'superscript',
  parseHTML() {
    return [
      { tag: 'sub' },
      {
        style: 'vertical-align',
        getAttrs: value => (value === 'sub' ? null : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['sub', mergeAttributes(HTMLAttributes), 0];
  },
});

const Superscript = Mark.create({
  name: 'superscript',
  excludes: 'subscript',
  parseHTML() {
    return [
      { tag: 'sup' },
      {
        style: 'vertical-align',
        getAttrs: value => (value === 'super' ? null : false),
      },
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes), 0];
  },
});

const TextAlign = Extension.create({
  name: 'textAlign',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'tableCell', 'tableHeader'],
        attributes: {
          textAlign: {
            default: null,
            parseHTML: element => {
              const align = normalizeTextAlign(element.style.textAlign || element.getAttribute('align'));
              return align && align !== 'left' ? align : null;
            },
            renderHTML: attributes => {
              const align = normalizeTextAlign(attributes.textAlign);
              return align && align !== 'left' ? { style: `text-align: ${align}` } : {};
            },
          },
        },
      },
    ];
  },
});

function tableCellAttributes(parentAttrs: Attributes): Attributes {
  const attrs: Attributes = { ...parentAttrs };
  delete attrs.align;
  attrs.backgroundColor = {
    default: null,
    parseHTML: (element: HTMLElement) => {
      const bg = normalizeCssColor(element.style.backgroundColor || element.getAttribute('bgcolor'));
      return bg && !isWhiteBackgroundNoise(bg) ? bg : null;
    },
    renderHTML: (attributes: Record<string, unknown>) => {
      const bg = normalizeCssColor(typeof attributes.backgroundColor === 'string' ? attributes.backgroundColor : null);
      return bg && !isWhiteBackgroundNoise(bg) ? { style: `background-color: ${bg}` } : {};
    },
  };
  return attrs;
}

const TableScrollCue = Extension.create({
  name: 'tableScrollCue',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        view(editorView) {
          const observed = new Set<HTMLElement>();
          const updateWrapper = (wrapper: HTMLElement) => {
            const overflow = wrapper.scrollWidth - wrapper.clientWidth > 2;
            const left = overflow && wrapper.scrollLeft > 2;
            const right = overflow && wrapper.scrollLeft + wrapper.clientWidth < wrapper.scrollWidth - 2;
            const setBool = (name: string, on: boolean) => {
              if (on) {
                if (wrapper.getAttribute(name) !== 'true') wrapper.setAttribute(name, 'true');
              } else if (wrapper.hasAttribute(name)) {
                wrapper.removeAttribute(name);
              }
            };
            setBool('data-table-overflow', overflow);
            setBool('data-overflow-left', left);
            setBool('data-overflow-right', right);
          };
          const onScroll = (event: Event) => {
            if (event.currentTarget instanceof HTMLElement) updateWrapper(event.currentTarget);
          };
          const resizeObserver = typeof ResizeObserver === 'undefined'
            ? undefined
            : new ResizeObserver(entries => {
                for (const entry of entries) {
                  if (entry.target instanceof HTMLElement) updateWrapper(entry.target);
                }
              });
          const sync = () => {
            const current = new Set<HTMLElement>();
            editorView.dom.querySelectorAll<HTMLElement>('.tableWrapper').forEach(wrapper => {
              current.add(wrapper);
              if (!observed.has(wrapper)) {
                observed.add(wrapper);
                wrapper.addEventListener('scroll', onScroll, { passive: true });
                resizeObserver?.observe(wrapper);
              }
              updateWrapper(wrapper);
            });
            for (const wrapper of observed) {
              if (!current.has(wrapper)) {
                observed.delete(wrapper);
                wrapper.removeEventListener('scroll', onScroll);
                resizeObserver?.unobserve(wrapper);
              }
            }
          };
          sync();
          window.addEventListener('resize', sync);
          return {
            update: sync,
            destroy() {
              window.removeEventListener('resize', sync);
              resizeObserver?.disconnect();
              for (const wrapper of observed) wrapper.removeEventListener('scroll', onScroll);
              observed.clear();
            },
          };
        },
      }),
    ];
  },
});

export function editorExtensions() {
  return [
    StarterKit.configure({ link: false, orderedList: false, codeBlock: false, dropcursor: { width: 2, color: false, class: 'note-drop-line' } }),
    CodeBlockLowlight.extend({ addNodeView() { return ReactNodeViewRenderer(CodeBlockView); } }).configure({ lowlight: codeLowlight }),
    OrderedList.extend({ addAttributes() { const attrs: Attributes = this.parent?.() || {}; delete attrs.type; return attrs; } }),
    Link.extend({ addAttributes() { return { href: { default: null, parseHTML: element => linkHref(element.getAttribute('href') ?? '') }, title: { default: null } }; } })
      .configure({ openOnClick: false, protocols: ['https', 'http', 'mailto', 'tel'], defaultProtocol: 'https', isAllowedUri: url => linkHref(url) !== null, HTMLAttributes: { rel: 'noopener noreferrer' } }),
    TextStyle,
    Highlight,
    Subscript,
    Superscript,
    TextAlign,
    TaskList, TaskItem.configure({ nested: true, a11y: { checkboxLabel: node => docmostI18n.t('Task item checkbox: {{text}}', { text: node.firstChild?.textContent || docmostI18n.t('Empty item') }) } }),
    Table.configure({ resizable: true, cellMinWidth: 96 }), TableRow,
    TableCell.extend({ addAttributes() { return tableCellAttributes(this.parent?.() || {}); } }),
    TableHeader.extend({ addAttributes() { return tableCellAttributes(this.parent?.() || {}); } }),
    TableScrollCue,
    Attachment.extend({
      addAttributes() { return { fileId: { default: null }, title: { default: '' }, alt: { default: '' } }; },
      addNodeView() {
        this.editor.isInitialized = true;
        return ReactNodeViewRenderer(this.options.view, { stopEvent: stopMediaNodeEvent });
      },
    }).configure({ view: AttachmentView }),
    Image.extend({
      addAttributes() {
        return {
          fileId: { default: null },
          title: { default: '' },
          alt: { default: '' },
          size: {
            default: null,
            parseHTML: element => normalizeImageSize(element.getAttribute('data-size')),
            renderHTML: attributes => {
              const size = normalizeImageSize(attributes.size);
              return size ? { 'data-size': size } : {};
            },
          },
        };
      },
      addNodeView() { return ReactNodeViewRenderer(ImageView, { stopEvent: stopMediaNodeEvent }); },
    }).configure({ allowBase64: false }),
    Callout.configure({ view: CalloutView }), PageBreak,
    diagram('drawio', DrawioView), diagram('excalidraw', ExcalidrawView), diagram('mermaid', MermaidView), NoteLink,
    formula('inlineMath'), formula('blockMath'), unknownContent(UNKNOWN_BLOCK), unknownContent(UNKNOWN_INLINE),
  ];
}
