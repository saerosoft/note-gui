// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

const capture = vi.hoisted(() => vi.fn());
vi.mock('./docmost/diagramCapture', () => ({ captureDiagram: capture }));
const { drawDiagram } = await import('./drawing');

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:picture');
  URL.revokeObjectURL = vi.fn();
  Object.defineProperty(HTMLImageElement.prototype, 'decode', { configurable: true, value: () => Promise.resolve() });
});

it('puts a Mermaid drawing on the page as SVG', async () => {
  capture.mockResolvedValue({ svg: '<svg><text>A</text></svg>' });
  expect((await drawDiagram('mermaid', 'graph TD\n A')).querySelector('svg text')?.textContent).toBe('A');
});

it('shows the other drawings as pictures, so nothing inside them runs', async () => {
  capture.mockResolvedValue({ svg: '<svg><script>1</script></svg>' });
  const drawn = await drawDiagram('excalidraw', '{}');
  expect(drawn.querySelector('img')?.src).toBe('blob:picture');
  expect(drawn.querySelector('svg')).toBeNull();
  capture.mockResolvedValue({ pngBlob: new Blob(['x'], { type: 'image/png' }) });
  expect((await drawDiagram('drawio', '<mxfile/>')).querySelector('img')).not.toBeNull();
});

it('rejects a source that cannot be drawn', async () => {
  capture.mockResolvedValue({ renderError: 'Parse error on line 2' });
  await expect(drawDiagram('mermaid', 'nonsense')).rejects.toThrow('Parse error on line 2');
});
