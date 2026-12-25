import type { TFunction } from 'i18next';

const PLACES = { turn: 'Statement {{number}}', message: 'Message {{number}}', page: 'Page {{number}}', line: 'Line {{number}}' } as const;

/** The place in a source in words. A locator that only a machine understands has none. */
export function placeWords(locator: string, t: TFunction): string {
  const [, kind, number] = /(?:^|:)(turn|message|page|line):(\d+)$/.exec(locator) ?? [];
  return kind ? t(PLACES[kind as keyof typeof PLACES], { number }) : '';
}
/** Whether a person linked the notes. Then the name says enough. */
export const byHand = (provenance: string) => ['Human-authored note relation', 'Linked from native client', 'manual'].includes(provenance);
/** Where a relation comes from in words. */
export function originWords(provenance: string, t: TFunction): string {
  return provenance.startsWith('source-revision:') ? t('Found in a source') : provenance;
}
