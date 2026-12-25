import { useEffect, useRef, useState } from 'react';
import { Button, Group, Select, TextInput } from '@mantine/core';
import type { Note, NoteCoreApi, NoteRelationsApi, NoteSummary, Page, Relation, RelationEvidence, RelationKind, RelationPredicate, RelationReviewState } from './model';
import { NotePicker } from './NotePicker';
import { useTranslation } from 'react-i18next';
import { ApiError } from './access';
import { formatFailure } from './connection';
import { activeNoteLocale } from './docmost/i18n';
import { HostLink, useNoteAccess, useNoteHost } from './hostRuntime';
import { ask } from './ask';
import { undoable } from './undoable';
import { useShortDateTime } from './dateTime';
import { byHand, originWords, placeWords } from './sourceWords';

const PREDICATES: { value: RelationPredicate; label: string }[] = [
  { value: 'RELATED_TO', label: 'Related note' },
  { value: 'SUPPORTS', label: 'This note supports it' },
  { value: 'DERIVED_FROM', label: 'Source of this note' },
  { value: 'SUPERSEDES', label: 'Replaced by this note' },
];
/** The same relation from the side of the other note. */
const INCOMING: Record<RelationPredicate, string> = { RELATED_TO: 'Related note', SUPPORTS: 'Supports this note', DERIVED_FROM: 'Made from this note', SUPERSEDES: 'Replaces this note' };
/** Only what is not settled is said. */
const KINDS: Partial<Record<RelationKind, string>> = { INFERRED: 'Inferred', UNCERTAIN: 'Uncertain' };
const STATES: Partial<Record<RelationReviewState, string>> = { PROPOSED: 'Pending review', REJECTED: 'Rejected' };

interface Props { api: NoteCoreApi; relations?: NoteRelationsApi; note: Note; panelVisible?: boolean; onOpen: (id: string) => void; onRevision: (note: Note) => void }

/** Typed relation assertions of a note: a person records accepted relations here and decides relations extracted from evidence. */
export function NoteRelations(props: Props) {
  return <NoteRelationsPanel key={props.note.id + ':' + props.note.spaceId + ':' + props.note.visibility} {...props}/>;
}

function NoteRelationsPanel({ api, relations: suppliedRelations, note, panelVisible = true, onOpen, onRevision }: Props) {
  const { t } = useTranslation();
  const relationApi = suppliedRelations ?? api as NoteCoreApi & NoteRelationsApi;
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const host = useNoteHost();
  const readOffline = () => Boolean(host.isOffline?.()) || (typeof navigator !== 'undefined' && navigator.onLine === false);
  const [offline, setOffline] = useState(readOffline);
  const short = useShortDateTime();
  /** Taken away here; the server hears of it when the time to undo is over. */
  const [removed, setRemoved] = useState<string[]>([]);
  const [relations, setRelations] = useState<Page<Relation>>({ items: [], nextCursor: null });
  const [target, setTarget] = useState<NoteSummary | null>(null);
  const [targetError, setTargetError] = useState('');
  /** Why the server refused the relation; the form keeps what was chosen. */
  const [refusal, setRefusal] = useState<{ field?: string; message: string }>();
  const [predicate, setPredicate] = useState<RelationPredicate>('RELATED_TO');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [pickerReset, setPickerReset] = useState(0);
  const [pickerRefresh, setPickerRefresh] = useState(0);
  const [accessLost, setAccessLost] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const visibleProp = useRef(panelVisible);
  visibleProp.current = panelVisible;
  const mounted = useRef(false);
  const revoked = useRef(false);
  const generation = useRef(0);
  const inFlight = useRef(false);
  const formOpened = useRef(false);
  function current(epoch = generation.current) {
    return mounted.current && !revoked.current && generation.current === epoch;
  }
  function isVisible() {
    if (!visibleProp.current) return false;
    const el = containerRef.current;
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden]')) return false;
    for (let detail = el.closest('details'); detail; detail = detail.parentElement?.closest('details') ?? null) {
      if (!detail.open) return false;
    }
    return true;
  }
  useEffect(() => {
    mounted.current = true;
    const off = onAccessLost(() => {
      revoked.current = true; generation.current++;
      setAccessLost(true); setRelations({ items: [], nextCursor: null }); setTarget(null);
      setTargetError(''); setPredicate('RELATED_TO'); setValidFrom(''); setValidTo(''); setError(''); setBusy(false); setLoaded(false);
    });
    const stopRefresh = onAccessRefresh(() => {
      generation.current++; setLoaded(false); setRelations({ items: [], nextCursor: null }); setTarget(null);
      setRefresh(value => value + 1);
    });
    const syncOffline = () => setOffline(Boolean(host.isOffline?.()) || (typeof navigator !== 'undefined' && navigator.onLine === false));
    syncOffline();
    window.addEventListener('online', syncOffline);
    window.addEventListener('offline', syncOffline);
    window.addEventListener('note-host-controls-changed', syncOffline);
    return () => {
      mounted.current = false; generation.current++; off(); stopRefresh();
      window.removeEventListener('online', syncOffline);
      window.removeEventListener('offline', syncOffline);
      window.removeEventListener('note-host-controls-changed', syncOffline);
    };
  }, [host]);
  useEffect(() => {
    if (revoked.current) return;
    let alive = true;
    const epoch = generation.current;
    setError(''); setBusy(true); setLoaded(false); setRelations({ items: [], nextCursor: null });
    relationApi.relations(note.id, null).then(value => { if (alive && current(epoch)) { formOpened.current = true; setRelations(value); setLoaded(true); } })
      .catch(e => { if (alive && current(epoch)) setError(e.message); }).finally(() => { if (alive && current(epoch)) setBusy(false); });
    return () => { alive = false; };
  }, [relationApi, note.id, note.revision, refresh]);
  async function perform(action: (isCurrent: () => boolean) => Promise<void>, mutation = false) {
    if (!current() || inFlight.current) return;
    const epoch = generation.current;
    const isCurrent = () => current(epoch);
    inFlight.current = true;
    setBusy(true); setError(''); setTargetError(''); setRefusal(undefined);
    try { await action(isCurrent); } catch (e) {
      if (!isCurrent()) return;
      if (e instanceof ApiError && e.code === 'INVALID_INPUT' && e.field === 'toNoteId') {
        setTargetError(t('Select the note to link again. {{message}}', { message: e.message }));
      } else if (e instanceof ApiError && e.code === 'INVALID_INPUT' && mutation) setRefusal({ field: e.field, message: e.field === 'predicate' ? t('This note is linked already.') : e.message });
      else { if (mutation) { setLoaded(false); setTarget(null); } setError((e as Error).message); }
    } finally {
      inFlight.current = false;
      if (isCurrent()) setBusy(false);
    }
  }
  async function decide(relation: Relation, decision: 'ACCEPTED' | 'REJECTED') {
    if (!current() || !loaded || !note.canEdit || inFlight.current) return;
    const reason = await ask({ title: decision === 'ACCEPTED' ? t('Accept relation') : t('Reject relation'), text: relation.title, reason: t('Reason'), confirm: decision === 'ACCEPTED' ? t('Accept relation') : t('Reject relation') });
    if (!reason || !current()) return;
    void perform(async isCurrent => {
      await relationApi.decideRelation(relation.id, relation.revision, decision, reason);
      if (!isCurrent()) return;
      const page = await relationApi.relations(note.id, null);
      if (isCurrent()) setRelations(page);
    }, true);
  }
  function remove(relation: Relation) {
    if (offline) return;
    const fallback = t('Could not unlink “{{title}}”. Please try again.', { title: relation.title });
    const back = () => { if (mounted.current) setRemoved(values => values.filter(id => id !== relation.id)); };
    setRemoved(values => [...values, relation.id]);
    undoable({
      text: t('Unlinked “{{title}}”', { title: relation.title }),
      undo: back,
      failureMessage: fallback,
      settle: async () => {
        try {
          await relationApi.removeRelation!(relation.id, relation.revision);
          if (current()) {
            setPickerRefresh(value => value + 1);
            onRevision(await api.note(note.id));
          }
        } catch (failure) {
          back();
          const message = formatFailure(failure, fallback);
          if (current()) {
            setError(message);
            if (isVisible()) return;
          }
          throw new Error(message);
        }
      },
    });
  }
  const shown = relations.items.filter(value => !removed.includes(value.id));
  if (accessLost) return <p role="alert">{t('Access has changed. Reopen the note.')}</p>;
  return <div ref={containerRef} className="note-relations">
    {error && <div className="note-relation-error">
      <p role="alert">{error}</p>
      {!busy && <Button size="compact-xs" variant="subtle" onClick={() => { if (current()) setRefresh(value => value + 1); }}>{t('Reload relations')}</Button>}
    </div>}
    {busy && <p role="status">{t('Processing…')}</p>}
    {shown.map(value => <article className="note-relation" key={`${note.id}:${note.revision}:${value.id}`}>
      <Button variant="subtle" size="compact-sm" onClick={() => { if (current()) onOpen(value.targetNoteId); }}>{value.title}</Button>
      <p>
        {[t(value.direction === 'INCOMING' ? INCOMING[value.predicate] : PREDICATES.find(item => item.value === value.predicate)?.label ?? ''),
          [value.actorLabel, value.createdAt && short(value.createdAt)].filter(Boolean).join(', '),
          value.reviewState !== 'ACCEPTED' && KINDS[value.kind] && t(KINDS[value.kind]!), STATES[value.reviewState] && t(STATES[value.reviewState]!)].filter(Boolean).join(' · ')}
        {value.validFrom && ` · ${t('From {{date}}', { date: new Date(value.validFrom).toLocaleDateString(activeNoteLocale()) })}`}
        {value.validTo && ` · ${t('Until {{date}}', { date: new Date(value.validTo).toLocaleDateString(activeNoteLocale()) })}`}
        {value.evidenceCount > 0 && ` · ${t('Evidence: {{evidence}}', { evidence: value.evidenceCount })}`}
      </p>
      {!byHand(value.provenance) && <p style={{ whiteSpace: 'pre-wrap' }}>{originWords(value.provenance, t)}</p>}
      {value.evidenceCount > 0 && <SupportingEvidence api={relationApi} relationId={value.id}/>}
      {note.canEdit && value.reviewState === 'PROPOSED' && <Group>
        <Button size="xs" disabled={busy || !loaded} onClick={() => void decide(value, 'ACCEPTED')}>{t('Accept relation')}</Button>
        <Button size="xs" variant="outline" disabled={busy || !loaded} onClick={() => void decide(value, 'REJECTED')}>{t('Reject relation')}</Button>
      </Group>}
      {note.canEdit && value.reviewState !== 'PROPOSED' && relationApi.removeRelation && <>
        <Button className="note-relation-unlink" size="compact-xs" variant="subtle" color="gray" disabled={busy || !loaded || offline} title={offline ? t('Unlinking is available while online.') : undefined} aria-label={t('Unlink {{title}}', { title: value.title })} onClick={() => remove(value)}>{t('Unlink')}</Button>
        {offline && <p className="note-relation-offline-note context-muted">{t('Unlinking is available while online.')}</p>}
      </>}
    </article>)}
    {!shown.length && !busy && !error && <p>{t('No relations yet.')}</p>}
    {relations.nextCursor !== null && <Button disabled={busy || !loaded} onClick={() => { if (loaded) void perform(async isCurrent => {
      const page = await relationApi.relations(note.id, relations.nextCursor);
      if (isCurrent()) setRelations({ items: [...relations.items, ...page.items].slice(-100), nextCursor: page.nextCursor });
    }); }}>{t('Show more relations')}</Button>}
    {note.canEdit && formOpened.current && <form hidden={!loaded} onSubmit={event => {
      event.preventDefault();
      if (!current() || !loaded || !note.canEdit || !target || targetError) return;
      void perform(async isCurrent => {
        await relationApi.relate(note.id, target.id, predicate, { validFrom: validFrom ? new Date(validFrom).toISOString() : null, validTo: validTo ? new Date(validTo).toISOString() : null });
        if (!isCurrent()) return;
        setTarget(null); setValidFrom(''); setValidTo(''); setPickerReset(value => value + 1);
        const page = await relationApi.relations(note.id, null);
        if (!isCurrent()) return;
        setRelations(page);
        const updated = await api.note(note.id);
        if (isCurrent()) onRevision(updated);
      }, true);
    }}>
      <NotePicker api={api} relations={relationApi} spaceId={note.spaceId} relationNoteId={note.id} label={t('Note to link')} selected={target} onSelect={value => { if (current()) { setTarget(value); setTargetError(''); setRefusal(undefined); } }} disabled={busy} error={targetError} resetKey={pickerReset} refreshKey={pickerRefresh}/>
      <Select label={t('Relation')} data={PREDICATES.map(item => ({ ...item, label: t(item.label) }))} value={predicate} error={refusal?.field === 'predicate' ? <span role="alert">{refusal.message}</span> : undefined} onChange={value => { if (value && current()) { setPredicate(value as RelationPredicate); setRefusal(undefined); } }} allowDeselect={false}/>
      <TextInput type="date" label={t('Effective from')} value={validFrom} onChange={event => { if (current()) setValidFrom(event.currentTarget.value); }}/>
      <TextInput type="date" label={t('Effective until')} value={validTo} min={validFrom || undefined} onChange={event => { if (current()) setValidTo(event.currentTarget.value); }}/>
      {refusal && refusal.field !== 'predicate' && <p role="alert">{refusal.message}</p>}
      <Button type="submit" disabled={busy || !loaded || !target || !!targetError}>{t('Add relation')}</Button>
    </form>}
  </div>;
}

function SupportingEvidence({ api, relationId }: { api: NoteRelationsApi; relationId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return <section>
    <Button size="xs" variant="subtle" aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? t('Hide relation evidence') : t('Show relation evidence')}</Button>
    {open && <SupportingEvidencePage api={api} relationId={relationId}/>}
  </section>;
}

function SupportingEvidencePage({ api, relationId }: { api: NoteRelationsApi; relationId: string }) {
  const { t } = useTranslation();
  const { onAccessLost } = useNoteAccess();
  const [cursors, setCursors] = useState<string[]>([]);
  const [page, setPage] = useState<Page<RelationEvidence>>();
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const cursor = cursors.at(-1) ?? null;
  useEffect(() => {
    let alive = true; setPage(undefined); setError('');
    const off = onAccessLost(() => { alive = false; setPage(undefined); setError(t('Access has changed. Reopen the note.')); });
    api.relationEvidence(relationId, cursor).then(value => { if (alive) setPage(value); })
      .catch(value => { if (alive) setError((value as Error).message); });
    return () => { alive = false; off(); };
  }, [api, relationId, cursor, refresh]);
  if (error) return <div><p role="alert">{error}</p><Button size="xs" onClick={() => setRefresh(value => value + 1)}>{t('Reload evidence')}</Button></div>;
  if (!page) return <p role="status">{t('Loading evidence…')}</p>;
  return <section aria-label={t('Relation evidence')}>
    {!page.items.length && <p>{t('No evidence is currently visible.')}</p>}
    {page.items.map(value => <article key={value.id}>
      <HostLink destination={{ kind: 'source', spaceId: value.spaceId, revisionId: value.sourceRevisionId }}>{value.sourceTitle}</HostLink>
      <p>{[t('Source version {{revision}}', { revision: value.sourceRevision }), placeWords(value.locator, t)].filter(Boolean).join(' · ')}</p>
      <blockquote style={{ whiteSpace: 'pre-wrap' }}>{value.excerpt}</blockquote>
      {value.excerptTruncated && <p>{t('This is an excerpt. See the source for full context.')}</p>}
    </article>)}
    <Group aria-label={t('Evidence pages')}>
      <Button size="xs" disabled={!cursors.length} onClick={() => setCursors(value => value.slice(0, -1))}>{t('Previous evidence')}</Button>
      <Button size="xs" disabled={page.nextCursor === null} onClick={() => page.nextCursor !== null && setCursors(value => [...value, page.nextCursor!])}>{t('Next evidence')}</Button>
      <Button size="xs" onClick={() => setRefresh(value => value + 1)}>{t('Refresh evidence')}</Button>
    </Group>
  </section>;
}
