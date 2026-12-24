import { createContext, useContext, useMemo } from 'react';
import { activeNoteLocale, docmostI18n } from './docmost/i18n';
import type { NoteLocale } from './host';

export function createNoteDateTimeFormatter(timeZone?: string, locale: NoteLocale = 'ko-KR') {
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const label = formatter.resolvedOptions().timeZone;
  return (value: string) => {
    const instant = new Date(value);
    return Number.isNaN(instant.getTime()) ? docmostI18n.t('Unknown time') : formatter.format(instant) + ' (' + label + ')';
  };
}

/** The short form that people read: the time today, the day this year, the date before that. */
export function shortDateTime(value: string, timeZone?: string, locale: NoteLocale = 'ko-KR', now = new Date()): string {
  const instant = new Date(value);
  if (Number.isNaN(instant.getTime())) return docmostI18n.t('Unknown time');
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(date);
  const form = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone, ...options }).format(instant);
  if (day(instant) === day(now)) return form({ hour: 'numeric', minute: '2-digit' });
  if (day(instant).slice(0, 4) === day(now).slice(0, 4)) return form({ month: locale === 'ko-KR' ? 'long' : 'short', day: 'numeric', weekday: 'short' });
  return form({ year: 'numeric', month: locale === 'ko-KR' ? 'long' : 'short', day: 'numeric' });
}
export const NoteTimeZoneContext = createContext<string | undefined>(undefined);

export const NoteDateTimeContext = createContext<ReturnType<typeof createNoteDateTimeFormatter> | null>(null);

export function useNoteDateTime() {
  const inherited = useContext(NoteDateTimeContext);
  return useMemo(() => inherited ?? createNoteDateTimeFormatter(), [inherited]);
}

export function useShortDateTime() {
  const timeZone = useContext(NoteTimeZoneContext);
  return (value: string) => shortDateTime(value, timeZone, activeNoteLocale());
}
