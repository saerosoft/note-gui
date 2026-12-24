import { createContext, useContext } from 'react';
import { docmostI18n } from './i18n';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function approvedDrawioOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password ? url.origin : null;
  } catch { return null; }
}

export function diagramPayload(kind: string, source: string) {
  if (kind === 'drawio') {
    const xml = new DOMParser().parseFromString(source, 'application/xml');
    if (xml.querySelector('parsererror') || !['mxfile', 'mxGraphModel'].includes(xml.documentElement.tagName) || /<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error(docmostI18n.t('Enter valid Draw.io XML.'));
    return new File([source], 'diagram.drawio', { type: 'application/octet-stream' });
  }
  if (kind === 'excalidraw') {
    let scene: unknown;
    try { scene = JSON.parse(source); } catch { throw new Error(docmostI18n.t('Enter a valid Excalidraw scene.')); }
    if (!isRecord(scene) || scene.type !== 'excalidraw' || !Array.isArray(scene.elements) || !isRecord(scene.appState) || !isRecord(scene.files)) throw new Error(docmostI18n.t('Enter a valid Excalidraw scene.'));
    return new File([source], 'diagram.excalidraw', { type: 'application/json' });
  }
  return new File([source], 'diagram.mmd', { type: 'text/plain' });
}

/** Pages without a shape or a line. A compressed page counts as drawn. */
export function isEmptyDrawio(source: string) {
  const xml = new DOMParser().parseFromString(source, 'application/xml');
  if (xml.querySelector('parsererror, mxCell[vertex], mxCell[edge], object, UserObject, mxGraphModel[backgroundImage]')) return false;
  return [...xml.querySelectorAll('diagram')].every(page => page.querySelector('mxGraphModel') || !page.textContent?.trim());
}

export function defaultDiagramSource(kind: string) {
  if (kind === 'drawio') return '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  if (kind === 'excalidraw') return '{"type":"excalidraw","version":2,"source":"knowledge-engine","elements":[],"appState":{},"files":{}}';
  return 'graph TD\n  A --> B';
}

export function normalizeHostDrawioOrigin(value: string | undefined, disabled = false): string | null | undefined {
  if (value !== undefined) {
    const approved = approvedDrawioOrigin(value);
    if (approved === null) {
      throw new RangeError('drawioOrigin must be an HTTPS origin without a path, query or credentials.');
    }
    return disabled ? null : approved;
  }
  return disabled ? null : undefined;
}

export interface NoteDrawioOriginStore {
  get: () => string | null | undefined;
  resolve: () => string | null;
  set: (origin: string | undefined, options?: { disabled?: boolean }) => void;
  subscribe: (listener: () => void) => () => void;
  dispose: () => void;
}

export function createNoteDrawioOriginStore(initial: string | undefined, disabled = false): NoteDrawioOriginStore {
  let current = normalizeHostDrawioOrigin(initial, disabled);
  let disposed = false;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    resolve: () => (current === null ? null : approvedDrawioOrigin(current ?? import.meta.env.VITE_DRAWIO_ORIGIN)),
    set: (next, options) => {
      if (disposed) return;
      const normalized = normalizeHostDrawioOrigin(next, options?.disabled === true);
      if (normalized === current) return;
      current = normalized;
      for (const listener of [...listeners]) listener();
    },
    subscribe: listener => {
      if (disposed) return () => {};
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose: () => {
      disposed = true;
      listeners.clear();
    },
  };
}

/** The host-supplied Draw.io origin for this mount; null explicitly disables Draw.io without build-time fallback; undefined falls back to VITE_DRAWIO_ORIGIN. */
export const NoteDrawioOriginContext = createContext<string | null | undefined>(undefined);

export function useDrawioOrigin(): string | null {
  const hostOrigin = useContext(NoteDrawioOriginContext);
  if (hostOrigin === null) return null;
  return approvedDrawioOrigin(hostOrigin ?? import.meta.env.VITE_DRAWIO_ORIGIN);
}
