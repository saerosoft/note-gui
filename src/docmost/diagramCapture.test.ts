// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { captureDiagram } from './diagramCapture';

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: vi.fn(async (_id: string, source: string) => {
      if (source.includes('BROKEN')) {
        throw new Error('Syntax error in text: unexpected token BROKEN');
      }
      return { svg: '<svg viewBox="0 0 320 180"><rect x="10" y="10" width="100" height="40"/><text x="20" y="30">Start</text></svg>' };
    }),
  },
}));

describe('diagramCapture', () => {
  it('captures mermaid syntax errors cleanly and validates valid SVG output', async () => {
    const failed = await captureDiagram('mermaid', 'graph TD\n  BROKEN');
    expect(failed.ok).toBe(false);
    expect(failed.renderError).toContain('BROKEN');
    expect(failed.structuralIssues.some(i => i.code === 'MERMAID_SYNTAX_ERROR')).toBe(true);

    const passed = await captureDiagram('mermaid', 'graph TD\n  A --> B');
    expect(passed.ok).toBe(true);
    expect(passed.svg).toContain('<svg');
    expect(passed.structuralIssues.filter(i => i.severity === 'error')).toHaveLength(0);
  });

  it('detects structural issues in Excalidraw scenes (empty, broken bindings, heavy overlap)', async () => {
    const emptyScene = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} });
    const emptyRes = await captureDiagram('excalidraw', emptyScene);
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.structuralIssues.some(i => i.code === 'EXCALIDRAW_EMPTY_SCENE')).toBe(true);

    const brokenScene = JSON.stringify({
      type: 'excalidraw',
      version: 2,
      elements: [
        { id: 'box-1', type: 'rectangle', x: 0, y: 0, width: 100, height: 60 },
        { id: 'box-2', type: 'rectangle', x: 5, y: 5, width: 100, height: 60 },
        { id: 'arr-1', type: 'arrow', x: 100, y: 30, width: 50, height: 0, startBinding: { elementId: 'box-1' }, endBinding: { elementId: 'missing-box' } },
      ],
      appState: {},
      files: {},
    });
    const brokenRes = await captureDiagram('excalidraw', brokenScene);
    expect(brokenRes.structuralIssues.some(i => i.code === 'EXCALIDRAW_BROKEN_BINDING')).toBe(true);
    expect(brokenRes.structuralIssues.some(i => i.code === 'EXCALIDRAW_ELEMENT_OVERLAP')).toBe(true);
  });

  it('validates Draw.io XML structure, blocks XXE/unsafe markup, and reports unconfigured drawioOrigin honestly', async () => {
    const unsafe = await captureDiagram('drawio', '<!DOCTYPE foo><mxfile><diagram><mxGraphModel><root/></mxGraphModel></diagram></mxfile>');
    expect(unsafe.ok).toBe(false);
    expect(unsafe.structuralIssues.some(i => i.code === 'DRAWIO_UNSAFE_XML')).toBe(true);

    const brokenRef = await captureDiagram(
      'drawio',
      '<mxfile><diagram name="P1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="e1" edge="1" parent="1" source="missing" target="1"/></root></mxGraphModel></diagram></mxfile>',
    );
    expect(brokenRef.ok).toBe(false);
    expect(brokenRef.structuralIssues.some(i => i.code === 'DRAWIO_INVALID_CELL_REFERENCE')).toBe(true);

    const valid = await captureDiagram(
      'drawio',
      '<mxfile><diagram name="P1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="API" style="rounded=1;fontSize=14;orthogonalLoop=1;" vertex="1" parent="1"><mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>',
    );
    expect(valid.ok).toBe(true);
    expect(valid.visualCaptureAvailable).toBe(false);
    expect(valid.visualCaptureReason).toBe('DRAWIO_ORIGIN_UNCONFIGURED');
    expect(valid.pngBase64).toBeUndefined();

    const unsafeHandler = await captureDiagram(
      'drawio',
      '<mxfile><diagram name="P1"><mxGraphModel><root><mxCell id="0" onload="alert(1)"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>',
    );
    expect(unsafeHandler.ok).toBe(false);
    expect(unsafeHandler.structuralIssues.some(i => i.code === 'DRAWIO_UNSAFE_XML')).toBe(true);
  });
});
