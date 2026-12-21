import DOMPurify from 'dompurify';
import { v4 as uuidv4 } from 'uuid';
import type { NoteColorScheme, NoteDiagramCaptureResult, NoteDiagramIssue, NoteDiagramKind } from '../host';
import { approvedDrawioOrigin, diagramPayload } from './diagramFiles';
import { loadExcalidraw, renderExcalidrawPreview } from './excalidraw';

const MAX_PNG_DIMENSION = 1024;
const FALLBACK_PNG_DIMENSION = 768;
const MAX_PNG_BYTES = 700 * 1024;
const DRAWIO_EXPORT_TIMEOUT_MS = 12_000;
const UNSAFE_DRAWIO_PATTERN = /<!DOCTYPE|<!ENTITY|<script|<iframe|<object|<embed|<foreignObject|javascript:|vbscript:|data:text\/html|\bon[a-z]+\s*=/i;

export interface DiagramCaptureOptions {
  theme?: NoteColorScheme;
  drawioOrigin?: string | null;
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (typeof canvas.toBlob !== 'function') return Promise.resolve(null);
  return new Promise(resolve => {
    try {
      canvas.toBlob(blob => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

function dataUrlToPngBlob(dataUrl: string): Blob | null {
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) return null;
  const rawBase64 = dataUrl.slice(prefix.length);
  if (typeof atob !== 'function') return null;
  try {
    const binary = atob(rawBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: 'image/png' });
  } catch {
    return null;
  }
}

function parseSvgDimensions(svgElement: SVGElement): { width: number; height: number } {
  const viewBox = svgElement.getAttribute('viewBox');
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && Number.isFinite(parts[2]) && Number.isFinite(parts[3]) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const rawW = Number.parseFloat(svgElement.getAttribute('width') ?? '');
  const rawH = Number.parseFloat(svgElement.getAttribute('height') ?? '');
  if (Number.isFinite(rawW) && Number.isFinite(rawH) && rawW > 0 && rawH > 0) {
    return { width: rawW, height: rawH };
  }
  return { width: 800, height: 600 };
}

function overlapRatio(a: { x: number; y: number; width: number; height: number }, b: { x: number; y: number; width: number; height: number }): number {
  const ix = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const minArea = Math.min(a.width * a.height, b.width * b.height);
  return minArea > 0 ? inter / minArea : 0;
}

function inspectSvgStructure(svgMarkup: string, prefix: string): { issues: NoteDiagramIssue[]; width: number; height: number } {
  const issues: NoteDiagramIssue[] = [];
  const doc = new DOMParser().parseFromString(svgMarkup, 'image/svg+xml');
  const svg = doc.documentElement;
  if (!svg || svg.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    issues.push({ code: `${prefix}_INVALID_SVG`, severity: 'error', message: 'Rendered SVG output could not be parsed.' });
    return { issues, width: 0, height: 0 };
  }
  const primitives = svg.querySelectorAll('path, rect, circle, ellipse, polygon, polyline, line, text');
  if (primitives.length === 0) {
    issues.push({ code: `${prefix}_EMPTY_RENDER`, severity: 'error', message: 'Rendered diagram contains no visible shapes or labels.' });
  }
  const { width, height } = parseSvgDimensions(svg as unknown as SVGElement);
  if (width <= 1 || height <= 1) {
    issues.push({ code: `${prefix}_ZERO_BOUNDS`, severity: 'error', message: 'Rendered diagram has zero or degenerate dimensions.' });
  } else {
    const ratio = Math.max(width / height, height / width);
    if (ratio > 8) {
      issues.push({
        code: `${prefix}_EXTREME_ASPECT_RATIO`,
        severity: 'warning',
        message: `Rendered diagram has an extreme aspect ratio (${Math.round(width)}x${Math.round(height)}) that may be hard to read.`,
      });
    }
  }

  // In real browsers with SVG layout support, measure text bounding boxes to detect label overlaps.
  if (typeof document !== 'undefined' && typeof SVGElement !== 'undefined' && document.body) {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-99999px;top:-99999px;visibility:hidden;pointer-events:none;';
    host.innerHTML = svgMarkup;
    document.body.appendChild(host);
    try {
      const mountedSvg = host.querySelector('svg');
      const textNodes = mountedSvg ? Array.from(mountedSvg.querySelectorAll('text')) : [];
      const boxes: Array<{ label: string; x: number; y: number; width: number; height: number }> = [];
      for (const textNode of textNodes) {
        const label = (textNode.textContent ?? '').trim();
        if (!label || typeof textNode.getBBox !== 'function') continue;
        try {
          const bbox = textNode.getBBox();
          if (bbox.width > 0 && bbox.height > 0) {
            boxes.push({ label, x: bbox.x, y: bbox.y, width: bbox.width, height: bbox.height });
          }
        } catch {
          // Ignore non-laid-out SVG text elements.
        }
      }
      let overlapCount = 0;
      for (let i = 0; i < boxes.length && overlapCount < 3; i++) {
        for (let j = i + 1; j < boxes.length && overlapCount < 3; j++) {
          if (overlapRatio(boxes[i], boxes[j]) > 0.35) {
            overlapCount++;
            issues.push({
              code: `${prefix}_TEXT_OVERLAP`,
              severity: 'warning',
              message: `Text labels "${boxes[i].label.slice(0, 40)}" and "${boxes[j].label.slice(0, 40)}" appear to overlap.`,
            });
          }
        }
      }
    } finally {
      host.remove();
    }
  }
  return { issues, width, height };
}

async function loadImageBounded(src: string, timeoutMs = 2500): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return null;
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    const image = new Image();
    image.onload = () => finish(image);
    image.onerror = () => finish(null);
    image.src = src;
  });
}

function create2dCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    return { canvas, ctx };
  } catch {
    return null;
  }
}

async function rasterizeSvgToPng(
  svgMarkup: string,
  width: number,
  height: number,
  theme: NoteColorScheme,
  maxDimension = MAX_PNG_DIMENSION,
): Promise<{ pngBlob: Blob; width: number; height: number } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const scale = Math.min(2, maxDimension / Math.max(safeW, safeH));
  const targetW = Math.max(1, Math.round(safeW * scale));
  const targetH = Math.max(1, Math.round(safeH * scale));
  const target = create2dCanvas(targetW, targetH);
  if (!target) return null;

  const svgWithSize = svgMarkup.replace(/<svg\b([^>]*)>/i, (_full, attrs: string) => {
    const hasWidth = /\bwidth\s*=/.test(attrs);
    const hasHeight = /\bheight\s*=/.test(attrs);
    return `<svg${attrs}${hasWidth ? '' : ` width="${safeW}"`}${hasHeight ? '' : ` height="${safeH}"`}>`;
  });

  const svgBlob = new Blob([svgWithSize], { type: 'image/svg+xml;charset=utf-8' });
  const canObjectUrl = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function';
  const imageSrc = canObjectUrl ? URL.createObjectURL(svgBlob) : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgWithSize)}`;
  let img: HTMLImageElement | null;
  try {
    img = await loadImageBounded(imageSrc);
  } finally {
    if (canObjectUrl && typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(imageSrc);
    }
  }
  if (!img) return null;

  const { canvas, ctx } = target;
  ctx.fillStyle = theme === 'dark' ? '#1a1b1e' : '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  const blob = await canvasToPngBlob(canvas);
  if (!blob || blob.size === 0) return null;
  if (blob.size > MAX_PNG_BYTES && maxDimension > FALLBACK_PNG_DIMENSION) {
    return rasterizeSvgToPng(svgMarkup, width, height, theme, FALLBACK_PNG_DIMENSION);
  }
  if (blob.size > MAX_PNG_BYTES) return null;
  return { pngBlob: blob, width: targetW, height: targetH };
}

async function boundPngBlob(blob: Blob, maxDimension = MAX_PNG_DIMENSION): Promise<{ pngBlob: Blob; width: number; height: number } | null> {
  if (blob.size === 0) return null;
  if (typeof document === 'undefined' || typeof Image === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return blob.size <= MAX_PNG_BYTES ? { pngBlob: blob, width: 0, height: 0 } : null;
  }
  const probeCanvas = create2dCanvas(1, 1);
  if (!probeCanvas) {
    return blob.size <= MAX_PNG_BYTES ? { pngBlob: blob, width: 0, height: 0 } : null;
  }
  const objectUrl = URL.createObjectURL(blob);
  let img: HTMLImageElement | null;
  try {
    img = await loadImageBounded(objectUrl);
  } finally {
    if (typeof URL.revokeObjectURL === 'function') {
      URL.revokeObjectURL(objectUrl);
    }
  }
  if (!img) {
    return blob.size <= MAX_PNG_BYTES ? { pngBlob: blob, width: 0, height: 0 } : null;
  }
  const naturalW = img.naturalWidth || img.width || 800;
  const naturalH = img.naturalHeight || img.height || 600;
  if (naturalW <= maxDimension && naturalH <= maxDimension && blob.size <= MAX_PNG_BYTES) {
    return { pngBlob: blob, width: naturalW, height: naturalH };
  }
  const scale = Math.min(1, maxDimension / Math.max(naturalW, naturalH));
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));
  const target = create2dCanvas(targetW, targetH);
  if (!target) return null;
  const { canvas, ctx } = target;
  ctx.drawImage(img, 0, 0, targetW, targetH);
  const resized = await canvasToPngBlob(canvas);
  if (!resized || resized.size === 0) return null;
  if (resized.size > MAX_PNG_BYTES && maxDimension > FALLBACK_PNG_DIMENSION) {
    return boundPngBlob(blob, FALLBACK_PNG_DIMENSION);
  }
  return resized.size <= MAX_PNG_BYTES ? { pngBlob: resized, width: targetW, height: targetH } : null;
}

async function captureMermaid(source: string, theme: NoteColorScheme): Promise<NoteDiagramCaptureResult> {
  if (!source.trim()) {
    return {
      kind: 'mermaid',
      ok: false,
      renderError: 'Mermaid source is empty.',
      structuralIssues: [{ code: 'MERMAID_EMPTY_SOURCE', severity: 'error', message: 'Mermaid diagram source is empty.' }],
      visualCaptureAvailable: false,
      visualCaptureReason: 'RENDER_FAILED',
    };
  }
  try {
    const { default: mermaid } = await import('mermaid');
    mermaid.initialize({
      startOnLoad: false,
      suppressErrorRendering: true,
      securityLevel: 'strict',
      htmlLabels: false,
      theme: theme === 'dark' ? 'dark' : 'default',
    });
    const rendered = await mermaid.render(`mermaid-capture-${uuidv4()}`, source);
    const sanitizedSvg = DOMPurify.sanitize(rendered.svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      FORBID_TAGS: ['foreignObject', 'image', 'script', 'iframe'],
    });
    const { issues, width, height } = inspectSvgStructure(sanitizedSvg, 'MERMAID');
    const raster = await rasterizeSvgToPng(sanitizedSvg, width, height, theme);
    const hasErrors = issues.some(item => item.severity === 'error');
    return {
      kind: 'mermaid',
      ok: !hasErrors,
      structuralIssues: issues,
      svg: sanitizedSvg,
      pngBlob: raster?.pngBlob,
      width: raster?.width ?? Math.round(width),
      height: raster?.height ?? Math.round(height),
      visualCaptureAvailable: Boolean(raster?.pngBlob),
      visualCaptureReason: raster?.pngBlob ? undefined : 'RASTERIZATION_UNAVAILABLE',
    };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Invalid Mermaid diagram.';
    return {
      kind: 'mermaid',
      ok: false,
      renderError: message,
      structuralIssues: [{ code: 'MERMAID_SYNTAX_ERROR', severity: 'error', message }],
      visualCaptureAvailable: false,
      visualCaptureReason: 'RENDER_FAILED',
    };
  }
}

interface RawExcalidrawElement {
  id?: string;
  type?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  isDeleted?: boolean;
  text?: string;
  fontSize?: number;
  containerId?: string | null;
  groupIds?: string[];
  startBinding?: { elementId?: string } | null;
  endBinding?: { elementId?: string } | null;
}

function inspectExcalidrawStructure(source: string): { issues: NoteDiagramIssue[]; parseError?: string } {
  const issues: NoteDiagramIssue[] = [];
  let parsed: { elements?: RawExcalidrawElement[] };
  try {
    diagramPayload('excalidraw', source);
    parsed = JSON.parse(source) as { elements?: RawExcalidrawElement[] };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Invalid Excalidraw scene JSON.';
    issues.push({ code: 'EXCALIDRAW_INVALID_JSON', severity: 'error', message });
    return { issues, parseError: message };
  }
  const active = (parsed.elements ?? []).filter(element => element && !element.isDeleted);
  if (active.length === 0) {
    issues.push({ code: 'EXCALIDRAW_EMPTY_SCENE', severity: 'error', message: 'Excalidraw scene contains no visible elements.' });
    return { issues };
  }
  const byId = new Map<string, RawExcalidrawElement>();
  for (const element of active) {
    if (element.id) byId.set(element.id, element);
  }
  const shapeTypes = new Set(['rectangle', 'ellipse', 'diamond']);
  const shapes: Array<{ id: string; x: number; y: number; width: number; height: number; groupKey: string }> = [];
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const element of active) {
    const x = typeof element.x === 'number' && Number.isFinite(element.x) ? element.x : 0;
    const y = typeof element.y === 'number' && Number.isFinite(element.y) ? element.y : 0;
    const w = typeof element.width === 'number' && Number.isFinite(element.width) ? Math.abs(element.width) : 0;
    const h = typeof element.height === 'number' && Number.isFinite(element.height) ? Math.abs(element.height) : 0;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + w);
    maxY = Math.max(maxY, y + h);

    if (element.containerId && !byId.has(element.containerId)) {
      issues.push({ code: 'EXCALIDRAW_BROKEN_CONTAINER', severity: 'warning', message: `Element ${element.id ?? '?'} references missing container ${element.containerId}.` });
    }
    if (element.type === 'arrow' || element.type === 'line') {
      if (element.startBinding?.elementId && !byId.has(element.startBinding.elementId)) {
        issues.push({ code: 'EXCALIDRAW_BROKEN_BINDING', severity: 'warning', message: `Connector ${element.id ?? '?'} startBinding points to missing element ${element.startBinding.elementId}.` });
      }
      if (element.endBinding?.elementId && !byId.has(element.endBinding.elementId)) {
        issues.push({ code: 'EXCALIDRAW_BROKEN_BINDING', severity: 'warning', message: `Connector ${element.id ?? '?'} endBinding points to missing element ${element.endBinding.elementId}.` });
      }
    }
    if (element.type === 'text') {
      if (typeof element.fontSize === 'number' && element.fontSize < 10) {
        issues.push({ code: 'EXCALIDRAW_TEXT_TOO_SMALL', severity: 'warning', message: `Text "${(element.text ?? '').slice(0, 30)}" uses tiny fontSize (${element.fontSize}).` });
      }
      if (!element.text?.trim()) {
        issues.push({ code: 'EXCALIDRAW_EMPTY_TEXT', severity: 'warning', message: `Text element ${element.id ?? '?'} has an empty label.` });
      }
    }
    if (element.type && shapeTypes.has(element.type) && w > 0 && h > 0) {
      shapes.push({ id: element.id ?? '?', x, y, width: w, height: h, groupKey: (element.groupIds ?? []).join(',') });
    }
  }
  if (Number.isFinite(minX) && (maxX - minX > 10_000 || maxY - minY > 10_000)) {
    issues.push({ code: 'EXCALIDRAW_EXTREME_BOUNDS', severity: 'warning', message: 'Scene elements span an excessively wide coordinate range (>10,000px).' });
  }
  let overlaps = 0;
  for (let i = 0; i < shapes.length && overlaps < 3; i++) {
    for (let j = i + 1; j < shapes.length && overlaps < 3; j++) {
      if (overlapRatio(shapes[i], shapes[j]) > 0.65) {
        overlaps++;
        issues.push({ code: 'EXCALIDRAW_ELEMENT_OVERLAP', severity: 'warning', message: `Shapes ${shapes[i].id} and ${shapes[j].id} overlap heavily (>65%).` });
      }
    }
  }
  return { issues };
}

async function captureExcalidraw(source: string, theme: NoteColorScheme): Promise<NoteDiagramCaptureResult> {
  const { issues, parseError } = inspectExcalidrawStructure(source);
  if (parseError) {
    return {
      kind: 'excalidraw',
      ok: false,
      renderError: parseError,
      structuralIssues: issues,
      visualCaptureAvailable: false,
      visualCaptureReason: 'RENDER_FAILED',
    };
  }
  try {
    const preview = await renderExcalidrawPreview(source, theme);
    if (preview.empty) {
      return {
        kind: 'excalidraw',
        ok: false,
        structuralIssues: issues.length ? issues : [{ code: 'EXCALIDRAW_EMPTY_SCENE', severity: 'error', message: 'Excalidraw scene is empty.' }],
        visualCaptureAvailable: false,
        visualCaptureReason: 'EMPTY_DIAGRAM',
      };
    }
    let pngBlob: Blob | undefined;
    let width = 0;
    let height = 0;
    try {
      const sdk = await loadExcalidraw();
      const scene = await sdk.loadFromBlob(new Blob([source], { type: 'application/json' }), null, null);
      const elements = scene.elements.filter(element => !element.isDeleted);
      const files = Object.fromEntries(Object.entries(scene.files).filter(([, file]) => /^data:image\/[a-z0-9.+-]+(?:;[^,]*)?,/i.test(file.dataURL)));
      if (typeof sdk.exportToBlob === 'function') {
        const blob = await sdk.exportToBlob({
          elements,
          files,
          appState: { ...scene.appState, exportBackground: true, exportWithDarkMode: theme === 'dark', exportEmbedScene: false },
          mimeType: 'image/png',
          maxWidthOrHeight: MAX_PNG_DIMENSION,
        });
        const sized = await boundPngBlob(blob);
        if (sized) {
          pngBlob = sized.pngBlob;
          width = sized.width;
          height = sized.height;
        }
      }
    } catch {
      // Fall back to SVG rasterization below.
    }
    if (!pngBlob && preview.svg) {
      const { width: svgW, height: svgH } = inspectSvgStructure(preview.svg, 'EXCALIDRAW');
      const raster = await rasterizeSvgToPng(preview.svg, svgW, svgH, theme);
      if (raster) {
        pngBlob = raster.pngBlob;
        width = raster.width;
        height = raster.height;
      }
    }
    return {
      kind: 'excalidraw',
      ok: !issues.some(item => item.severity === 'error'),
      structuralIssues: issues,
      svg: preview.svg,
      pngBlob,
      width: width || undefined,
      height: height || undefined,
      visualCaptureAvailable: Boolean(pngBlob),
      visualCaptureReason: pngBlob ? undefined : 'RASTERIZATION_UNAVAILABLE',
    };
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Failed to render Excalidraw scene.';
    return {
      kind: 'excalidraw',
      ok: false,
      renderError: message,
      structuralIssues: [...issues, { code: 'EXCALIDRAW_RENDER_ERROR', severity: 'error', message }],
      visualCaptureAvailable: false,
      visualCaptureReason: 'RENDER_FAILED',
    };
  }
}

function inspectDrawioStructure(source: string): { issues: NoteDiagramIssue[]; parseError?: string } {
  const issues: NoteDiagramIssue[] = [];
  if (UNSAFE_DRAWIO_PATTERN.test(source)) {
    const message = 'Draw.io XML contains disallowed active content or entity declarations.';
    issues.push({ code: 'DRAWIO_UNSAFE_XML', severity: 'error', message });
    return { issues, parseError: message };
  }
  try {
    diagramPayload('drawio', source);
  } catch (failure) {
    const message = failure instanceof Error ? failure.message : 'Invalid Draw.io XML.';
    issues.push({ code: 'DRAWIO_INVALID_XML', severity: 'error', message });
    return { issues, parseError: message };
  }
  const xml = new DOMParser().parseFromString(source, 'application/xml');
  const root = xml.querySelector('root');
  if (!root) {
    issues.push({ code: 'DRAWIO_MISSING_ROOT', severity: 'error', message: 'Draw.io XML is missing <mxGraphModel><root>.' });
    return { issues };
  }
  const cells = Array.from(root.querySelectorAll('mxCell'));
  const ids = new Set<string>();
  const duplicates = new Set<string>();
  for (const cell of cells) {
    const id = cell.getAttribute('id');
    if (!id) {
      issues.push({ code: 'DRAWIO_MISSING_CELL_ID', severity: 'error', message: 'Found an <mxCell> without an id attribute.' });
      continue;
    }
    if (ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  for (const dup of duplicates) {
    issues.push({ code: 'DRAWIO_DUPLICATE_CELL_ID', severity: 'error', message: `Duplicate mxCell id "${dup}".` });
  }
  if (!ids.has('0') || !ids.has('1')) {
    issues.push({ code: 'DRAWIO_MISSING_ROOT_CELLS', severity: 'error', message: 'Draw.io <root> must define layer cells id="0" and id="1".' });
  }
  const userCells = cells.filter(cell => {
    const id = cell.getAttribute('id');
    return id !== '0' && id !== '1';
  });
  if (userCells.length === 0) {
    issues.push({ code: 'DRAWIO_EMPTY_DIAGRAM', severity: 'error', message: 'Draw.io diagram contains no visible shapes or connectors.' });
  }
  const vertices: Array<{ id: string; parent: string; x: number; y: number; width: number; height: number }> = [];
  for (const cell of userCells) {
    const id = cell.getAttribute('id') ?? '?';
    const parent = cell.getAttribute('parent');
    if (parent && !ids.has(parent)) {
      issues.push({ code: 'DRAWIO_INVALID_CELL_REFERENCE', severity: 'error', message: `Cell "${id}" references missing parent "${parent}".` });
    }
    const sourceRef = cell.getAttribute('source');
    if (sourceRef && !ids.has(sourceRef)) {
      issues.push({ code: 'DRAWIO_INVALID_CELL_REFERENCE', severity: 'error', message: `Edge "${id}" references missing source "${sourceRef}".` });
    }
    const targetRef = cell.getAttribute('target');
    if (targetRef && !ids.has(targetRef)) {
      issues.push({ code: 'DRAWIO_INVALID_CELL_REFERENCE', severity: 'error', message: `Edge "${id}" references missing target "${targetRef}".` });
    }
    if (cell.getAttribute('vertex') === '1') {
      const geo = cell.querySelector('mxGeometry');
      const w = Number.parseFloat(geo?.getAttribute('width') ?? '');
      const h = Number.parseFloat(geo?.getAttribute('height') ?? '');
      const x = Number.parseFloat(geo?.getAttribute('x') ?? '0');
      const y = Number.parseFloat(geo?.getAttribute('y') ?? '0');
      if (!geo || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        issues.push({ code: 'DRAWIO_INVALID_GEOMETRY', severity: 'error', message: `Vertex "${id}" is missing valid positive width/height mxGeometry.` });
      } else {
        vertices.push({ id, parent: parent ?? '1', x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0, width: w, height: h });
      }
    }
  }
  let overlaps = 0;
  for (let i = 0; i < vertices.length && overlaps < 3; i++) {
    for (let j = i + 1; j < vertices.length && overlaps < 3; j++) {
      if (vertices[i].parent === vertices[j].parent && overlapRatio(vertices[i], vertices[j]) > 0.65) {
        overlaps++;
        issues.push({ code: 'DRAWIO_VERTEX_OVERLAP', severity: 'warning', message: `Vertices "${vertices[i].id}" and "${vertices[j].id}" overlap heavily (>65%).` });
      }
    }
  }
  return { issues };
}

async function exportDrawioFromOrigin(source: string, origin: string): Promise<{ svg?: string; pngBlob?: Blob; width?: number; height?: number } | null> {
  if (typeof document === 'undefined' || !document.body) return null;
  return new Promise(resolve => {
    const iframe = document.createElement('iframe');
    iframe.title = 'Draw.io capture frame';
    iframe.setAttribute('aria-hidden', 'true');
    iframe.tabIndex = -1;
    iframe.className = 'drawio-preview-frame';
    iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin');
    iframe.src = `${origin}/?embed=1&proto=json&spin=0&stealth=1&pwa=0&plugins=0&drafts=0`;
    let settled = false;
    let svgData: string | undefined;
    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearTimeout(timer);
      iframe.remove();
    };
    const finish = (result: { svg?: string; pngBlob?: Blob; width?: number; height?: number } | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };
    const timer = window.setTimeout(() => finish(null), DRAWIO_EXPORT_TIMEOUT_MS);
    const onMessage = (event: MessageEvent) => {
      const target = iframe.contentWindow;
      if (!target || event.origin !== origin || event.source !== target || typeof event.data !== 'string' || event.data.length > 10_000_000) return;
      let data: { event?: string; data?: unknown };
      try { data = JSON.parse(event.data) as { event?: string; data?: unknown }; } catch { return; }
      if (data.event === 'init') {
        target.postMessage(JSON.stringify({ action: 'load', xml: source }), origin);
      } else if (data.event === 'load') {
        target.postMessage(JSON.stringify({ action: 'export', format: 'png', scale: 2, border: 16 }), origin);
      } else if (data.event === 'export' && typeof data.data === 'string') {
        if (data.data.startsWith('data:image/png;base64,')) {
          const decoded = dataUrlToPngBlob(data.data);
          if (!decoded) {
            finish(null);
            return;
          }
          void boundPngBlob(decoded).then(sized => {
            if (sized) {
              finish({ svg: svgData, pngBlob: sized.pngBlob, width: sized.width, height: sized.height });
            } else {
              finish(null);
            }
          });
        } else if (data.data.startsWith('data:image/svg+xml')) {
          svgData = data.data;
          finish({ svg: svgData });
        }
      }
    };
    window.addEventListener('message', onMessage);
    document.body.appendChild(iframe);
  });
}

async function captureDrawio(source: string, drawioOrigin?: string | null): Promise<NoteDiagramCaptureResult> {
  const { issues, parseError } = inspectDrawioStructure(source);
  const origin = approvedDrawioOrigin(drawioOrigin ?? undefined);
  if (parseError) {
    return {
      kind: 'drawio',
      ok: false,
      renderError: parseError,
      structuralIssues: issues,
      visualCaptureAvailable: false,
      visualCaptureReason: 'RENDER_FAILED',
    };
  }
  const hasErrors = issues.some(item => item.severity === 'error');
  if (!origin) {
    return {
      kind: 'drawio',
      ok: !hasErrors,
      structuralIssues: issues,
      visualCaptureAvailable: false,
      visualCaptureReason: 'DRAWIO_ORIGIN_UNCONFIGURED',
    };
  }
  const exported = await exportDrawioFromOrigin(source, origin);
  return {
    kind: 'drawio',
    ok: !hasErrors,
    structuralIssues: issues,
    svg: exported?.svg,
    pngBlob: exported?.pngBlob,
    width: exported?.width,
    height: exported?.height,
    visualCaptureAvailable: Boolean(exported?.pngBlob),
    visualCaptureReason: exported?.pngBlob ? undefined : 'DRAWIO_EXPORT_FAILED',
  };
}

/** Renders, structurally validates, and captures a bounded PNG for a Mermaid, Excalidraw, or Draw.io candidate. */
export async function captureDiagram(kind: NoteDiagramKind, source: string, options: DiagramCaptureOptions = {}): Promise<NoteDiagramCaptureResult> {
  const theme: NoteColorScheme = options.theme ?? 'light';
  if (kind === 'mermaid') return captureMermaid(source, theme);
  if (kind === 'excalidraw') return captureExcalidraw(source, theme);
  return captureDrawio(source, options.drawioOrigin);
}
