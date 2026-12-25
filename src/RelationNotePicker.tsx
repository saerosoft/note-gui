import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Button, Group, TextInput } from '@mantine/core';
import { IconFileText } from '@tabler/icons-react';
import type { NoteCoreApi, NoteRelationsApi, NoteSummary, RelationTargetPage } from './model';
import { useNoteAccess } from './hostRuntime';
import { ApiError } from './access';
import { useTranslation } from 'react-i18next';
import './docmost/i18n';
import { clearRecentNotes, readRecentNoteIds } from './recentNotes';

const RECENT_LIMIT = 5;
const SEARCH_LIMIT = 8;

interface Props {
  api: NoteRelationsApi; coreApi?: Partial<Pick<NoteCoreApi, 'ancestors'>>; spaceId?: string;
  noteId: string; label: string; selected: NoteSummary | null;
  onSelect: (note: NoteSummary | null) => void; disabled?: boolean; error?: string; resetKey?: number; refreshKey?: number;
}
interface Revalidation { resolve: () => void; reject: (reason: unknown) => void }

/** The server applies relation audience/owner rules before counting and paging. */
export function RelationNotePicker({ api, coreApi, spaceId, noteId, label, selected, onSelect, disabled = false, error: fieldError, resetKey = 0, refreshKey = 0 }: Props) {
  const { t } = useTranslation();
  const listId = useId();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const [query, setQuery] = useState('');
  const [cursors, setCursors] = useState<string[]>([]);
  const [answer, setAnswer] = useState<RelationTargetPage | null>(null);
  const [folders, setFolders] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [revoked, setRevoked] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const generation = useRef(0);
  const revalidation = useRef<Revalidation | undefined>(undefined);
  const typing = useRef(false);
  const denied = useRef(false);
  const lastResetKey = useRef(resetKey);
  const lastRefreshKey = useRef(refreshKey);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const select = useRef(onSelect); select.current = onSelect;
  const cursor = cursors.at(-1) ?? null;
  const trimmedQuery = query.trim();
  const hasQuery = trimmedQuery.length > 0;
  const focusOption = (index: number) => {
    const row = listRef.current?.querySelector<HTMLButtonElement>(`[id="${CSS.escape(`${listId}-opt-${index}`)}"]`);
    row?.focus();
  };

  useEffect(() => {
    if (resetKey === lastResetKey.current) return;
    lastResetKey.current = resetKey;
    typing.current = false;
    setQuery('');
    setCursors([]);
    setAnswer(null);
    setError('');
    setActiveIndex(-1);
    setRefresh(value => value + 1);
  }, [resetKey]);

  useEffect(() => {
    if (refreshKey === lastRefreshKey.current) return;
    lastRefreshKey.current = refreshKey;
    typing.current = false;
    setError('');
    setRefresh(value => value + 1);
  }, [refreshKey]);

  useEffect(() => {
    function retire() {
      const pending = revalidation.current; revalidation.current = undefined;
      // No projection remains to install after retirement; the session still awaits guarded adapter work.
      pending?.resolve();
    }
    const lost = onAccessLost(() => {
      denied.current = true; generation.current++; retire();
      clearRecentNotes(spaceId);
      setRevoked(true); setAnswer(null); setFolders({}); setError(''); setLoading(false); setActiveIndex(-1); select.current(null);
    });
    const refresh = onAccessRefresh(() => {
      if (denied.current) return Promise.reject(new ApiError('Relation target access is no longer available.', 'ACCESS_DENIED'));
      generation.current++; retire(); typing.current = false;
      setAnswer(null); setFolders({}); setError(''); setLoading(true); setCursors([]); setActiveIndex(-1); select.current(null);
      const pending = new Promise<void>((resolve, reject) => { revalidation.current = { resolve, reject }; });
      setRefresh(value => value + 1);
      return pending;
    });
    return () => { generation.current++; retire(); lost(); refresh(); };
  }, [onAccessLost, onAccessRefresh, spaceId]);

  useEffect(() => {
    setAnswer(null); setError(''); setActiveIndex(-1);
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
        const page = await api.findRelationNotes(noteId, trimmedQuery, hasQuery ? cursor : null);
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
  }, [api, noteId, trimmedQuery, hasQuery, cursor, refresh, revoked, selected]);

  const page = answer?.noteId === noteId ? answer : null;
  const { visibleItems, hasRecentHistory } = useMemo(() => {
    if (!page) return { visibleItems: [] as NoteSummary[], hasRecentHistory: false };
    if (hasQuery) return { visibleItems: page.items.slice(0, SEARCH_LIMIT), hasRecentHistory: false };
    const recentOrder = spaceId ? readRecentNoteIds(spaceId) : [];
    const hasMatch = recentOrder.length > 0 && page.items.some(item => recentOrder.includes(item.id));
    if (!hasMatch) return { visibleItems: page.items.slice(0, RECENT_LIMIT), hasRecentHistory: false };
    const rank = new Map(recentOrder.map((id, index) => [id, index]));
    const prioritized = [...page.items].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
    return { visibleItems: prioritized.slice(0, RECENT_LIMIT), hasRecentHistory: true };
  }, [page, hasQuery, spaceId]);

  useEffect(() => {
    setActiveIndex(current => (current >= visibleItems.length ? -1 : current));
  }, [visibleItems.length]);

  useEffect(() => {
    if (activeIndex < 0) return;
    const row = listRef.current?.querySelector<HTMLElement>(`[id="${CSS.escape(`${listId}-opt-${activeIndex}`)}"]`);
    row?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, listId]);

  useEffect(() => {
    const ancestorsFn = coreApi?.ancestors;
    if (revoked || typeof ancestorsFn !== 'function' || !visibleItems.length) return;
    const missing = visibleItems.filter(item => item.folder === undefined && !(item.id in folders));
    if (!missing.length) return;
    let alive = true;
    const epoch = generation.current;
    void Promise.all(missing.map(async item => {
      try {
        const chain = await ancestorsFn(item.id);
        return [item.id, chain.at(-1)?.title ?? ''] as const;
      } catch {
        return [item.id, ''] as const;
      }
    })).then(entries => {
      if (!alive || epoch !== generation.current || denied.current) return;
      setFolders(current => {
        const next = { ...current };
        for (const [id, folder] of entries) next[id] = folder;
        return next;
      });
    });
    return () => { alive = false; };
  }, [coreApi, visibleItems, folders, revoked]);

  if (revoked) return <p role="alert">{t('Access has changed. Reopen the note.')}</p>;
  if (selected && !revalidation.current) return <div className="note-picker">
    <span>{label}: <strong>{selected.title}</strong></span>
    <Button size="xs" variant="subtle" disabled={disabled} onClick={() => onSelect(null)}>{t('Choose again')}</Button>
    {fieldError && <p role="alert">{fieldError}</p>}
  </div>;

  const listCaption = hasRecentHistory ? t('Recently opened notes') : t('Recently updated notes');
  const showPager = Boolean(page && hasQuery && (cursors.length > 0 || page.nextCursor !== null));
  return <div className="note-picker" aria-busy={loading}>
    <TextInput
      ref={inputRef}
      label={label}
      description={t('Only notes in the same space and visibility can be linked. Private notes must also share an owner.')}
      placeholder={t('Search by note title or body')}
      value={query}
      disabled={disabled}
      maxLength={200}
      aria-controls={visibleItems.length > 0 ? listId : undefined}
      aria-activedescendant={activeIndex >= 0 && visibleItems[activeIndex] ? `${listId}-opt-${activeIndex}` : undefined}
      error={fieldError ? <span role="alert">{fieldError}</span> : undefined}
      onChange={event => { typing.current = event.currentTarget.value !== query; setQuery(event.currentTarget.value); setCursors([]); setAnswer(null); setError(''); setActiveIndex(-1); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'ArrowDown' && visibleItems.length > 0) {
          event.preventDefault();
          const next = (activeIndex + 1) % visibleItems.length;
          setActiveIndex(next);
          focusOption(next);
          return;
        }
        if (event.key === 'ArrowUp' && visibleItems.length > 0) {
          event.preventDefault();
          const next = activeIndex <= 0 ? visibleItems.length - 1 : activeIndex - 1;
          setActiveIndex(next);
          focusOption(next);
          return;
        }
        if (event.key === 'Home' && activeIndex >= 0 && visibleItems.length > 0) {
          event.preventDefault();
          setActiveIndex(0);
          return;
        }
        if (event.key === 'End' && activeIndex >= 0 && visibleItems.length > 0) {
          event.preventDefault();
          setActiveIndex(visibleItems.length - 1);
          return;
        }
        if (event.key === 'Escape' && activeIndex >= 0) {
          event.preventDefault();
          setActiveIndex(-1);
          return;
        }
        if (event.key === 'Enter') {
          event.preventDefault();
          if (!disabled && !loading && visibleItems.length > 0) {
            const chosen = visibleItems[activeIndex >= 0 ? activeIndex : 0];
            if (chosen) onSelect(chosen);
          }
        }
      }}/>
    {loading && <p role="status">{t('Loading notes to link…')}</p>}
    {error && <div><p role="alert">{error}</p><Button size="xs" variant="subtle" disabled={disabled || loading} onClick={() => setRefresh(value => value + 1)}>{t('Retry search')}</Button></div>}
    {page && <>
      {!visibleItems.length && <p className="note-picker-empty">{page.total ? t('No targets remain on this page. Go back a page or change the search.') : t('No linkable notes found.')}</p>}
      {visibleItems.length > 0 && <>
        {!hasQuery && <p className="note-picker-caption">{listCaption}</p>}
        <ul ref={listRef} id={listId} className="note-picker-list" aria-label={hasQuery ? t('{{label}} search results', { label }) : listCaption}>
          {visibleItems.map((value, idx) => {
            const folder = value.folder ?? folders[value.id] ?? '';
            const active = idx === activeIndex;
            return <li key={value.id}>
              <button
                id={`${listId}-opt-${idx}`}
                type="button"
                className="note-picker-row"
                data-active={active || undefined}
                aria-current={active ? 'true' : undefined}
                disabled={disabled || loading}
                onFocus={() => setActiveIndex(idx)}
                onMouseEnter={() => setActiveIndex(idx)}
                onKeyDown={event => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    const next = (idx + 1) % visibleItems.length;
                    setActiveIndex(next);
                    focusOption(next);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    if (idx === 0) {
                      setActiveIndex(-1);
                      inputRef.current?.focus();
                    } else {
                      const prev = idx - 1;
                      setActiveIndex(prev);
                      focusOption(prev);
                    }
                  } else if (event.key === 'Home') {
                    event.preventDefault();
                    setActiveIndex(0);
                    focusOption(0);
                  } else if (event.key === 'End') {
                    event.preventDefault();
                    const last = visibleItems.length - 1;
                    setActiveIndex(last);
                    focusOption(last);
                  } else if (event.key === 'Escape') {
                    event.preventDefault();
                    setActiveIndex(-1);
                    inputRef.current?.focus();
                  }
                }}
                onClick={() => onSelect(value)}>
                <span className="note-picker-icon" aria-hidden="true" style={value.iconColor ? { color: value.iconColor } : undefined}>
                  {value.icon || <IconFileText size={15} stroke={1.6}/>}
                </span>
                <span className="note-picker-row-text">
                  <span className="note-picker-title">{value.title}</span>
                  {folder && <span className="note-picker-folder">{folder}</span>}
                </span>
              </button>
            </li>;
          })}
        </ul>
      </>}
      {showPager && <Group className="note-picker-pager" aria-label={t('{{label}} pages', { label })}>
        <Button size="xs" variant="subtle" disabled={disabled || loading || !cursors.length} onClick={() => { setAnswer(null); setCursors(value => value.slice(0, -1)); }}>{t('Previous targets')}</Button>
        <span>{t('Results page {{page}}', { page: cursors.length + 1 })}</span>
        <Button size="xs" variant="subtle" disabled={disabled || loading || page.nextCursor === null} onClick={() => {
          if (page.nextCursor !== null) { setAnswer(null); setCursors(value => [...value, page.nextCursor!]); }
        }}>{t('Next targets')}</Button>
      </Group>}
    </>}
  </div>;
}
