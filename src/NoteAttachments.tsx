import { useEffect, useRef, useState } from 'react';
import type { NoteCoreApi, NoteFile, Page } from './model';
import { useNoteAccess, useNoteHost } from './hostRuntime';
import { useTranslation } from 'react-i18next';
import { activeNoteLocale } from './docmost/i18n';
import { useShortDateTime } from './dateTime';
import type { RemovedFile } from './useFileRemoval';

interface Props { api: NoteCoreApi; noteId: string; revision: number; canEdit?: boolean;
  /** Takes a file out of the note and its text; `removed` is the one that can still be brought back. */
  onRemove?: (file: RemovedFile) => void; removed?: string }
const date = (value: string) => new Date(value).toLocaleString(activeNoteLocale(), { dateStyle: 'medium', timeStyle: 'short' });
const READING: Record<NonNullable<NoteFile['reading']>, string> = { WAITING: 'Waiting to be read', READING: 'Reading the text', READ: 'Included in search', ORIGINAL_ONLY: 'Only the original is kept', FAILED: 'The text could not be read' };
const ATTACHMENT_POLL_INTERVAL_MS = 2_500;
const isPendingReading = (file: NoteFile) => file.reading === 'WAITING' || file.reading === 'READING';

export function formatByteSize(bytes: number): string {
  const value = Number.isFinite(bytes) && bytes > 0 ? Math.round(bytes) : 0;
  if (value < 1024) return `${value} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let scaled = value / 1024;
  let index = 0;
  while (scaled >= 1024 && index < units.length - 1) {
    scaled /= 1024;
    index++;
  }
  const rounded = Math.round(scaled * 10) / 10;
  if (rounded >= 1024 && index < units.length - 1) {
    return `${(rounded / 1024).toFixed(1)} ${units[index + 1]}`;
  }
  return `${rounded.toLocaleString(activeNoteLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${units[index]}`;
}

export function NoteAttachments({ revision, canEdit = true, ...props }: Props) {
  return <AttachmentPage key={`${props.noteId}:${revision}`} canEdit={canEdit} {...props}/>;
}

function AttachmentPage({ api, noteId, canEdit, onRemove, removed }: Omit<Props, 'revision'>) {
  const { t } = useTranslation();
  const { onAccessLost, onAccessRefresh, generation } = useNoteAccess();
  const host = useNoteHost();
  const short = useShortDateTime();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const removable = (file: NoteFile) => Boolean(canEdit && onRemove && api.deleteAttachment && file.canDelete !== false);
  const remove = (file: NoteFile) => onRemove?.({ id: file.id, name: file.fileName });
  useEffect(() => {
    const deleted = (event: Event) => {
      const { fileId } = (event as CustomEvent<{ fileId?: string }>).detail ?? {};
      setPage(current => current && { ...current, items: current.items.filter(item => item.id !== fileId) });
    };
    window.addEventListener('note-attachment-deleted', deleted);
    return () => window.removeEventListener('note-attachment-deleted', deleted);
  }, []);
  async function openOrDownload(file: NoteFile) {
    const epoch = generation;
    try {
      if (host.onOpenAttachment) {
        const handled = await host.onOpenAttachment({
          id: file.id,
          fileName: file.fileName,
          mediaType: file.mediaType,
          byteSize: file.byteSize,
          revision: file.revision,
          ...(removable(file) ? { onDelete: () => remove(file) } : {}),
        });
        if (handled) return;
      }
      const directUrl = host.attachmentUrl?.(file.id, 1);
      if (directUrl) {
        const link = document.createElement('a');
        link.href = directUrl;
        link.download = file.fileName;
        link.click();
        return;
      }
      const blob = await api.attachment(file.id, 1);
      if (!alive.current || epoch !== accessGeneration.current) return;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a'); link.href = url; link.download = file.fileName; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (failure) { if (alive.current && epoch === accessGeneration.current) setError((failure as Error).message); }
  }
  const accessGeneration = useRef(generation); accessGeneration.current = generation;
  const sectionRef = useRef<HTMLElement>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [previous, setPrevious] = useState<(string | null)[]>([]);
  const [page, setPage] = useState<Page<NoteFile>>();
  const [error, setError] = useState('');
  const [revoked, setRevoked] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const request = useRef(0);
  useEffect(() => {
    const lost = onAccessLost(() => {
      request.current++;
      setPage(undefined); setPrevious([]); setRevoked(true);
      setError(t('Access has changed. Reopen the note.'));
    });
    const refresh = onAccessRefresh(() => {
      request.current++;
      setPage(undefined); setError(''); setRevoked(false);
      setCursor(null); setPrevious([]); setAttempt(value => value + 1);
    });
    return () => { request.current++; lost(); refresh(); };
  }, []);
  useEffect(() => {
    if (revoked) return;
    const sequence = ++request.current;
    setPage(undefined); setError('');
    api.files(noteId, cursor).then(value => { if (sequence === request.current) setPage(value); })
      .catch(failure => { if (sequence === request.current) setError((failure as Error).message); });
    return () => { request.current++; };
  }, [api, noteId, cursor, attempt, revoked]);

  function reload() {
    setPage(undefined); setError(''); setCursor(null); setPrevious([]);
    setAttempt(value => value + 1);
  }
  function next() {
    if (page?.nextCursor == null) return;
    setPrevious(values => [...values, cursor]); setCursor(page.nextCursor); setPage(undefined);
  }
  function back() {
    if (!previous.length) return;
    setCursor(previous[previous.length - 1]); setPrevious(values => values.slice(0, -1)); setPage(undefined);
  }
  const items = page?.items.filter(file => file.id !== removed) ?? [];
  const hasPendingReading = !revoked && items.some(isPendingReading);

  useEffect(() => {
    if (!hasPendingReading || revoked) return;
    let active = true;
    let inFlight = false;
    const isPanelOpen = () => {
      const el = sectionRef.current;
      if (!el || !el.isConnected) return false;
      if (el.closest('[hidden]')) return false;
      for (let detail = el.closest('details'); detail; detail = detail.parentElement?.closest('details') ?? null) {
        if (!detail.open) return false;
      }
      return true;
    };
    const poll = () => {
      if (!active || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!isPanelOpen()) return;
      inFlight = true;
      const sequence = request.current;
      void api.files(noteId, cursor)
        .then(value => {
          if (active && sequence === request.current) {
            setPage(value);
            setError('');
          }
        })
        .catch(() => undefined)
        .finally(() => { inFlight = false; });
    };
    const timer = window.setInterval(poll, ATTACHMENT_POLL_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState !== 'hidden') poll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [api, noteId, cursor, revoked, hasPendingReading]);

  return <section ref={sectionRef} className="context-card note-attachments" aria-label={t('Note attachments')}>
    <div className="context-actions"><h2>{t('Attached files')}</h2>
      <button type="button" disabled={revoked || (!page && !error)} onClick={reload}>{t('Refresh attachments')}</button>
    </div>
    <p className="context-muted">{t('Includes files not shown in the body and earlier file versions. Select a file name to download that version.')}</p>
    {error && <div role="alert"><p>{error}</p>{!revoked && <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Reload attachments')}</button>}</div>}
    {!page && !error && <p role="status">{t('Loading attachments…')}</p>}
    {page && <>
      {!items.length && <p>{t('No attachments are currently visible.')}</p>}
      {items.map(file => <article key={file.id}>
        <div className="context-actions">
          {!host.onOpenAttachment && host.attachmentUrl?.(file.id, 1)
            ? <a href={host.attachmentUrl(file.id, 1)} download={file.fileName}>{file.fileName}</a>
            : <button type="button" onClick={() => void openOrDownload(file)}>{file.fileName}</button>}
          {removable(file) && <button type="button" disabled={revoked} aria-label={t('Delete attachment')} onClick={() => remove(file)}>{t('Delete')}</button>}
        </div>
        <p className="context-muted"><span className="note-file-technical">{t('Version {{revision}}', { revision: file.revision })} · {file.mediaType} · </span><span title={t('{{bytes}} bytes', { bytes: file.byteSize.toLocaleString(activeNoteLocale()) })}>{formatByteSize(file.byteSize)}</span></p>
        <p className="note-file-facts"><time dateTime={file.createdAt} title={date(file.createdAt)}>{short(file.createdAt)}</time>{file.ownerName && ` · ${file.ownerName}`}</p>
        {file.reading && <p className="note-file-state" data-reading={file.reading}>{t(READING[file.reading])}
          {file.hasText && host.onOpenAttachmentText && <button type="button" onClick={() => host.onOpenAttachmentText!({ id: file.id, fileName: file.fileName })}>{t('View extracted text')}</button>}</p>}
        <details><summary>{t('File integrity details')}</summary><p className="context-muted">SHA-256: <code>{file.checksum}</code></p></details>
      </article>)}
    </>}
    <nav className="context-pagination" aria-label={t('Attachment pages')} data-single={!previous.length && page?.nextCursor == null || undefined}>
      <button type="button" disabled={!page || !previous.length} onClick={back}>{t('Previous attachments')}</button>
      <span>{t('Attachment page {{page}}', { page: previous.length + 1 })}{page ? ` · ${t('{{files}} files', { files: items.length })}` : ''}</span>
      <button type="button" disabled={page?.nextCursor == null} onClick={next}>{t('Next attachments')}</button>
    </nav>
  </section>;
}
