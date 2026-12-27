import { useEffect, useRef, useState, type FocusEvent, type KeyboardEvent } from 'react';
import { ActionIcon, Button, Group, NativeSelect, Switch, TextInput } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import type { Note, NoteCoreApi, PropertyValue } from './model';
import { useNoteAccess, useNoteHost } from './hostRuntime';
import { ApiError } from './access';
import { undoable } from './undoable';
import { useTranslation } from 'react-i18next';
import { activeNoteLocale } from './docmost/i18n';
import { deleteMapEntry, setMapEntry } from './mapState';

/** The line of a property that is not saved yet. The other lines go by their name: a host may give a property another id while it is written. */
const NEW = '';
const TYPES = { TEXT: 'Text', NUMBER: 'Number', BOOLEAN: 'Yes/No', DATE: 'Date' } as const;

/** One line that is being written. `before` is the saved value it started from. */
interface PropertyEdit { value: PropertyValue; before?: PropertyValue; error?: string; saving?: boolean; uncertain?: boolean; deleting?: boolean }
export interface PropertyDraft {
  values: PropertyValue[]; revision: number; edits: ReadonlyMap<string, PropertyEdit>;
  /** Somebody would lose something. */ dirty: boolean; busy: boolean;
  error: string; loaded?: { id: string; revision: number; generation: number };
}
export function createPropertyDraft(revision: number): PropertyDraft {
  return { values: [], revision, edits: new Map(), dirty: false, busy: false, error: '' };
}
const sameValue = (first?: PropertyValue, second?: PropertyValue) => first?.valueType === second?.valueType && first?.value === second?.value;
const untouched = ({ value, before }: PropertyEdit) => before ? sameValue(value, before) : !value.key.trim() && (!value.value || value.valueType === 'BOOLEAN');

interface Props { api: NoteCoreApi; note: Note; dirty: boolean; draft?: PropertyDraft; onDraftChange?: (transform: (draft: PropertyDraft) => PropertyDraft) => void; isCurrent?: () => boolean; onRevision: (note: Note) => void }

/** The properties of a note as lines "name  value". A line is written in its place and saved when it is left. */
export function NoteProperties({ api, note, dirty, draft: suppliedDraft, onDraftChange, isCurrent, onRevision }: Props) {
  const { t } = useTranslation();
  const access = useNoteAccess();
  const schemaProperties = useNoteHost().noteActions?.getPropertySchema?.() ?? [];
  const [localDraft, setLocalDraft] = useState(() => createPropertyDraft(note.revision));
  const state = suppliedDraft ?? localDraft;
  const write = onDraftChange ?? setLocalDraft;
  const latest = useRef({ state, note }); latest.current = { state, note };
  const update = (transform: (value: PropertyDraft) => Partial<PropertyDraft>) => write(value => {
    const next = { ...value, ...transform(value) }, edits = [...next.edits.values()];
    return { ...next, dirty: edits.some(edit => !untouched(edit)), busy: edits.some(edit => edit.saving) };
  });
  const setEdit = (key: string, edit: PropertyEdit | undefined) => update(({ edits }) => ({ edits: edit ? setMapEntry(edits, key, edit) : deleteMapEntry(edits, key) }));
  const root = useRef<HTMLDivElement>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const ownsTab = isCurrent ?? (() => mounted.current);
  const authorized = state.loaded?.id === note.id && state.loaded.generation === access.generation;
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);

  async function readConsistent() {
    for (let tries = 0; tries < 5; tries++) {
      const before = await api.note(note.id);
      const values = await api.properties(note.id);
      const after = await api.note(note.id);
      if (before.revision === after.revision) return { now: after, values };
    }
    throw new Error(t('Properties changed while reading. Please try again.'));
  }

  useEffect(() => {
    let alive = true; let sequence = 0;
    async function load(consistent = false) {
      const request = ++sequence, generation = access.generation;
      const needsConsistent = consistent || attempt > 0 || Boolean(latest.current.state.error) || [...latest.current.state.edits.values()].some(edit => edit.uncertain);
      setLoading(true); update(() => ({ error: '' }));
      try {
        if (needsConsistent) {
          const { now, values } = await readConsistent();
          if (alive && request === sequence && generation === access.generation) {
            update(({ edits }) => {
              const nextEdits = new Map<string, PropertyEdit>();
              for (const [editKey, edit] of edits) {
                if (edit.uncertain) {
                  const saved = values.find(item => item.key === edit.value.key);
                  if (edit.deleting ? !saved : sameValue(saved, edit.value)) continue;
                  nextEdits.set(editKey, { ...edit, uncertain: false });
                } else nextEdits.set(editKey, edit);
              }
              return { values, edits: nextEdits, revision: now.revision, error: '', loaded: { id: now.id, revision: now.revision, generation } };
            });
            if (now.revision !== latest.current.note.revision) onRevision(now);
          }
        } else {
          const values = await api.properties(note.id);
          if (alive && request === sequence && generation === access.generation) update(() => ({ values, revision: note.revision, loaded: { id: note.id, revision: note.revision, generation } }));
        }
      } catch (failure) { if (alive && request === sequence) update(() => ({ error: (failure as Error).message })); }
      finally { if (alive && request === sequence) setLoading(false); }
    }
    const { loaded } = latest.current.state;
    if (attempt || loaded?.id !== note.id || loaded.revision !== note.revision || loaded.generation !== access.generation) void load(attempt > 0);
    const stop = access.onAccessRefresh(() => load(false));
    return () => { alive = false; sequence++; stop(); };
  }, [api, note.id, note.revision, access, attempt]);

  // One change after the other: each one is a new version of the note.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  function change(key: string, edit: PropertyEdit, send: (revision: number) => Promise<void>, wanted: PropertyValue | undefined, done?: () => void, deleting = false) {
    setEdit(key, { ...edit, saving: true, uncertain: false, error: undefined });
    const generation = access.generation, alive = () => ownsTab() && generation === access.generation;
    const show = ({ now, values }: Awaited<ReturnType<typeof readConsistent>>) => {
      update(() => ({ values, revision: now.revision, error: '', loaded: { id: now.id, revision: now.revision, generation } }));
      onRevision(now);
    };
    queue.current = queue.current.then(async () => {
      if (!alive()) return;
      try {
        let revision = Math.max(latest.current.state.revision, latest.current.note.revision);
        for (let again = 0; ; again++) {
          try { await send(revision); break; }
          catch (failure) {
            if (!(failure instanceof ApiError) || failure.code !== 'CONFLICT' || again === 3) throw failure;
            // The text of the note was saved meanwhile, or somebody else was faster. Only the same property is a real conflict.
            const seen = await readConsistent(), theirs = seen.values.find(value => value.key === edit.value.key);
            if (!alive()) return;
            if (sameValue(theirs, wanted)) break;
            if (!sameValue(theirs, edit.before)) {
              show(seen);
              setEdit(key, { ...edit, before: theirs, error: theirs ? t('Somebody else changed this to “{{value}}”. Leave the field again to replace it.', { value: theirs.value }) : t('Somebody else deleted this property. Leave the field again to restore it.') });
              return;
            }
            revision = seen.now.revision;
          }
        }
      } catch (failure) {
        if (alive()) {
          if (failure instanceof ApiError && failure.code === 'NETWORK') {
            update(({ edits }) => ({
              error: failure.message,
              edits: setMapEntry(edits, key, { ...edit, saving: false, uncertain: true, deleting, error: undefined }),
            }));
          } else {
            setEdit(key, { ...edit, saving: false, error: (failure as Error).message });
          }
        }
        return;
      }
      if (!alive()) return;
      done?.();
      // Saved. What cannot be read again is shown as it was sent, and nothing is sent twice.
      update(({ values, edits }) => {
        const rest = deleteMapEntry(edits, key), others = values.filter(value => value.key !== edit.value.key), at = values.findIndex(value => value.key === edit.value.key);
        return { edits: rest, values: wanted ? [...others.slice(0, at < 0 ? undefined : at), wanted, ...(at < 0 ? [] : others.slice(at))] : others };
      });
      try { const seen = await readConsistent(); if (alive()) show(seen); }
      catch (failure) { if (alive()) update(() => ({ error: (failure as Error).message })); }
    });
  }
  function problem({ value, before }: PropertyEdit) {
    if (!value.key.trim()) return t('Enter a name.');
    if (!before && state.values.some(saved => saved.key === value.key.trim())) return t('There is a property with this name already.');
    if (value.valueType === 'NUMBER' && !/^[+-]?(\d+\.?\d*|\.\d+)$/.test(value.value.trim())) return t('Enter a number, such as 12.5.');
    if (value.valueType === 'DATE' && !/^\d{4}-\d{2}-\d{2}$/.test(value.value)) return t('Choose a date.');
  }
  function save(key: string, edit: PropertyEdit) {
    if (edit.saving) return;
    if (untouched(edit)) { setEdit(key, undefined); return; }
    const error = problem(edit);
    if (error) { setEdit(key, { ...edit, error }); return; }
    const value = { ...edit.value, key: edit.before ? edit.value.key : edit.value.key.trim(), value: edit.value.valueType === 'NUMBER' ? edit.value.value.trim() : edit.value.value };
    change(key, { ...edit, value }, revision => api.setProperties(note.id, [value], revision), value);
  }
  /** Re-reads the server state after an uncertain NETWORK write and saves in the same step if the write did not land. */
  function retryUncertain(key: string, edit: PropertyEdit) {
    if (edit.saving) return;
    if (untouched(edit)) { setEdit(key, undefined); return; }
    const error = problem(edit);
    if (error) { setEdit(key, { ...edit, uncertain: false, error }); return; }
    const value = { ...edit.value, key: edit.before ? edit.value.key : edit.value.key.trim(), value: edit.value.valueType === 'NUMBER' ? edit.value.value.trim() : edit.value.value };
    const normalized: PropertyEdit = { ...edit, value };
    setEdit(key, { ...normalized, saving: true, error: undefined });
    const generation = access.generation, alive = () => ownsTab() && generation === access.generation;
    const show = ({ now, values }: Awaited<ReturnType<typeof readConsistent>>) => {
      update(() => ({ values, revision: now.revision, error: '', loaded: { id: now.id, revision: now.revision, generation } }));
      onRevision(now);
    };
    queue.current = queue.current.then(async () => {
      if (!alive()) return;
      let seen: Awaited<ReturnType<typeof readConsistent>>;
      try {
        seen = await readConsistent();
      } catch (failure) {
        if (alive()) {
          update(({ edits }) => ({
            error: (failure as Error).message,
            edits: setMapEntry(edits, key, { ...normalized, saving: false, uncertain: true, error: undefined }),
          }));
        }
        return;
      }
      if (!alive()) return;
      const saved = seen.values.find(item => item.key === value.key);
      const wanted = edit.deleting ? undefined : value;
      if (edit.deleting ? !saved : sameValue(saved, wanted)) {
        update(({ edits }) => ({
          values: seen.values, edits: deleteMapEntry(edits, key), revision: seen.now.revision, error: '', loaded: { id: seen.now.id, revision: seen.now.revision, generation },
        }));
        onRevision(seen.now);
        return;
      }
      if (!sameValue(saved, edit.before)) {
        show(seen);
        setEdit(key, {
          ...normalized,
          before: saved,
          saving: false,
          uncertain: false,
          error: saved
            ? t('Somebody else changed this to “{{value}}”. Leave the field again to replace it.', { value: saved.value })
            : t('Somebody else deleted this property. Leave the field again to restore it.'),
        });
        return;
      }
      try {
        let revision = seen.now.revision;
        const send = edit.deleting
          ? (rev: number) => api.deleteProperty(note.id, saved?.id ?? value.id!, rev)
          : (rev: number) => api.setProperties(note.id, [value], rev);
        for (let again = 0; ; again++) {
          try { await send(revision); break; }
          catch (failure) {
            if (!(failure instanceof ApiError) || failure.code !== 'CONFLICT' || again === 3) throw failure;
            const latestSeen = await readConsistent(), theirs = latestSeen.values.find(item => item.key === value.key);
            if (!alive()) return;
            if (edit.deleting ? !theirs : sameValue(theirs, wanted)) break;
            if (!sameValue(theirs, edit.before)) {
              show(latestSeen);
              setEdit(key, {
                ...normalized,
                before: theirs,
                saving: false,
                uncertain: false,
                error: theirs
                  ? t('Somebody else changed this to “{{value}}”. Leave the field again to replace it.', { value: theirs.value })
                  : t('Somebody else deleted this property. Leave the field again to restore it.'),
              });
              return;
            }
            revision = latestSeen.now.revision;
          }
        }
      } catch (failure) {
        if (alive()) {
          if (failure instanceof ApiError && failure.code === 'NETWORK') {
            update(({ edits }) => ({
              error: failure.message,
              edits: setMapEntry(edits, key, { ...normalized, saving: false, uncertain: true, error: undefined }),
            }));
          } else {
            setEdit(key, { ...normalized, saving: false, uncertain: false, error: (failure as Error).message });
          }
        }
        return;
      }
      if (!alive()) return;
      update(({ values, edits }) => {
        const rest = deleteMapEntry(edits, key), others = values.filter(item => item.key !== value.key), at = values.findIndex(item => item.key === value.key);
        return { error: '', edits: rest, values: wanted ? [...others.slice(0, at < 0 ? undefined : at), wanted, ...(at < 0 ? [] : others.slice(at))] : others };
      });
      try { const after = await readConsistent(); if (alive()) show(after); }
      catch (failure) { if (alive()) update(() => ({ error: (failure as Error).message })); }
    });
  }
  function remove(value: PropertyValue) {
    change(value.key, { value, before: value }, revision => api.deleteProperty(note.id, value.id!, revision), undefined, () => undoable({
      text: t('Deleted the property “{{name}}”', { name: value.key }),
      undo: () => { if (ownsTab()) change(value.key, { value }, revision => api.setProperties(note.id, [{ key: value.key, valueType: value.valueType, value: value.value } as PropertyValue], revision), value); },
    }), true);
  }

  const canWrite = note.canEdit && !dirty;
  const shown = (value: PropertyValue) => value.valueType === 'DATE' ? new Date(`${value.value}T00:00`).toLocaleDateString(activeNoteLocale(), { dateStyle: 'medium' })
    : value.valueType === 'BOOLEAN' ? (value.value === 'true' ? t('Yes') : t('No')) : value.value;
  const backToLine = (key: string) => requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(key)}"] button`)?.focus());

  function writing(key: string, edit: PropertyEdit) {
    const { value, before } = edit;
    const set = (patch: Partial<PropertyValue>) => setEdit(key, { ...edit, uncertain: false, error: undefined, value: { ...value, ...patch } });
    const leave = (event: FocusEvent<HTMLElement>) => { if (!event.currentTarget.contains(event.relatedTarget) && !edit.uncertain) save(key, edit); };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.nativeEvent.isComposing || (event.key !== 'Enter' && event.key !== 'Escape')) return;
      event.preventDefault(); event.stopPropagation();
      if (event.key === 'Escape') setEdit(key, undefined);
      else if (edit.uncertain) retryUncertain(key, edit);
      else save(key, edit);
      if (event.key === 'Escape' || !problem(edit)) backToLine(before ? key : NEW);
    };
    const nameless = edit.error && !value.key.trim() || edit.error && !before && state.values.some(saved => saved.key === value.key.trim());
    return <div key={key} className="note-property" data-writing data-line={key} role="group" aria-label={before ? value.key : t('New property')} onBlur={leave} onKeyDown={onKeyDown}>
      {before ? <span className="note-property-name">{value.key}</span>
        : <TextInput className="note-property-name" aria-label={t('Property name')} placeholder={t('Name')} data-autofocus={value.key ? undefined : true} autoFocus={!edit.uncertain && !value.key} maxLength={100} value={value.key} error={nameless ? edit.error : undefined} onChange={event => set({ key: event.currentTarget.value })}/>}
      <div className="note-property-field">
        {value.valueType === 'BOOLEAN'
          ? <Switch aria-label={t('Value')} checked={value.value === 'true'} label={shown(value)} error={nameless ? undefined : edit.error} onChange={event => set({ value: String(event.currentTarget.checked) })}/>
          : <TextInput aria-label={before ? value.key : t('Value')} placeholder={t('Value')} autoFocus={!edit.uncertain && Boolean(value.key)} type={value.valueType === 'DATE' ? 'date' : 'text'} inputMode={value.valueType === 'NUMBER' ? 'decimal' : undefined}
              value={value.value} error={nameless ? undefined : edit.error} onChange={event => set({ value: event.currentTarget.value })}/>}
        <NativeSelect aria-label={t('Type')} value={value.valueType} data={Object.entries(TYPES).map(([type, label]) => ({ value: type, label: t(label) }))}
          onChange={event => { const valueType = event.currentTarget.value as PropertyValue['valueType']; set({ valueType, value: valueType === 'BOOLEAN' ? String(value.value === 'true') : value.valueType === 'BOOLEAN' ? '' : value.value }); }}/>
      </div>
    </div>;
  }
  const missing = schemaProperties.filter(item => !state.values.some(value => value.key.toLowerCase() === item.key.toLowerCase()));
  const add = (value: PropertyValue) => setEdit(NEW, { value });
  const newEdit = state.edits.get(NEW);
  return <div ref={root} className="note-properties" aria-label={t('Note properties')}>
    {state.error && <p role="alert">{state.error} {!loading && <Button size="compact-xs" variant="subtle" onClick={() => setAttempt(value => value + 1)}>{t('Reload properties')}</Button>}</p>}
    {!authorized && !state.error && <p role="status">{t('Loading properties…')}</p>}
    {dirty && <p>{t('Save note body changes before changing properties.')}</p>}
    {authorized && <>
      {!state.values.length && !newEdit && !loading && <p className="context-muted">{t('No properties yet.')}</p>}
      {state.values.map(value => {
        const { key } = value, edit = state.edits.get(key);
        if (edit && !edit.saving) return writing(key, edit);
        const now = edit?.value ?? value, open = () => setEdit(key, { value, before: value });
        return <div key={key} className="note-property" data-line={key} aria-busy={edit?.saving || undefined}>
          {canWrite ? <button type="button" className="note-property-name" disabled={edit?.saving} onClick={open}>{value.key}</button> : <span className="note-property-name">{value.key}</span>}
          {now.valueType === 'BOOLEAN' ? <Switch aria-label={value.key} checked={now.value === 'true'} label={shown(now)} disabled={!canWrite || edit?.saving} onChange={event => save(key, { before: value, value: { ...value, value: String(event.currentTarget.checked) } })}/>
            : canWrite ? <button type="button" className="note-property-value" aria-label={t('Change {{name}}: {{value}}', { name: value.key, value: shown(now) })} disabled={edit?.saving} onClick={open}>{shown(now) || '–'}</button> : <span className="note-property-value">{shown(now) || '–'}</span>}
          {note.canEdit && <ActionIcon variant="subtle" color="gray" className="note-property-remove" disabled={!canWrite || edit?.saving || !value.id} aria-label={t('Delete property {{name}}', { name: value.key })} onClick={() => remove(value)}><IconTrash size={15} stroke={1.6}/></ActionIcon>}
        </div>;
      })}
      {newEdit && (newEdit.saving ? <div className="note-property" aria-busy><span className="note-property-name">{newEdit.value.key}</span><span className="note-property-value">{shown(newEdit.value)}</span></div> : writing(NEW, newEdit))}
      {canWrite && !newEdit && state.values.length < 100 && <Group gap={6} data-line={NEW}>
        <Button size="compact-sm" variant="subtle" onClick={() => add({ key: '', valueType: 'TEXT', value: '' })}>{t('Add property')}</Button>
        {missing.length > 0 && <span className="context-muted">{t('Workspace properties')}</span>}
        {missing.map(item => <Button key={item.key} size="compact-xs" variant="light" onClick={() => add({ key: item.key, valueType: item.valueType, value: item.valueType === 'BOOLEAN' ? 'false' : '' })}>+ {item.key}</Button>)}
      </Group>}
    </>}
  </div>;
}
