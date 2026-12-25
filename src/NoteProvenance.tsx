import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';
import type { Note, NoteKnowledgeContextApi, Provenance } from './model';
import { HostLink } from './hostRuntime';

const REVIEW_STATES = { PENDING: 'Pending review', ACCEPTED: 'Accepted', REJECTED: 'Rejected' };

interface Props { api: NoteKnowledgeContextApi; note: Note }

/** Links from a note to the sources, rules, reviews and actions it came from or leads to, opened in the product web application. */
export function NoteProvenance({ api, note }: Props) {
  const { t } = useTranslation();
  const [value, setValue] = useState<Provenance>();
  const [error, setError] = useState('');
  const loadedFor = useRef<{ api: NoteKnowledgeContextApi; id: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const sameNote = loadedFor.current?.api === api && loadedFor.current.id === note.id;
    loadedFor.current = { api, id: note.id };
    if (!sameNote) { setError(''); setValue(undefined); }
    api.provenance(note)
      .then(result => { if (alive) { setError(''); setValue(result); } })
      .catch(e => { if (alive) { setValue(undefined); setError((e as Error).message); } });
    return () => { alive = false; };
  }, [api, note]);
  return <section className="note-provenance" aria-label={t('Source, rule, review and action links')}>
    <h3>{t('Source, rule, review and action links')}</h3>
    {error && <p role="alert">{error}</p>}
    {!value && !error && <p role="status">{t('Reading…')}</p>}
    {value && <>
      <h4>{t('Original')}</h4>
       {value.sources.length ? <ul>{value.sources.map(item => <li key={item.revisionId}><HostLink destination={{ kind: 'source', spaceId: item.spaceId, revisionId: item.revisionId }}>{item.title}</HostLink></li>)}</ul> : <p>{t('No sources have been applied.')}</p>}
      <h4>{t('Applied rules')}</h4>
       {value.rules.length ? <ul>{value.rules.map(item => <li key={item.versionId}><HostLink destination={{ kind: 'rule', spaceId: item.spaceId, rulesetId: item.rulesetId, versionId: item.versionId }}>{item.label}</HostLink></li>)}</ul> : <p>{t('No applied rule records.')}</p>}
      <h4>{t('Review')}</h4>
       {value.reviews.length ? <ul>{value.reviews.map(item => <li key={`${item.kind}:${item.id}`}><HostLink destination={{ kind: 'review', spaceId: item.spaceId, id: item.id, reviewKind: item.kind }}>{item.title}</HostLink>{item.status && ` · ${t(REVIEW_STATES[item.status])}`}</li>)}</ul> : <p>{t('No review records.')}</p>}
      <h4>{t('Related actions')}</h4>
       {value.actions.length ? <ul>{value.actions.map(item => <li key={item.id}><HostLink destination={{ kind: 'action', spaceId: item.spaceId, id: item.id }}>{item.title}</HostLink></li>)}</ul> : <p>{t('No linked actions.')}</p>}
       <HostLink destination={{ kind: 'createAction', spaceId: note.spaceId, noteId: note.id }}>{t('Create an action from this note')}</HostLink>
    </>}
  </section>;
}
