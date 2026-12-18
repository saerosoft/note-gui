import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAtomValue } from 'jotai';
import { useTranslation } from 'react-i18next';
import {
  IconArrowBackUp,
  IconArrowForwardUp,
  IconBlockquote,
  IconBold,
  IconBrush,
  IconChartDots,
  IconCheckbox,
  IconCode,
  IconH1,
  IconH2,
  IconH3,
  IconIndentDecrease,
  IconIndentIncrease,
  IconInfoCircle,
  IconItalic,
  IconList,
  IconListNumbers,
  IconMinus,
  IconPaperclip,
  IconPlus,
  IconSitemap,
  IconSparkles,
  IconStrikethrough,
  IconTable,
  IconX,
} from '@tabler/icons-react';
import { pageEditorAtom } from './vendor/docmost/client/features/editor/atoms/editor-atoms';
import { useToolbarState } from './vendor/docmost/client/features/editor/components/fixed-toolbar/use-toolbar-state';
import { AttachmentContext } from './editor/attachmentContext';
import { continueAfterInsertedBlock } from './editor/continueAfterInsertedBlock';
import { useNoteAccess } from './hostRuntime';
import classes from './MobileEditorToolbar.module.css';

export interface MobileEditorToolbarProps {
  onOpenAssistant?: () => void;
  /** Shown directly above the toolbar so it stays in view and moves with it above the on-screen keyboard. */
  notice?: ReactNode;
}

export function MobileEditorToolbar({ onOpenAssistant, notice }: MobileEditorToolbarProps) {
  const { t } = useTranslation();
  const { onAccessLost } = useNoteAccess();
  const editor = useAtomValue(pageEditorAtom);
  const state = useToolbarState(editor);
  const attachment = useContext(AttachmentContext);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [keyboardOffset, setKeyboardOffset] = useState(0);
  const aliveRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    aliveRef.current = true;
    const stop = onAccessLost(() => {
      aliveRef.current = false;
      setSheetOpen(false);
    });
    return () => {
      aliveRef.current = false;
      stop();
    };
  }, [onAccessLost]);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncOffset = () => {
      const hiddenBottom = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardOffset(hiddenBottom);
    };
    syncOffset();
    vv.addEventListener('resize', syncOffset);
    vv.addEventListener('scroll', syncOffset);
    return () => {
      vv.removeEventListener('resize', syncOffset);
      vv.removeEventListener('scroll', syncOffset);
    };
  }, []);

  if (!editor || editor.isDestroyed) return null;

  const canIndent = editor.can().sinkListItem('listItem') || editor.can().sinkListItem('taskItem');
  const canOutdent = editor.can().liftListItem('listItem') || editor.can().liftListItem('taskItem');

  function handleIndent() {
    if (!editor) return;
    if (editor.can().sinkListItem('taskItem')) {
      editor.chain().focus().sinkListItem('taskItem').run();
    } else if (editor.can().sinkListItem('listItem')) {
      editor.chain().focus().sinkListItem('listItem').run();
    }
  }

  function handleOutdent() {
    if (!editor) return;
    if (editor.can().liftListItem('taskItem')) {
      editor.chain().focus().liftListItem('taskItem').run();
    } else if (editor.can().liftListItem('listItem')) {
      editor.chain().focus().liftListItem('listItem').run();
    }
  }

  async function handleFileSelected(file: File) {
    if (!editor || !attachment || editor.isDestroyed || !editor.isEditable || !aliveRef.current) return;
    attachment.reportUploadError?.('');
    try {
      const uploaded = await attachment.api.upload(attachment.noteId, file);
      if (!aliveRef.current || editor.isDestroyed || !editor.isEditable) return;
      attachment.notifyFileUploaded?.(uploaded.attachmentId);
      if (file.type.startsWith('image/')) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'image',
            attrs: { fileId: uploaded.attachmentId, title: uploaded.name, alt: uploaded.name },
          })
          .command(continueAfterInsertedBlock)
          .run();
      } else {
        editor
          .chain()
          .focus()
          .insertContent({
            type: 'attachment',
            attrs: {
              fileId: uploaded.attachmentId,
              title: uploaded.name,
            },
          })
          .command(continueAfterInsertedBlock)
          .run();
      }
    } catch (failure) {
      if (aliveRef.current) {
        attachment.reportUploadError?.((failure as Error)?.message || t('Upload failed.'));
      }
    }
  }

  function runInsert(action: () => void) {
    setSheetOpen(false);
    action();
  }

  return (
    <>
      <div className={classes.dock} style={keyboardOffset > 0 ? { transform: `translateY(-${keyboardOffset}px)` } : undefined}>
      {notice}
      <div
        className={classes.bar}
        data-mobile-touch-toolbar="true"
        role="toolbar"
        aria-label={t('Mobile editor toolbar')}
        onMouseDown={event => event.preventDefault()}
      >
        <button
          type="button"
          className={`${classes.btn} ${classes.btnPrimary}`}
          aria-label={t('Insert block')}
          onClick={() => setSheetOpen(true)}
        >
          <IconPlus size={18} stroke={2.2} />
        </button>

        {onOpenAssistant && (
          <button
            type="button"
            className={`${classes.btn} ${classes.btnAi}`}
            aria-label={t('AI assistant')}
            onClick={onOpenAssistant}
          >
            <IconSparkles size={17} stroke={1.8} />
          </button>
        )}

        <div className={classes.divider} />

        <button
          type="button"
          className={`${classes.btn} ${editor.isActive('heading', { level: 2 }) ? classes.btnActive : ''}`}
          aria-label={t('Heading 2')}
          onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
        >
          <IconH2 size={18} stroke={1.8} />
        </button>

        <button
          type="button"
          className={`${classes.btn} ${state?.isTaskList ? classes.btnActive : ''}`}
          aria-label={t('Checklist')}
          onClick={() => editor.chain().focus().toggleTaskList().run()}
        >
          <IconCheckbox size={18} stroke={1.8} />
        </button>

        <button
          type="button"
          className={`${classes.btn} ${state?.isBulletList ? classes.btnActive : ''}`}
          aria-label={t('Bullet list')}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <IconList size={18} stroke={1.8} />
        </button>

        <div className={classes.divider} />

        <button
          type="button"
          className={`${classes.btn} ${state?.isBold ? classes.btnActive : ''}`}
          aria-label={t('Bold')}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <IconBold size={17} stroke={2} />
        </button>

        <button
          type="button"
          className={`${classes.btn} ${state?.isItalic ? classes.btnActive : ''}`}
          aria-label={t('Italic')}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <IconItalic size={17} stroke={1.9} />
        </button>

        <button
          type="button"
          className={`${classes.btn} ${state?.isStrike ? classes.btnActive : ''}`}
          aria-label={t('Strikethrough')}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <IconStrikethrough size={17} stroke={1.8} />
        </button>

        <button
          type="button"
          className={`${classes.btn} ${state?.isCode ? classes.btnActive : ''}`}
          aria-label={t('Code')}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <IconCode size={17} stroke={1.9} />
        </button>

        <div className={classes.divider} />

        <button
          type="button"
          className={classes.btn}
          aria-label={t('Indent')}
          disabled={!canIndent}
          style={!canIndent ? { opacity: 0.35 } : undefined}
          onClick={handleIndent}
        >
          <IconIndentIncrease size={18} stroke={1.8} />
        </button>

        <button
          type="button"
          className={classes.btn}
          aria-label={t('Outdent')}
          disabled={!canOutdent}
          style={!canOutdent ? { opacity: 0.35 } : undefined}
          onClick={handleOutdent}
        >
          <IconIndentDecrease size={18} stroke={1.8} />
        </button>

        <div className={classes.divider} />

        <button
          type="button"
          className={classes.btn}
          aria-label={t('Undo')}
          disabled={!state?.canUndo}
          style={!state?.canUndo ? { opacity: 0.35 } : undefined}
          onClick={() => editor.chain().focus().undo().run()}
        >
          <IconArrowBackUp size={18} stroke={1.8} />
        </button>

        <button
          type="button"
          className={classes.btn}
          aria-label={t('Redo')}
          disabled={!state?.canRedo}
          style={!state?.canRedo ? { opacity: 0.35 } : undefined}
          onClick={() => editor.chain().focus().redo().run()}
        >
          <IconArrowForwardUp size={18} stroke={1.8} />
        </button>

        <input
          ref={fileInputRef}
          type="file"
          hidden
          onChange={event => {
            const picked = event.target.files?.[0];
            if (picked) void handleFileSelected(picked);
            event.target.value = '';
          }}
        />
      </div>
      </div>

      {sheetOpen && (
        <div
          className={classes.sheetBackdrop}
          role="dialog"
          aria-modal="true"
          aria-label={t('Insert block')}
          onClick={() => setSheetOpen(false)}
        >
          <div className={classes.sheet} onClick={event => event.stopPropagation()}>
            <div className={classes.sheetHandle} />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <strong style={{ fontSize: 15 }}>{t('Insert block')}</strong>
              <button
                type="button"
                className={classes.btn}
                aria-label={t('Close')}
                onClick={() => setSheetOpen(false)}
              >
                <IconX size={18} />
              </button>
            </div>
            <div className={classes.sheetGrid}>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleHeading({ level: 1 }).run())}>
                <IconH1 size={18} /> <span>{t('Heading 1')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleHeading({ level: 2 }).run())}>
                <IconH2 size={18} /> <span>{t('Heading 2')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleHeading({ level: 3 }).run())}>
                <IconH3 size={18} /> <span>{t('Heading 3')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleTaskList().run())}>
                <IconCheckbox size={18} /> <span>{t('Checklist')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleBulletList().run())}>
                <IconList size={18} /> <span>{t('Bullet list')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleOrderedList().run())}>
                <IconListNumbers size={18} /> <span>{t('Numbered list')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleBlockquote().run())}>
                <IconBlockquote size={18} /> <span>{t('Quote')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleCallout({ type: 'info' }).run())}>
                <IconInfoCircle size={18} /> <span>{t('Callout')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().toggleCodeBlock().run())}>
                <IconCode size={18} /> <span>{t('Code block')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run())}>
                <IconTable size={18} /> <span>{t('Table')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().setHorizontalRule().run())}>
                <IconMinus size={18} /> <span>{t('Divider')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().insertContent({ type: 'mermaid' }).command(continueAfterInsertedBlock).run())}>
                <IconChartDots size={18} /> <span>{t('Mermaid diagram')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().insertContent({ type: 'excalidraw' }).command(continueAfterInsertedBlock).run())}>
                <IconBrush size={18} /> <span>{t('Excalidraw drawing')}</span>
              </button>
              <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => editor.chain().focus().insertContent({ type: 'drawio' }).command(continueAfterInsertedBlock).run())}>
                <IconSitemap size={18} /> <span>{t('Draw.io diagram')}</span>
              </button>
              {attachment && (
                <button type="button" className={classes.sheetItem} onClick={() => runInsert(() => fileInputRef.current?.click())}>
                  <IconPaperclip size={18} /> <span>{t('Attach file')}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
