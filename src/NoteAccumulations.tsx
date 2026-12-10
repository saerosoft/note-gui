import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { NoteAccumulation, NoteKnowledgeContextApi, Page } from './model';
import { NoteEvidence } from './NoteEvidence';
import { NoteAccumulationChange } from './NoteAccumulationChange';
import { HostLink } from './hostRuntime';
import { useNoteDateTime } from './dateTime';

const operationLabels: Record<string, string> = { CREATE_NOTE: 'Note created', APPEND_NOTE: 'Append proposal applied', REPLACE_NOTE: 'Replace proposal applied' };

export function NoteAccumulations({ api, noteId }: { api: NoteKnowledgeContextApi; noteId: string }) {
  const { t } = useTranslation();
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? null;
  const [page, setPage] = useState<Page<NoteAccumulation>>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setPage(undefined); setError('');
    api.accumulations(noteId, cursor).then(result => { if (alive) setPage(result); })
      .catch(failure => { if (alive) setError((failure as Error).message); });
    return () => { alive = false; };
  }, [api, noteId, cursor, attempt]);
  return <section className="context-card note-accumulations" aria-label={t('Accumulation history')}>
    <h2>{t('Accumulation history')}</h2>
    <p className="context-muted">{t('Applied proposals and their evidence at the time, newest first. Older material may stay in the history without changing the current summary. The actual result is shown in before/after, and human-written bodies and earlier versions are preserved.')}</p>
    {error && <p role="alert">{error} <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Reload accumulation history')}</button></p>}
    {!page && !error && <p role="status">{t('Reading the accumulation history…')}</p>}
    {page && <>
      {!page.items.length && <p>{t('No summaries have been applied.')}</p>}
      {page.items.map(item => <Accumulation key={item.id} api={api} item={item}/>)}
      <nav className="context-pagination" aria-label={t('Accumulation history pages')}>
        <button type="button" disabled={!cursors.length} onClick={() => setCursors(value => value.slice(0, -1))}>{t('Previous applied changes')}</button>
        <span>{t('Page {{page}}', { page: cursors.length + 1 })}</span>
        <button type="button" disabled={page.nextCursor === null} onClick={() => { if (page.nextCursor !== null) setCursors(value => [...value, page.nextCursor!]); }}>{t('Next applied changes')}</button>
      </nav>
    </>}
  </section>;
}

function Accumulation({ api, item }: { api: NoteKnowledgeContextApi; item: NoteAccumulation }) {
  const { t } = useTranslation();
  const date = useNoteDateTime();
  const [expanded, setExpanded] = useState(false);
  return <article className="accumulation-item">
    <details><summary><span className="accumulation-heading"><span>{operationLabels[item.kind] ? t(operationLabels[item.kind]) : item.kind}</span>{' · '}<span>{t('Version {{revision}}', { revision: item.resultRevision })}</span></span>{' · '}<time className="context-muted" dateTime={item.appliedAt}>{date(item.appliedAt)}</time></summary>
    <h3>{item.title}</h3>
    <p className="preserve">{item.preview}</p>
    <p className="context-muted">{t('Applied at')} <time dateTime={item.appliedAt}>{date(item.appliedAt)}</time> · {item.actorName || t('Unknown user')} · {item.automatic ? t('Applied automatically by policy') : t('Applied after review by {{reviewer}}', { reviewer: item.reviewerName || t('Unknown user') })}</p>
    <NoteEvidence evidence={item.evidence} evidenceCount={item.evidenceCount}/>
     <p className="applied-rules">{t('Applied rules:')} {item.rules.length ? item.rules.map(rule => <HostLink key={rule.versionId} destination={{ kind: 'rule', spaceId: item.spaceId, rulesetId: rule.rulesetId, versionId: rule.versionId }}>{rule.name} v{rule.versionNumber}</HostLink>) : t('No application record')}</p>
    <div className="context-actions">
      <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? t('Hide before/after and criteria') : t('Show before/after and criteria')}</button>
       <HostLink destination={{ kind: 'review', spaceId: item.spaceId, id: item.changeSetId, reviewKind: 'changeSet', operationId: item.id }}>{t('Application record')}</HostLink>
       <HostLink destination={{ kind: 'ruleImprovements', spaceId: item.spaceId }}>{t('Rule improvement proposals')}</HostLink>
    </div>
    {expanded && <NoteAccumulationChange api={api} id={item.id}/>}
    </details>
  </article>;
}
