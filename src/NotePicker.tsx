import { useEffect, useRef, useState } from 'react';
import { Button, TextInput } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import type { NoteCoreApi, NoteRelationsApi, NoteSummary } from './model';
import { RelationNotePicker } from './RelationNotePicker';
import { useNoteAccess } from './hostRuntime';

interface Props { api: NoteCoreApi & Partial<NoteRelationsApi>; relations?: NoteRelationsApi; spaceId: string; label: string; selected: NoteSummary | null; onSelect: (note: NoteSummary | null) => void; exclude?: string[]; disabled?: boolean; relationNoteId?: string; error?: string; resetKey?: number; refreshKey?: number }

/** Relation targets use their authorized selector; navigation keeps its existing readable-note search. */
export function NotePicker(props: Props) {
  return props.relationNoteId
     ? <RelationNotePicker key={props.spaceId + ':' + props.relationNoteId} api={props.relations ?? props.api as NoteRelationsApi} coreApi={props.api} spaceId={props.spaceId} noteId={props.relationNoteId} label={props.label} selected={props.selected} onSelect={props.onSelect} disabled={props.disabled} error={props.error} resetKey={props.resetKey} refreshKey={props.refreshKey}/>
    : <ReadableNotePicker {...props}/>;
}

function ReadableNotePicker({ api, spaceId, label, selected, onSelect, exclude = [], disabled = false }: Props) {
  const { t } = useTranslation();
  const access = useNoteAccess();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NoteSummary[] | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const revoked = useRef(false);
  const selection = useRef({ selected, onSelect }); selection.current = { selected, onSelect };
  useEffect(() => {
    const text = query.trim();
    let alive = true;
    let timer = 0;
    async function load() {
      window.clearTimeout(timer);
      const epoch = ++generation.current;
      setResults(null); setError('');
      if (!text || revoked.current) return;
      try { const values = await api.findNotes(spaceId, text); if (alive && epoch === generation.current) setResults(values); }
      catch (failure) { if (alive && epoch === generation.current) setError((failure as Error).message); }
    }
    setResults(null); setError('');
    timer = window.setTimeout(() => { void load(); }, 250);
    const stopRefresh = access.onAccessRefresh(() => {
      if (selection.current.selected) selection.current.onSelect(null);
      return load();
    });
    const stopLost = access.onAccessLost(() => {
      revoked.current = true; generation.current++; window.clearTimeout(timer);
      setResults(null); setError('');
      if (selection.current.selected) selection.current.onSelect(null);
    });
    return () => { alive = false; generation.current++; window.clearTimeout(timer); stopRefresh(); stopLost(); };
  }, [api, spaceId, query, access]);
  if (selected) {
    return <div className="note-picker">
      <span>{label}: <strong>{selected.title}</strong></span>
      <Button size="xs" variant="subtle" disabled={disabled} onClick={() => onSelect(null)}>{t('Choose again')}</Button>
    </div>;
  }
  const candidates = results?.filter(value => !exclude.includes(value.id)) ?? [];
  return <div className="note-picker">
    <TextInput label={label} placeholder={t('Find by note title')} value={query} disabled={disabled} maxLength={200} onChange={event => setQuery(event.currentTarget.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }}/>
    {error && <p role="alert">{error}</p>}
    {results && !candidates.length && <p>{t('No notes found.')}</p>}
    {candidates.length > 0 && <ul aria-label={t('{{label}} search results', { label })}>
      {candidates.map(value => <li key={value.id}><Button size="compact-sm" ml={-8} maw="100%" variant="subtle" disabled={disabled} onClick={() => { onSelect(value); setQuery(''); }}>{value.title}</Button></li>)}
    </ul>}
  </div>;
}
