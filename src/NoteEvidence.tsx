import { useTranslation } from 'react-i18next';
import type { NoteAccumulation } from './model';
import { HostLink } from './hostRuntime';
import { useNoteDateTime } from './dateTime';
import { placeWords } from './sourceWords';


export function NoteEvidence({ evidence, evidenceCount }: Pick<NoteAccumulation, 'evidence' | 'evidenceCount'>) {
  const { t } = useTranslation();
  const date = useNoteDateTime();
  return <>
    {evidence.map(item => <section key={item.id} className="note-evidence" data-visibility={item.visibility} aria-label={t('{{title}} evidence', { title: item.title })}>
      <div className="evidence-heading">
         <HostLink destination={{ kind: 'source', spaceId: item.spaceId, revisionId: item.revisionId }}>{item.title}</HostLink>
        {item.visibility !== 'SPACE' && <span className="visibility-label">{item.visibility === 'PRIVATE' ? t('Only me') : t('Admins only')}</span>}
      </div>
      <blockquote>{item.quote}</blockquote>
      {item.quoteTruncated && <p className="context-muted">{t('This is part of the original text. Check the full content in the source.')}</p>}
      {placeWords(item.locator, t) && <p className="context-muted">{placeWords(item.locator, t)}</p>}
      <p className="context-muted">{item.occurredAt ? t('Occurred {{date}}', { date: date(item.occurredAt) }) : t('Occurrence time unknown')} · {item.effectiveAt ? t('Effective {{date}}', { date: date(item.effectiveAt) }) : t('Effective time unknown')}</p>
    </section>)}
    {evidenceCount > evidence.length && <p className="context-muted">{t('Showing {{shown}} viewable evidence items. Check the full application record for the rest.', { shown: evidence.length })}</p>}
  </>;
}
