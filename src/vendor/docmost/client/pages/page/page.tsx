import React, { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import classes from "@knowledge/docmost/PageLayout.module.css";
import shellClasses from "../../components/layouts/global/app-shell.module.css";
import { FullEditor, type FullEditorProps } from "../../features/editor/full-editor";
import PageHeader from "../../features/page/components/header/page-header";
import { EmptyState } from "../../components/ui/empty-state";
import { IconAlertTriangle } from "@tabler/icons-react";
import { Button } from "@mantine/core";
import { ErrorBoundary } from "react-error-boundary";
import { useTranslation } from "react-i18next";

const MemoizedFullEditor = React.memo(FullEditor);
const MemoizedPageHeader = React.memo(PageHeader);
const ASSISTANT_WIDTH_KEY = "note-gui:assistant-width:v1";
const DEFAULT_ASSISTANT_WIDTH = 380;
const MIN_ASSISTANT_WIDTH = 320;
const MAX_ASSISTANT_WIDTH = 640;

function clampAssistantWidth(width: number): number {
  const maxByViewport = typeof window !== "undefined" ? Math.max(MIN_ASSISTANT_WIDTH, Math.floor(window.innerWidth * 0.52)) : MAX_ASSISTANT_WIDTH;
  return Math.round(Math.min(Math.min(MAX_ASSISTANT_WIDTH, maxByViewport), Math.max(MIN_ASSISTANT_WIDTH, width)));
}

interface Props {
  editor: FullEditorProps;
  editorKey: string;
  header: ReactNode;
  panels: ReactNode;
  panelOpen?: boolean;
  panelKind?: 'details' | 'knowledge' | 'assistant';
  /** Stands in the place of the text, which stays mounted behind it. */
  cover?: ReactNode;
}

export default function Page({ editor, editorKey, header, panels, panelOpen = true, panelKind, cover }: Props) {
  const { t } = useTranslation();
  const [assistantWidth, setAssistantWidth] = useState(DEFAULT_ASSISTANT_WIDTH);
  const [resizing, setResizing] = useState(false);
  const [sheetExpanded, setSheetExpanded] = useState(false);
  const dragOrigin = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(ASSISTANT_WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= MIN_ASSISTANT_WIDTH) {
        setAssistantWidth(clampAssistantWidth(saved));
      }
    } catch {
      // Ignore storage access failures.
    }
  }, []);

  useEffect(() => {
    if (!panelOpen || panelKind !== 'assistant') setSheetExpanded(false);
  }, [panelOpen, panelKind]);

  const isAssistant = panelKind === 'assistant';
  const asideStyle = isAssistant ? ({ "--note-assistant-width": `${assistantWidth}px` } as CSSProperties) : undefined;

  return <ErrorBoundary resetKeys={[editorKey]} onError={editor.onInvalid} fallbackRender={({ resetErrorBoundary }) => (
    <EmptyState icon={IconAlertTriangle} title={t("Failed to load page. An error occurred.")} action={
      <Button variant="default" size="sm" mt="xs" onClick={resetErrorBoundary}>{t("Try again")}</Button>
    }/>
  )}>
    <div className={classes.page}><MemoizedPageHeader>{header}</MemoizedPageHeader>
      <div className={classes.content} data-resizing={resizing || undefined}>{cover}<article className={classes.document} hidden={!!cover} aria-label={t("Note content")}><MemoizedFullEditor key={editorKey} {...editor}/></article>
        {panels && (
          <aside
            className={classes.aside + " " + shellClasses.aside}
            hidden={!panelOpen}
            data-panel-kind={panelKind}
            data-sheet-expanded={isAssistant && sheetExpanded ? "true" : undefined}
            style={asideStyle}
            aria-label={t("Page context")}
          >
            {isAssistant && (
              <div
                role="separator"
                aria-orientation="vertical"
                aria-label={t("Resize AI panel")}
                aria-valuenow={assistantWidth}
                aria-valuemin={MIN_ASSISTANT_WIDTH}
                aria-valuemax={MAX_ASSISTANT_WIDTH}
                tabIndex={0}
                className={classes.asideResizer}
                onDoubleClick={() => {
                  const next = clampAssistantWidth(DEFAULT_ASSISTANT_WIDTH);
                  setAssistantWidth(next);
                  try { window.localStorage.setItem(ASSISTANT_WIDTH_KEY, String(next)); } catch {}
                }}
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  dragOrigin.current = { startX: event.clientX, startWidth: assistantWidth };
                  setResizing(true);
                }}
                onPointerMove={event => {
                  const origin = dragOrigin.current;
                  if (!origin) return;
                  setAssistantWidth(clampAssistantWidth(origin.startWidth + (origin.startX - event.clientX)));
                }}
                onPointerUp={event => {
                  const origin = dragOrigin.current;
                  if (!origin) return;
                  const next = clampAssistantWidth(origin.startWidth + (origin.startX - event.clientX));
                  dragOrigin.current = null;
                  setResizing(false);
                  setAssistantWidth(next);
                  try { window.localStorage.setItem(ASSISTANT_WIDTH_KEY, String(next)); } catch {}
                  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                    event.currentTarget.releasePointerCapture(event.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  dragOrigin.current = null;
                  setResizing(false);
                }}
                onKeyDown={event => {
                  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                    event.preventDefault();
                    const delta = event.key === "ArrowLeft" ? 20 : -20;
                    const next = clampAssistantWidth(assistantWidth + delta);
                    setAssistantWidth(next);
                    try { window.localStorage.setItem(ASSISTANT_WIDTH_KEY, String(next)); } catch {}
                  }
                }}
              />
            )}
            {isAssistant && (
              <button
                type="button"
                className={classes.sheetHandleButton}
                aria-label={sheetExpanded ? t("Collapse AI sheet") : t("Expand AI sheet")}
                aria-expanded={sheetExpanded}
                onClick={() => setSheetExpanded(value => !value)}
              >
                <span className={classes.sheetHandleBar} aria-hidden="true" />
              </button>
            )}
            {panels}
          </aside>
        )}
      </div>
    </div>
  </ErrorBoundary>;
}
