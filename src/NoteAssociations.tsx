import { useEffect, useRef, useState } from 'react';
import { Button, Group, Text, TextInput } from '@mantine/core';
import type { Note } from './model';
import type { NoteAssociation, NoteAssociationPage, NoteAssociationsApi, NoteAssociationState, NoteAssociationTarget, SetNoteAssociation } from './collaboration';
import { ApiError } from './access';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';
import { useNoteAccess, useNoteContentAccess, useNotePolicy } from './hostRuntime';

interface Props { api: NoteAssociationsApi; note: Note; onOpen: (id: string) => void }
interface Selection { target: { id: string; title: string }; state: NoteAssociationState | null }

export function NoteAssociations({ api, note, onOpen }: Props) {
  const { t } = useTranslation();
  const access = useNoteAccess();
  const policyApi = useNotePolicy();
  const policy = useNoteContentAccess(note.spaceId);
  const canWrite = policyApi ? !!(policy?.capabilities.read && policy.capabilities.write) : note.canEdit;
  const [page, setPage] = useState<NoteAssociationPage<NoteAssociation>>();
  const [targets, setTargets] = useState<NoteAssociationPage<NoteAssociationTarget>>();
  const [cursor, setCursor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  const [targetCursor, setTargetCursor] = useState<string | null>(null);
  const [targetPrevious, setTargetPrevious] = useState<(string | null)[]>([]);
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [selection, setSelection] = useState<Selection>();
  const [pending, setPending] = useState<SetNoteAssociation>();
  const [replayable, setReplayable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const current = (epoch: number) => mounted.current && generation.current === epoch;

  async function load(epoch: number, listCursor: string | null = null, searchCursor: string | null = null, search = '') {
    setLoaded(false);
    const [list, options] = await Promise.all([api.list(note.id, listCursor), api.targets(note.id, search, searchCursor)]);
    if (!current(epoch)) return;
    setPage(list); setTargets(options); setCursor(listCursor); setTargetCursor(searchCursor); setLoaded(true);
  }
  async function perform(action: (epoch: number) => Promise<void>) {
    if (!mounted.current || inFlight.current || revoked) return;
    const epoch = generation.current;
    inFlight.current = true; setBusy(true); setError('');
    try { await action(epoch); }
    catch (failure) { if (current(epoch)) setError((failure as Error).message); }
    finally { if (current(epoch)) { inFlight.current = false; setBusy(false); } }
  }
  useEffect(() => {
    mounted.current = true;
    void perform(epoch => load(epoch));
    const lost = access.onAccessLost(() => {
      generation.current++; setRevoked(true); setPage(undefined); setTargets(undefined);
      setSelection(undefined); setPending(undefined); setLoaded(false); setBusy(false); setError('');
    });
    const refresh = access.onAccessRefresh(async () => {
      const epoch = ++generation.current;
      inFlight.current = true; setBusy(true); setError(''); setPage(undefined); setTargets(undefined);
      setSelection(undefined); setPending(undefined); setPrevious([]); setTargetPrevious([]); setQuery(''); setAppliedQuery('');
      try { await load(epoch); }
      catch (failure) { if (current(epoch)) setError((failure as Error).message); throw failure; }
      finally { if (current(epoch)) { inFlight.current = false; setBusy(false); } }
    });
    return () => { mounted.current = false; generation.current++; lost(); refresh(); };
  }, [api, note.id, access]);

  function select(target: Selection['target']) {
    if (pending) return;
    void perform(async epoch => {
      setSelection(undefined);
      const state = await api.state(note.id, target.id);
      if (current(epoch)) setSelection({ target, state });
    });
  }
  async function write(input: SetNoteAssociation, epoch: number) {
    setPending(input); setReplayable(true);
    let acknowledged = false;
    try {
      const state = await api.set(note.id, input);
      if (!current(epoch)) return;
      acknowledged = true;
      setPending(undefined); setReplayable(false);
      setSelection(value => value?.target.id === input.targetNoteId ? { ...value, state } : value);
      setPrevious([]); setTargetPrevious([]); setQuery(''); setAppliedQuery('');
      await load(epoch);
    } catch (failure) {
      if (current(epoch) && !acknowledged && failure instanceof ApiError && ['CONFLICT', 'INVALID_INPUT', 'NOT_FOUND', 'FORBIDDEN', 'ACCESS_DENIED'].includes(failure.code)) setReplayable(false);
      throw failure;
    }
  }
  function change(targetNoteId: string, revision: number, linked: boolean) {
    if (!canWrite || !loaded || pending) return;
    void perform(epoch => write({ targetNoteId, expectedRevision: revision, linked, requestId: crypto.randomUUID() }, epoch));
  }
  if (revoked) return <p role="alert">{t('Access has changed. Reopen the note.')}</p>;
  return <section aria-label={t('Note links')}>
    {error && <p role="alert">{error}</p>}{busy && <p role="status">{t('Loading links…')}</p>}
    {pending && !busy && <Group>
      {replayable && canWrite && <Button onClick={() => void perform(epoch => write(pending, epoch))}>{t('Retry the same request')}</Button>}
      <Button variant="subtle" onClick={() => void perform(async epoch => {
        const state = await api.state(note.id, pending.targetNoteId);
        if (!current(epoch)) return;
        setPending(undefined); setReplayable(false);
        setSelection(value => value?.target.id === pending.targetNoteId ? { ...value, state } : value);
        setPrevious([]); setTargetPrevious([]); setQuery(''); setAppliedQuery('');
        await load(epoch);
      })}>{t('Reload link state')}</Button>
    </Group>}
    {error && !pending && !busy && <Button variant="subtle" onClick={() => void perform(epoch => load(epoch, cursor, targetCursor, appliedQuery))}>{t('Reload link list')}</Button>}
    {page && <Text size="sm">{t('Links: {{total}}', { total: page.total })}</Text>}
    {loaded && page?.total === 0 && <p>{t('No linked notes.')}</p>}
    {page?.items.map(item => <article key={item.id}>
      <Button variant="subtle" onClick={() => onOpen(item.targetNoteId)}>{item.title}</Button>
      <Text size="xs" c="dimmed">{t('Author: {{author}} · Link version {{revision}}', { author: item.creatorName ?? item.creatorId, revision: item.revision })}</Text>
      {item.authoredBody !== null && <p>{item.authoredBody}{item.authoredBodyTruncated ? '…' : ''}</p>}
      {canWrite && <Button size="xs" disabled={busy || !!pending || !loaded} onClick={() => change(item.targetNoteId, item.revision, false)}>{t('Unlink')}</Button>}
    </article>)}
    <Group>
      <Button size="xs" disabled={!previous.length || busy || !!pending} onClick={() => void perform(async epoch => { await load(epoch, previous.at(-1) ?? null, targetCursor, appliedQuery); if (current(epoch)) setPrevious(values => values.slice(0, -1)); })}>{t('Previous links')}</Button>
      <Button size="xs" disabled={page?.nextCursor == null || busy || !!pending} onClick={() => void perform(async epoch => { await load(epoch, page!.nextCursor, targetCursor, appliedQuery); if (current(epoch)) setPrevious(values => [...values.slice(-30), cursor]); })}>{t('Next links')}</Button>
    </Group>
    {canWrite && <>
      <form onSubmit={event => { event.preventDefault(); if (pending || busy) return; setSelection(undefined); const search = query.trim(); setAppliedQuery(search); setTargetCursor(null); setTargetPrevious([]); void perform(epoch => load(epoch, cursor, null, search)); }}>
        <TextInput label={t('Search link targets')} value={query} maxLength={200} disabled={busy || !!pending} onChange={event => setQuery(event.currentTarget.value)}/>
        <Button type="submit" size="xs" disabled={busy || !!pending}>{t('Search targets')}</Button>
      </form>
      <div aria-label={t('Link targets')}>{targets?.items.map(target => <Button key={target.id} size="xs" variant="subtle" disabled={busy || !!pending || !loaded} onClick={() => select(target)}>{target.title}</Button>)}</div>
      {loaded && targets?.total === 0 && <p>{t('No notes can be linked.')}</p>}
      <Group>
        <Button size="xs" disabled={!targetPrevious.length || busy || !!pending} onClick={() => void perform(async epoch => { await load(epoch, cursor, targetPrevious.at(-1) ?? null, appliedQuery); if (current(epoch)) setTargetPrevious(values => values.slice(0, -1)); })}>{t('Previous link targets')}</Button>
        <Button size="xs" disabled={targets?.nextCursor == null || busy || !!pending} onClick={() => void perform(async epoch => { await load(epoch, cursor, targets!.nextCursor, appliedQuery); if (current(epoch)) setTargetPrevious(values => [...values.slice(-30), targetCursor]); })}>{t('Next link targets')}</Button>
      </Group>
      {selection && <Group><Text size="sm">{t('Selected: {{title}}', { title: selection.target.title })}</Text><Button size="xs" disabled={busy || !!pending || !loaded} onClick={() => change(selection.target.id, selection.state?.revision ?? 0, !selection.state?.linked)}>{selection.state?.linked ? t('Unlink selected') : t('Link note')}</Button></Group>}
    </>}
  </section>;
}
