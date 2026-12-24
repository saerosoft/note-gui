import { useEffect, useState, type RefObject } from 'react';

const BODY = '[data-note-editor="body"]';
const TITLE = '.page-title .ProseMirror, .note-header-title-input';
// Tools and their menus belong to the text they change; using them does not end the writing.
const TOOLS = '[data-note-tools], [role="menu"], [role="dialog"], [role="listbox"], [data-tippy-root]';

/** Where the cursor of the writer is. */
export function useWriting(pane: RefObject<HTMLElement | null>): 'body' | 'title' | undefined {
  const [writing, setWriting] = useState<'body' | 'title'>();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      const element = document.activeElement;
      if (!pane.current?.contains(element)) { if (document.hasFocus()) setWriting(undefined); return; }
      if (element!.matches(BODY)) setWriting(element!.getAttribute('contenteditable') === 'true' ? 'body' : undefined);
      else if (element!.matches(TITLE)) setWriting('title');
      else if (!element!.closest(`${TOOLS}, ${BODY}`)) setWriting(undefined);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(look, 0); };
    document.addEventListener('focusin', later);
    document.addEventListener('focusout', later);
    return () => { clearTimeout(timer); document.removeEventListener('focusin', later); document.removeEventListener('focusout', later); };
  }, [pane]);
  return writing;
}
