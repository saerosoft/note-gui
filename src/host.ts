import type { NoteApi, NoteCoreApi, NoteKnowledgeContextApi, NoteRelationsApi } from './model';
import type { NoteAccessLifecycle } from './access';
import type { NotePolicyApi, NoteAssociationsApi } from './collaboration';

export type NoteDestination =
  | { kind: 'home' }
  | { kind: 'login' }
  | { kind: 'ask' | 'overview' | 'settings' | 'ruleImprovements'; spaceId: string }
  | { kind: 'conflicts' | 'createAction'; spaceId: string; noteId: string }
  | { kind: 'source'; spaceId: string; revisionId: string }
  | { kind: 'rule'; spaceId: string; rulesetId: string; versionId: string }
  | { kind: 'review'; spaceId: string; id: string; reviewKind: 'proposal' | 'changeSet'; operationId?: string }
  | { kind: 'action'; spaceId: string; id: string };
export interface NoteHost {
  access: NoteAccessLifecycle;
  destinations: { home?: string; login?: string; resolve?: (destination: NoteDestination) => string | undefined };
  onNavigate?: (href: string) => boolean;
  /** Optional authorized native download; otherwise the GUI reads bytes through core.attachment. */
  attachmentUrl?: (id: string, revision: number) => string | undefined;
}
export type NoteColorScheme = 'light' | 'dark';
/** Editor display language. Defaults to 'ko-KR'. */
export type NoteLocale = 'ko-KR' | 'en-US';
export interface NoteAppearance {
  /** Host-controlled colour scheme. When set, the GUI ignores its own stored preference and OS setting. */
  colorScheme?: NoteColorScheme;
  /** 'embedded' hides the GUI's own application header (brand, home link, global search, header toggles) for hosts that provide that chrome. Default 'full'. */
  chrome?: 'full' | 'embedded';
}
export interface NoteCoreGuiOptions {
  api: NoteCoreApi;
  host: NoteHost;
  knowledgeContext?: NoteKnowledgeContextApi;
  relations?: NoteRelationsApi;
  policy?: NotePolicyApi;
  associations?: NoteAssociationsApi;
  timeZone?: string;
  onDirtyChange?: (dirty: boolean) => void;
  appearance?: NoteAppearance;
  /** Editor display language; defaults to 'ko-KR'. */
  locale?: NoteLocale;
  /** HTTPS origin of a Draw.io embed server (path '/'); overrides the build-time VITE_DRAWIO_ORIGIN. */
  drawioOrigin?: string;
}

export interface NoteGuiOptions {
  api?: NoteApi;
  policy?: NotePolicyApi;
  associations?: NoteAssociationsApi;
  /** IANA time zone for evidence and application timestamps; defaults to the browser clock. */
  timeZone?: string;
  /** Return true when the host handles a confirmed, unmodified product-link navigation. */
  onNavigate?: (href: string) => boolean;
  onDirtyChange?: (dirty: boolean) => void;
  appearance?: NoteAppearance;
  /** Editor display language; defaults to 'ko-KR'. */
  locale?: NoteLocale;
  /** HTTPS origin of a Draw.io embed server (path '/'); overrides the build-time VITE_DRAWIO_ORIGIN. */
  drawioOrigin?: string;
}

export interface MountedNoteGui {
  unmount: () => void;
  hasUnsavedChanges: () => boolean;
  setAppearance: (appearance: NoteAppearance) => void;
  /** Switches the editor display language in place without remounting. */
  setLocale: (locale: NoteLocale) => void;
}

/** The framework-neutral contract used by browser hosts of the ESM distribution. */
export interface NoteGuiHostModule {
  mountNoteGui: (container: HTMLElement, options?: NoteGuiOptions | NoteCoreGuiOptions) => MountedNoteGui;
  mountNoteCoreGui: (container: HTMLElement, options: NoteCoreGuiOptions) => MountedNoteGui;
}
