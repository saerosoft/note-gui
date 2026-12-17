import { useEffect, useRef, useState } from 'react';
import { Button, Group, Modal, Select, Switch, TextInput } from '@mantine/core';
import type { Note, NoteCoreApi, PropertyValue } from './model';
import { useNoteAccess, useNoteHost } from './hostRuntime';
import { ApiError } from './access';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';

export interface PropertyDraft {
  values: PropertyValue[]; baseline: PropertyValue[]; revision: number; dirty: boolean;
  busy: boolean; needsReload: boolean; accepted: boolean; accessFailure: boolean;
  message: string; error: string; deleting?: PropertyValue; loaded?: { id: string; revision: number; generation: number };
  comparison?: { values: PropertyValue[]; revision: number; generation: number };
}
export function createPropertyDraft(revision: number): PropertyDraft {
  return { values: [], baseline: [], revision, dirty: false, busy: false, needsReload: false, accepted: false, accessFailure: false, message: '', error: '' };
}
function samePropertyValues(first: PropertyValue[], second: PropertyValue[]) {
  const entries = (values: PropertyValue[]) => values.map(({ key, valueType, value }) => [key, valueType, value]).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify(entries(first)) === JSON.stringify(entries(second));
}
interface Props { api: NoteCoreApi; note: Note; dirty: boolean; draft?: PropertyDraft; onDraftChange?: (transform: (draft: PropertyDraft) => PropertyDraft) => void; isCurrent?: () => boolean; onRevision: (note: Note) => void }
export function NoteProperties({ api, note, dirty, draft: suppliedDraft, onDraftChange, isCurrent, onRevision }: Props) {
  const { t } = useTranslation();
  const access = useNoteAccess();
  const host = useNoteHost();
  const schemaProperties = host.noteActions?.getPropertySchema?.() ?? [];
  const [localDraft, setLocalDraft] = useState(() => createPropertyDraft(note.revision));
  const state = suppliedDraft ?? localDraft;
  const write = onDraftChange ?? setLocalDraft;
  const update = (transform: (value: PropertyDraft) => PropertyDraft) => write(value => {
    const next = transform(value);
    return next.values === value.values && next.baseline === value.baseline && next.comparison === value.comparison ? next : { ...next, dirty: JSON.stringify(next.values) !== JSON.stringify(next.comparison?.values ?? next.baseline) };
  });
  const { values: properties, deleting, needsReload, message, error, accessFailure } = state;
  const current = useRef(state); current.current = state;
  const [loading, setLoading] = useState(false);
  const busy = loading || state.busy;
  const authorized = state.loaded?.id === note.id && state.loaded.generation === access.generation;
  const setProperties = (transform: (values: PropertyValue[]) => PropertyValue[]) => update(value => ({ ...value, values: transform(value.values) }));
  const setDeleting = (deleting?: PropertyValue) => update(value => ({ ...value, deleting }));
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const ownsTab = isCurrent ?? (() => mounted.current);
  useEffect(() => {
    let alive = true; let sequence = 0;
    async function load() {
      const request = ++sequence; const epoch = access.generation; setLoading(true); update(value => ({ ...value, error: value.needsReload || value.comparison ? value.error : '' }));
      try {
        const values = await api.properties(note.id);
        if (!alive || request !== sequence || epoch !== access.generation) return;
        update(value => ({ ...value, loaded: { id: note.id, revision: note.revision, generation: epoch }, ...(!value.dirty ? { baseline: values, revision: note.revision, values } : {}), deleting: value.deleting ? values.find(saved => saved.id === value.deleting?.id) : undefined, accessFailure: false }));
      } catch (failure) { if (alive && request === sequence) update(value => ({ ...value, error: (failure as Error).message, accessFailure: true })); }
      finally { if (alive && request === sequence) setLoading(false); }
    }
    if (current.current.loaded?.id !== note.id || current.current.loaded.revision !== note.revision || current.current.loaded.generation !== access.generation) void load();
    const stop = access.onAccessRefresh(load);
    return () => { alive = false; sequence++; stop(); };
  }, [api, note.id, note.revision, access]);
  async function reload(acknowledged: boolean) {
    const generation = access.generation;
    const before = await api.note(note.id);
    if (!ownsTab() || generation !== access.generation) return;
    const values = await api.properties(note.id);
    if (!ownsTab() || generation !== access.generation) return;
    const current = await api.note(note.id);
    if (!ownsTab() || generation !== access.generation) return;
    if (before.revision !== current.revision) throw new ApiError(t('The version changed while reading properties. Your draft was kept; reload.'), 'CONFLICT');
    update(value => {
      const matching = samePropertyValues(value.values, values);
      const unchanged = samePropertyValues(value.baseline, values);
      const conflict = !acknowledged && value.dirty && !matching && !unchanged;
      return { ...value, loaded: { id: current.id, revision: current.revision, generation }, ...(conflict ? {} : { baseline: values, revision: current.revision, ...(!value.dirty || matching || acknowledged ? { values } : {}) }), comparison: conflict ? { values, revision: current.revision, generation } : undefined, deleting: undefined, needsReload: false, accessFailure: false, accepted: false, error: conflict ? t('Saved properties changed. Your draft was kept. Review the properties that were read.') : '', message: acknowledged ? t('Property changes saved.') : '' };
    });
    onRevision(current);
  }
  async function change(operation?: () => Promise<void>) {
    if (inFlight.current || busy || (!operation && !state.accepted)) return;
    inFlight.current = true; update(value => ({ ...value, busy: true, needsReload: true, error: '', message: '' }));
    try {
      if (!state.accepted && operation) { await operation(); if (!ownsTab()) return; update(value => ({ ...value, accepted: true, needsReload: true, deleting: undefined })); }
      await reload(true);
    } catch (failure) { update(value => ({ ...value, error: (failure as Error).message })); }
    finally { inFlight.current = false; update(value => ({ ...value, busy: false })); }
  }
  async function retryRead() {
    if (inFlight.current || busy) return;
    inFlight.current = true; update(value => ({ ...value, busy: true, error: '', message: '' }));
    try { await reload(state.accepted); }
    catch (failure) { update(value => ({ ...value, error: (failure as Error).message, accessFailure: true })); }
    finally { inFlight.current = false; update(value => ({ ...value, busy: false })); }
  }
  const disabled = busy || dirty || needsReload || accessFailure || !authorized || !note.canEdit;
  const writeDisabled = disabled || !!error || !!state.comparison;
  const acknowledgedReadback = state.accepted && !accessFailure;
  return <div aria-label={t('Note properties')}>
    {error && (!deleting || !authorized || accessFailure) && <p role="alert">{error}</p>}
    {(accessFailure || needsReload || error || state.comparison) && !busy && <Button variant="subtle" onClick={() => { if (acknowledgedReadback) void change(); else void retryRead(); }}>{acknowledgedReadback ? t('Refresh properties') : t('Reload properties')}</Button>}
    {(loading || !authorized) && !error && <p role="status">{t('Loading properties…')}</p>}
    {message && <p role="status">{message}</p>}
    {dirty && <p>{t('Save note body changes before changing properties.')}</p>}
    {needsReload && <p>{state.accepted ? t('Changes were saved. Reload the latest properties.') : t('Check the result in the latest properties. Writes are not repeated until then.')}</p>}
    {authorized && state.comparison?.generation === access.generation && <section aria-label={t('Current properties read')}><p>{t('Version read: {{revision}}', { revision: state.comparison.revision })}</p><ul>{state.comparison.values.map(value => <li key={value.id ?? value.key}>{value.key}: {value.value}</li>)}</ul><Button variant="subtle" disabled={busy} onClick={() => {
      const comparison = state.comparison;
      if (comparison && ownsTab() && window.confirm(t('Discard only the property draft and revert to the properties that were read?'))) update(value => comparison.generation === access.generation ? { ...value, values: comparison.values, baseline: comparison.values, revision: comparison.revision, comparison: undefined, accepted: false, needsReload: false, error: '', message: t('Loaded the properties that were read.') } : value);
    }}>{t('Revert to properties read')}</Button></section>}
    {authorized && !accessFailure && <>
    {!properties.length && !busy && <p>{t('No properties yet.')}</p>}
    {properties.map((value, index) => <form key={value.id ?? `draft-${index}`} onSubmit={event => { event.preventDefault(); if (!writeDisabled) void change(() => api.setProperties(note.id, [value], state.revision)); }}>
      <TextInput label={t('Property name')} value={value.key} readOnly={!note.canEdit || !!value.id} disabled={busy || needsReload} required maxLength={100}
        onChange={event => { const key = event.currentTarget.value; setProperties(values => values.map((item, i) => i === index ? { ...item, key } : item)); }}/>
      <Select label={t('Type')} data={['TEXT', 'NUMBER', 'BOOLEAN', 'DATE']} value={value.valueType} disabled={disabled}
        onChange={type => type && setProperties(values => values.map((item, i) => i === index ? { ...item, valueType: type as PropertyValue['valueType'], value: type === 'BOOLEAN' ? (item.value === 'true' ? 'true' : 'false') : item.value } : item))}/>
      {value.valueType === 'BOOLEAN' ? (
        <Switch
          label={t('Value')}
          checked={value.value === 'true'}
          disabled={disabled || !note.canEdit}
          my={6}
          onChange={event => {
            const nextVal = event.currentTarget.checked ? 'true' : 'false';
            setProperties(values => values.map((item, i) => i === index ? { ...item, value: nextVal } : item));
          }}
        />
      ) : (
        <TextInput label={t('Value')} value={value.value} readOnly={!note.canEdit} disabled={disabled}
          type={value.valueType === 'NUMBER' ? 'number' : value.valueType === 'DATE' ? 'date' : 'text'}
          onChange={event => { const text = event.currentTarget.value; setProperties(values => values.map((item, i) => i === index ? { ...item, value: text } : item)); }}/>
      )}
      {note.canEdit && <Group><Button type="submit" disabled={writeDisabled || !value.key.trim()}>{t('Save this property')}</Button>
        <Button type="button" color="red" variant="subtle" disabled={disabled || (!!value.id && writeDisabled)} aria-label={value.key ? t('Delete property {{name}}', { name: value.key }) : t('Delete new property')}
          onClick={() => value.id ? setDeleting(value) : setProperties(values => values.filter((_, i) => i !== index))}>{t('Delete property')}</Button></Group>}
    </form>)}
    {note.canEdit && schemaProperties.length > 0 && (() => {
      const existingKeys = new Set(properties.map(p => p.key.toLowerCase()));
      const missing = schemaProperties.filter(item => !existingKeys.has(item.key.toLowerCase()));
      if (!missing.length) return null;
      return (
        <div className="note-schema-suggestions" style={{ marginTop: 8, marginBottom: 8 }}>
          <div style={{ fontSize: 11, fontWeight: 600, opacity: 0.72, marginBottom: 4 }}>{t('Workspace properties')}</div>
          <Group gap={6} wrap="wrap">
            {missing.map(item => (
              <Button
                key={item.key}
                size="compact-xs"
                variant="light"
                disabled={disabled || properties.length >= 100}
                onClick={() => setProperties(values => [...values, { key: item.key, valueType: item.valueType, value: item.valueType === 'BOOLEAN' ? 'false' : '' }])}
              >
                + {item.key} ({item.valueType})
              </Button>
            ))}
          </Group>
        </div>
      );
    })()}
    {note.canEdit && <Button variant="subtle" disabled={disabled || properties.length >= 100}
      onClick={() => setProperties(values => [...values, { key: '', valueType: 'TEXT', value: '' }])}>{t('Add property')}</Button>}
    </>}
    <Modal opened={!!deleting && authorized && !accessFailure} onClose={() => !busy && setDeleting(undefined)} title={t('Confirm property deletion')} closeOnEscape={!busy} closeOnClickOutside={!busy}>
      <p>{t('Delete the “{{name}}” property? The note body and version history are kept.', { name: deleting?.key ?? '' })}</p>
      {error && <p role="alert">{error}</p>}
      <Group><Button data-autofocus variant="default" disabled={busy} onClick={() => setDeleting(undefined)}>{t('Cancel')}</Button>
        <Button color="red" disabled={writeDisabled || !deleting?.id} onClick={() => {
          const id = deleting?.id; if (id && !writeDisabled) void change(() => api.deleteProperty(note.id, id, state.revision));
        }}>{t('Confirm delete')}</Button></Group>
    </Modal>
  </div>;
}
