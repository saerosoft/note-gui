import type { JSONContent } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import type { NoteApplyDraftPatch, NoteApplyRefusal, NoteDiagramKind, NoteDiagramPatchItem } from '../host';
import type { AttachmentRevision } from '../model';
import { diagramPayload } from './diagramFiles';
import { linkHref } from './safeLinkUrl';

export interface UploadedDiagram { kind: NoteDiagramKind; fileId: string; source: string; replaceIndex?: number }

const diagramKinds: readonly string[] = ['mermaid', 'excalidraw', 'drawio'];
const fileNodes = ['image', 'attachment'];

function diagramNodes(doc: JSONContent) {
  const found: JSONContent[] = [];
  const visit = (node: JSONContent) => {
    if (node.type && diagramKinds.includes(node.type)) found.push(node);
    node.content?.forEach(visit);
  };
  visit(doc);
  return found;
}

function selectDiagramTarget(
  nodes: readonly JSONContent[],
  bound: ReadonlySet<JSONContent>,
  item: Pick<NoteDiagramPatchItem, 'kind' | 'source' | 'replaceIndex'>,
): JSONContent | undefined {
  const ofKind = nodes.filter(node => node.type === item.kind);
  const free = ofKind.filter(node => !bound.has(node));
  const indexed = item.replaceIndex === undefined ? undefined : ofKind[item.replaceIndex];
  return free.find(node => !node.attrs?.fileId && node.attrs?.source === item.source)
    ?? free.find(node => node.attrs?.source === item.source)
    ?? (indexed && !bound.has(indexed) ? indexed : undefined)
    ?? (item.replaceIndex === undefined ? free.find(node => !node.attrs?.fileId && !node.attrs?.source) : undefined);
}

/**
 * Resolves the predecessor attachment revision for each diagram patch item using the same target selection as
 * `bindDiagramsIntoDocument`. Only an existing file-backed target node yields a predecessor; inserts, placeholders,
 * and detached nodes without `fileId` return `undefined`.
 */
export function resolveDiagramPredecessors(
  doc: JSONContent,
  items: readonly NoteDiagramPatchItem[],
): (AttachmentRevision | undefined)[] {
  const nodes = diagramNodes(doc);
  const bound = new Set<JSONContent>();
  return items.map(item => {
    const target = selectDiagramTarget(nodes, bound, item);
    if (!target) return undefined;
    bound.add(target);
    const fileId = typeof target.attrs?.fileId === 'string' && target.attrs.fileId.trim() ? target.attrs.fileId : undefined;
    return fileId ? { attachmentId: fileId, revision: 1, name: '', mimeType: '' } : undefined;
  });
}

/**
 * Binds each uploaded diagram to a node of the applied body: first the node of that kind with the same source
 * (a new or changed diagram the body already contains), then the `replaceIndex`-th node of that kind, then an empty
 * placeholder of that kind. Only a diagram that matches no node is appended.
 */
export function bindDiagramsIntoDocument(doc: JSONContent, uploaded: readonly UploadedDiagram[]) {
  const nodes = diagramNodes(doc);
  const bound = new Set<JSONContent>();
  const rootContent = Array.isArray(doc.content) ? doc.content : (doc.content = []);
  for (const item of uploaded) {
    const attrs = { fileId: item.fileId, source: item.kind === 'mermaid' ? item.source : null };
    const target = selectDiagramTarget(nodes, bound, item);
    if (target) { target.attrs = attrs; bound.add(target); }
    else rootContent.push({ type: item.kind, attrs });
  }
}

function collectHrefs(doc: JSONContent | undefined, into = new Set<string>()) {
  doc?.marks?.forEach(mark => { if (mark.type === 'link' && typeof mark.attrs?.href === 'string') into.add(mark.attrs.href); });
  doc?.content?.forEach(child => collectHrefs(child, into));
  return into;
}

function refuseDocument(schema: Schema, body: JSONContent): NoteApplyRefusal | undefined {
  const visit = (node: JSONContent, path: number[]): NoteApplyRefusal | undefined => {
    const nodeType = node.type;
    const type = nodeType ? schema.nodes[nodeType] : undefined;
    if (!type) return { code: 'INVALID_DOCUMENT', message: `Unknown node type "${String(nodeType)}".`, path, nodeType };
    const attribute = Object.keys(node.attrs || {}).find(key => !(key in (type.spec.attrs || {})));
    if (attribute) return { code: 'INVALID_DOCUMENT', message: `Node "${nodeType}" has no attribute "${attribute}".`, path, nodeType, attribute };
    for (const mark of node.marks || []) {
      const markType = schema.marks[mark.type];
      if (!markType) return { code: 'INVALID_DOCUMENT', message: `Unknown mark "${mark.type}".`, path, nodeType, attribute: mark.type };
      const markAttribute = Object.keys(mark.attrs || {}).find(key => !(key in (markType.spec.attrs || {})));
      if (markAttribute) return { code: 'INVALID_DOCUMENT', message: `Mark "${mark.type}" has no attribute "${markAttribute}".`, path, nodeType, attribute: markAttribute };
    }
    if (fileNodes.includes(nodeType!) && !node.attrs?.fileId) return { code: 'MISSING_FILE', message: `The ${nodeType} has no uploaded file (fileId).`, path, nodeType };
    for (const [index, child] of (node.content || []).entries()) {
      const refusal = visit(child, [...path, index]);
      if (refusal) return refusal;
    }
    return undefined;
  };
  const refusal = visit(body, []);
  if (refusal) return { ...refusal, path: refusal.path?.length ? refusal.path : undefined };
  try { schema.nodeFromJSON(body).check(); return undefined; } catch (failure) {
    const index = (body.content || []).findIndex(child => {
      try { schema.nodeFromJSON(child).check(); return !schema.topNodeType.contentMatch.matchType(schema.nodes[child.type!]); } catch { return true; }
    });
    return { code: 'INVALID_DOCUMENT', message: `The document structure is invalid: ${(failure as Error).message}`, ...(index >= 0 ? { path: [index], nodeType: body.content![index].type } : {}) };
  }
}

/**
 * Checks a patch before anything is uploaded. Returns the refusal, or the body to apply: links the draft does not
 * already contain are normalised to the stored link rule; every other node is kept exactly as given.
 */
export function checkPatch(patch: NoteApplyDraftPatch, schema: Schema, current: JSONContent): { refusal: NoteApplyRefusal } | { body?: JSONContent } {
  for (const [diagramIndex, item] of (patch.diagrams || []).entries()) {
    const invalid = (message: string): { refusal: NoteApplyRefusal } => ({ refusal: { code: 'INVALID_DIAGRAM', message, diagramIndex } });
    if (!item || !diagramKinds.includes(item.kind)) return invalid(`Unknown diagram kind "${String(item?.kind)}".`);
    if (typeof item.source !== 'string' || !item.source.trim()) return invalid('The diagram source is empty.');
    if (item.replaceIndex !== undefined && (!Number.isInteger(item.replaceIndex) || item.replaceIndex < 0)) return invalid('replaceIndex must be a non-negative integer.');
    try { diagramPayload(item.kind, item.source); } catch (failure) { return invalid((failure as Error).message); }
  }
  if (patch.body === undefined) return {};
  if (!patch.body || typeof patch.body !== 'object' || patch.body.type !== 'doc') return { refusal: { code: 'INVALID_DOCUMENT', message: 'The body must be a document node ("type": "doc").' } };
  const body = structuredClone(patch.body);
  const existing = collectHrefs(current);
  const visitLinks = (node: JSONContent, path: number[]): NoteApplyRefusal | undefined => {
    for (const mark of node.marks || []) {
      if (mark.type !== 'link' || existing.has(mark.attrs?.href)) continue;
      const href = typeof mark.attrs?.href === 'string' ? linkHref(mark.attrs.href) : null;
      if (!href) return { code: 'UNSAFE_LINK', message: `Links must be http, https, mailto, tel, a path that starts with one slash, or a #anchor: "${String(mark.attrs?.href)}".`, path, nodeType: node.type, attribute: 'href' };
      mark.attrs = { ...mark.attrs, href };
    }
    for (const [index, child] of (node.content || []).entries()) {
      const refusal = visitLinks(child, [...path, index]);
      if (refusal) return refusal;
    }
    return undefined;
  };
  const linkRefusal = visitLinks(body, []);
  if (linkRefusal) return { refusal: linkRefusal };
  const bound = structuredClone(body);
  bindDiagramsIntoDocument(bound, (patch.diagrams || []).map((item, index) => ({ ...item, fileId: `pending-${index}` })));
  const refusal = refuseDocument(schema, bound);
  return refusal ? { refusal } : { body };
}
