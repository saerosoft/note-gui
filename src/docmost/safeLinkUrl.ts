import { sanitizeUrl } from '@braintree/sanitize-url';

const allowedScheme = /^(?:https?|mailto|tel):/i;

/**
 * The link rule the editor stores: http, https, mailto, tel, a site-relative path with one leading slash,
 * or a same-document anchor. A scheme-less host (`example.com/path`) becomes `https://example.com/path`.
 * Other schemes, protocol-relative `//host` links and URLs with credentials are refused (null).
 */
export function linkHref(value: string): string | null {
  const input = value.trim();
  if (!input || /[\u0000-\u001f\u007f\s]/.test(input)) return null;
  if (input.startsWith('#')) return input;
  if (/^[/\\]{2}/.test(input) || input.startsWith('\\')) return null;
  if (input.startsWith('/')) return input;
  if (/^[a-z][\w+.-]*:/i.test(input) && !allowedScheme.test(input)) return null;
  try {
    const url = new URL(allowedScheme.test(input) ? input : `https://${input}`);
    if (!['http:', 'https:', 'mailto:', 'tel:'].includes(url.protocol) || url.username || url.password) return null;
    if ((url.protocol === 'http:' || url.protocol === 'https:') && (!url.hostname || /^\.+$/.test(url.hostname))) return null;
    const safe = sanitizeUrl(url.href);
    return safe === 'about:blank' ? null : safe;
  } catch { return null; }
}

/** A link the editor may open in a new tab: the stored rule, limited to absolute web, mail and phone links. */
export function safeLinkUrl(value: string): string | null {
  const href = linkHref(value);
  return href && allowedScheme.test(href) ? href : null;
}
