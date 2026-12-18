import { useEffect, useRef, useState } from 'react';
import { dropTargetForElements } from '@atlaskit/pragmatic-drag-and-drop/element/adapter';
import { ActionIcon, Button, Group, Select, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { useTranslation } from 'react-i18next';
import { IconChevronLeft, IconChevronRight, IconHome, IconPlus, IconRefresh } from '@tabler/icons-react';
import { listCachedDraftNoteIds, subscribeCachedDrafts } from './draftCache';
import type { CreateNote, NoteCoreApi, NoteSummary, Page, Space, TreeNote, Visibility } from './model';
import { NotePicker } from './NotePicker';
import { TreeCache } from './treeCache';
import { NOTE_TITLE_MAX_LENGTH, TITLE_LIMIT_MESSAGE, rejectsTitleEdit } from './titleLimit';
import { DocTree } from './vendor/docmost/client/features/page/tree/components/doc-tree';
import { SpaceTreeRow } from './vendor/docmost/client/features/page/tree/components/space-tree-row';
import type { TreeNode } from './vendor/docmost/client/features/page/tree/model/tree-model.types';
import treeStyles from './docmost/TreeLayout.module.css';
import { ApiError } from './access';
import { useNoteAccess, useNotePolicy, useNoteContentAccess, NotePolicyContext } from './hostRuntime';
import { useContext } from 'react';

interface Props { api: NoteCoreApi; spaceId: string; activeNoteId: string | null; onOpen: (id: string) => void }
interface BranchPage { cursor: string | null; previous: (string | null)[] }
export function NoteTree({ api, spaceId, activeNoteId, onOpen }: Props) {
  const { t } = useTranslation();
  const { onAccessLost, onAccessRefresh } = useNoteAccess();
  const policyApi = useNotePolicy();
  const policy = useNoteContentAccess(spaceId);
  const policies = useContext(NotePolicyContext);
  const narrow = useMediaQuery('(max-width: 47.99em)', undefined, { getInitialValueInEffect: false });
  const [parentId, setParentId] = useState<string | null>(null);
  const [ancestors, setAncestors] = useState<{ id: string | null; title: string }[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  const [page, setPage] = useState<Page<TreeNote>>({ items: [], nextCursor: null });
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  const [branches, setBranches] = useState<Map<string, BranchPage>>(new Map());
  const [loadingBranches, setLoadingBranches] = useState<Set<string>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [destination, setDestination] = useState<NoteSummary | null>(null);
  const [moveSpace, setMoveSpace] = useState(spaceId);
  const [moved, setMoved] = useState<{ id: string; spaceId: string } | null>(null);
  const [spaces, setSpaces] = useState<Space[]>([]);
  const writableSpaces = spaces.filter(value => policyApi ? policies?.get(value.id)?.capabilities.write : value.myRole === 'OWNER' || value.myRole === 'EDITOR');
  const hasMultipleWritableSpaces = writableSpaces.length > 1;
  const canWrite = writableSpaces.some(value => value.id === spaceId);
  const [title, setTitle] = useState('');
  const [titleLimitHit, setTitleLimitHit] = useState(false);
  const [visibility, setVisibility] = useState<Visibility>('SPACE');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [located, setLocated] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [locateAttempt, setLocateAttempt] = useState(0);
  const [dirtyNoteIds, setDirtyNoteIds] = useState<Set<string>>(() => new Set(listCachedDraftNoteIds(spaceId)));
  const [dragContextId] = useState(() => Symbol('knowledge-note-tree'));
  const cache = useRef(new TreeCache());
  const epoch = useRef(0);
  const pendingCreate = useRef<CreateNote | undefined>(undefined);
  const branchGeneration = useRef(0);
  const branchRequests = useRef(new Set<string>());
  const visibleIds = useRef(new Set<string>());
  const forceLocation = useRef(false);
  const rootKey = JSON.stringify([spaceId, parentId, cursor]);
  const rootKeyRef = useRef(rootKey);
  rootKeyRef.current = rootKey;

  function clearBranches() {
    branchGeneration.current++;
    branchRequests.current.clear();
    setOpenIds(new Set()); setBranches(new Map()); setLoadingBranches(new Set());
  }
  function invalidateTree() {
    cache.current.clear(); clearBranches(); setReload(value => value + 1);
  }
  useEffect(() => {
    setDirtyNoteIds(new Set(listCachedDraftNoteIds(spaceId)));
    return subscribeCachedDrafts(ids => setDirtyNoteIds(new Set(ids)), spaceId);
  }, [spaceId]);
  useEffect(() => {
    const changed = () => { forceLocation.current = true; invalidateTree(); setLocated(null); setLocateAttempt(value => value + 1); };
    window.addEventListener('note-changed', changed); return () => window.removeEventListener('note-changed', changed);
  }, []);
  useEffect(() => onAccessLost(() => { epoch.current++; cache.current.clear(); clearBranches(); setCreateOpen(false); setTitle(''); pendingCreate.current = undefined; setPage({ items: [], nextCursor: null }); setSelected([]); setAncestors([]); setLocated(null); setLocating(false); setMoved(null); setDestination(null); setError(''); setBusy(false); setSpaces([]); }), []);
  useEffect(() => onAccessRefresh(async () => {
    const start = ++epoch.current;
    setMoved(null); setBusy(false); setError(''); setLocationError(''); setCreateOpen(false); clearBranches(); forceLocation.current = true;
    cache.current.clear(); setPage({ items: [], nextCursor: null }); setSelected([]); setAncestors([]); setDestination(null);
    setLocated(null); setLocateAttempt(value => value + 1); setReload(value => value + 1);
    const current = await api.spaces();
    if (start === epoch.current) setSpaces(current);
  }), [api]);
  useEffect(() => { setParentId(null); setAncestors([]); setCursor(null); setPrevious([]); setSelected([]); setMoveSpace(spaceId); setDestination(null); setMoved(null); cache.current.clear(); }, [spaceId]);
  useEffect(() => { clearBranches(); }, [spaceId, parentId, cursor]);
  useEffect(() => { let alive = true; const start = epoch.current; api.spaces().then(value => { if (alive && start === epoch.current) setSpaces(value); }).catch(e => { if (alive && start === epoch.current) setError(e.message); }); return () => { alive = false; }; }, [api]);
  useEffect(() => {
    let alive = true; const start = epoch.current;
    setLocationError('');
    if (!activeNoteId) { setLocated(null); setLocating(false); return; }
    // Clicking a visible page keeps its expanded siblings and parent in place.
    // Direct links and explicit locate still use the authorized ancestor API,
    // without crawling root pages to search for an off-page descendant.
    if (!forceLocation.current && visibleIds.current.has(activeNoteId)) { setLocated(activeNoteId); setLocating(false); return; }
    forceLocation.current = false;
    setLocated(null); setLocating(true); setPage({ items: [], nextCursor: null }); setAncestors([]); setSelected([]);
    api.ancestors(activeNoteId).then(path => {
      if (!alive || start !== epoch.current) return;
      setAncestors(path.map((value, index) => ({ id: index === 0 ? null : path[index - 1].id, title: value.title })));
      setParentId(path.at(-1)?.id ?? null); setCursor(null); setPrevious([]); setLocated(activeNoteId);
    }).catch(e => { if (alive && start === epoch.current) setLocationError(e.message); }).finally(() => { if (alive && start === epoch.current) setLocating(false); });
    return () => { alive = false; };
  }, [api, spaceId, activeNoteId, locateAttempt]);
  useEffect(() => {
    if (activeNoteId && (located !== activeNoteId || locating)) { setBusy(false); return; }
    let alive = true; const start = epoch.current; const key = JSON.stringify([spaceId, parentId, cursor]);
    setSelected([]); setError(''); const stored = cache.current.get(key);
    if (stored) { setPage(stored); setBusy(false); return; }
    setBusy(true); setPage({ items: [], nextCursor: null });
    api.tree(spaceId, parentId, cursor).then(value => { if (alive && start === epoch.current) { cache.current.set(key, value); setPage(value); } }).catch(e => { if (alive && start === epoch.current) setError(e.message); }).finally(() => { if (alive && start === epoch.current) setBusy(false); });
    return () => { alive = false; };
  }, [api, spaceId, parentId, cursor, reload, activeNoteId, located, locating]);
  function descend(value: TreeNote) {
    function pathTo(items: TreeNode<TreeNote>[]): TreeNote[] | undefined {
      for (const item of items) {
        if (item.id === value.id) return [item];
        const child = item.children && pathTo(item.children);
        if (child) return [item, ...child];
      }
    }
    const path = pathTo(tree) ?? [value];
    if (ancestors.length + path.length > 32) { setError(t('A path can show at most 32 levels at once. Open the note directly.')); return; }
    setAncestors(values => [...values, ...path.map((item, index) => ({ id: index ? path[index - 1].id : parentId, title: item.title }))]); setParentId(value.id); setCursor(null); setPrevious([]);
  }
  async function loadBranch(id: string, branchCursor: string | null, previousCursors: (string | null)[]) {
    if (branchRequests.current.has(id)) return;
    const start = epoch.current; const generation = branchGeneration.current;
    const key = JSON.stringify([spaceId, id, branchCursor]);
    branchRequests.current.add(id); setLoadingBranches(values => new Set(values).add(id)); setError('');
    try {
      const value = cache.current.get(key) ?? await api.tree(spaceId, id, branchCursor);
      if (start !== epoch.current || generation !== branchGeneration.current) return;
      // The current focused/root page stays loaded. All other pages, including
      // expanded branches, share the same 24-page LRU rather than a second cache.
      cache.current.set(key, value, rootKeyRef.current);
      setBranches(values => {
        const next = new Map(values);
        next.set(id, { cursor: branchCursor, previous: previousCursors.slice(-31) });
        for (const [parent, entry] of next) if (!cache.current.peek(JSON.stringify([spaceId, parent, entry.cursor]))) next.delete(parent);
        return next;
      });
    } catch (failure) {
      if (start === epoch.current && generation === branchGeneration.current) {
        setError((failure as Error).message);
        setOpenIds(values => { const next = new Set(values); next.delete(id); return next; });
      }
    } finally {
      if (start === epoch.current && generation === branchGeneration.current) {
        branchRequests.current.delete(id);
        setLoadingBranches(values => { const next = new Set(values); next.delete(id); return next; });
      }
    }
  }
  function toggleBranch(id: string, open: boolean) {
    if (!open) { setOpenIds(values => { const next = new Set(values); next.delete(id); return next; }); return; }
    const branch = branches.get(id);
    // One focused page plus at most 23 expanded child pages. Opening another
    // branch collapses the least recently opened one; its cache entry may be reused.
    setOpenIds(values => values.has(id) ? values : new Set([...values, id].slice(-23)));
    if (branch && cache.current.get(JSON.stringify([spaceId, id, branch.cursor]))) return;
    void loadBranch(id, branch?.cursor ?? null, branch?.previous ?? []);
  }
  function composeTree(items: TreeNote[], path: Set<string>): TreeNode<TreeNote>[] {
    return items.filter(value => !path.has(value.id)).map(value => {
      const branch = branches.get(value.id);
      const children = branch && openIds.has(value.id) ? cache.current.peek(JSON.stringify([spaceId, value.id, branch.cursor]))?.items : undefined;
      return { ...value, ...(children ? { children: composeTree(children, new Set(path).add(value.id)) } : {}) };
    });
  }
  const tree = composeTree(page.items, new Set());
  const renderedOpenIds = new Set([...openIds].filter(id => {
    const branch = branches.get(id);
    return loadingBranches.has(id) || !!(branch && cache.current.peek(JSON.stringify([spaceId, id, branch.cursor])));
  }));
  visibleIds.current = new Set();
  function recordVisible(items: TreeNode<TreeNote>[]) { for (const value of items) { visibleIds.current.add(value.id); if (value.children) recordVisible(value.children); } }
  recordVisible(tree);
  async function move(ids: string[], parent: string | null, targetSpace: string) {
    if (!canWrite || !writableSpaces.some(value => value.id === targetSpace)) return;
    const start = epoch.current; setMoved(null);
    try { await api.move(ids, parent, targetSpace); } catch (failure) {
      if (failure instanceof ApiError && failure.code === 'INVALID_INPUT' && failure.field === 'parentId') {
        throw new ApiError(t('Check the destination parent note. Choose another parent note or the root that meets the space, path, visibility, and private note owner conditions.') + ' ' + failure.message, failure.code, failure.field);
      }
      throw failure;
    }
    if (start !== epoch.current) return;
    setSelected([]); setDestination(null); setMoved({ id: ids[0], spaceId: targetSpace });
    window.dispatchEvent(new Event('note-moved'));
    window.dispatchEvent(new Event('note-changed'));
  }
  async function perform(action: () => Promise<void>) {
    const start = epoch.current; setBusy(true); setError('');
    try { await action(); if (start !== epoch.current) return; invalidateTree(); }
    catch (e) { if (start === epoch.current) setError((e as Error).message); }
    finally { if (start === epoch.current) setBusy(false); }
  }
  async function create() {
    if (!canWrite || busy || locating || !title.trim()) return;
    const createVisibility = policy?.mode === 'SHARED' ? 'SPACE' : visibility;
    const previous = pendingCreate.current;
    const input = previous && previous.spaceId === spaceId && previous.title === title.trim() && previous.parentId === parentId && previous.visibility === createVisibility
      ? previous : { spaceId, title: title.trim(), parentId, visibility: createVisibility, idempotencyKey: crypto.randomUUID() };
    pendingCreate.current = input;
    const start = epoch.current;
    await perform(async () => {
      const note = await api.create(input);
      if (start !== epoch.current) return;
      pendingCreate.current = undefined; setTitle(''); setCreateOpen(false); onOpen(note.id);
    });
  }
  return <nav className={`note-tree ${treeStyles.navigation}`} aria-label={t('Note tree')}>
    <Group justify="space-between" className={treeStyles.headerRow}><Text size="xs" fw={600} c="dimmed">{t('Pages')}</Text><Group gap={2}>
      <ActionIcon size="sm" variant="subtle" color="gray" aria-label={t('Refresh')} disabled={busy} onClick={invalidateTree}><IconRefresh size={15}/></ActionIcon>
      {canWrite && <ActionIcon size="sm" variant="subtle" color="gray" aria-label={t('New page')} aria-expanded={createOpen} disabled={busy || locating} onClick={() => setCreateOpen(value => !value)}><IconPlus size={16}/></ActionIcon>}
    </Group></Group>
    <Group gap={4} className={treeStyles.locationRow}><TreeLocationDropButton label={t('Root')} iconOnly contextId={dragContextId} parentId={null} selected={selected} canMove={canWrite && !busy && !locating} disabled={locating} onMove={(ids, parent) => { void perform(() => move(ids, parent, spaceId)); }} onClick={() => { setParentId(null); setAncestors([]); setCursor(null); setPrevious([]); }}/>
      {ancestors.length > 0 && <TreeLocationDropButton label={t('Parent')} contextId={dragContextId} parentId={ancestors.at(-1)!.id} selected={selected} canMove={canWrite && !busy && !locating} disabled={locating} onMove={(ids, parent) => { void perform(() => move(ids, parent, spaceId)); }} onClick={() => { setParentId(ancestors.at(-1)!.id); setAncestors(values => values.slice(0, -1)); setCursor(null); setPrevious([]); }}/>}
      {activeNoteId && <Button size="compact-xs" variant="subtle" color="gray" fw={500} disabled={locating} onClick={() => { forceLocation.current = true; setLocateAttempt(value => value + 1); }}>{t('Current note location')}</Button>}
    </Group>
    {ancestors.length > 0 && <nav aria-label={t('Breadcrumb')} className={`breadcrumb ${treeStyles.breadcrumb}`}>
      {ancestors.map((value, index) => {
        const isLast = index === ancestors.length - 1;
        const targetParentId = index + 1 < ancestors.length ? ancestors[index + 1].id : parentId;
        return <span key={`${value.id ?? 'top'}-${index}`} className={treeStyles.breadcrumbSegment}>
          {index > 0 && <IconChevronRight size={12} aria-hidden className={treeStyles.breadcrumbSeparator}/>}
          {isLast
            ? <span className={treeStyles.breadcrumbCurrent} title={value.title}>{value.title}</span>
            : <button type="button" className={treeStyles.breadcrumbLink} title={value.title} onClick={() => {
                setParentId(targetParentId);
                setAncestors(items => items.slice(0, index + 1));
                setCursor(null);
                setPrevious([]);
              }}>{value.title}</button>}
        </span>;
      })}
    </nav>}
    {error && <p role="alert" className={treeStyles.statusText}>{error}</p>}{locationError && <p role="alert" className={treeStyles.statusText}>{locationError}</p>}{locating && <p role="status" className={treeStyles.statusText}>{t('Reading note location…')}</p>}{busy && <p role="status" className={treeStyles.statusText}>{t('Reading…')}</p>}
    <DocTree uniqueContextId={dragContextId} data={tree} openIds={renderedOpenIds} selectedId={activeNoteId || undefined} aria-label={t('Notes in the current path')}
      readOnly={busy || !canWrite} rowHeight={narrow ? 44 : 32} getDragLabel={node => node.title}
      onSelect={onOpen}
      onMove={async (id, op) => {
        const ids = selected.includes(id) ? selected : [id];
        if (!canWrite || op.kind !== 'make-child' || ids.includes(op.targetId)) return;
        const start = epoch.current; setBusy(true); setError('');
        try { await move(ids, op.targetId, spaceId); if (start !== epoch.current) return; invalidateTree(); }
        catch (failure) { if (start === epoch.current) setError((failure as Error).message); throw failure; }
        finally { if (start === epoch.current) setBusy(false); }
      }} onToggle={toggleBranch}
      renderRow={props => {
        const branch = branches.get(props.node.id);
        const branchPage = branch && cache.current.peek(JSON.stringify([spaceId, props.node.id, branch.cursor]));
        return <SpaceTreeRow {...props} checked={selected.includes(props.node.id)} dirty={dirtyNoteIds.has(props.node.id)} loading={loadingBranches.has(props.node.id)}
          onCheck={canWrite ? () => setSelected(values => values.includes(props.node.id) ? values.filter(id => id !== props.node.id) : [...values, props.node.id]) : undefined}
          onOpen={onOpen} onFocusTree={() => descend(props.node)}
          pageControls={props.isOpen && branch && (branch.previous.length > 0 || branchPage?.nextCursor != null) ? <>
            <ActionIcon size={20} variant="subtle" color="gray" aria-label={t('Previous child notes of {{title}}', { title: props.node.title })} disabled={!branch.previous.length || loadingBranches.has(props.node.id)} onClick={event => { event.stopPropagation(); void loadBranch(props.node.id, branch.previous.at(-1) ?? null, branch.previous.slice(0, -1)); }}><IconChevronLeft size={15}/></ActionIcon>
            <ActionIcon size={20} variant="subtle" color="gray" aria-label={t('Next child notes of {{title}}', { title: props.node.title })} disabled={branchPage?.nextCursor == null || loadingBranches.has(props.node.id)} onClick={event => { event.stopPropagation(); if (branchPage?.nextCursor != null) void loadBranch(props.node.id, branchPage.nextCursor, [...branch.previous, branch.cursor]); }}><IconChevronRight size={15}/></ActionIcon>
          </> : undefined}/>;
      }}
    />
    {!page.items.length && !busy && !locating && !locationError && <p className={treeStyles.statusText}>{t('No notes in this path.')}</p>}
    {(previous.length > 0 || page.nextCursor !== null) && <Group justify="space-between" className={treeStyles.pagerRow}><Button size="compact-xs" variant="subtle" color="gray" disabled={!previous.length || busy || locating} onClick={() => { setCursor(previous.at(-1) ?? null); setPrevious(values => values.slice(0, -1)); }}>{t('Previous')}</Button><Button size="compact-xs" variant="subtle" color="gray" disabled={page.nextCursor === null || busy || locating} onClick={() => { setPrevious(values => [...values.slice(-30), cursor]); setCursor(page.nextCursor); }}>{t('Next')}</Button></Group>}
    {canWrite && <>{createOpen && <form className={treeStyles.createForm} aria-label={t('New page')} onSubmit={event => { event.preventDefault(); void create(); }}>{policy?.mode === 'SHARED' ? <Text size="sm">{t('Shared with organization members')}</Text> : <Select comboboxProps={{ withinPortal: false }} label={t('Sharing scope')} value={visibility} disabled={busy || locating} data={[{value:"SPACE",label:t('Space members')},{value:"PRIVATE",label:t('Only visible to me')}]} onChange={value => setVisibility(value === "PRIVATE" ? "PRIVATE" : "SPACE")}/>}<TextInput label={t('New note title')} value={title} disabled={busy || locating} required error={titleLimitHit && <span role="alert">{t(TITLE_LIMIT_MESSAGE, { max: NOTE_TITLE_MAX_LENGTH })}</span>} onBlur={() => setTitleLimitHit(false)} onChange={event => { const next = event.currentTarget.value; const refused = rejectsTitleEdit(title.length, next.length); setTitleLimitHit(refused); if (!refused) setTitle(next); }}/><Button type="submit" size="xs" disabled={busy || locating || !title.trim()}>{t('Create in current path')}</Button></form>}
    <details className={treeStyles.bulkMove}><summary>{t('Move selected notes · {{selected}}', { selected: selected.length })}</summary><form onSubmit={event => { event.preventDefault(); if (destination && selected.includes(destination.id)) { setError(t('Selected notes cannot be moved under themselves.')); return; } void perform(() => move(selected, destination?.id ?? null, moveSpace)); }}>
      {hasMultipleWritableSpaces && <Select comboboxProps={{ withinPortal: false }} label={t('Destination space')} data={writableSpaces.map(value => ({ value: value.id, label: value.name }))} value={moveSpace} disabled={busy} onChange={value => { if (value) { setMoveSpace(value); setDestination(null); } }}/>}
      <NotePicker api={api} spaceId={moveSpace} label={t('Destination parent note (root if none is selected)')} selected={destination} onSelect={setDestination} exclude={selected} disabled={busy}/>
      <p>{t('Drop notes on another note to move them under it, or on the root or parent button to move them there. Dragging a selected note moves all selected notes.')}</p>
      <p>{hasMultipleWritableSpaces
        ? t('Selected notes move together with all their child notes. You can choose another space in the same organization; visibility and private owners are kept. The whole move is rejected if attachment history or links outside the tree exist.')
        : t('Selected notes move together with all their child notes within this space. Visibility and private owners are kept.')}</p><Button type="submit" size="xs" disabled={!selected.length || busy}>{t('Move selected')}</Button>
    </form></details></>}
    {moved && <p role="status" className={treeStyles.statusText}>{t('Notes moved.')}{moved.spaceId !== spaceId && <> <a href={`${window.location.pathname}?${new URLSearchParams({ space: moved.spaceId, note: moved.id })}`} target="_blank" rel="noreferrer">{t('Open in the destination space')}</a></>}</p>}
  </nav>;
}

interface LocationDropProps {
  label: string;
  iconOnly?: boolean;
  contextId: symbol;
  parentId: string | null;
  selected: string[];
  canMove: boolean;
  disabled: boolean;
  onClick: () => void;
  onMove: (ids: string[], parentId: string | null) => void;
}

/** Root and parent buttons share the tree's native drag payload, independent of source drag-end state. */
function TreeLocationDropButton({ label, iconOnly, contextId, parentId, selected, canMove, disabled, onClick, onMove }: LocationDropProps) {
  const element = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    setActive(false);
    if (!element.current) return;
    const moveIds = (data: Record<string, unknown>): string[] | null => {
      if (!canMove || data.type !== 'doc-tree-item' || data.uniqueContextId !== contextId || typeof data.id !== 'string' || !data.id) return null;
      const ids = selected.includes(data.id) ? selected : [data.id];
      return parentId !== null && ids.includes(parentId) ? null : ids;
    };
    return dropTargetForElements({
      element: element.current,
      canDrop: ({ source }) => moveIds(source.data) !== null,
      getDropEffect: () => 'move',
      onDragEnter: ({ source }) => setActive(moveIds(source.data) !== null),
      onDragLeave: () => setActive(false),
      onDrop: ({ source }) => {
        setActive(false);
        const ids = moveIds(source.data);
        if (ids) onMove(ids, parentId);
      },
    });
  }, [canMove, contextId, onMove, parentId, selected]);
  if (iconOnly) {
    return <ActionIcon ref={element} size="sm" variant="subtle" color="gray" aria-label={label} title={label} disabled={disabled} data-drop-target={active || undefined} onClick={onClick}><IconHome size={14}/></ActionIcon>;
  }
  return <Button ref={element} size="compact-xs" variant="subtle" color="gray" fw={500} disabled={disabled} data-drop-target={active || undefined} onClick={onClick}>{label}</Button>;
}
