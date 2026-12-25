import { createRoot } from 'react-dom/client';
import { lazy, Suspense, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { DEFAULT_THEME, localStorageColorSchemeManager, MantineProvider, type MantineColorSchemeManager } from '@mantine/core';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { activeNoteLocale, docmostI18n, normalizeNoteLocale } from './docmost/i18n';
import { createNoteDrawioOriginStore, NoteDrawioOriginContext, type NoteDrawioOriginStore } from './docmost/diagramFiles';
import '@mantine/core/styles.layer.css';
import '@excalidraw/excalidraw/index.css';
import '@fontsource-variable/noto-sans-kr/wght.css';
import './vendor/docmost/client/styles/a11y-overrides.css';
import { theme, mantineCssResolver } from './vendor/docmost/client/theme';
import './integration.css';
import './document.css';
import './print.css';
import { Workspace } from './Workspace';
import { createNoteSession, NoteDirtyContext, NoteHostProvider, type NoteSession } from './hostRuntime';
import { createNoteDateTimeFormatter, NoteDateTimeContext, NoteTimeZoneContext } from './dateTime';
import { createNoteAppearanceStore, NoteAppearanceContext, type NoteAppearanceStore } from './appearance';
import { createAssistantController, NoteAssistantContext } from './assistantRuntime';
import { createNavigationController, NoteNavigationContext } from './navigationRuntime';
import { captureDiagram } from './docmost/diagramCapture';
import type { MountedNoteGui, NoteAppearance, NoteColorScheme, NoteCoreGuiOptions, NoteGuiOptions, NoteLocale, NoteOpenOptions } from './host';
export type {
  MountedNoteGui,
  NoteActiveDraftSnapshot,
  NoteAppearance,
  NoteApplyDraftMode,
  NoteApplyDraftPatch,
  NoteApplyDraftResult,
  NoteApplyRefusal,
  NoteApplyRefusalCode,
  NoteAttachmentOpenRequest,
  NoteUploadLimits,
  NoteColorScheme,
  NoteCoreGuiOptions,
  NoteDestination,
  NoteDiagramCaptureResult,
  NoteDiagramIssue,
  NoteDiagramKind,
  NoteDiagramModalContext,
  NoteDiagramPatchItem,
  NoteDocumentAssistantContext,
  NoteEditorSelection,
  NoteGuiHostModule,
  NoteGuiOptions,
  NoteHeaderExtraMenuIcon,
  NoteHeaderExtraMenuItem,
  NoteHost,
  NoteHostActions,
  NoteHostAssistantBridge,
  NoteLocale,
  NoteLocation,
  NoteOpenOptions,
  NotePropertySchemaItem,
  NoteSaveState,
  NoteToolbarMode,
} from './host';
export { captureDiagram } from './docmost/diagramCapture';

export type * from './model';
export type * from './collaboration';
export { ApiError, createNoteAccess } from './access';
export type { NoteAccessLifecycle, NoteAccessController } from './access';
export { createLocalNoteApi } from './localPersistence';
export type { LocalNoteStoreOptions } from './localPersistence';
export {
  clearCachedDraft,
  clearSpaceCachedDrafts,
  listCachedDraftNoteIds,
  readAutoSavePreference,
  readCachedDraft,
  subscribeAutoSavePreference,
  subscribeCachedDrafts,
  writeAutoSavePreference,
  writeCachedDraft,
} from './draftCache';
export type { AutoSavePreference, CachedNoteDraft } from './draftCache';
const LegacyApp = lazy(() => import('./App').then(module => ({ default: module.App })));
const noteTheme = {
  ...theme,
  fontFamily: `"Noto Sans KR Variable", ${DEFAULT_THEME.fontFamily}`,
  fontFamilyMonospace: `"Noto Sans KR Variable", ${DEFAULT_THEME.fontFamilyMonospace}`,
};

function createHostAwareColorSchemeManager(getForced: () => NoteColorScheme | undefined): MantineColorSchemeManager {
  const storage = localStorageColorSchemeManager();
  return {
    get: defaultValue => storage.get(defaultValue),
    set: value => { if (!getForced()) storage.set(value); },
    subscribe: onUpdate => storage.subscribe(onUpdate),
    unsubscribe: () => storage.unsubscribe(),
    clear: () => { if (!getForced()) storage.clear(); },
  };
}

function LocalizedDateTime({ timeZone, children }: { timeZone?: string; children: ReactNode }) {
  useTranslation(undefined, { i18n: docmostI18n });
  const locale = activeNoteLocale();
  const dateTime = useMemo(() => createNoteDateTimeFormatter(timeZone, locale), [timeZone, locale]);
  return <NoteTimeZoneContext.Provider value={timeZone}><NoteDateTimeContext.Provider value={dateTime}>{children}</NoteDateTimeContext.Provider></NoteTimeZoneContext.Provider>;
}

/** The extracted Docmost workspace, including its original theme and editor styles. */
function NoteGui({ appearanceStore, drawioOriginStore, colorSchemeManager, session, ...options }: (NoteGuiOptions | NoteCoreGuiOptions) & {
  appearanceStore: NoteAppearanceStore;
  drawioOriginStore: NoteDrawioOriginStore;
  colorSchemeManager: MantineColorSchemeManager;
  session?: NoteSession;
}) {
  const appearance = useSyncExternalStore(appearanceStore.subscribe, appearanceStore.get);
  const drawioOrigin = useSyncExternalStore(drawioOriginStore.subscribe, drawioOriginStore.get);
  useLayoutEffect(() => {
    if (appearance.colorScheme && typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-mantine-color-scheme', appearance.colorScheme);
    }
  }, [appearance.colorScheme]);
  return <I18nextProvider i18n={docmostI18n}><MantineProvider theme={noteTheme} cssVariablesResolver={mantineCssResolver} defaultColorScheme="light" colorSchemeManager={colorSchemeManager} forceColorScheme={appearance.colorScheme}>
    <NoteAppearanceContext.Provider value={appearance}>
      <NoteDrawioOriginContext.Provider value={drawioOrigin}>
        {'host' in options ? <NoteHostProvider {...options} session={session}><Workspace api={options.api} location={options.location} onLocationChange={options.onLocationChange} userName={options.userName}/></NoteHostProvider> : <Suspense fallback={<p role="status">Loading notes…</p>}><LegacyApp {...options}/></Suspense>}
      </NoteDrawioOriginContext.Provider>
    </NoteAppearanceContext.Provider>
  </MantineProvider></I18nextProvider>;
}

/** Mounts an isolated React root; the host must import the distributed CSS as well. */
export function mountNoteGui(container: HTMLElement, options: NoteGuiOptions | NoteCoreGuiOptions = {}): MountedNoteGui {
  createNoteDateTimeFormatter(options.timeZone);
  const locale = normalizeNoteLocale(options.locale);
  const drawioOriginStore = createNoteDrawioOriginStore(options.drawioOrigin, options.disableDrawio === true);
  const appearanceStore = createNoteAppearanceStore(options.appearance);
  const colorSchemeManager = createHostAwareColorSchemeManager(() => appearanceStore.get().colorScheme);
  const root = createRoot(container);
  const session = 'host' in options ? createNoteSession(options) : undefined;
  const assistantController = createAssistantController(options.assistant, (kind, source, captureOptions) =>
    captureDiagram(kind, source, {
      theme: captureOptions?.theme ?? appearanceStore.get().colorScheme ?? 'light',
      drawioOrigin: drawioOriginStore.resolve(),
    }));
  const navigationController = createNavigationController();
  let disposed = false;
  let dirty = false;
  const reportDirty = (value: boolean) => {
    if (disposed || value === dirty) return;
    dirty = value; options.onDirtyChange?.(value);
  };
  void docmostI18n.changeLanguage(locale);
  session?.connect();
  root.render(
    <NoteDirtyContext.Provider value={reportDirty}>
      <NoteAssistantContext.Provider value={assistantController}>
        <NoteNavigationContext.Provider value={navigationController}>
          <LocalizedDateTime timeZone={options.timeZone}>
            <NoteGui {...options} appearanceStore={appearanceStore} drawioOriginStore={drawioOriginStore} colorSchemeManager={colorSchemeManager} session={session}/>
          </LocalizedDateTime>
        </NoteNavigationContext.Provider>
      </NoteAssistantContext.Provider>
    </NoteDirtyContext.Provider>,
  );
  return {
    hasUnsavedChanges: () => !disposed && dirty,
    blocksLeaving: () => !disposed && navigationController.blocksLeaving(),
    unsavedWords: () => disposed ? '' : navigationController.unsavedWords(),
    saveAll: async () => disposed || navigationController.saveAll(),
    setAppearance: (appearance: NoteAppearance) => {
      if (disposed) return;
      appearanceStore.set(appearance);
    },
    setLocale: (next: NoteLocale) => {
      const value = normalizeNoteLocale(next);
      if (!disposed) void docmostI18n.changeLanguage(value);
    },
    setDrawioOrigin: (origin: string | undefined, nextOptions?: { disabled?: boolean }) => {
      if (disposed) return;
      drawioOriginStore.set(origin, nextOptions);
    },
    openNote: (noteId: string, openOptions?: NoteOpenOptions) => {
      if (!disposed) navigationController.openNote(noteId, openOptions);
    },
    renameNote: (fromId: string, toId: string) => {
      if (!disposed) navigationController.renameNote(fromId, toId);
    },
    closeNote: (noteId: string) => {
      if (!disposed) navigationController.closeNote(noteId);
    },
    dismissNoteDetails: () => !disposed && navigationController.dismissNoteDetails(),
    showNoteHistory: () => !disposed && navigationController.showNoteHistory(),
    getActiveDraft: () => assistantController.getActiveDraft(),
    subscribeActiveDraft: listener => assistantController.subscribeActiveDraft(listener),
    applyDraftPatch: patch => assistantController.applyDraftPatch(patch),
    applyDraftPatchWithResult: patch => assistantController.applyDraftPatchWithResult(patch),
    captureDiagram: (kind, source, captureOptions) => assistantController.captureDiagram(kind, source, captureOptions),
    unmount: () => {
      if (disposed) return;
      disposed = true;
      const wasDirty = dirty; dirty = false;
      assistantController.dispose();
      navigationController.dispose();
      appearanceStore.dispose();
      drawioOriginStore.dispose();
      session?.dispose(); root.unmount();
      if (wasDirty) options.onDirtyChange?.(false);
    },
  };
}
/** Mounts only supplied capabilities; never imports the compatibility HTTP adapter. */
export function mountNoteCoreGui(container: HTMLElement, options: NoteCoreGuiOptions): MountedNoteGui {
  if (!options?.api || !options.host?.access || !options.host.destinations) throw new Error('A core API, access lifecycle and host destinations are required.');
  return mountNoteGui(container, options);
}
