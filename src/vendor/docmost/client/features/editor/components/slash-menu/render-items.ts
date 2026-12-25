import { ReactRenderer } from '@tiptap/react';
import type { SuggestionProps } from '@tiptap/suggestion';
import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/dom';
import CommandList from './command-list';
import type { SlashMenuGroupedItemsType, SlashMenuItemType } from './types';

type Props = SuggestionProps<SlashMenuItemType, SlashMenuItemType>;

function groupItems(items: readonly SlashMenuItemType[]): SlashMenuGroupedItemsType {
  const grouped: SlashMenuGroupedItemsType = {};
  for (const item of items) {
    const key = item.group ?? 'Blocks';
    (grouped[key] ??= []).push(item);
  }
  return grouped;
}

function isPhoneViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= 768;
}

export default function renderItems() {
  let component: ReactRenderer | null = null;
  let popup: HTMLElement | null = null;
  let cleanup: (() => void) | null = null;
  let getReferenceClientRect: (() => DOMRect | null) | null = null;
  let listId = '';
  let matches = 0;
  let phoneSheet = false;

  function updatePosition() {
    if (phoneSheet) return;
    const rect = getReferenceClientRect?.();
    if (!popup || !rect) return;
    const target = popup;
    void computePosition(
      { getBoundingClientRect: () => rect },
      target,
      {
        placement: 'bottom-start',
        strategy: 'fixed',
        middleware: [
          offset(6),
          flip({ padding: 8, fallbackPlacements: ['top-start', 'bottom-start'] }),
          shift({ padding: 8, crossAxis: true }),
        ],
      },
    ).then(({ x, y }) => {
      if (popup === target) {
        const clampedY = Math.max(8, Math.min(y, Math.max(8, window.innerHeight - target.offsetHeight - 8)));
        const clampedX = Math.max(8, Math.min(x, Math.max(8, window.innerWidth - target.offsetWidth - 8)));
        target.style.left = `${clampedX}px`;
        target.style.top = `${clampedY}px`;
      }
    });
  }

  function destroy() {
    cleanup?.(); cleanup = null;
    popup?.remove(); popup = null;
    component?.destroy(); component = null;
  }

  return {
    onStart(props: Props) {
      listId = `slash-${crypto.randomUUID()}`;
      matches = props.items.length;
      phoneSheet = isPhoneViewport();
      component = new ReactRenderer(CommandList, {
        props: { ...props, items: groupItems(props.items), listId, phoneSheet, onDismiss: destroy },
        editor: props.editor,
      });
      getReferenceClientRect = props.clientRect || null;
      popup = document.createElement('div');
      Object.assign(popup.style, phoneSheet
        ? { zIndex: '1500', position: 'fixed', inset: '0' }
        : { zIndex: '45', position: 'fixed', top: '0', left: '0' });
      // The access boundary hides this popup with its pane, including during reauthorization.
      const pane = props.editor.view.dom.closest('.pane');
      if (!pane) { destroy(); return; }
      pane.appendChild(popup); popup.appendChild(component.element);
      if (!phoneSheet) {
        cleanup = autoUpdate({ getBoundingClientRect: () => getReferenceClientRect?.() || new DOMRect() }, popup, updatePosition);
      }
      props.editor.on('destroy', destroy);
    },
    onUpdate(props: Props) {
      matches = props.items.length;
      component?.updateProps({ ...props, items: groupItems(props.items), listId, phoneSheet, onDismiss: destroy });
      getReferenceClientRect = props.clientRect || null;
      if (!phoneSheet) updatePosition();
    },
    onKeyDown({ event }: { event: KeyboardEvent }) {
      if (event.key === 'Escape') { destroy(); return true; }
      // CommandList owns scoped keyboard navigation on this editor's DOM.
      return matches > 0 && ['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key);
    },
    onExit: destroy,
  };
}
