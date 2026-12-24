import { useEffect, useState, type RefObject } from 'react';

const PREPARE = 'note-print-prepare';
const pause = (time: number) => new Promise(resolve => setTimeout(resolve, time));

/** Pictures load when they come near the screen; paper needs all of them. */
export function useNearScreen(container: RefObject<HTMLElement | null>, loading: boolean) {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const show = () => setNear(true);
    if (!('IntersectionObserver' in window)) { show(); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) show(); }, { rootMargin: '200px' });
    if (container.current) observer.observe(container.current);
    window.addEventListener(PREPARE, show);
    return () => { observer.disconnect(); window.removeEventListener(PREPARE, show); };
  }, [container]);
  useEffect(() => { container.current?.toggleAttribute('data-loading-media', loading); }, [container, loading]);
  return [near, setNear] as const;
}

const mediaLoading = () => document.querySelector('[data-print] [data-loading-media]') !== null
  || [...document.querySelectorAll<HTMLImageElement>('[data-print] img')].some(image => !image.complete);

/** Opens the print dialog once every picture of the note is there, at the latest after ten seconds. */
export async function printLoaded() {
  if (mediaLoading()) {
    window.dispatchEvent(new Event(PREPARE));
    // A drawing is painted some moments after its file has arrived.
    for (let quiet = 0, tries = 0; quiet < 4 && tries < 100; tries += 1) {
      await pause(100);
      quiet = mediaLoading() ? 0 : quiet + 1;
    }
  }
  window.print();
}
