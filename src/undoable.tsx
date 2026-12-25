import { useEffect, useRef, useState } from 'react';
import { Button } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { formatFailure } from './connection';

const UNDO_TIME = 8_000;
const FAILURE_TIME = 8_000;

export interface Undoable {
  text: string;
  undo: () => void;
  /** The time to undo is over: what could not be brought back from the server is sent only now. */
  settle?: () => void | Promise<void>;
  /** Fallback sentence shown when `settle` fails without a specific message. */
  failureMessage?: string;
}
const places: ((step: Undoable) => void)[] = [];
const failurePlaces: ((message: string) => void)[] = [];

/** Says what was done, with a button that takes it back. Without a place for the button the step counts at once. */
export function undoable(step: Undoable) {
  const place = places.at(-1);
  if (place) place(step);
  else void runSettle(step);
}

/** Shows a delayed-action failure sentence in the shared toast area when the originating panel may no longer be visible. */
export function reportUndoFailure(message: string) {
  const place = failurePlaces.at(-1);
  if (place && message.trim()) place(message.trim());
}

function runSettle(step: Undoable, onFailure?: (message: string) => void) {
  if (!step.settle) return;
  try {
    const result = step.settle();
    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
      void Promise.resolve(result).catch(failure => {
        const message = formatFailure(failure, step.failureMessage ?? '');
        if (message) onFailure?.(message);
      });
    }
  } catch (failure) {
    const message = formatFailure(failure, step.failureMessage ?? '');
    if (message) onFailure?.(message);
  }
}

/** Stands once in the GUI, inside its root. A new step settles the one before it; so does leaving the page. */
export function UndoToast() {
  const { t } = useTranslation();
  const [step, setStep] = useState<Undoable>();
  const [failure, setFailure] = useState<string>();
  const current = useRef<Undoable>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const failureTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const fallbackRef = useRef('');
  fallbackRef.current = t('The action could not be completed. Please try again.');
  const take = () => { const now = current.current; clearTimeout(timer.current); current.current = undefined; setStep(undefined); return now; };
  useEffect(() => {
    const showFailure = (message: string) => {
      clearTimeout(failureTimer.current);
      setFailure(message || fallbackRef.current);
      failureTimer.current = setTimeout(() => setFailure(undefined), FAILURE_TIME);
    };
    const settle = () => {
      const done = take();
      if (done) runSettle(done, message => showFailure(message || fallbackRef.current));
    };
    const show = (next: Undoable) => {
      settle();
      clearTimeout(failureTimer.current);
      setFailure(undefined);
      current.current = next;
      setStep(next);
      timer.current = setTimeout(settle, UNDO_TIME);
    };
    places.push(show);
    failurePlaces.push(showFailure);
    window.addEventListener('pagehide', settle);
    return () => {
      places.splice(places.indexOf(show), 1);
      failurePlaces.splice(failurePlaces.indexOf(showFailure), 1);
      clearTimeout(failureTimer.current);
      window.removeEventListener('pagehide', settle);
      settle();
    };
  }, []);
  if (step) {
    return <div className="note-closed-tab" role="status">
      <span>{step.text}</span>
      <Button size="compact-sm" variant="subtle" onClick={() => take()?.undo()}>{t('Undo')}</Button>
    </div>;
  }
  if (failure) {
    return <div className="note-closed-tab" role="alert">
      <span>{failure}</span>
      <Button size="compact-sm" variant="subtle" onClick={() => { clearTimeout(failureTimer.current); setFailure(undefined); }}>{t('Close')}</Button>
    </div>;
  }
  return null;
}
