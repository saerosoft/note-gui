import { useEffect, useRef, useState } from 'react';
import type { NoteCoreApi, NoteFile, Page } from './model';
import { useNoteAccess, useNoteHost } from './hostRuntime';
import { useTranslation } from 'react-i18next';
import { activeNoteLocale } from './docmost/i18n';

interface Props { api: NoteCoreApi; noteId: string; revision: number; canEdit?: boolean }
const date = (value: string) => new Date(value).toLocaleString(activeNoteLocale(), { dateStyle: 'medium', timeStyle: 'short' });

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

export function NoteAttachments({ api, noteId, revision, canEdit = true }: Props) {
  return <AttachmentPage key={`${noteId}:${revision}`} api={api} noteId={noteId} canEdit={canEdit}/>;
}

function AttachmentPage({ api, noteId, canEdit }: Omit<Props, 'revision'>) {
  const { t } = useTranslation();
  const { onAccessLost, onAccessRefresh, generation } = useNoteAccess();
  const host = useNoteHost();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const [deletingId, setDeletingId] = useState<string | null>(null);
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
  async function deleteFile(file: NoteFile) {
    if (!api.deleteAttachment || file.canDelete === false || deletingId) return;
    if (!window.confirm(t('Delete attachment {{name}}?', { name: file.fileName }))) return;
    const epoch = generation;
    setDeletingId(file.id);
    setError('');
    try {
      await api.deleteAttachment(file.id);
      if (!alive.current || epoch !== accessGeneration.current) return;
      setPage(current => current ? { ...current, items: current.items.filter(item => item.id !== file.id) } : current);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('note-attachment-deleted', { detail: { fileId: file.id, noteId } }));
      }
    } catch (failure) {
      if (alive.current && epoch === accessGeneration.current) setError((failure as Error).message);
    } finally {
      if (alive.current && epoch === accessGeneration.current) setDeletingId(null);
    }
  }
  const accessGeneration = useRef(generation); accessGeneration.current = generation;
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
  return <section className="context-card note-attachments" aria-label={t('Note attachments')}>
    <div className="context-actions"><h2>{t('Attached files')}</h2>
      <button type="button" disabled={revoked || (!page && !error)} onClick={reload}>{t('Refresh attachments')}</button>
    </div>
    <p className="context-muted">{t('Includes files not shown in the body and earlier file versions. Select a file name to download that version.')}</p>
    {error && <div role="alert"><p>{error}</p>{!revoked && <button type="button" onClick={() => setAttempt(value => value + 1)}>{t('Reload attachments')}</button>}</div>}
    {!page && !error && <p role="status">{t('Loading attachments…')}</p>}
    {page && <>
      {!page.items.length && <p>{t('No attachments are currently visible.')}</p>}
      {page.items.map(file => <article key={file.id}>
        <div className="context-actions">
          {!host.onOpenAttachment && host.attachmentUrl?.(file.id, 1)
            ? <a href={host.attachmentUrl(file.id, 1)} download={file.fileName}>{file.fileName}</a>
            : <button type="button" onClick={() => void openOrDownload(file)}>{file.fileName}</button>}
          {canEdit && api.deleteAttachment && file.canDelete !== false && (
            <button
              type="button"
              disabled={revoked || deletingId === file.id}
              aria-label={t('Delete attachment')}
              onClick={() => void deleteFile(file)}
            >
              {deletingId === file.id ? t('Deleting…') : t('Delete')}
            </button>
          )}
        </div>
        <p className="context-muted"><span className="note-file-technical">{t('Version {{revision}}', { revision: file.revision })} · {file.mediaType} · </span><span title={t('{{bytes}} bytes', { bytes: file.byteSize.toLocaleString(activeNoteLocale()) })}>{formatByteSize(file.byteSize)}</span></p>
        <time dateTime={file.createdAt}>{date(file.createdAt)}</time>
        <details><summary>{t('File integrity details')}</summary><p className="context-muted">SHA-256: <code>{file.checksum}</code></p></details>
      </article>)}
    </>}
    <nav className="context-pagination" aria-label={t('Attachment pages')} data-single={!previous.length && page?.nextCursor == null || undefined}>
      <button type="button" disabled={!page || !previous.length} onClick={back}>{t('Previous attachments')}</button>
      <span>{t('Attachment page {{page}}', { page: previous.length + 1 })}{page ? ` · ${t('{{files}} files', { files: page.items.length })}` : ''}</span>
      <button type="button" disabled={page?.nextCursor == null} onClick={next}>{t('Next attachments')}</button>
    </nav>
  </section>;
}
