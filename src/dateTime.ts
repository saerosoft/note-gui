import { createContext, useContext, useMemo } from 'react';
import { docmostI18n } from './docmost/i18n';
import type { NoteLocale } from './host';

export function createNoteDateTimeFormatter(timeZone?: string, locale: NoteLocale = 'ko-KR') {
  const formatter = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
  const label = formatter.resolvedOptions().timeZone;
  return (value: string) => {
    const instant = new Date(value);
    return Number.isNaN(instant.getTime()) ? docmostI18n.t('Unknown time') : formatter.format(instant) + ' (' + label + ')';
  };
}

export const NoteDateTimeContext = createContext<ReturnType<typeof createNoteDateTimeFormatter> | null>(null);

export function useNoteDateTime() {
  const inherited = useContext(NoteDateTimeContext);
  return useMemo(() => inherited ?? createNoteDateTimeFormatter(), [inherited]);
}
