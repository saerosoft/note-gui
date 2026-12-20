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

export function defaultDiagramSource(kind: string) {
  if (kind === 'drawio') return '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  if (kind === 'excalidraw') return '{"type":"excalidraw","version":2,"source":"knowledge-engine","elements":[],"appState":{},"files":{}}';
  return 'graph TD\n  A --> B';
}

/** The host-supplied Draw.io origin for this mount; undefined falls back to the build-time setting. */
export const NoteDrawioOriginContext = createContext<string | undefined>(undefined);

export function useDrawioOrigin(): string | null {
  return approvedDrawioOrigin(useContext(NoteDrawioOriginContext) ?? import.meta.env.VITE_DRAWIO_ORIGIN);
}
