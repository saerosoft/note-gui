import { useTranslation } from 'react-i18next';
import type { Note, NoteKnowledgeContextApi } from './model';
import { NoteAccumulations } from './NoteAccumulations';
import { NoteProvenance } from './NoteProvenance';
import { HostLink } from './hostRuntime';

export function NoteKnowledgeContext({ api, note }: { api: NoteKnowledgeContextApi; note: Note }) {
  const { t } = useTranslation();
  return <aside className="knowledge-context" aria-label={t('Note evidence and accumulation history')}>
    <nav className="context-actions" aria-label={t('Continue from this note')}>
       <HostLink destination={{ kind: 'conflicts', spaceId: note.spaceId, noteId: note.id }}>{t('Update reviews and open items')}</HostLink>
       <HostLink destination={{ kind: 'createAction', spaceId: note.spaceId, noteId: note.id }}>{t('Create action')}</HostLink>
    </nav>
    <section className="context-card" aria-label={t('Criteria for applying new sources')}>
      <h2>{t('Criteria for applying new sources')}</h2>
      <ul>
        <li>{t('New facts accumulate into existing knowledge.')}</li>
        <li>{t("Clear changes follow the source's application policy.")}</li>
        <li>{t('Uncertain, conflicting and human-edit changes are reviewed.')}</li>
        <li>{t('Old material collected late is also preserved as history and evidence.')}</li>
      </ul>
      <p className="context-muted">{t('Collection order is kept apart from when the source occurred and took effect. The rules actually applied are shown in each applied change.')}</p>
    </section>
    <NoteProvenance api={api} note={note}/>
    <NoteAccumulations key={`${note.id}:${note.revision}`} api={api} noteId={note.id}/>
  </aside>;
}
