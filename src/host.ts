import type { JSONContent } from '@tiptap/core';
import type { NoteApi, NoteCoreApi, NoteKnowledgeContextApi, NoteRelationsApi } from './model';
import type { NoteAccessLifecycle } from './access';
import type { NotePolicyApi, NoteAssociationsApi } from './collaboration';

export type NoteDiagramKind = 'mermaid' | 'excalidraw' | 'drawio';

export interface NoteDiagramIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface NoteDiagramCaptureResult {
  kind: NoteDiagramKind;
  ok: boolean;
  renderError?: string;
  structuralIssues: NoteDiagramIssue[];
  svg?: string;
  /** Raw binary PNG blob (`image/png`) when visual capture succeeded (avoids browser Base64 overhead). */
  pngBlob?: Blob;
  /** @deprecated Legacy optional Base64 PNG field retained only for 0.12.x type compatibility; prefer `pngBlob`. */
  pngBase64?: string;
  width?: number;
  height?: number;
  visualCaptureAvailable: boolean;
  visualCaptureReason?: string;
}

export interface NoteEditorSelection {
  from: number;
  to: number;
  text: string;
}

export type NoteSaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface NoteActiveDraftSnapshot {
  paneId: string;
  spaceId: string;
  noteId: string;
  title: string;
  body: JSONContent;
  revision: number;
  dirty: boolean;
  saveState?: NoteSaveState;
  editable: boolean;
  selection?: NoteEditorSelection;
}

export interface NoteDiagramPatchItem {
  kind: NoteDiagramKind;
  source: string;
  /** Zero-based index among the body's diagram nodes of the same kind; used only when no node of that kind has the same `source`. Omit to insert. */
  replaceIndex?: number;
}

/** Rule that made `applyPatchWithResult` refuse a patch. */
export type NoteApplyRefusalCode =
  | 'NOT_EDITABLE'
  | 'NOTE_CHANGED'
  | 'INVALID_DOCUMENT'
  | 'INVALID_DIAGRAM'
  | 'MISSING_FILE'
  | 'UNSAFE_LINK'
  | 'UPLOAD_FAILED';

export interface NoteApplyRefusal {
  code: NoteApplyRefusalCode;
  /** English developer-facing detail; hosts show their own localized text per `code`. */
  message: string;
  /** Child indexes from the patch `body` root to the offending node (`[2]` is the third top-level block). */
  path?: number[];
  nodeType?: string;
  /** Offending node or mark attribute, or the mark type for an unknown mark. */
  attribute?: string;
  /** Index into `patch.diagrams` for diagram and upload refusals. */
  diagramIndex?: number;
}

export interface NoteApplyDraftResult {
  applied: boolean;
  /** Attachment IDs this call uploaded, also when it was refused after an upload. */
  uploadedFileIds: string[];
  refusal?: NoteApplyRefusal;
}

export type NoteApplyDraftMode = 'replace_document' | 'replace_selection' | 'insert_below';

export interface NoteApplyDraftPatch {
  title?: string;
  body?: JSONContent;
  /** How `body` is applied to the active editor. Defaults to `'replace_document'`. */
  mode?: NoteApplyDraftMode;
  /** Optional diagrams to upload as note attachments and bind to matching diagram nodes (or append). */
  diagrams?: NoteDiagramPatchItem[];
}

export interface NoteDocumentAssistantContext {
  paneId: string;
  spaceId: string;
  noteId: string;
  editable: boolean;
  getDraft: () => NoteActiveDraftSnapshot | null;
  applyPatch: (patch: NoteApplyDraftPatch) => Promise<boolean>;
  /** Same as `applyPatch`, but validates before any upload and reports the uploads and the refusal reason. Never throws for an upload failure. */
  applyPatchWithResult: (patch: NoteApplyDraftPatch) => Promise<NoteApplyDraftResult>;
  /** Saves the open note through the same path as the Save button and Ctrl/Cmd+S; resolves true only when a save was accepted. */
  save: () => Promise<boolean>;
  /** Reports that the host lost access to this one note; the GUI keeps the unsaved text available for copying instead of retiring the workspace. */
  reportNoteAccessLost: () => void;
  captureDiagram: (kind: NoteDiagramKind, source: string) => Promise<NoteDiagramCaptureResult>;
  /** Closes the panel and returns focus cleanly (`escape` focuses the editor; touch close/back focuses a visible toggle). */
  close: (reason?: 'escape' | 'close' | 'back') => void;
}

export interface NoteDiagramModalContext {
  paneId: string;
  spaceId: string;
  noteId: string;
  kind: NoteDiagramKind;
  editable: boolean;
  getSource: () => string;
  applyDraftSource: (nextSource: string) => void | Promise<boolean | void>;
  saveAndApplySource: (nextSource: string) => Promise<boolean>;
  captureCandidate: (candidateSource: string) => Promise<NoteDiagramCaptureResult>;
}

/**
 * Host-neutral extension callbacks for rendering assistant UI in host-managed DOM portals without
 * sharing React runtimes across the ESM boundary.
 */
export interface NoteHostAssistantBridge {
  mountDocumentAssistant?: (container: HTMLElement, context: NoteDocumentAssistantContext) => () => void;
  mountDiagramAssistant?: (container: HTMLElement, context: NoteDiagramModalContext) => () => void;
}

export type NoteDestination =
  | { kind: 'home' }
  | { kind: 'login' }
  | { kind: 'ask' | 'overview' | 'settings' | 'ruleImprovements'; spaceId: string }
  | { kind: 'conflicts' | 'createAction' | 'note'; spaceId: string; noteId: string }
  | { kind: 'source'; spaceId: string; revisionId: string }
  | { kind: 'rule'; spaceId: string; rulesetId: string; versionId: string }
  | { kind: 'review'; spaceId: string; id: string; reviewKind: 'proposal' | 'changeSet'; operationId?: string }
  | { kind: 'action'; spaceId: string; id: string };
export interface NoteAttachmentOpenRequest {
  id: string;
  fileName: string;
  mediaType?: string;
  byteSize?: number;
  revision?: number;
  /** Takes the file out of the note and out of its text, with a chance to undo it. Missing when the person may not. */
  onDelete?: () => void;
  /** Told by the host while it loads the file, in percent. A rejected answer is shown in the row, with another try. */
  onProgress?: (percent: number) => void;
}

/** What the server of the host takes. A file beyond it is refused before it is sent. */
export interface NoteUploadLimits { maxBytes?: number; mediaTypes?: readonly string[] }

export type NoteHeaderExtraMenuIcon =
  | 'find'
  | 'pin'
  | 'subpage'
  | 'duplicate'
  | 'folder'
  | 'move'
  | 'icon'
  | 'share'
  | 'trash'
  | 'attach';

export interface NoteHeaderExtraMenuItem {
  id: string;
  label: string;
  icon?: NoteHeaderExtraMenuIcon;
  tone?: 'default' | 'warning' | 'danger';
  dividerBefore?: boolean;
  /** Document chrome: stands in the first group of the menu. */
  first?: boolean;
  /** Document chrome: `false` leaves the item to the menu of a tab. */
  header?: boolean;
  /** Document chrome: `more` puts the item one step deeper on a narrow screen, `false` leaves it out there. */
  phone?: 'more' | false;
  disabled?: boolean;
  onSelect: (noteId: string) => void;
}

export interface NotePropertySchemaItem {
  key: string;
  valueType: 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE';
}

export interface NoteHostActions {
  /** Returns whether the given note is currently starred/favorited. */
  isFavorite?: (noteId: string) => boolean;
  /** Toggles the starred/favorited state for the given note. */
  onToggleFavorite?: (noteId: string) => void;
  /** Opens the host note sharing dialog for the given note. */
  onShare?: (noteId: string) => void;
  /** Moves the given note to Trash / archives it via the host. Renders a header Trash action and tab menu entry. */
  onDelete?: (noteId: string) => void;
  /** Returns extra host-owned page menu items merged into the title bar `...` menu and tab context menu. */
  getExtraMenuItems?: (noteId: string) => NoteHeaderExtraMenuItem[];
  /** Document chrome: leads from the note back to the page before it. Renders the back button of a narrow screen. */
  onBack?: () => void;
  /** Document chrome: further facts for the line above the text, for example that an assistant wrote it. */
  getFacts?: (noteId: string) => NoteFact[];
  /** Document chrome: fills the first place of the "Info" tab with what only the host knows about the note. Returns the cleanup. */
  mountInfo?: (container: HTMLElement, note: { spaceId: string; noteId: string }) => () => void;
  /** Document chrome: fills the place below the text. Returns the cleanup. */
  mountBelow?: (container: HTMLElement, note: { spaceId: string; noteId: string }) => () => void;
  /** Optional AI authoring status indicator for a note tab ('running' while generating, 'ready' when an unapplied answer waits). */
  getAssistantStatus?: (noteId: string) => 'running' | 'ready' | undefined;
  /** Optional workspace property schema exposed inside the Note Properties panel for structured editing. */
  getPropertySchema?: () => NotePropertySchemaItem[];
}

/** A plain fact, or one that leads somewhere. */
export type NoteFact = string | { text: string; onSelect: () => void };

export interface NoteHost {
  access: NoteAccessLifecycle;
  destinations: { home?: string; login?: string; resolve?: (destination: NoteDestination) => string | undefined };
  onNavigate?: (href: string) => boolean;
  /** Optional host handler to open an attachment in a built-in viewer; return true when handled. */
  onOpenAttachment?: (attachment: NoteAttachmentOpenRequest) => boolean | Promise<boolean>;
  /** Optional host-provided controls rendered in the note title bar action group and tab context menus. */
  noteActions?: NoteHostActions;
  uploadLimits?: NoteUploadLimits;
  /** Shows also what only a machine understands, such as the locator of a quote. */
  showTechnicalDetails?: () => boolean;
  /** Opens the text that was read from a file. Without it the list offers none. */
  onOpenAttachmentText?: (attachment: { id: string; fileName: string }) => void;
  /** Optional authorized native download; otherwise the GUI reads bytes through core.attachment. */
  attachmentUrl?: (id: string, revision: number) => string | undefined;
  /** True when the host knows the device is offline (e.g., app offline mode or browser offline). */
  isOffline?: () => boolean;
}
export type NoteColorScheme = 'light' | 'dark';
/** Editor display language. Defaults to 'ko-KR'. */
export type NoteLocale = 'ko-KR' | 'en-US';
export type NoteToolbarMode = 'manual' | 'always' | 'mobile';

export interface NoteAppearance {
  /** Host-controlled colour scheme. When set, the GUI ignores its own stored preference and OS setting. */
  colorScheme?: NoteColorScheme;
  /**
   * 'embedded' hides the GUI's own application header (brand, home link, global search, header toggles) for hosts that provide that
   * chrome. 'document' shows only the note: the host owns the navigation, the note tree and the address. Default 'full'.
   */
  chrome?: 'full' | 'embedded' | 'document';
  /** Controls formatting toolbar visibility: 'manual' (default menu toggle), 'mobile' (automatic touch toolbar on narrow screens), or 'always'. */
  toolbarMode?: NoteToolbarMode;
  /** When true, omits the multi-tab strip and integrates navigation controls directly into the page header for single-document mobile shells. */
  hideTabs?: boolean;
  /** 'header' moves title editing into the page header bar and omits the redundant large inline title block. Default 'body'. */
  titlePlacement?: 'body' | 'header';
}
/** The notes on the screen; the host writes them into its own address. */
export interface NoteLocation {
  spaceId: string | null;
  noteId: string | null;
  rightNoteId: string | null;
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
  /** Where to start. Together with `onLocationChange` the GUI neither reads nor writes the address of the page. */
  location?: Partial<NoteLocation>;
  onLocationChange?: (location: NoteLocation) => void;
  /** Name of the signed-in person, for the line that says who changed the note last. */
  userName?: string;
  appearance?: NoteAppearance;
  /** Editor display language; defaults to 'ko-KR'. */
  locale?: NoteLocale;
  /** HTTPS origin of a Draw.io embed server (path '/'); overrides the build-time VITE_DRAWIO_ORIGIN. */
  drawioOrigin?: string;
  /** Explicitly disables Draw.io embedding and capture without falling back to build-time VITE_DRAWIO_ORIGIN. */
  disableDrawio?: boolean;
  /** Optional host-managed assistant portal callbacks and draft bridge hooks. */
  assistant?: NoteHostAssistantBridge;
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
  /** Explicitly disables Draw.io embedding and capture without falling back to build-time VITE_DRAWIO_ORIGIN. */
  disableDrawio?: boolean;
  /** Optional host-managed assistant portal callbacks and draft bridge hooks. */
  assistant?: NoteHostAssistantBridge;
}

export interface NoteOpenOptions {
  /** Optional space ID; when supplied and different from the active space, switches spaces before opening the note. */
  spaceId?: string;
  /** Optional target pane when split view is active. Defaults to the currently active pane. */
  pane?: 'left' | 'right';
  /** 'current' puts the note into the open tab, 'new' into its own. Defaults to 'new'; a note that is open already comes to the front. */
  tab?: 'current' | 'new';
  /** Puts the cursor into the title, for a new note. */
  focus?: 'title';
  /** Scrolls to this text of the note and marks it for a moment. */
  text?: string;
}

export interface MountedNoteGui {
  unmount: () => void;
  /** Text that the server does not have yet. */
  hasUnsavedChanges: () => boolean;
  /** True when leaving the page now would lose something: a failed save, an unsent comment, an open diagram change. */
  blocksLeaving: () => boolean;
  /** What this person wrote and the server does not have, without the text that was there before. */
  unsavedWords: () => string;
  /** Saves every open note now; true when nothing is left. */
  saveAll: () => Promise<boolean>;
  setAppearance: (appearance: NoteAppearance) => void;
  /** Switches the editor display language in place without remounting. */
  setLocale: (locale: NoteLocale) => void;
  /** Updates the Draw.io embed origin or disabled state in place without remounting; pass { disabled: true } to disable without build-time fallback. */
  setDrawioOrigin?: (origin: string | undefined, options?: { disabled?: boolean }) => void;
  /** Opens a note in a tab (or focuses its existing tab) in place without remounting the workspace. */
  openNote: (noteId: string, options?: NoteOpenOptions) => void;
  /** Rebinds an open local note tab to its server-assigned id in place without rebuilding the editor or losing cursor/undo state. */
  renameNote?: (fromId: string, toId: string) => void;
  /** Closes an open note tab across panes without confirmation and clears its cached local draft (e.g. after archival/deletion). */
  closeNote: (noteId: string) => void;
  /** Synchronously closes only the active pane's visible Note Details aside, returning true only when consumed. Preserves pending edits, focus, peer tabs, and dirty state, and yields to open dialogs or non-details asides. */
  dismissNoteDetails?: () => boolean;
  /** Opens the versions of the active note; false when no note is open. */
  showNoteHistory?: () => boolean;
  /** Returns the currently active pane's draft snapshot, or null when no note is open. */
  getActiveDraft: () => NoteActiveDraftSnapshot | null;
  /** Subscribes to active pane/draft/selection updates; returns an unsubscribe callback. */
  subscribeActiveDraft: (listener: (snapshot: NoteActiveDraftSnapshot | null) => void) => () => void;
  /** Applies a title/body/diagram patch to the active editable note draft as one undo step of the note body editor. */
  applyDraftPatch: (patch: NoteApplyDraftPatch) => Promise<boolean>;
  /** Same as `applyDraftPatch`, with the uploads and the refusal reason. */
  applyDraftPatchWithResult: (patch: NoteApplyDraftPatch) => Promise<NoteApplyDraftResult>;
  /** Renders, structurally validates, and captures a bounded PNG for a diagram source in the browser. */
  captureDiagram: (kind: NoteDiagramKind, source: string, options?: { theme?: NoteColorScheme }) => Promise<NoteDiagramCaptureResult>;
}

/** The framework-neutral contract used by browser hosts of the ESM distribution. */
export interface NoteGuiHostModule {
  mountNoteGui: (container: HTMLElement, options?: NoteGuiOptions | NoteCoreGuiOptions) => MountedNoteGui;
  mountNoteCoreGui: (container: HTMLElement, options: NoteCoreGuiOptions) => MountedNoteGui;
}
