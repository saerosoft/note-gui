import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { ActionIcon, Button, Menu, Tooltip } from '@mantine/core';
import {
  IconArrowLeft, IconChevronRight, IconCode, IconCopy, IconDots, IconDownload, IconFileExport, IconFilePlus, IconFolder, IconFolderShare, IconLayoutColumns,
  IconLayoutSidebarRight, IconMarkdown, IconMessage, IconPalette, IconPaperclip, IconPin, IconPrinter, IconSearch, IconShare,
  IconSparkles, IconStar, IconStarFilled, IconTrash,
} from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { SaveStatus } from './SaveStatus';
import type { NoteHeaderExtraMenuIcon, NoteHeaderExtraMenuItem, NoteHostActions } from './host';
import { useNoteDestination, useNoteHost } from './hostRuntime';
import type { Note, NoteCoreApi, NoteSummary } from './model';
import type { SaveState } from './noteSaver';

const ICONS: Record<NoteHeaderExtraMenuIcon, typeof IconPin> = {
  find: IconSearch, pin: IconPin, subpage: IconFilePlus, duplicate: IconCopy, folder: IconFolder, move: IconFolderShare,
  icon: IconPalette, share: IconShare, trash: IconTrash, attach: IconPaperclip,
};

/** The folders above the note, quiet links from the outermost one that fits to its own. */
function FolderPath({ api, note }: { api: NoteCoreApi; note: Note }) {
  const { t } = useTranslation();
  const { onNavigate } = useNoteHost();
  const destination = useNoteDestination();
  const [path, setPath] = useState<{ id: string; folders: NoteSummary[] }>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const again = () => setReload(value => value + 1);
    window.addEventListener('note-moved', again);
    return () => window.removeEventListener('note-moved', again);
  }, []);
  useEffect(() => {
    if (!note.parentId) { setPath({ id: note.id, folders: [] }); return; }
    let alive = true;
    api.ancestors(note.id).then(folders => { if (alive) setPath({ id: note.id, folders }); }, () => { if (alive) setPath(undefined); });
    return () => { alive = false; };
  }, [api, note.id, note.parentId, reload]);
  const folders = path?.id === note.id ? path.folders : [];
  if (!folders.length) return null;
  function follow(event: MouseEvent<HTMLAnchorElement>) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (onNavigate?.(event.currentTarget.href)) event.preventDefault();
  }
  return <nav className="note-folder-path" aria-label={t('Folders of this note')} title={folders.map(folder => folder.title).join(' / ')}>
    {folders.length > 2 && <span aria-hidden="true">…<span className="note-folder-separator">/</span></span>}
    {folders.slice(-2).map(folder => <span key={folder.id} className="note-folder">
      <a href={destination({ kind: 'note', spaceId: note.spaceId, noteId: folder.id })} onClick={follow}>{folder.title}</a>
      <span className="note-folder-separator" aria-hidden="true">/</span>
    </span>)}
  </nav>;
}

interface Props {
  api: NoteCoreApi;
  note: Note;
  /** Set while the heading above the text is scrolled out of view. */
  title?: string;
  dirty: boolean;
  saveState?: SaveState;
  offline?: boolean;
  kept?: boolean;
  automatic: boolean;
  canSave: boolean;
  onSave: () => void;
  narrow: boolean;
  actions?: NoteHostActions;
  panel: 'details' | 'knowledge' | 'assistant' | null;
  onAssistant?: () => void;
  onDetails: () => void;
  split?: boolean;
  onSplit?: () => void;
  onExport: (form: 'print' | 'markdown' | 'html') => void;
}

export function DocumentHeader({ api, note, title, dirty, saveState, offline, kept, automatic, canSave, onSave, narrow, actions, panel, onAssistant, onDetails, split, onSplit, onExport }: Props) {
  const { t } = useTranslation();
  const own = (actions?.getExtraMenuItems?.(note.id) ?? []).filter(item => item.header !== false && (!narrow || item.phone !== false));
  const favorite = Boolean(actions?.isFavorite?.(note.id));
  const entry = (item: NoteHeaderExtraMenuItem) => {
    const Icon = ICONS[item.icon ?? 'attach'];
    return <Menu.Item key={item.id} leftSection={item.icon && <Icon size={16} stroke={1.6}/>} color={item.tone === 'danger' ? 'red' : undefined} disabled={item.disabled} onClick={() => item.onSelect(note.id)}>{item.label}</Menu.Item>;
  };
  const [more, setMore] = useState(false);
  const deeper = (item: NoteHeaderExtraMenuItem) => narrow && item.phone === 'more';
  const favorites = actions?.onToggleFavorite ? [<Menu.Item key="favorite" leftSection={favorite ? <IconStarFilled size={16}/> : <IconStar size={16} stroke={1.6}/>} onClick={() => actions.onToggleFavorite?.(note.id)}>{favorite ? t('Remove from favorites') : t('Add to favorites')}</Menu.Item>] : [];
  const forms = [
    <Menu.Item key="print" leftSection={<IconPrinter size={16} stroke={1.6}/>} onClick={() => onExport('print')}>{t('Print')}</Menu.Item>,
    <Menu.Item key="markdown" leftSection={<IconMarkdown size={16} stroke={1.6}/>} onClick={() => onExport('markdown')}>{t('Export as Markdown (.md)')}</Menu.Item>,
    <Menu.Item key="html" leftSection={<IconFileExport size={16} stroke={1.6}/>} onClick={() => onExport('html')}>{t('Export as HTML (.html)')}</Menu.Item>,
  ];
  // A submenu opens under a mouse, not under a thumb: the sheet shows the second step in its own place.
  const groups: ReactNode[][] = narrow && more ? [
    [<Menu.Item key="back" leftSection={<IconArrowLeft size={16} stroke={1.6}/>} closeMenuOnClick={false} onClick={() => setMore(false)}>{t('Back')}</Menu.Item>],
    [...favorites, ...own.filter(deeper).map(entry)],
    forms,
  ].filter(group => group.length) : [
    [
      ...own.filter(item => item.first).map(entry),
      ...(narrow && onAssistant ? [<Menu.Item key="assistant" leftSection={<IconSparkles size={16} stroke={1.6}/>} onClick={onAssistant}>{t('AI assistant')}</Menu.Item>] : []),
      ...(narrow && actions?.onShare ? [<Menu.Item key="share" leftSection={<IconShare size={16} stroke={1.6}/>} onClick={() => actions.onShare?.(note.id)}>{t('Share')}</Menu.Item>] : []),
      ...(narrow ? [<Menu.Item key="details" leftSection={<IconMessage size={16} stroke={1.6}/>} onClick={onDetails}>{t('Comments, history and info')}</Menu.Item>] : []),
      ...(narrow ? [] : favorites),
    ],
    own.filter(item => !item.first && item.tone !== 'danger' && !deeper(item)).map(entry),
    [narrow
      ? <Menu.Item key="more" leftSection={<IconDots size={16} stroke={1.6}/>} rightSection={<IconChevronRight size={16} stroke={1.6}/>} closeMenuOnClick={false} onClick={() => setMore(true)}>{t('More')}</Menu.Item>
      : <Menu.Sub key="export" position="left-start">
        <Menu.Sub.Target><Menu.Sub.Item leftSection={<IconDownload size={16} stroke={1.6}/>}>{t('Print or export')}</Menu.Sub.Item></Menu.Sub.Target>
        <Menu.Sub.Dropdown>{forms}</Menu.Sub.Dropdown>
      </Menu.Sub>],
    own.filter(item => item.tone === 'danger').map(entry),
  ].filter(group => group.length);
  return <>
    <div className="note-document-place" data-title={!!title || undefined}>
      {narrow && actions?.onBack && <ActionIcon variant="subtle" color="gray" size={44} aria-label={t('Back')} onClick={actions.onBack}><IconArrowLeft size={20} stroke={1.6}/></ActionIcon>}
      {!narrow && <FolderPath api={api} note={note}/>}
      {title && <span className="note-title-in-path" title={title}>{title}</span>}
    </div>
    <div className="note-page-actions" data-narrow={narrow || undefined}>
      {(note.canEdit || saveState) && <SaveStatus fresh={!note.revision} dirty={dirty} state={saveState} offline={offline} kept={kept} automatic={automatic} disabled={!canSave} onSave={onSave}/>}
      {!narrow && actions?.onShare && <Button size="compact-sm" variant="subtle" color="gray" onClick={() => actions.onShare?.(note.id)}>{t('Share')}</Button>}
      {!narrow && onAssistant && <Button size="compact-sm" variant="subtle" color="gray" leftSection={<IconSparkles size={16} stroke={1.6}/>} aria-label={t('AI assistant')} aria-expanded={panel === 'assistant'} onClick={onAssistant}>AI</Button>}
      {!narrow && <Tooltip label={t('Comments, history and info')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Comments and note details')} aria-expanded={panel === 'details'} onClick={onDetails}><IconLayoutSidebarRight size={18} stroke={1.6}/></ActionIcon></Tooltip>}
      {split && onSplit && <Tooltip label={t('Single pane')} position="bottom"><ActionIcon variant="subtle" color="gray" aria-label={t('Single pane')} onClick={onSplit}><IconLayoutColumns size={18} stroke={1.6}/></ActionIcon></Tooltip>}
      <Menu position="bottom-end" withinPortal zIndex={1400} width={232} onClose={() => setMore(false)} classNames={{ dropdown: 'note-sheet' }}>
        <Menu.Target><ActionIcon variant="subtle" color="gray" size={narrow ? 44 : undefined} aria-label={t('Page menu')}><IconDots size={20}/></ActionIcon></Menu.Target>
        <Menu.Dropdown>
          {groups.flatMap((group, index) => index ? [<Menu.Divider key={index}/>, ...group] : group)}
          {/* The licence of the editor (AGPL) asks for this offer. */}
          <a className="note-source-offer" href={`${import.meta.env.BASE_URL}source.html`} target="_blank" rel="noreferrer"><IconCode size={13} stroke={1.6}/>{t('Editor source code (AGPL)')}</a>
        </Menu.Dropdown>
      </Menu>
    </div>
  </>;
}
