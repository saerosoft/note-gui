const STORAGE_KEY = 'note-gui:show-formatting-toolbar';
const CHANGE_EVENT = 'note-gui-toolbar-visibility-change';

/**
 * Reads the global formatting toolbar visibility preference.
 * Defaults to visible (`true`) unless the user explicitly hid it via the page menu.
 */
export function readGlobalToolbarVisibility(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

/**
 * Persists the global formatting toolbar visibility preference and notifies
 * every mounted pane so hiding or showing applies globally.
 */
export function writeGlobalToolbarVisibility(visible: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, visible ? 'true' : 'false');
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
  window.dispatchEvent(new CustomEvent<{ visible: boolean }>(CHANGE_EVENT, { detail: { visible } }));
}

export function subscribeGlobalToolbarVisibility(listener: (visible: boolean) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onLocalChange = (event: Event) => {
    const detail = (event as CustomEvent<{ visible?: boolean }>).detail;
    if (typeof detail?.visible === 'boolean') {
      listener(detail.visible);
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) {
      listener(event.newValue !== 'false');
    }
  };
  window.addEventListener(CHANGE_EVENT, onLocalChange);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onLocalChange);
    window.removeEventListener('storage', onStorage);
  };
}
