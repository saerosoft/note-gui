import type { JSONContent } from '@tiptap/core';
import { drawMath, loadMath } from '../editor/math';
import { heldSource, UNKNOWN_BLOCK, UNKNOWN_INLINE } from '../editor/unknownContent';

const latexOf = (node: JSONContent) => String(node.attrs?.latex ?? '').trim();
const hasMath = (node: JSONContent): boolean => node.type === 'inlineMath' || node.type === 'blockMath' || Boolean(node.content?.some(hasMath));

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function sanitizeExportHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^(?:https?:|mailto:)/i.test(trimmed)) return trimmed;
  return null;
}

function sanitizeFileBaseName(title: string): string {
  const cleaned = title
    .trim()
    .replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-')
    .replace(/\s+/g, ' ')
    .slice(0, 80);
  return cleaned || 'untitled-note';
}

function inlineToMarkdown(nodes?: JSONContent[]): string {
  if (!nodes?.length) return '';
  return nodes.map(node => {
    if (node.type === 'hardBreak') return '  \n';
    if (node.type === 'inlineMath') return latexOf(node) ? `$${latexOf(node)}$` : '';
    if (node.type === UNKNOWN_INLINE) return heldSource(node.attrs?.json).text;
    if (node.type === 'text') {
      let text = node.text ?? '';
      const marks = node.marks ?? [];
      for (const mark of marks) {
        if (mark.type === 'code') text = `\`${text.replaceAll('`', '\\`')}\``;
        else if (mark.type === 'bold') text = `**${text}**`;
        else if (mark.type === 'italic') text = `*${text}*`;
        else if (mark.type === 'strike') text = `~~${text}~~`;
        else if (mark.type === 'link') {
          const href = sanitizeExportHref(mark.attrs?.href);
          if (href) text = `[${text}](${href})`;
        }
      }
      return text;
    }
    return inlineToMarkdown(node.content);
  }).join('');
}

function blockToMarkdown(node: JSONContent, indent = ''): string {
  switch (node.type) {
    case 'paragraph':
      return `${indent}${inlineToMarkdown(node.content)}`;
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `${'#'.repeat(level)} ${inlineToMarkdown(node.content)}`;
    }
    case 'bulletList':
      return (node.content ?? []).map(item => {
        const inner = (item.content ?? []).map((child, idx) =>
          idx === 0 ? `- ${blockToMarkdown(child)}` : blockToMarkdown(child, '  '),
        ).join('\n');
        return `${indent}${inner}`;
      }).join('\n');
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1);
      return (node.content ?? []).map((item, i) => {
        const inner = (item.content ?? []).map((child, idx) =>
          idx === 0 ? `${start + i}. ${blockToMarkdown(child)}` : blockToMarkdown(child, '   '),
        ).join('\n');
        return `${indent}${inner}`;
      }).join('\n');
    }
    case 'taskList':
      return (node.content ?? []).map(item => {
        const checked = item.attrs?.checked ? 'x' : ' ';
        const inner = (item.content ?? []).map((child, idx) =>
          idx === 0 ? `- [${checked}] ${blockToMarkdown(child)}` : blockToMarkdown(child, '  '),
        ).join('\n');
        return `${indent}${inner}`;
      }).join('\n');
    case 'blockquote':
    case 'callout':
      return (node.content ?? [])
        .map(child => blockToMarkdown(child).split('\n').map(line => `> ${line}`).join('\n'))
        .join('\n>\n');
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map(c => c.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    case 'horizontalRule':
      return '---';
    case 'table': {
      const rows = (node.content ?? []).filter(r => r.type === 'tableRow');
      if (!rows.length) return '';
      const lines = rows.map(row => {
        const cells = (row.content ?? []).map(cell =>
          (cell.content ?? []).map(c => blockToMarkdown(c)).join(' ').replaceAll('|', '\\|').replaceAll('\n', ' '),
        );
        return `| ${cells.join(' | ')} |`;
      });
      const colCount = rows[0].content?.length ?? 1;
      lines.splice(1, 0, `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
      return lines.join('\n');
    }
    case 'attachment': {
      const name = String(node.attrs?.title || node.attrs?.fileName || 'attachment');
      return `[Attachment: ${name}]`;
    }
    case 'image': {
      const alt = String(node.attrs?.alt || node.attrs?.title || 'image');
      return `![${alt}]()`;
    }
    case 'mermaid': {
      const source = typeof node.attrs?.source === 'string' ? node.attrs.source : '';
      return source ? `\`\`\`mermaid\n${source}\n\`\`\`` : '[Mermaid diagram]';
    }
    case 'blockMath':
      return latexOf(node) ? `$$\n${latexOf(node)}\n$$` : '';
    case UNKNOWN_BLOCK: {
      const { text, json } = heldSource(node.attrs?.json);
      return `\`\`\`\n${text || json}\n\`\`\``;
    }
    case 'excalidraw':
      return '[Excalidraw drawing]';
    case 'drawio':
      return '[Draw.io diagram]';
    default:
      return (node.content ?? []).map(child => blockToMarkdown(child, indent)).filter(Boolean).join('\n\n');
  }
}

function resolveExportHeading(title: string, fallbackTitle = 'Untitled'): string {
  return title.trim() || fallbackTitle.trim() || 'Untitled';
}

export function noteToMarkdown(title: string, doc: JSONContent, fallbackTitle = 'Untitled'): string {
  const heading = `# ${resolveExportHeading(title, fallbackTitle)}\n\n`;
  const body = (doc.content ?? []).map(node => blockToMarkdown(node)).join('\n\n').trim();
  return `${heading}${body}\n`;
}

/** MathML needs no fonts or styles, so the file can be read anywhere. */
function mathToHtml(node: JSONContent, display: boolean): string {
  return drawMath(latexOf(node), display, 'mathml') ?? `<code>${escapeHtml(latexOf(node))}</code>`;
}

function inlineToHtml(nodes?: JSONContent[]): string {
  if (!nodes?.length) return '';
  return nodes.map(node => {
    if (node.type === 'hardBreak') return '<br />';
    if (node.type === 'inlineMath') return mathToHtml(node, false);
    if (node.type === UNKNOWN_INLINE) return escapeHtml(heldSource(node.attrs?.json).text);
    if (node.type === 'text') {
      let html = escapeHtml(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'code') html = `<code>${html}</code>`;
        else if (mark.type === 'bold') html = `<strong>${html}</strong>`;
        else if (mark.type === 'italic') html = `<em>${html}</em>`;
        else if (mark.type === 'underline') html = `<u>${html}</u>`;
        else if (mark.type === 'strike') html = `<del>${html}</del>`;
        else if (mark.type === 'link') {
          const href = sanitizeExportHref(mark.attrs?.href);
          if (href) html = `<a href="${escapeHtml(href)}" rel="noopener noreferrer">${html}</a>`;
        }
      }
      return html;
    }
    return inlineToHtml(node.content);
  }).join('');
}

function blockToHtml(node: JSONContent): string {
  switch (node.type) {
    case 'paragraph':
      return `<p>${inlineToHtml(node.content) || '&nbsp;'}</p>`;
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `<h${level}>${inlineToHtml(node.content)}</h${level}>`;
    }
    case 'bulletList':
      return `<ul>${(node.content ?? []).map(li => `<li>${(li.content ?? []).map(blockToHtml).join('')}</li>`).join('')}</ul>`;
    case 'orderedList':
      return `<ol>${(node.content ?? []).map(li => `<li>${(li.content ?? []).map(blockToHtml).join('')}</li>`).join('')}</ol>`;
    case 'taskList':
      return `<ul class="task-list">${(node.content ?? []).map(li => `<li class="task-item"><input type="checkbox" disabled ${li.attrs?.checked ? 'checked' : ''} /> <span>${(li.content ?? []).map(blockToHtml).join('')}</span></li>`).join('')}</ul>`;
    case 'blockquote':
    case 'callout':
      return `<blockquote>${(node.content ?? []).map(blockToHtml).join('')}</blockquote>`;
    case 'codeBlock': {
      const code = (node.content ?? []).map(c => c.text ?? '').join('');
      return `<pre><code>${escapeHtml(code)}</code></pre>`;
    }
    case 'horizontalRule':
      return '<hr />';
    case 'table':
      return `<table>${(node.content ?? []).map(row => `<tr>${(row.content ?? []).map(cell => {
        const tag = cell.type === 'tableHeader' ? 'th' : 'td';
        return `<${tag}>${(cell.content ?? []).map(blockToHtml).join('')}</${tag}>`;
      }).join('')}</tr>`).join('')}</table>`;
    case 'attachment': {
      const name = escapeHtml(String(node.attrs?.title || node.attrs?.fileName || 'attachment'));
      return `<div class="attachment">📎 ${name}</div>`;
    }
    case 'mermaid': {
      const source = typeof node.attrs?.source === 'string' ? node.attrs.source : '';
      return source ? `<pre><code>${escapeHtml(source)}</code></pre>` : '<div class="attachment">Mermaid diagram</div>';
    }
    case 'blockMath':
      return `<div class="formula">${mathToHtml(node, true)}</div>`;
    case UNKNOWN_BLOCK: {
      const { text, json } = heldSource(node.attrs?.json);
      return `<pre><code>${escapeHtml(text || json)}</code></pre>`;
    }
    case 'excalidraw':
      return '<div class="attachment">Excalidraw drawing</div>';
    case 'drawio':
      return '<div class="attachment">Draw.io diagram</div>';
    default:
      return (node.content ?? []).map(blockToHtml).join('\n');
  }
}

export function noteToHtmlDocument(title: string, doc: JSONContent, fallbackTitle = 'Untitled'): string {
  const safeTitle = escapeHtml(resolveExportHeading(title, fallbackTitle));
  const body = (doc.content ?? []).map(blockToHtml).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body { max-width: 820px; margin: 36px auto; padding: 0 24px; font-family: -apple-system, BlinkMacSystemFont, "Pretendard", system-ui, sans-serif; line-height: 1.65; color: #191918; }
  h1, h2, h3 { line-height: 1.3; margin-top: 1.2em; }
  pre { background: #f6f6f4; border: 1px solid #e5e5e0; border-radius: 8px; padding: 12px 14px; overflow-x: auto; font-size: 13px; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f0ec; padding: 0.1em 0.35em; border-radius: 4px; }
  pre code { background: transparent; padding: 0; }
  blockquote { margin: 1em 0; padding: 8px 14px; border-left: 3px solid #cbd5e1; background: #f8fafc; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #e2e8f0; padding: 6px 10px; text-align: left; }
  th { background: #f8fafc; font-weight: 600; }
  .task-list { list-style: none; padding-left: 0; }
  .task-item { display: flex; align-items: baseline; gap: 8px; }
  .task-item p { margin: 0.2em 0; }
  .formula { margin: 1em 0; overflow-x: auto; text-align: center; }
  .attachment { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 12px; margin: 0.7em 0; background: #fafaf9; font-size: 14px; }
  @media print { body { margin: 0; max-width: none; } }
</style>
</head>
<body>
<h1>${safeTitle}</h1>
${body}
</body>
</html>`;
}

export function exportNoteMarkdown(title: string, doc: JSONContent, fallbackTitle?: string): void {
  downloadNoteFile(`${sanitizeFileBaseName(title)}.md`, noteToMarkdown(title, doc, fallbackTitle), 'text/markdown;charset=utf-8');
}

export async function exportNoteHtml(title: string, doc: JSONContent, fallbackTitle?: string): Promise<void> {
  // A formula that cannot be drawn is written down as its source.
  if (hasMath(doc)) await loadMath().catch(() => {});
  downloadNoteFile(`${sanitizeFileBaseName(title)}.html`, noteToHtmlDocument(title, doc, fallbackTitle), 'text/html;charset=utf-8');
}

function downloadNoteFile(fileName: string, content: string, mimeType: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
