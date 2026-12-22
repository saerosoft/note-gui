import type { Editor } from '@tiptap/core';
import type { MouseEvent as ReactMouseEvent } from 'react';

export const IMAGE_SIZE_PRESETS = ['large', 'medium', 'small', 'full'] as const;
export type ImageSizePreset = (typeof IMAGE_SIZE_PRESETS)[number];

export const IMAGE_SIZE_WIDTHS: Record<ImageSizePreset, string> = {
  large: '75%',
  medium: '50%',
  small: '25%',
  full: '100%',
};

export const IMAGE_SIZE_LABELS: Record<ImageSizePreset, string> = {
  large: 'Large',
  medium: 'Medium',
  small: 'Small',
  full: 'Full width',
};

export function normalizeImageSize(value: unknown): ImageSizePreset | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return (IMAGE_SIZE_PRESETS as readonly string[]).includes(trimmed)
    ? (trimmed as ImageSizePreset)
    : null;
}

const PASS_THROUGH_MEDIA_EVENTS = new Set([
  'dragstart',
  'drag',
  'dragenter',
  'dragover',
  'dragleave',
  'dragend',
  'drop',
  'copy',
  'cut',
  'paste',
]);

/**
 * Keeps ProseMirror from focusing the editor or taking over pointer/mouse/touch taps inside
 * embedded image and attachment node views, while preserving drag-and-drop and clipboard events.
 */
export function stopMediaNodeEvent({ event }: { event: Event }): boolean {
  if (PASS_THROUGH_MEDIA_EVENTS.has(event.type)) return false;
  if (event.type === 'mousedown' && 'button' in event && (event as MouseEvent).button === 0) {
    event.preventDefault();
  }
  return true;
}

/**
 * Prevents the browser's default mousedown focus transfer to the ancestor contenteditable
 * .ProseMirror container before click fires, without interfering with native scroll or click.
 */
export function preventMediaMouseDown(event: ReactMouseEvent<HTMLElement>): void {
  if (event.button !== 0) return;
  event.preventDefault();
}

/**
 * Blurs active editable focus (body/title editor or text inputs) on an actual media tap so an
 * already-open soft keyboard dismisses, while preserving keyboard focus on non-editable controls.
 */
export function blurActiveEditableFocus(editor: Editor): void {
  if (editor.isDestroyed) return;
  const dom = editor.view.dom;
  const active = dom.ownerDocument.activeElement;
  if (!(active instanceof HTMLElement)) return;
  const editable = active === dom
    || active.isContentEditable
    || active.getAttribute('contenteditable') === 'true'
    || active.tagName === 'INPUT'
    || active.tagName === 'TEXTAREA';
  if (editable) active.blur();
}

/**
 * Computes a single clamped `top` offset (px relative to blockRect.top) keeping the image size
 * toolbar inside the visible slice of the image (never below the image over an adjacent attachment
 * when it fits inside), or flipped above/below for short banners and thin peeking slivers.
 */
export function computeClampedToolbarTop(
  blockRect: Pick<DOMRectReadOnly, 'top' | 'bottom' | 'height'>,
  visibleTop: number,
  visibleBottom: number,
  toolbarHeight = 0,
): number | null {
  const h = toolbarHeight > 0 ? toolbarHeight : 44;
  if (blockRect.height <= 0 || visibleBottom <= visibleTop) return null;
  const inset = 8;
  const gap = 6;
  const visTop = Math.max(blockRect.top, visibleTop);
  const visBottom = Math.min(blockRect.bottom, visibleBottom);
  if (visBottom <= visTop) {
    return Math.round(blockRect.bottom <= visibleBottom ? Math.max(inset, blockRect.height - inset - h) : inset);
  }
  if (visBottom - visTop >= h + inset * 2) {
    const maxTop = Math.max(inset, blockRect.height - inset - h);
    return Math.round(Math.max(inset, Math.min(visBottom - inset - h - blockRect.top, maxTop)));
  }
  if (blockRect.top - gap - h >= visibleTop) return Math.round(-gap - h);
  if (blockRect.bottom + gap + h <= visibleBottom) return Math.round(blockRect.height + gap);
  const clampedY = Math.max(visibleTop + 4, Math.min(visBottom - h - 4, visibleBottom - h - 4));
  return Math.round(clampedY - blockRect.top);
}

/**
 * Measures the visible clip bounds from visualViewport, scrolling/clipping ancestors, and any
 * sticky/fixed or ARIA toolbar sibling docked at the bottom of the scroll container.
 */
export function clampImageToolbarTop(blockEl: HTMLElement, toolbarHeight = 0): number | null {
  const doc = blockEl.ownerDocument;
  const win = doc.defaultView;
  const vv = win?.visualViewport;
  let visibleTop = vv && vv.height > 0 ? vv.offsetTop : 0;
  let visibleBottom = vv && vv.height > 0 ? vv.offsetTop + vv.height : (win?.innerHeight ?? doc.documentElement.clientHeight);

  for (let el = blockEl.parentElement; el && el !== doc.documentElement; el = el.parentElement) {
    const overflowY = win?.getComputedStyle(el).overflowY;
    if (!overflowY || overflowY === 'visible') continue;
    const rect = el.getBoundingClientRect();
    if (rect.height <= 0) continue;
    visibleTop = Math.max(visibleTop, rect.top);
    visibleBottom = Math.min(visibleBottom, rect.bottom);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      for (const sibling of el.children) {
        if (sibling.contains(blockEl)) continue;
        const pos = win?.getComputedStyle(sibling).position;
        const sticky = pos === 'sticky' || pos === 'fixed';
        const toolbar = sibling.matches('[role="toolbar"]') ? sibling : sibling.querySelector('[role="toolbar"]');
        const chrome = sticky ? sibling : toolbar;
        if (!chrome) continue;
        let r = chrome.getBoundingClientRect();
        if (r.height <= 0 && sticky && toolbar) r = toolbar.getBoundingClientRect();
        if (r.height > 0 && r.top > (visibleTop + visibleBottom) / 2 && r.top < visibleBottom) {
          visibleBottom = Math.min(visibleBottom, r.top);
        }
      }
    }
  }

  return computeClampedToolbarTop(blockEl.getBoundingClientRect(), visibleTop, visibleBottom, toolbarHeight);
}
