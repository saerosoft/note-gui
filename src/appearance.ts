import { createContext, useContext } from 'react';
import type { NoteAppearance, NoteColorScheme, NoteToolbarMode } from './host';

export interface NormalizedNoteAppearance {
  colorScheme?: NoteColorScheme;
  chrome: 'full' | 'embedded' | 'document';
  toolbarMode: NoteToolbarMode;
  hideTabs: boolean;
  titlePlacement: 'body' | 'header';
}

export function normalizeNoteAppearance(appearance?: NoteAppearance): NormalizedNoteAppearance {
  const colorScheme = appearance?.colorScheme;
  if (colorScheme !== undefined && colorScheme !== 'light' && colorScheme !== 'dark') {
    throw new RangeError(`Invalid colorScheme: ${String(colorScheme)}`);
  }
  const chrome = appearance?.chrome ?? 'full';
  if (chrome !== 'full' && chrome !== 'embedded' && chrome !== 'document') {
    throw new RangeError(`Invalid chrome: ${String(chrome)}`);
  }
  const toolbarMode = appearance?.toolbarMode ?? 'manual';
  if (toolbarMode !== 'manual' && toolbarMode !== 'always' && toolbarMode !== 'mobile') {
    throw new RangeError(`Invalid toolbarMode: ${String(toolbarMode)}`);
  }
  const hideTabs = Boolean(appearance?.hideTabs);
  const titlePlacement = appearance?.titlePlacement ?? 'body';
  if (titlePlacement !== 'body' && titlePlacement !== 'header') {
    throw new RangeError(`Invalid titlePlacement: ${String(titlePlacement)}`);
  }
  return { colorScheme, chrome, toolbarMode, hideTabs, titlePlacement };
}

export interface NoteAppearanceStore {
  get: () => NormalizedNoteAppearance;
  subscribe: (listener: () => void) => () => void;
  set: (appearance: NoteAppearance) => void;
  dispose: () => void;
}

export function createNoteAppearanceStore(initial?: NoteAppearance): NoteAppearanceStore {
  let current = normalizeNoteAppearance(initial);
  let disposed = false;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    subscribe: listener => {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set: appearance => {
      if (disposed) return;
      const next = normalizeNoteAppearance(appearance);
      if (
        next.colorScheme === current.colorScheme
        && next.chrome === current.chrome
        && next.toolbarMode === current.toolbarMode
        && next.hideTabs === current.hideTabs
        && next.titlePlacement === current.titlePlacement
      ) return;
      current = next;
      listeners.forEach(listener => listener());
    },
    dispose: () => {
      disposed = true;
      listeners.clear();
    },
  };
}

export const NoteAppearanceContext = createContext<NormalizedNoteAppearance>({ chrome: 'full', toolbarMode: 'manual', hideTabs: false, titlePlacement: 'body' });

export function useNoteAppearance() {
  return useContext(NoteAppearanceContext);
}
