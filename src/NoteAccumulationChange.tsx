import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';
import type { NoteAccumulationChange as Change, NoteKnowledgeContextApi } from './model';

export function NoteAccumulationChange({ api, id }: { api: NoteKnowledgeContextApi; id: string }) {
  const { t } = useTranslation();
  const [value, setValue] = useState<Change>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let alive = true;
    setValue(undefined); setError('');
    api.accumulationChange(id).then(result => { if (alive) setValue(result); })
      .catch(failure => { if (alive) setError((failure as Error).message); });
    return () => { alive = false; };
  }, [api, id, attempt]);
  if (error) return <div role="alert">{error} <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Reload change details')}</button></div>;
  if (!value) return <p role="status">{t('Reading the change details…')}</p>;
  return <section className="accumulation-comparison" aria-label={t('Before and after with applied criteria')}>
    <h4>{t('Before change')}</h4>
    {value.before ? <><p>{t('Version {{revision}}', { revision: value.before.revision })} · {value.before.title}</p><pre>{value.before.body}</pre></> : <p>{t('Before the note was created.')}</p>}
    <h4>{t('Applied proposal content')}</h4><pre>{value.operationBody}</pre>
    <h4>{t('After change')}</h4>
    {value.after ? <><p>{t('Version {{revision}}', { revision: value.after.revision })} · {value.after.title}</p><pre>{value.after.body}</pre></> : <p>{t('No version is currently viewable.')}</p>}
    <h4>{t('Criteria applied to this change')}</h4>
    <ul>
      <li>{value.preserveHumanFields ? t('Human edits preserved') : t('Includes proposals that change human edits')}</li>
      <li>{value.requireEvidence ? t('Evidence required') : t('No evidence requirement')}</li>
      <li>{value.excludePrivateExamples ? t('Private examples excluded') : t('Uses examples allowed by current permissions')}</li>
    </ul>
    <p>{t('Application policy:')} {value.reviewPolicy === 'REVIEW' ? t('Apply after review') : value.reviewPolicy === 'SAFE_AUTO_KNOWLEDGE' ? t('Automatically apply only safe knowledge changes') : value.reviewPolicy}</p>
    <p>{t('Allowed documents:')} {value.allowedDocumentTypes.join(', ') || t('No format restriction')}</p>
  </section>;
}
