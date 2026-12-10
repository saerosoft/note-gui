import { useEffect, useRef, useState } from 'react';
import { Button, Group, TextInput } from '@mantine/core';
import type { NoteRelationsApi, NoteSummary, RelationTargetPage } from './model';
import { useNoteAccess } from './hostRuntime';
import { ApiError } from './access';
import { useTranslation } from 'react-i18next';
import { activeNoteLocale } from './docmost/i18n';

interface Props {
  api: NoteRelationsApi; noteId: string; label: string; selected: NoteSummary | null;
  onSelect: (note: NoteSummary | null) => void; disabled?: boolean; error?: string;
}
interface Revalidation { resolve: () => void; reject: (reason: unknown) => void }

/** The server applies relation audience/owner rules before counting and paging. */
export function RelationNotePicker({ api, noteId, label, selected, onSelect, disabled = false, error: fieldError }: Props) {
  const { t } = useTranslation();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const [query, setQuery] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [answer, setAnswer] = useState<RelationTargetPage | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [revoked, setRevoked] = useState(false);
  const generation = useRef(0);
  const revalidation = useRef<Revalidation | undefined>(undefined);
  const typing = useRef(false);
  const denied = useRef(false);
  const select = useRef(onSelect); select.current = onSelect;
  const cursor = cursors.at(-1) ?? null;
  useEffect(() => {
    function retire() {
      const pending = revalidation.current; revalidation.current = undefined;
      // No projection remains to install after retirement; the session still awaits guarded adapter work.
      pending?.resolve();
    }
    const lost = onAccessLost(() => {
      denied.current = true; generation.current++; retire();
      setRevoked(true); setAnswer(null); setError(''); setLoading(false); select.current(null);
    });
    const refresh = onAccessRefresh(() => {
      if (denied.current) return Promise.reject(new ApiError('Relation target access is no longer available.', 'ACCESS_DENIED'));
      generation.current++; retire(); typing.current = false;
      setAnswer(null); setError(''); setLoading(true); setCursors([]); select.current(null);
      const pending = new Promise<void>((resolve, reject) => { revalidation.current = { resolve, reject }; });
      setRefresh(value => value + 1);
      return pending;
    });
    return () => { generation.current++; retire(); lost(); refresh(); };
  }, [onAccessLost, onAccessRefresh]);
  useEffect(() => {
    setAnswer(null); setError('');
    if (revoked || selected) { setLoading(!!revalidation.current && !revoked); return; }
    let alive = true;
    let timer = 0;
    const pending = revalidation.current;
    const load = async () => {
      window.clearTimeout(timer);
      const epoch = ++generation.current;
      setAnswer(null); setError('');
      setLoading(true);
      try {
        const page = await api.findRelationNotes(noteId, query.trim(), cursor);
        if (alive && epoch === generation.current) {
          setAnswer(page);
          if (pending && pending === revalidation.current) { revalidation.current = undefined; pending.resolve(); }
        }
      } catch (failure) {
        if (alive && epoch === generation.current) {
          setError((failure as Error).message);
          if (pending && pending === revalidation.current) { revalidation.current = undefined; pending.reject(failure); }
        }
      } finally {
        if (alive && epoch === generation.current) setLoading(false);
      }
    };
    const debounce = typing.current && !pending; typing.current = false; setLoading(true);
    if (debounce) timer = window.setTimeout(() => { void load(); }, 250); else void load();
    return () => { alive = false; generation.current++; window.clearTimeout(timer); };
  }, [api, noteId, query, cursor, refresh, revoked, selected]);
  if (revoked) return <p role="alert">{t('Access has changed. Reopen the note.')}</p>;
  if (selected && !revalidation.current) return <div className="note-picker">
    <span>{label}: <strong>{selected.title}</strong></span>
    <Button size="xs" variant="subtle" disabled={disabled} onClick={() => onSelect(null)}>{t('Choose again')}</Button>
    {fieldError && <p role="alert">{fieldError}</p>}
  </div>;
  const page = answer?.noteId === noteId ? answer : null;
  return <div className="note-picker" aria-busy={loading}>
    <TextInput
      label={label}
      description={t('Only notes in the same space and visibility can be linked. Private notes must also share an owner.')}
      placeholder={t('Search by note title or body')}
      value={query}
      disabled={disabled}
      maxLength={200}
      error={fieldError ? <span role="alert">{fieldError}</span> : undefined}
      onChange={event => { typing.current = event.currentTarget.value !== query; setQuery(event.currentTarget.value); setCursors([]); setAnswer(null); setError(''); }}
      onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}/>
    {loading && <p role="status">{t('Loading notes to link…')}</p>}
    {error && <div><p role="alert">{error}</p><Button size="xs" variant="subtle" disabled={disabled || loading} onClick={() => setRefresh(value => value + 1)}>{t('Retry search')}</Button></div>}
    {page && <>
      <p>{t('Linkable notes: {{total}}', { total: page.total.toLocaleString(activeNoteLocale()) })}</p>
      {!page.items.length && <p>{page.total ? t('No targets remain on this page. Go back a page or change the search.') : t('No linkable notes found.')}</p>}
      {page.items.length > 0 && <ul aria-label={t('{{label}} search results', { label })}>
        {page.items.map(value => <li key={value.id}><Button size="xs" variant="subtle" disabled={disabled || loading} onClick={() => onSelect(value)}>{value.title}</Button></li>)}
      </ul>}
      <Group aria-label={t('{{label}} pages', { label })}>
        <Button size="xs" variant="subtle" disabled={disabled || loading || !cursors.length} onClick={() => { setAnswer(null); setCursors(value => value.slice(0, -1)); }}>{t('Previous targets')}</Button>
        <span>{t('Results page {{page}}', { page: cursors.length + 1 })}</span>
        <Button size="xs" variant="subtle" disabled={disabled || loading || page.nextCursor === null} onClick={() => {
          if (page.nextCursor !== null) { setAnswer(null); setCursors(value => [...value, page.nextCursor!]); }
        }}>{t('Next targets')}</Button>
      </Group>
    </>}
  </div>;
}
