import { useEffect, useRef, useState } from 'react';
import { Button } from '@mantine/core';
import { useTranslation } from 'react-i18next';

const UNDO_TIME = 8_000;

export interface Undoable {
  text: string;
  undo: () => void;
  /** The time to undo is over: what could not be brought back from the server is sent only now. */
  settle?: () => void;
}
const places: ((step: Undoable) => void)[] = [];

/** Says what was done, with a button that takes it back. Without a place for the button the step counts at once. */
export function undoable(step: Undoable) {
  const place = places.at(-1);
  if (place) place(step); else step.settle?.();
}

/** Stands once in the GUI, inside its root. A new step settles the one before it; so does leaving the page. */
export function UndoToast() {
  const { t } = useTranslation();
  const [step, setStep] = useState<Undoable>();
  const current = useRef<Undoable>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const take = () => { const now = current.current; clearTimeout(timer.current); current.current = undefined; setStep(undefined); return now; };
  useEffect(() => {
    const settle = () => take()?.settle?.();
    const show = (next: Undoable) => { settle(); current.current = next; setStep(next); timer.current = setTimeout(settle, UNDO_TIME); };
    places.push(show);
    window.addEventListener('pagehide', settle);
    return () => { places.splice(places.indexOf(show), 1); window.removeEventListener('pagehide', settle); settle(); };
  }, []);
  return step ? <div className="note-closed-tab" role="status">
    <span>{step.text}</span>
    <Button size="compact-sm" variant="subtle" onClick={() => take()?.undo()}>{t('Undo')}</Button>
  </div> : null;
}
