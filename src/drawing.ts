import type { NoteColorScheme, NoteDiagramKind } from './host';
import { captureDiagram } from './docmost/diagramCapture';

/** Draws a diagram for a page that shows a note without the editor. It rejects when the source cannot be drawn. */
export async function drawDiagram(kind: NoteDiagramKind, source: string, options: { theme?: NoteColorScheme; drawioOrigin?: string } = {}): Promise<HTMLElement> {
  const drawn = await captureDiagram(kind, source, options);
  const place = document.createElement('div');
  if (kind === 'mermaid' && drawn.svg) {
    // The renderer cleans this markup before it hands it over.
    place.innerHTML = drawn.svg;
    return place;
  }
  const picture = drawn.svg && !drawn.svg.startsWith('data:') ? new Blob([drawn.svg], { type: 'image/svg+xml;charset=utf-8' }) : drawn.pngBlob;
  if (!picture && !drawn.svg) throw new Error(drawn.renderError ?? 'The diagram could not be drawn.');
  const image = document.createElement('img');
  const address = picture ? URL.createObjectURL(picture) : drawn.svg!;
  if (picture) image.addEventListener('load', () => URL.revokeObjectURL(address), { once: true });
  image.src = address;
  place.append(image);
  await image.decode?.();
  return place;
}
