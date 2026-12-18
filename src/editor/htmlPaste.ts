const CSS_NAMED_COLORS: ReadonlySet<string> = new Set([
  'aliceblue', 'antiquewhite', 'aqua', 'aquamarine', 'azure', 'beige', 'bisque', 'black', 'blanchedalmond',
  'blue', 'blueviolet', 'brown', 'burlywood', 'cadetblue', 'chartreuse', 'chocolate', 'coral', 'cornflowerblue',
  'cornsilk', 'crimson', 'cyan', 'darkblue', 'darkcyan', 'darkgoldenrod', 'darkgray', 'darkgreen', 'darkgrey',
  'darkkhaki', 'darkmagenta', 'darkolivegreen', 'darkorange', 'darkorchid', 'darkred', 'darksalmon',
  'darkseagreen', 'darkslateblue', 'darkslategray', 'darkslategrey', 'darkturquoise', 'darkviolet', 'deeppink',
  'deepskyblue', 'dimgray', 'dimgrey', 'dodgerblue', 'firebrick', 'floralwhite', 'forestgreen', 'fuchsia',
  'gainsboro', 'ghostwhite', 'gold', 'goldenrod', 'gray', 'green', 'greenyellow', 'grey', 'honeydew', 'hotpink',
  'indianred', 'indigo', 'ivory', 'khaki', 'lavender', 'lavenderblush', 'lawngreen', 'lemonchiffon', 'lightblue',
  'lightcoral', 'lightcyan', 'lightgoldenrodyellow', 'lightgray', 'lightgreen', 'lightgrey', 'lightpink',
  'lightsalmon', 'lightseagreen', 'lightskyblue', 'lightslategray', 'lightslategrey', 'lightsteelblue',
  'lightyellow', 'lime', 'limegreen', 'linen', 'magenta', 'maroon', 'mediumaquamarine', 'mediumblue',
  'mediumorchid', 'mediumpurple', 'mediumseagreen', 'mediumslateblue', 'mediumspringgreen', 'mediumturquoise',
  'mediumvioletred', 'midnightblue', 'mintcream', 'mistyrose', 'moccasin', 'navajowhite', 'navy', 'oldlace',
  'olive', 'olivedrab', 'orange', 'orangered', 'orchid', 'palegoldenrod', 'palegreen', 'paleturquoise',
  'palevioletred', 'papayawhip', 'peachpuff', 'peru', 'pink', 'plum', 'powderblue', 'purple', 'rebeccapurple',
  'red', 'rosybrown', 'royalblue', 'saddlebrown', 'salmon', 'sandybrown', 'seagreen', 'seashell', 'sienna',
  'silver', 'skyblue', 'slateblue', 'slategray', 'slategrey', 'snow', 'springgreen', 'steelblue', 'tan', 'teal',
  'thistle', 'tomato', 'turquoise', 'violet', 'wheat', 'white', 'whitesmoke', 'yellow', 'yellowgreen',
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX3_RE = /^#([0-9a-f]{3})$/i;
const HEX4_RE = /^#([0-9a-f]{4})$/i;
const HEX6_RE = /^#([0-9a-f]{6})$/i;
const HEX8_RE = /^#([0-9a-f]{8})$/i;
const RGB_COMMA_RE = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*,\s*(\d*\.?\d+%?))?\s*\)$/i;
const RGB_SPACE_RE = /^rgba?\(\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})(?:\s*\/\s*(\d*\.?\d+%?))?\s*\)$/i;
const MONOSPACE_RE = /\b(monospace|courier|consolas|menlo|monaco|jetbrains|fira\s*code|sf\s*mono|source\s*code)\b/i;

function toHexByte(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
}

function parseAlpha(raw: string | undefined): number {
  if (!raw) return 1;
  const trimmed = raw.trim();
  if (trimmed.endsWith('%')) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? Math.max(0, Math.min(1, pct / 100)) : 1;
  }
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? Math.max(0, Math.min(1, num)) : 1;
}

export function normalizeCssColor(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s*!important\s*$/i, '').trim();
  if (!cleaned || cleaned.length > 64) return null;
  if (/[;{}'"\\<>]/.test(cleaned)) return null;
  const lower = cleaned.toLowerCase();
  if (
    lower === 'transparent' ||
    lower === 'inherit' ||
    lower === 'initial' ||
    lower === 'unset' ||
    lower === 'revert' ||
    lower === 'currentcolor' ||
    lower === 'none' ||
    lower === 'auto' ||
    lower === 'windowtext' ||
    lower.includes('var(') ||
    lower.includes('url(') ||
    lower.includes('expression(')
  ) {
    return null;
  }

  const hex3 = HEX3_RE.exec(cleaned);
  if (hex3) {
    const [r, g, b] = hex3[1];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const hex6 = HEX6_RE.exec(cleaned);
  if (hex6) {
    return `#${hex6[1].toLowerCase()}`;
  }
  const hex4 = HEX4_RE.exec(cleaned);
  if (hex4) {
    const [r, g, b, a] = hex4[1];
    const alpha = Number.parseInt(`${a}${a}`, 16) / 255;
    if (alpha <= 0.01) return null;
    if (alpha >= 0.999) return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
    return `rgba(${Number.parseInt(`${r}${r}`, 16)}, ${Number.parseInt(`${g}${g}`, 16)}, ${Number.parseInt(`${b}${b}`, 16)}, ${Number(alpha.toFixed(2))})`;
  }
  const hex8 = HEX8_RE.exec(cleaned);
  if (hex8) {
    const h = hex8[1];
    const alpha = Number.parseInt(h.slice(6, 8), 16) / 255;
    if (alpha <= 0.01) return null;
    if (alpha >= 0.999) return `#${h.slice(0, 6).toLowerCase()}`;
    return `rgba(${Number.parseInt(h.slice(0, 2), 16)}, ${Number.parseInt(h.slice(2, 4), 16)}, ${Number.parseInt(h.slice(4, 6), 16)}, ${Number(alpha.toFixed(2))})`;
  }

  const rgbMatch = RGB_COMMA_RE.exec(cleaned) ?? RGB_SPACE_RE.exec(cleaned);
  if (rgbMatch) {
    const r = Number.parseInt(rgbMatch[1], 10);
    const g = Number.parseInt(rgbMatch[2], 10);
    const b = Number.parseInt(rgbMatch[3], 10);
    if (r > 255 || g > 255 || b > 255) return null;
    const alpha = parseAlpha(rgbMatch[4]);
    if (alpha <= 0.01) return null;
    if (alpha >= 0.999) return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(2))})`;
  }

  if (CSS_NAMED_COLORS.has(lower)) {
    return lower;
  }

  return null;
}

export function normalizeTextAlign(raw: string | null | undefined): 'left' | 'center' | 'right' | 'justify' | null {
  if (!raw) return null;
  const lower = raw.trim().replace(/\s*!important\s*$/i, '').trim().toLowerCase();
  switch (lower) {
    case 'left':
    case 'start':
      return 'left';
    case 'center':
    case '-webkit-center':
    case '-moz-center':
      return 'center';
    case 'right':
    case 'end':
    case '-webkit-right':
    case '-moz-right':
      return 'right';
    case 'justify':
      return 'justify';
    default:
      return null;
  }
}

export function isWhiteBackgroundNoise(color: string | null): boolean {
  if (!color) return true;
  const lower = color.toLowerCase();
  return lower === '#ffffff' || lower === 'white' || lower === 'rgba(255, 255, 255, 1)';
}

export function isSafeExternalHref(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /[\u0000-\u001f]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'https:' && protocol !== 'http:' && protocol !== 'mailto:' && protocol !== 'tel:') return null;
    if (parsed.username || parsed.password) return null;
    if ((protocol === 'https:' || protocol === 'http:') && !parsed.hostname) return null;
    return trimmed;
  } catch {
    return null;
  }
}

function parseInlineStyleMap(styleAttr: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!styleAttr) return map;
  for (const decl of styleAttr.split(';')) {
    const colon = decl.indexOf(':');
    if (colon <= 0) continue;
    const key = decl.slice(0, colon).trim().toLowerCase();
    const value = decl.slice(colon + 1).trim();
    if (key && value) map.set(key, value);
  }
  return map;
}

function extractColorFromBackgroundShorthand(raw: string | undefined): string | null {
  if (!raw) return null;
  const direct = normalizeCssColor(raw);
  if (direct) return direct;
  const tokens = raw.match(/rgba?\([^)]*\)|#[0-9a-f]{3,8}\b|[a-z]+/gi) ?? [];
  for (const token of tokens) {
    const color = normalizeCssColor(token);
    if (color) return color;
  }
  return null;
}

function unwrapElement(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) {
    parent.insertBefore(el.firstChild, el);
  }
  parent.removeChild(el);
}

function wrapChildrenWithTag(doc: Document, el: Element, tagName: string, attrs?: Record<string, string>): void {
  const wrapper = doc.createElement(tagName);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      wrapper.setAttribute(k, v);
    }
  }
  while (el.firstChild) {
    wrapper.appendChild(el.firstChild);
  }
  el.appendChild(wrapper);
}

const BLOCK_TAG_NAMES = new Set([
  'ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT',
  'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'HEADER', 'HGROUP', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'TABLE', 'UL',
]);

function hasBlockChild(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (BLOCK_TAG_NAMES.has(child.tagName)) return true;
  }
  return false;
}

function isBoldWeight(weight: string | undefined): boolean {
  if (!weight) return false;
  const lower = weight.trim().toLowerCase();
  if (lower === 'bold' || lower === 'bolder') return true;
  const num = Number.parseInt(lower, 10);
  return Number.isFinite(num) && num >= 600;
}

function isNormalWeight(weight: string | undefined): boolean {
  if (!weight) return false;
  const lower = weight.trim().toLowerCase();
  if (lower === 'normal' || lower === 'lighter') return true;
  const num = Number.parseInt(lower, 10);
  return Number.isFinite(num) && num < 500;
}

export function normalizePastedHtml(html: string, onDroppedImages?: (count: number) => void): string {
  if (!html || typeof DOMParser === 'undefined') return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const { body } = doc;
  if (!body) return html;

  // 1. Strip non-content and unsafe executable/metadata elements.
  for (const el of Array.from(body.querySelectorAll('script, style, meta, link, title, head, noscript, template, iframe, object, embed, xml'))) {
    el.remove();
  }
  for (const el of Array.from(body.querySelectorAll('svg'))) {
    if (!el.closest('[data-type="mermaid"], [data-type="drawio"], [data-type="excalidraw"]')) {
      el.remove();
    }
  }

  // 2. Unwrap Google Docs' outer <b style="font-weight:normal"> wrapper so pasted docs do not turn entirely bold.
  for (const b of Array.from(body.querySelectorAll('b, strong'))) {
    const styles = parseInlineStyleMap(b.getAttribute('style'));
    const id = b.getAttribute('id') ?? '';
    if (id.startsWith('docs-internal-guid-') || isNormalWeight(styles.get('font-weight'))) {
      unwrapElement(b);
    }
  }

  // 3. Convert legacy <font> tags to styled <span> elements.
  for (const font of Array.from(body.querySelectorAll('font'))) {
    const span = doc.createElement('span');
    const styleParts: string[] = [];
    const existingStyle = font.getAttribute('style');
    if (existingStyle) styleParts.push(existingStyle);
    const colorAttr = normalizeCssColor(font.getAttribute('color'));
    if (colorAttr) styleParts.push(`color: ${colorAttr}`);
    const face = font.getAttribute('face');
    if (face && MONOSPACE_RE.test(face)) styleParts.push(`font-family: ${face}`);
    if (styleParts.length > 0) span.setAttribute('style', styleParts.join('; '));
    while (font.firstChild) span.appendChild(font.firstChild);
    font.replaceWith(span);
  }

  // 4. Sanitize links & images so pasted web content never violates KMS RichDocumentReader persistence rules.
  for (const link of Array.from(body.querySelectorAll('a'))) {
    if (link.hasAttribute('data-note-id')) continue;
    const safeHref = isSafeExternalHref(link.getAttribute('href'));
    if (!safeHref) {
      unwrapElement(link);
    } else {
      link.setAttribute('href', safeHref);
    }
  }
  let droppedImages = 0;
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const fileId = img.getAttribute('fileid') ?? img.getAttribute('data-file-id') ?? '';
    if (!UUID_RE.test(fileId.trim())) {
      img.remove();
      droppedImages++;
    }
  }
  if (droppedImages) onDroppedImages?.(droppedImages);

  // 5. Propagate row background shading down to table cells and normalize cell alignment/background.
  for (const tr of Array.from(body.querySelectorAll('tr'))) {
    const trStyles = parseInlineStyleMap(tr.getAttribute('style'));
    const trBg = extractColorFromBackgroundShorthand(trStyles.get('background-color') ?? trStyles.get('background'))
      ?? normalizeCssColor(tr.getAttribute('bgcolor'));
    if (trBg && !isWhiteBackgroundNoise(trBg)) {
      for (const cell of Array.from(tr.children)) {
        if (cell.tagName !== 'TD' && cell.tagName !== 'TH') continue;
        const cellStyles = parseInlineStyleMap(cell.getAttribute('style'));
        if (!cellStyles.has('background-color') && !cellStyles.has('background') && !cell.hasAttribute('bgcolor')) {
          cellStyles.set('background-color', trBg);
          cell.setAttribute('style', Array.from(cellStyles.entries()).map(([k, v]) => `${k}: ${v}`).join('; '));
        }
      }
    }
    tr.removeAttribute('bgcolor');
    tr.removeAttribute('style');
  }

  for (const cell of Array.from(body.querySelectorAll('td, th'))) {
    const styles = parseInlineStyleMap(cell.getAttribute('style'));
    const align = normalizeTextAlign(styles.get('text-align') ?? cell.getAttribute('align'));
    const bg = extractColorFromBackgroundShorthand(styles.get('background-color') ?? styles.get('background'))
      ?? normalizeCssColor(cell.getAttribute('bgcolor'));
    const nextStyles: string[] = [];
    if (align && align !== 'left') nextStyles.push(`text-align: ${align}`);
    if (bg && !isWhiteBackgroundNoise(bg)) nextStyles.push(`background-color: ${bg}`);
    if (nextStyles.length > 0) {
      cell.setAttribute('style', nextStyles.join('; '));
    } else {
      cell.removeAttribute('style');
    }
    cell.removeAttribute('align');
    cell.removeAttribute('bgcolor');
    cell.removeAttribute('width');
  }

  // 6. Normalize block alignment on headings, paragraphs, and inline-only styled <div>s.
  for (const block of Array.from(body.querySelectorAll('p, h1, h2, h3, h4, h5, h6, div'))) {
    if (block.tagName === 'DIV' && block.hasAttribute('data-type')) continue;
    const styles = parseInlineStyleMap(block.getAttribute('style'));
    const align = normalizeTextAlign(styles.get('text-align') ?? block.getAttribute('align'));
    const color = normalizeCssColor(styles.get('color'));
    const bg = extractColorFromBackgroundShorthand(styles.get('background-color') ?? styles.get('background'));

    // If a block carries inline color/background, move those inline styles onto a child span so ProseMirror marks capture them.
    if (!hasBlockChild(block) && block.childNodes.length > 0) {
      if (bg && !isWhiteBackgroundNoise(bg)) {
        wrapChildrenWithTag(doc, block, 'mark', { 'data-color': bg, style: `background-color: ${bg}` });
      }
      if (color) {
        wrapChildrenWithTag(doc, block, 'span', { style: `color: ${color}` });
      }
    }

    if (block.tagName === 'DIV' && !hasBlockChild(block) && !block.closest('pre')) {
      const p = doc.createElement('p');
      if (align && align !== 'left') p.setAttribute('style', `text-align: ${align}`);
      while (block.firstChild) p.appendChild(block.firstChild);
      block.replaceWith(p);
    } else {
      if (align && align !== 'left') {
        block.setAttribute('style', `text-align: ${align}`);
      } else {
        block.removeAttribute('style');
      }
      block.removeAttribute('align');
    }
  }

  // 7. Normalize inline styles on <span> and <mark> into semantic tags + clean color/highlight attributes.
  for (const mark of Array.from(body.querySelectorAll('mark'))) {
    const styles = parseInlineStyleMap(mark.getAttribute('style'));
    const bg = normalizeCssColor(mark.getAttribute('data-color'))
      ?? extractColorFromBackgroundShorthand(styles.get('background-color') ?? styles.get('background'));
    const textColor = normalizeCssColor(styles.get('color'));
    if (bg) {
      mark.setAttribute('data-color', bg);
      mark.setAttribute('style', `background-color: ${bg}`);
    } else {
      mark.removeAttribute('data-color');
      mark.removeAttribute('style');
    }
    if (textColor) {
      wrapChildrenWithTag(doc, mark, 'span', { style: `color: ${textColor}` });
    }
  }

  for (const span of Array.from(body.querySelectorAll('span')).reverse()) {
    const styles = parseInlineStyleMap(span.getAttribute('style'));
    if (styles.size === 0) continue;

    const bold = isBoldWeight(styles.get('font-weight'));
    const italic = /\b(italic|oblique)\b/i.test(styles.get('font-style') ?? '');
    const decoration = `${styles.get('text-decoration') ?? ''} ${styles.get('text-decoration-line') ?? ''}`.toLowerCase();
    const underline = decoration.includes('underline');
    const strike = decoration.includes('line-through');
    const vAlign = (styles.get('vertical-align') ?? '').trim().toLowerCase();
    const isSup = vAlign === 'super';
    const isSub = vAlign === 'sub';
    const isMono = !span.closest('pre, code') && MONOSPACE_RE.test(styles.get('font-family') ?? '');
    const color = normalizeCssColor(styles.get('color'));
    const bg = extractColorFromBackgroundShorthand(styles.get('background-color') ?? styles.get('background'));
    const hasHighlight = Boolean(bg && !isWhiteBackgroundNoise(bg));

    if (isMono) wrapChildrenWithTag(doc, span, 'code');
    if (isSub) wrapChildrenWithTag(doc, span, 'sub');
    if (isSup) wrapChildrenWithTag(doc, span, 'sup');
    if (strike) wrapChildrenWithTag(doc, span, 's');
    if (underline) wrapChildrenWithTag(doc, span, 'u');
    if (italic) wrapChildrenWithTag(doc, span, 'em');
    if (bold) wrapChildrenWithTag(doc, span, 'strong');
    if (hasHighlight && bg) {
      wrapChildrenWithTag(doc, span, 'mark', { 'data-color': bg, style: `background-color: ${bg}` });
    }

    if (color) {
      span.setAttribute('style', `color: ${color}`);
    } else {
      unwrapElement(span);
    }
  }

  for (const span of Array.from(body.querySelectorAll('span')).reverse()) {
    if (!span.getAttribute('style')) {
      unwrapElement(span);
    }
  }

  return body.innerHTML;
}
