import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNoteAccess } from '../hostRuntime';

const svgDataUri = 'data:image/svg+xml';

export function DrawioPreview({ source, origin }: { source?: string; origin: string | null }) {
  const { onAccessLost } = useNoteAccess();
  const { t } = useTranslation();
  const frame = useRef<HTMLIFrameElement>(null);
  const [image, setImage] = useState<{ source: string; url: string }>();
  const [revoked, setRevoked] = useState(false);
  useEffect(() => onAccessLost(() => { setImage(undefined); setRevoked(true); }), [onAccessLost]);
  const rendered = image?.source === source;
  useEffect(() => {
    if (!origin || !source || revoked || rendered) return;
    const receive = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.origin !== origin || event.source !== target || typeof event.data !== 'string' || event.data.length > 10_000_000) return;
      let data: { event?: string; data?: unknown };
      try { data = JSON.parse(event.data); } catch { return; }
      if (data.event === 'init') target.postMessage(JSON.stringify({ action: 'load', xml: source }), origin);
      if (data.event === 'load') target.postMessage(JSON.stringify({ action: 'export', format: 'svg' }), origin);
      if (data.event === 'export' && typeof data.data === 'string' && data.data.startsWith(svgDataUri)) setImage({ source, url: data.data });
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [origin, source, revoked, rendered]);
  useEffect(() => {
    if (!origin || !source || revoked || rendered) return;
    let previous = document.activeElement;
    const remember = (event: FocusEvent) => { if (event.target !== frame.current) previous = event.target as Element; };
    // Draw.io focuses its own window when it loads; the hidden export frame hands the keyboard back to whoever had it.
    const reclaim = () => {
      if (!frame.current || document.activeElement !== frame.current) return;
      frame.current.blur();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
    document.addEventListener('focusin', remember);
    window.addEventListener('blur', reclaim);
    return () => { document.removeEventListener('focusin', remember); window.removeEventListener('blur', reclaim); };
  }, [origin, source, revoked, rendered]);
  if (!origin || !source || revoked) return null;
  if (image && rendered) return <div className="drawio-preview"><img src={image.url} alt={t('Draw.io diagram preview')}/></div>;
  return <div className="drawio-preview">
    <p role="status">{t('Loading drawing preview…')}</p>
    {/* Draw.io measures text while exporting, so the frame stays laid out but off-screen instead of display:none. */}
    <iframe key={origin} ref={frame} title="Draw.io preview" aria-hidden tabIndex={-1} className="drawio-preview-frame" sandbox="allow-scripts allow-same-origin"
      src={`${origin}/?embed=1&proto=json&spin=0&stealth=1&pwa=0&plugins=0&drafts=0`}/>
  </div>;
}
