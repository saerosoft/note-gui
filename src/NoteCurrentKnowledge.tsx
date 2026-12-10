import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CurrentKnowledgeItem, CurrentKnowledgePage, NoteKnowledgeContextApi } from './model';
import { NoteEvidence } from './NoteEvidence';
import { NoteAccumulationChange } from './NoteAccumulationChange';
import { HostLink } from './hostRuntime';
import { useNoteDateTime } from './dateTime';

const claims: Record<CurrentKnowledgeItem['claimKind'], string> = {
  CONFIRMED_FACT: 'Confirmed fact', REQUEST: 'Proposal or request', INFERENCE: 'Inferred · unconfirmed', UNSPECIFIED: 'Confirmation unclassified',
};

export function NoteCurrentKnowledge({ api, noteId, spaceId }: { api: NoteKnowledgeContextApi; noteId: string; spaceId: string }) {
  const { t } = useTranslation();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? null;
  const [page, setPage] = useState<CurrentKnowledgePage>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true; setPage(undefined); setError('');
    api.currentKnowledge(noteId, cursor).then(value => { if (alive) setPage(value); })
      .catch(failure => { if (alive) setError((failure as Error).message); });
    return () => { alive = false; };
  }, [api, noteId, cursor, attempt]);
  return <section className="context-card note-current" aria-label={t('Current summary')}>
    <h2>{t('Current summary')}</h2>
    <p className="context-muted">{t('These items are currently valid. Proposals, requests and inferences are kept apart from confirmed facts. Earlier content and evidence are preserved in the accumulation history.')}</p>
    {error && <div role="alert"><p>{error}</p><button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Reload current summary')}</button></div>}
    {!page && !error && <p role="status">{t('Reading the current summary…')}</p>}
    {page && <>
      <p className="context-muted">{t('As of note version {{revision}}', { revision: page.revision })}</p>
      {page.bodyOrigin === 'LEGACY_UNCLASSIFIED' && <p className="legacy-body-notice">{t('The existing body needs its authorship and validity checked.')}</p>}
      {!page.items.length && <p>{page.bodyOrigin === 'LEGACY_UNCLASSIFIED' ? t('No current items have been separated out.') : t('No summary is currently valid.')}</p>}
      {page.items.map(item => <CurrentItem key={item.id} api={api} item={item} spaceId={spaceId}/>)}
      <nav className="context-pagination" aria-label={t('Current summary pages')}>
        <button type="button" disabled={!cursors.length} onClick={() => setCursors(value => value.slice(0, -1))}>{t('Previous current items')}</button>
        <span>{t('Page {{page}}', { page: cursors.length + 1 })}</span>
        <button type="button" disabled={page.nextCursor === null} onClick={() => { if (page.nextCursor !== null) setCursors(value => [...value, page.nextCursor!]); }}>{t('Next current items')}</button>
      </nav>
    </>}
  </section>;
}

function CurrentItem({ api, item, spaceId }: { api: NoteKnowledgeContextApi; item: CurrentKnowledgeItem; spaceId: string }) {
  const { t } = useTranslation();
  const date = useNoteDateTime();
  const [expanded, setExpanded] = useState(false);
  return <article className="current-knowledge-item">
    <span className="claim-label" data-claim={item.claimKind}>{t(claims[item.claimKind])}</span>
    <p className="preserve">{item.body}</p>
    <details><summary>{t('Evidence and application record · {{evidence}}', { evidence: item.evidenceCount })}</summary>
      <NoteEvidence evidence={item.evidence} evidenceCount={item.evidenceCount}/>
      <p className="context-muted">{t('Applied at')} <time dateTime={item.appliedAt}>{date(item.appliedAt)}</time> · {t('Version {{revision}}', { revision: item.resultRevision })}</p>
       <p className="applied-rules">{t('Applied rules:')} {item.rules.length ? item.rules.map(rule => <HostLink key={rule.versionId} destination={{ kind: 'rule', spaceId, rulesetId: rule.rulesetId, versionId: rule.versionId }}>{rule.name} v{rule.versionNumber}</HostLink>) : t('No application record')}</p>
      <div className="context-actions"><button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? t('Hide before/after and criteria') : t('Show before/after and criteria')}</button></div>
      {expanded && <NoteAccumulationChange api={api} id={item.id}/>}
    </details>
  </article>;
}
