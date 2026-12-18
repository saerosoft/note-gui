import { createInstance, type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import korean from '../vendor/docmost/client/locales/ko-KR.json';
import coreKorean from '../locales/ko-KR/core.json';
import shellKorean from '../locales/ko-KR/shell.json';
import relationsKorean from '../locales/ko-KR/relations.json';
import knowledgeKorean from '../locales/ko-KR/knowledge.json';
import editorKorean from '../locales/ko-KR/editor.json';
import englishTerms from '../locales/en-US/terms.json';
import type { NoteLocale } from '../host';

export const noteLocales: readonly NoteLocale[] = ['ko-KR', 'en-US'];
export const defaultNoteLocale: NoteLocale = 'ko-KR';

export const docmostI18n: i18n = createInstance();
// Keys are English source text; sentences contain '.' and ':' and are never nested paths or namespaces.
void docmostI18n.use(initReactI18next).init({
  lng: defaultNoteLocale, fallbackLng: 'en', initAsync: false,
  keySeparator: false, nsSeparator: false,
  interpolation: { escapeValue: false },
  resources: {
    'ko-KR': { translation: { ...korean, ...coreKorean, ...shellKorean, ...relationsKorean, ...knowledgeKorean, ...editorKorean } },
    // English text is the key; these entries only replace source wording that differs from the product's terms.
    'en-US': { translation: englishTerms },
  },
});

export function normalizeNoteLocale(locale: unknown): NoteLocale {
  if (locale === undefined) return defaultNoteLocale;
  if (!noteLocales.includes(locale as NoteLocale)) throw new RangeError(`Unsupported locale: ${String(locale)}`);
  return locale as NoteLocale;
}

/** The active editor locale; also used by modules that format text outside React. */
export function activeNoteLocale(): NoteLocale {
  return docmostI18n.language === 'en-US' ? 'en-US' : 'ko-KR';
}
