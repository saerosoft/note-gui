import { askDiscard, QuestionDialog } from './ask';
import { UndoToast } from './undoable';
import { useCallback, useContext, useEffect, useRef, useState, type MouseEvent } from 'react';
import { ActionIcon, Alert, Button, Modal, Text, Tooltip } from '@mantine/core';
import { IconLayoutColumns, IconLayoutSidebar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { NoteCoreApi } from './model';
import type { NoteLocation, NoteOpenOptions } from './host';
import { NoteTree } from './NoteTree';
import { NotePicker } from './NotePicker';
import { Pane } from './Pane';
import { NoteDirtyContext, NotePolicyContext, useNoteAccess, useNoteCore, useNoteDestination, useNoteHost } from './hostRuntime';
import { useNoteAssistant } from './assistantRuntime';
import { useNoteNavigation } from './navigationRuntime';
import { printLoaded } from './printing';
import { useSpaceAccess } from './useSpaceAccess';
import { clearRecentNotes } from './recentNotes';
import { isRefusal, type Outage } from './connection';
import { ConnectionLine } from './NoteNotices';
import { useNoteAppearance } from './appearance';
import GlobalAppShell from './vendor/docmost/client/components/layouts/global/global-app-shell';
import SidebarToggle from './vendor/docmost/client/components/ui/sidebar-toggle-button';
import { SpaceSidebar } from './vendor/docmost/client/features/space/components/sidebar/space-sidebar';

// Route ids become keys of plain draft maps, so inherited Object members such as __proto__ are not valid ids.
const routeId = (value: string | null | undefined) => value != null && !(value in Object.prototype) ? value : null;

type Request = Pick<NoteOpenOptions, 'tab' | 'focus' | 'text'> & { sequence: number };
interface Props { api: NoteCoreApi; location?: Partial<NoteLocation>; onLocationChange?: (location: NoteLocation) => void; userName?: string }
export function Workspace({ api: suppliedApi, location, onLocationChange, userName }: Props) {
  const { t } = useTranslation();
  const api = useNoteCore(suppliedApi);
  const assistant = useNoteAssistant();
  const navigation = useNoteNavigation();
  const { onAccessLost } = useNoteAccess();
  const { onNavigate } = useNoteHost();
  const destination = useNoteDestination();
  const { chrome } = useNoteAppearance();
  const embedded = chrome !== 'full';
  const document = chrome === 'document';
  const [params] = useState(() => onLocationChange ? new URLSearchParams(Object.entries({ space: location?.spaceId, note: location?.noteId, right: location?.rightNoteId }).filter((entry): entry is [string, string] => !!entry[1])) : new URLSearchParams(window.location.search));
  const access = useSpaceAccess(api);
  const [outages, setOutages] = useState<{ left?: Outage; right?: Outage }>({});
  const leftOutage = useCallback((left: Outage | undefined) => setOutages(value => ({ ...value, left })), []);
  const rightOutage = useCallback((right: Outage | undefined) => setOutages(value => ({ ...value, right })), []);
  const unsent = [outages.left, outages.right].filter(outage => outage !== undefined);
  const refused = !document || isRefusal(access.failure);
  // A save that got through proves that the connection is back.
  useEffect(() => { if (!unsent.length && access.failure && !refused) void access.recheck(); }, [unsent.length]);
  const { spaces } = access;
  const [spaceId, setSpaceId] = useState<string | null>(routeId(params.get('space')));
  const [left, setLeft] = useState<string | null>(routeId(params.get('note')));
  const [right, setRight] = useState<string | null>(routeId(params.get('right')));
  const [leftRequest, setLeftRequest] = useState<Request>({ sequence: 0 });
  const [rightRequest, setRightRequest] = useState<Request>({ sequence: 0 });
  const [split, setSplit] = useState(routeId(params.get('right')) !== null);
  const [target, setTarget] = useState('left');
  const [searchOpened, setSearchOpened] = useState(false);
  const [error, setError] = useState('');
  const dirty = useRef({ left: false, right: false });
  const spaceIdRef = useRef(spaceId); spaceIdRef.current = spaceId;
  const splitRef = useRef(split); splitRef.current = split;
  const targetRef = useRef(target); targetRef.current = target;
  const leftRef = useRef(left); leftRef.current = left;
  const rightRef = useRef(right); rightRef.current = right;
  // Two panels at once would leave no room for the texts.
  const [panelSide, setPanelSide] = useState<'left' | 'right'>('left');
  const reportDirty = useContext(NoteDirtyContext);
  const accessLost = useRef(false);
  const leftDirty = useCallback((value: boolean) => { dirty.current.left = value; reportDirty(value || dirty.current.right); }, [reportDirty]);
  const rightDirty = useCallback((value: boolean) => { dirty.current.right = value; reportDirty(value || dirty.current.left); }, [reportDirty]);
  useEffect(() => {
    if (access.ready && !accessLost.current) setSpaceId(current => spaces.some(value => value.id === current) ? current : spaces[0]?.id || null);
  }, [spaces, access.ready]);
  useEffect(() => onAccessLost(() => {
    if (navigation) navigation.rememberUnsavedWords(navigation.unsavedWords());
    accessLost.current = true; clearRecentNotes(); setSpaceId(null); setLeft(null); setRight(null); setSearchOpened(false);
    dirty.current = { left: false, right: false };
    reportDirty(false);
    setError(t('Check your sign-in or space access. Sign in with the same account on the main screen and refresh to reopen the requested space and note.'));
  }), [navigation]);
  useEffect(() => {
    // Preserve the requested URL after access loss so a later sign-in can restore authorized locations.
    if (accessLost.current) return;
    if (onLocationChange) { onLocationChange({ spaceId, noteId: left, rightNoteId: split ? right : null }); return; }
    const query = new URLSearchParams();
    if (spaceId) query.set('space', spaceId);
    if (left) query.set('note', left);
    if (right && split) query.set('right', right);
    window.history.replaceState(null, '', `${window.location.pathname}?${query}`);
  }, [spaceId, left, right, split, onLocationChange]);
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (navigation ? navigation.blocksLeaving() : dirty.current.left || dirty.current.right) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [navigation]);
  useEffect(() => {
    if (embedded) return;
    const search = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && access.ready && !access.refreshing && !access.failure && spaceId) {
        event.preventDefault(); setSearchOpened(true);
      }
    };
    window.addEventListener('keydown', search);
    return () => window.removeEventListener('keydown', search);
  }, [embedded, access.ready, access.refreshing, access.failure, spaceId]);
  useEffect(() => {
    const print = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'p' || event.defaultPrevented) return;
      event.preventDefault();
      if (!event.repeat) void printLoaded();
    };
    window.addEventListener('keydown', print);
    return () => window.removeEventListener('keydown', print);
  }, []);

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0 || event.currentTarget.target === '_blank') return;
    const { href } = event.currentTarget;
    if (dirty.current.left || dirty.current.right) {
      event.preventDefault();
      void askDiscard(t('You have unsaved changes. Go to the main screen?')).then(leave => { if (leave && !onNavigate?.(href)) window.location.assign(href); });
      return;
    }
    if (onNavigate?.(href)) event.preventDefault();
  }
  async function changeSpace(value: string) {
    if (value === spaceId) return;
    if ((dirty.current.left || dirty.current.right) && !await askDiscard(t('Switch spaces and discard unsaved changes?'))) return;
    setSpaceId(value); setLeft(null); setRight(null); setSearchOpened(false); setTarget('left');
    assistant?.setActivePane('Left');
    navigation?.setActivePane('Left');
    dirty.current = { left: false, right: false };
    reportDirty(false);
  }
  function showSplit(value: boolean) {
    splitRef.current = value; setSplit(value);
    setTarget('left'); assistant?.setActivePane('Left'); navigation?.setActivePane('Left');
  }
  async function closeRight(): Promise<boolean> {
    const stored = navigation ? await navigation.settlePane('Right') : !dirty.current.right;
    if (!stored) {
      if (!await askDiscard(t('Discard unsaved changes in the right pane?'))) return false;
      navigation?.discardPane('Right');
    }
    dirty.current.right = false; reportDirty(dirty.current.left);
    showSplit(false);
    return true;
  }
  function toggleSplit() {
    if (split) void closeRight(); else showSplit(true);
  }
  function open(id: string, options: NoteOpenOptions = {}) {
    if (!routeId(id)) return;
    const { pane, tab, focus, text } = options;
    const useRight = pane ? pane === 'right' : splitRef.current && targetRef.current === 'right';
    // The same note twice is one note.
    if (useRight && id === leftRef.current) return;
    if (!useRight && splitRef.current && id === rightRef.current) {
      void closeRight().then(closed => { if (closed) open(id, options); });
      return;
    }
    if (useRight && !splitRef.current) { splitRef.current = true; setSplit(true); }
    const request = (value: Request) => ({ tab, focus, text, sequence: value.sequence + 1 });
    if (useRight) {
      rightRef.current = id; setRight(id);
      setRightRequest(request);
    } else {
      leftRef.current = id; setLeft(id);
      setLeftRequest(request);
    }
  }
  const beside = (id: string) => open(id, { pane: 'right' });
  useEffect(() => {
    navigation?.setActivePane(split && target === 'right' ? 'Right' : 'Left');
  }, [navigation, split, target]);
  useEffect(() => {
    if (!navigation) return;
    return navigation.register(async (noteId, options) => {
      if (accessLost.current || !routeId(noteId)) return;
      const targetSpaceId = options?.spaceId ? routeId(options.spaceId) : null;
      if (options?.spaceId && !targetSpaceId) return;
      if (options && targetSpaceId && targetSpaceId !== spaceIdRef.current) {
        if ((dirty.current.left || dirty.current.right) && !await askDiscard(t('Switch spaces and discard unsaved changes?'))) return;
        setSpaceId(targetSpaceId);
        setRight(null);
        setSearchOpened(false);
        setTarget('left');
        assistant?.setActivePane('Left');
        navigation.setActivePane('Left');
        dirty.current = { left: false, right: false };
        reportDirty(false);
        setLeft(noteId);
        setLeftRequest(value => ({ tab: options.tab, focus: options.focus, text: options.text, sequence: value.sequence + 1 }));
        return;
      }
      open(noteId, options);
    });
  }, [navigation, assistant, reportDirty, t]);
  const currentSpace = spaces.find(value => value.id === spaceId);
  const askHref = spaceId ? destination({ kind: 'ask', spaceId }) : undefined;
  return <NotePolicyContext.Provider value={access.policies}><div className="note-gui-root" data-chrome={chrome}>
    {access.failure && refused && <Alert color="red" role="alert">{access.failure.message} <Button onClick={() => void access.recheck()}>{t('Recheck access')}</Button></Alert>}
    {!document && (!access.ready || access.refreshing) && <Text p="md" role="status">{t('Checking access…')}</Text>}
    <div className="note-gui-shell-wrap" data-chrome={chrome} hidden={document ? !access.ready && !!access.failure : !access.ready || access.refreshing || !!access.failure}>
      <GlobalAppShell embedded={embedded} document={document} header={{
        homeHref: destination({ kind: 'home' }), askHref,
        onNavigate: navigate, onSearch: () => setSearchOpened(true), searchDisabled: !spaceId,
        split, onSplit: toggleSplit,
      }} sidebar={closeMobile => <SpaceSidebar spaces={spaces} spaceId={spaceId} onSpaceChange={changeSpace}
        overviewHref={spaceId ? destination({ kind: 'overview', spaceId }) : undefined}
        askHref={embedded ? askHref : undefined}
        settingsHref={spaceId && currentSpace?.myRole === 'OWNER' ? destination({ kind: 'settings', spaceId }) : undefined}
        sourceHref={`${import.meta.env.BASE_URL}source.html`} onNavigate={navigate}
        onSearch={() => { closeMobile(); setSearchOpened(true); }} split={split} target={target} onTargetChange={setTarget}>
        {spaceId && <NoteTree key={spaceId} api={api} spaceId={spaceId} activeNoteId={target === 'right' && split ? right : left}
          onOpen={id => { open(id); closeMobile(); }}/>}
      </SpaceSidebar>}>{controls => {
        const navControls = embedded && !document ? <>
          <Tooltip label={t('Page navigation')} withinPortal={false}>
            <SidebarToggle aria-label={t('Page navigation')} aria-controls="page-navigation" opened={controls.mobileOpened}
              onClick={controls.toggleMobile} hiddenFrom="sm" size="sm"/>
          </Tooltip>
          <Tooltip label={t('Page navigation')} withinPortal={false}>
            <SidebarToggle aria-label={t('Page navigation')} aria-controls="page-navigation" opened={controls.desktopOpened}
              onClick={controls.toggleDesktop} visibleFrom="sm" size="sm"/>
          </Tooltip>
        </> : undefined;
        const splitControl = embedded ? <Tooltip label={split ? t('Single pane') : t('Two panes')} withinPortal={false}>
          <ActionIcon variant="subtle" color="gray" size="sm" onClick={toggleSplit}
            aria-label={split ? t('Single pane') : t('Two panes')} aria-pressed={split}>
            {split ? <IconLayoutSidebar size={18}/> : <IconLayoutColumns size={18}/>}
          </ActionIcon>
        </Tooltip> : undefined;
        return <>
          {error && <Alert color="red" role="alert">{error} {destination({ kind: 'login' }) && <a href={destination({ kind: 'login' })} onClick={navigate}>{t('Sign in')}</a>}</Alert>}
          <div className="note-gui-panes" data-split={split}>
            <Pane key={`${spaceId}:left`} api={api} paneId="Left" requestedId={left} request={leftRequest} userName={userName} onLocation={setLeft} onBeside={beside}
              onSplit={toggleSplit} split={split} onDirty={leftDirty} onPanel={() => setPanelSide('left')} panelElsewhere={document && split && panelSide === 'right'} onOutage={leftOutage} onActivate={() => { setTarget('left'); assistant?.setActivePane('Left'); navigation?.setActivePane('Left'); }} onOpenTree={spaceId && !document ? controls.openMobile : undefined}
              leadingTabControls={navControls} trailingTabControls={!split && !document ? splitControl : undefined}/>
            {split && <Pane key={`${spaceId}:right`} api={api} paneId="Right" requestedId={right} request={rightRequest} userName={userName} onLocation={setRight}
              onSplit={toggleSplit} split={split} onDirty={rightDirty} onPanel={() => setPanelSide('right')} panelElsewhere={document && panelSide === 'left'} onOutage={rightOutage} onActivate={() => { setTarget('right'); assistant?.setActivePane('Right'); navigation?.setActivePane('Right'); }} onOpenTree={spaceId && !document ? controls.openMobile : undefined}
              trailingTabControls={splitControl}/>}
          </div>
        </>;
      }}</GlobalAppShell>
      {searchOpened && spaceId && access.ready && !access.refreshing && !access.failure && <Modal opened onClose={() => setSearchOpened(false)} title={t('Search notes')} centered zIndex={1500}>
        <NotePicker key={spaceId} api={api} spaceId={spaceId} label={t('Note title')} selected={null}
          onSelect={note => { if (note) { open(note.id); setSearchOpened(false); } }}/>
      </Modal>}
    </div>
    {document && (unsent.length > 0 || access.failure && !refused) && <ConnectionLine kept={unsent.every(outage => outage.kept)} onRetry={() => { void access.recheck(); unsent.forEach(outage => outage.retry()); }}/>}
    <QuestionDialog/>
    <UndoToast/>
  </div></NotePolicyContext.Provider>;
}
