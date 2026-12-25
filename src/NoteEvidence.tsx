import { useTranslation } from 'react-i18next';
import type { NoteAccumulation } from './model';
import { HostLink, useNoteHost } from './hostRuntime';
import { useNoteDateTime, useShortDateTime } from './dateTime';
import { placeWords } from './sourceWords';

/** Each source as a card: what it says, where that stands and when it was said. */
export function NoteEvidence({ evidence, evidenceCount }: Pick<NoteAccumulation, 'evidence' | 'evidenceCount'>) {
  const { t } = useTranslation();
  const short = useShortDateTime(), date = useNoteDateTime();
  const technical = useNoteHost().showTechnicalDetails?.();
  return <>
    {evidence.map(item => <section key={item.id} className="note-evidence" data-visibility={item.visibility} aria-label={t('{{title}} evidence', { title: item.title })}>
      <blockquote>{item.quote}{item.quoteTruncated && ' …'}</blockquote>
      <div className="evidence-heading">
        <HostLink destination={{ kind: 'source', spaceId: item.spaceId, revisionId: item.revisionId }}>{item.title}</HostLink>
        {placeWords(item.locator, t) && <span className="context-muted">{placeWords(item.locator, t)}</span>}
        {item.occurredAt && <time className="context-muted" dateTime={item.occurredAt} title={date(item.occurredAt)}>{short(item.occurredAt)}</time>}
        {item.visibility !== 'SPACE' && <span className="visibility-label">{item.visibility === 'PRIVATE' ? t('Only me') : t('Admins only')}</span>}
      </div>
      {item.effectiveAt && item.effectiveAt !== item.occurredAt && <p className="context-muted">{t('Effective {{date}}', { date: short(item.effectiveAt) })}</p>}
      {technical && <p className="context-muted"><code>{item.locator}</code></p>}
    </section>)}
    {evidenceCount > evidence.length && <p className="context-muted">{t('Showing {{shown}} viewable evidence items. Check the full application record for the rest.', { shown: evidence.length })}</p>}
  </>;
}
