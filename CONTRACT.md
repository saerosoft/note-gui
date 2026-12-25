# Note GUI host contract

This contract defines the `version/0.21` release line (`@saerosoft/note-gui` published via GitHub Packages npm at `https://npm.pkg.github.com`; current version `0.21.8`). It adds the note-only layout `chrome: 'document'` with its host-owned address, automatic saving for everybody, and the joining of parallel changes. The 0.20 release added optional per-image sizing. The 0.19 release added optional `disableDrawio?: boolean` mount options and `MountedNoteGui.setDrawioOrigin?(origin, options?)` for explicit Draw.io disable and in-place origin updates without build-time `VITE_DRAWIO_ORIGIN` fallback, building on prior additive minor contracts (`0.18`–`0.10`, including `NoteDiagramCaptureResult.pngBlob`, host-neutral assistant bridge hooks, locale/runtime `drawioOrigin`, and appearance) while preserving backward compatibility with compatible prior hosts. Release metadata alone does not establish qualification or publication.
The core/context/relations split and explicit host bindings added to the former
0.6 package establish the reusable contract foundation. Release versioning and qualification
follow [OPERATIONS.md](OPERATIONS.md) and `package.json`; no blanket compatibility
across minor versions is promised. Because `@saerosoft/note-gui` is imported as an
npm/pnpm package, its version is completely determined at import time by the
consuming project's `package.json` and `pnpm-lock.yaml`; static version/fingerprint
or checksum files (`release.json`, `contract-identity.json`, `client-release.json`,
`RELEASE_CHECKSUMS.txt`, `compatibility.json`, `producer-evidence.json`, etc.) are
prohibited. The public declarations are
emitted from `src/index.tsx`, `src/model.ts`, `src/host.ts`, `src/access.ts` and `src/collaboration.ts`.
The legacy complete API remains supported. KMS integration and version selection
are accepted separately by the product owner.

Note GUI is an independent project. This contract defines the library's public
behavior for any compatible host. Each consuming project selects its own
integration and owns backend semantics, deployment and product acceptance.
The optional `/kms` adapter documents an existing integration; it does not give
KMS authority over this project's goals, architecture or completion. This scope
clarification changes no exported type, runtime operation or compatibility rule.

## Image width in rich notes

Each image can store a display width in `attrs.size`. The values `large`,
`medium`, `small` and `full` use 75%, 50%, 25% and 100% of the available
content width, respectively. Missing or null values keep the previous layout.
Changing one image leaves the original file, its aspect ratio, and other
occurrences of the same file intact. Hosts must preserve this attribute when
saving and syncing the rich document. Tapping an image or attachment on a
touch screen should leave the software keyboard closed.

## Imports and mount lifetime

```ts
import {
  mountNoteCoreGui, mountNoteGui, createNoteAccess, ApiError,
  createLocalNoteApi,
  type NoteCoreApi, type NoteKnowledgeContextApi, type NoteRelationsApi,
  type NoteCoreGuiOptions, type NoteGuiOptions, type NoteHost,
  type NoteColorScheme, type NoteAppearance, type NoteLocale,
  type NoteDestination, type NoteAccessLifecycle, type NoteAccessController,
  type MountedNoteGui, type NoteGuiHostModule,
} from '@saerosoft/note-gui';
import '@saerosoft/note-gui/style.css';
```

The browser ESM is `dist/note-gui.js`, the stylesheet is `dist/note-gui.css`,
and root declarations are `dist/types/index.d.ts`. Load the stylesheet before
mounting. Copy the complete `dist` tree, including chunks, fonts, notices and
the source offer. This entry bundles the pinned React runtime.

```ts
type NoteColorScheme = 'light' | 'dark';
type NoteLocale = 'ko-KR' | 'en-US';
interface NoteAppearance {
  colorScheme?: NoteColorScheme;
  chrome?: 'full' | 'embedded' | 'document';
}
function mountNoteCoreGui(container: HTMLElement, options: NoteCoreGuiOptions): MountedNoteGui;
function mountNoteGui(container: HTMLElement, options?: NoteGuiOptions | NoteCoreGuiOptions): MountedNoteGui;
interface MountedNoteGui {
  unmount(): void;
  hasUnsavedChanges(): boolean;
  blocksLeaving(): boolean;
  unsavedWords(): string;
  saveAll(): Promise<boolean>;
  setAppearance(appearance: NoteAppearance): void;
  setLocale(locale: NoteLocale): void;
  setDrawioOrigin?(origin: string | undefined, options?: { disabled?: boolean }): void;
  openNote(noteId: string, options?: NoteOpenOptions): void;
  closeNote(noteId: string): void;
  dismissNoteDetails?(): boolean;
  getActiveDraft(): NoteActiveDraftSnapshot | null;
  subscribeActiveDraft(listener: (snapshot: NoteActiveDraftSnapshot | null) => void): () => void;
  applyDraftPatch(patch: NoteApplyDraftPatch): Promise<boolean>;
  captureDiagram(kind: NoteDiagramKind, source: string, options?: { theme?: NoteColorScheme }): Promise<NoteDiagramCaptureResult>;
}
interface NoteCoreGuiOptions {
  api: NoteCoreApi;
  host: NoteHost;
  knowledgeContext?: NoteKnowledgeContextApi;
  relations?: NoteRelationsApi;
  policy?: NotePolicyApi;
  associations?: NoteAssociationsApi;
  timeZone?: string;
  onDirtyChange?: (dirty: boolean) => void;
  appearance?: NoteAppearance;
  locale?: NoteLocale;
  drawioOrigin?: string;
  disableDrawio?: boolean;
  location?: Partial<NoteLocation>;
  onLocationChange?: (location: NoteLocation) => void;
  userName?: string;
  assistant?: NoteHostAssistantBridge;
}
```

Call `unmount()` during host cleanup. It is idempotent. Cleanup removes access
subscriptions, timers, browser listeners and React portals; outstanding adapter
calls may continue but cannot deliver their results to the retired mount. An
unmount does not undo a committed write. Host effects must also discard a late
module or stylesheet load after their own disposal. Keep adapter and host object
identities stable for a mount. Publish access changes through the lifecycle;
replacing options or remounting is not a revalidation strategy for dirty drafts.
Injected mounts subscribe to the host lifecycle before returning their handle,
so a same-stack `mountNoteCoreGui(...); access.revoke()` cannot lose the event
while the initial React commit is pending. Unmount also retires that synchronous
subscription when no React commit has occurred yet.

`hasUnsavedChanges()` reports the aggregate state of this mount, including every
retained tab in both panes, authored edits, comment/property drafts and unapplied
native diagram edits. Optional `onDirtyChange` runs on boolean transitions, not
on every keystroke or an initial clean mount. It is also accepted by the legacy
`NoteGuiOptions` overload. Revocation and disposal clear the state; after unmount
the handle always returns false. The host owns router confirmation. Neither the
query nor unmount saves content, confirms departure or cancels committed writes.

`dismissNoteDetails?()` is an optional synchronous hook for host Back/dismiss
handling. It closes only the active pane's visible Note Details aside (comments,
history, properties, relations, files, or note links) and returns `true` only
when it consumed that aside. It returns `false` when unmounted, when no Note
Details aside is visible on the active pane, or while a higher-priority dialog,
assistant aside, or knowledge aside is open. Dismissing the aside preserves open
tabs, dirty state, focus, and pending document/comment/property edits.

`mountNoteCoreGui` requires the core API, lifecycle and destinations. The
`mountNoteGui` overload with these same options selects the same reusable path.
Neither path loads the KMS adapter. Only the legacy overload dynamically loads
the compatibility component. Neither an unsupported extension nor a failed
extension falls back to the default API.

`timeZone` is an optional IANA zone for source/application timestamps. An invalid
zone rejects mounting before React root creation. Its absence uses the browser
clock. Every GUI timestamp, including revision history and comment times, uses
this zone.

`locale` selects the editor's display language and date/number formatting
(`'ko-KR'` or `'en-US'`; default `'ko-KR'`, the 0.10 behavior). Any other value
throws `RangeError` before React root creation. `setLocale(locale)` switches the
language in place without remounting or losing drafts, validates the same way,
and is a no-op after `unmount()`. The language is shared by every mount in the
same page, so the last applied locale wins.

`drawioOrigin` is the HTTPS origin (no path, query, fragment or credentials) of
the Draw.io embed server that the diagram editor and preview frame. It overrides
the build-time `VITE_DRAWIO_ORIGIN`; an invalid value throws `RangeError` before
React root creation. When neither is set, Draw.io diagrams open as XML source
only. `disableDrawio` (`boolean`, accepted on `NoteCoreGuiOptions` and
`NoteGuiOptions`) explicitly disables Draw.io embedding, preview frames, and
capture without falling back to `VITE_DRAWIO_ORIGIN` (an invalid supplied
`drawioOrigin` still throws `RangeError` before React root creation).
`setDrawioOrigin?(origin, options?)` updates the Draw.io origin or disabled
state in place without remounting or losing drafts: passing `{ disabled: true }`
disables Draw.io without build-time fallback, passing a valid HTTPS origin with
`disabled` omitted or `false` activates that origin, passing `undefined` without
`disabled: true` restores the `VITE_DRAWIO_ORIGIN` fallback, an invalid
non-`undefined` origin throws `RangeError` without changing the active origin,
and calls after `unmount()` are safe no-ops. With an active origin, each visible
Draw.io node also renders an off-screen preview frame that receives the stored
diagram source and returns an SVG image, so the source reaches that origin
without opening the editor. The host must also allow this origin in its
`frame-src` policy. The GUI keeps `space`, `note` and optional `right` selection
query parameters on the current host pathname; these are GUI locations, not KMS
routes.

## Document assistant bridge

`assistant.mountDocumentAssistant(container, context)` renders host UI in the
note aside. `MountedNoteGui.applyDraftPatch` and
`applyDraftPatchWithResult(patch): Promise<NoteApplyDraftResult>` apply to the
active pane like `context.applyPatch` and `context.applyPatchWithResult`.

```ts
interface NoteDocumentAssistantContext {
  paneId: string; spaceId: string; noteId: string; editable: boolean;
  getDraft(): NoteActiveDraftSnapshot | null;
  applyPatch(patch: NoteApplyDraftPatch): Promise<boolean>;
  applyPatchWithResult(patch: NoteApplyDraftPatch): Promise<NoteApplyDraftResult>;
  save(): Promise<boolean>;
  reportNoteAccessLost(): void;
  captureDiagram(kind: NoteDiagramKind, source: string): Promise<NoteDiagramCaptureResult>;
  close(): void;
}
interface NoteApplyDraftResult { applied: boolean; uploadedFileIds: string[]; refusal?: NoteApplyRefusal }
interface NoteApplyRefusal {
  code: 'NOT_EDITABLE' | 'NOTE_CHANGED' | 'INVALID_DOCUMENT' | 'INVALID_DIAGRAM' | 'MISSING_FILE' | 'UNSAFE_LINK' | 'UPLOAD_FAILED';
  message: string; path?: number[]; nodeType?: string; attribute?: string; diagramIndex?: number;
}
```

- One applied patch, title included, is one undo step of the note body editor:
  Ctrl/Cmd+Z reverts title and body together and redo reapplies both. Earlier
  typing is not merged into that step.
- The whole patch is checked before any diagram upload: every node type,
  attribute and mark must exist in the editor schema, image and attachment nodes
  need a `fileId`, every new link must pass the link rule below, and every
  diagram needs a known kind, non-empty valid source and a non-negative integer
  `replaceIndex`. A refused patch uploads nothing and changes nothing.
  `message` is English developer text; hosts show their own text per `code`.
  `path` holds child indexes from the patch `body` root, and `diagramIndex`
  indexes `patch.diagrams`.
- `uploadedFileIds` lists every attachment the call uploaded, also when an
  upload fails (`UPLOAD_FAILED`) or the note or session changes during upload
  (`NOTE_CHANGED`), so a host can clean them up.
- `applyPatch` keeps its 0.12 behaviour: it resolves `false` on a refusal and
  rethrows an upload failure. `applyPatchWithResult` never throws for an upload
  failure.
- Each uploaded diagram binds to a body node of its kind: first one with the
  same `source`, then the `replaceIndex`-th node of that kind, then (without
  `replaceIndex`) an empty placeholder of that kind. Only a diagram that matches
  no node is appended, so a diagram already in the body is never added twice.
- Links already present in the draft stay as they are. Untouched nodes keep
  their exact JSON.
- `save()` saves through the same path as the Save button and Ctrl/Cmd+S
  (also while the focus is in the aside) and resolves `true` only when the save
  was accepted.
- `reportNoteAccessLost()` tells the GUI that this one note is no longer
  reachable. The GUI shows a note-level message, stops editing that note and
  offers to copy the unsaved title and text; it does not revoke the mount. A save
  that returns `NOT_FOUND` does the same, and so does a reload that returns
  `NOT_FOUND` for a note with unsaved changes (a clean note's tab closes as
  before).
- `close()` and the aside close button close the panel and return the focus to
  the note body. The close button names the open panel ("Close AI writing
  assistant"), and on coarse pointers the aside close button, the header actions
  and the mobile toolbar buttons are at least 44 px.

A draft is dirty when its title or body differs from the saved note in the
editor's normalised form (schema attribute defaults, and the trailing paragraph
the editor adds after a final table, diagram or other non-paragraph block). An
untouched note opens clean, and an exact restore of the saved content is clean.

### Editor document rules

- Link `href`: `http:`, `https:`, `mailto:`, `tel:`, a path starting with one
  `/`, or `#anchor`. A typed or patched host without a scheme becomes
  `https://`. Other schemes (`ftp:`, `ftps:`, `sms:`, `callto:`, `cid:`,
  `xmpp:`, `javascript:` and so on), protocol-relative `//` links and
  credentials are refused. Pasted HTML keeps only absolute `http:`, `https:`,
  `mailto:` and `tel:` links, since its relative links point into another site.
- Image and attachment blocks without an uploaded `fileId` are never saved:
  pasting leaves them out with a notice, and a save removes any that remain (one
  undo step) and says how many.
- Files, pictures and drawings pasted from another note are read with
  `foreignAttachment(id)` (or `attachment(id, 1)` when it is missing) as the person who
  pasted them, and uploaded to this note. A refusal concerns that file only: the block is
  left out and one line says so. Without a connection the block stays, the text is saved
  without it, and the copy is tried again.
- `inlineMath` and `blockMath` with the attribute `latex` are formulas. They are drawn
  with KaTeX, edited as source and exported as `$…$` and `$$…$$`.
- A block, inline node or mark that this version does not know becomes a grey card with
  its source. Its JSON goes back unchanged with every save.
- Inserting a Mermaid, Draw.io or Excalidraw diagram from the slash menu opens
  its editor at once; closing that editor without content removes the empty
  block.
- On touch devices a native text selection (for example an Android long-press)
  becomes the editor selection, so `getDraft()` and the editor menus see it.

## The note as a page

`chrome: 'document'` leaves out the header of the application, the space switcher and
the note tree. It shows one line with the folder path, the title, the state in words,
"Share", the assistant, the panel and one menu; the row of tabs appears with the second
tab and never on a narrow screen. The panel has the tabs comments, history and info.

- **Address**: with `onLocationChange` the GUI neither reads nor writes the address of the
  page. `location` names the first note, `openNote(id, options)` opens another one and
  `onLocationChange` reports what is shown, including a closed tab (`noteId: null`) and
  the real id of a note that was opened under a temporary one.
- **`openNote` options**: `tab: 'current'` replaces the note in the tab, `'new'` (default)
  adds one; `pane` chooses the side; `focus: 'title'` puts the cursor into the title;
  `text` scrolls to a cited passage and marks it.
- **New notes**: a host may answer `note(id)` for an id of its own with `revision: 0` and
  return the note with its final id from `save(id, …)`. The editor, its cursor and letters
  typed in the meantime go on under the new id.
- **Leaving**: `saveAll()` sends everything that is unsaved and resolves to `true` when it
  has arrived. `blocksLeaving()` is `true` only while text would be lost by leaving now.
- **End of a right**: when the server refuses an open note, its title, text and tab go at once and the window event
  `note-access-ended` carries `{ noteId, words }`; `unsavedWords()` returns what this person wrote and did not save.
- **Files and facts**: `NoteFile` has `reading`, `hasText` and `ownerName`; `onOpenAttachmentText` opens the text that was
  read from a file. A fact of `getFacts` may be `{ text, onSelect }`. `showTechnicalDetails()` adds the locator of a quote.
- **Relations**: with `removeRelation` in the relations API a relation can be removed, with undo.
- **Drawings elsewhere**: the entry `/drawing` exports `drawDiagram(kind, source, options)` for pages without the editor.
- **Host parts**: `noteActions` adds `onBack`, `getFacts`, `mountInfo` and `mountBelow`;
  menu items accept `first`, `header` and `phone` (`'more'` puts an entry one step deeper there). The host announces changes with the
  window events `note-moved`, `note-changed`, `note-host-controls-changed` and
  `note-host-files-changed`.

## Saving

A note saves itself 20 seconds after the last letter, when another note or page is
opened, and when the window is hidden or closed. People can switch this off; the choice
is stored under `note-gui:autosave:v2`. Ctrl+S always saves. A request without an answer
is repeated with the same `idempotencyKey`, so `save` must return the stored result for a
known key. After `CONFLICT` the GUI reads the note again and joins both texts block by
block; when both sides changed the same block, both versions stay and a sentence says so.
Unsaved text stays in the local draft cache until the service has confirmed it. After a
refused write the text stays on the screen, read only, and can be copied. Only the
loss of the right to read (`NOT_FOUND` on a read, or access that the host revokes) takes an
open note away; a failed connection does not. Text that was not saved yet stays to be
copied after `NOT_FOUND`.

## Appearance and embedded chrome

Both `NoteCoreGuiOptions` and `NoteGuiOptions` accept optional `appearance?: NoteAppearance`.
Invalid `colorScheme` (anything other than `'light' | 'dark' | undefined`) or
invalid `chrome` (anything other than `'full' | 'embedded' | 'document' | undefined`) throws
`RangeError` synchronously before React root creation during mount, or without
altering the active appearance when passed to `setAppearance`.

- **`colorScheme`**: When `'light'` or `'dark'` is supplied, it drives Mantine's
  color scheme (`forceColorScheme` and `data-mantine-color-scheme`) and every
  GUI-owned surface (application shell, navbar, page tree, tab bar, editor canvas,
  toolbar, menus, modals, detail panels, and Mermaid/Excalidraw/Draw.io diagram
  chrome). Text on dark surfaces maintains WCAG AA ≥ 4.5:1 contrast. While host-controlled,
  the GUI does **not** write to or clear its own `localStorage` key
  (`mantine-color-scheme-value`), and ignores OS `prefers-color-scheme`. When
  `colorScheme` is omitted (`undefined`), existing uncontrolled behavior (`defaultColorScheme="light"`
  backed by Mantine's localStorage manager) is preserved unchanged.
- **Live updates (`setAppearance`)**: Calling `mounted.setAppearance(next)` updates
  `colorScheme` and `chrome` in place without remounting the workspace, panes, or
  editors and without losing unsaved edits, tab state, or comment/property drafts.
  Passing an object replaces the active appearance snapshot (omitting `colorScheme`
  returns to uncontrolled mode; omitting `chrome` defaults to `'full'`). Calling
  `setAppearance` after `unmount()` is a safe no-op.
- **`chrome: 'embedded'`**: Removes only the top application header row (`AppHeader`)
  and switches the shell to a static, container-bounded layout (`height: 100%`) so
  embedded hosts supplying their own title bar, navigation rail, or status bar do
  not incur viewport `100dvh` overflow or duplicate top chrome. The host container
  should have a bounded height (for example, a `minmax(0, 1fr)` grid/flex slot
  with `overflow: hidden`). On narrow viewports (`< 48em`), the mobile navigation
  drawer and backdrop stay contained inside the host mount slot rather than
  overlapping host chrome. The page tree, space switcher, tabs, document toolbar,
  and all editing/detail/context features remain intact.

- **`chrome: 'document'`**: Shows only the note. The host owns the navigation, the
  note tree and the address; see [The note as a page](#the-note-as-a-page).

When `chrome: 'embedded'` removes `AppHeader`, its previous controls are accounted
for as follows:

| Previous `AppHeader` feature | Status in `chrome: 'embedded'` | Location / rationale |
| --- | --- | --- |
| Sidebar collapse / mobile drawer toggle (`페이지 탐색`) | Moved | Pinned to the leading edge of the primary pane's tab bar (`.note-gui-tabs`). |
| Split-pane toggle (`두 창으로` / `한 창으로`) | Moved | Pinned to the trailing edge of the tab bar (left pane when single, right pane when split). |
| Space-scoped note search (`노트 검색`) | Retained | Reachable from `검색` in `SpaceSidebar`. |
| AI chat link (`AI 대화`, when `destinations.resolve({ kind: 'ask', spaceId })` is supplied) | Moved | Rendered in `SpaceSidebar` alongside `개요`, `검색`, and `워크스페이스 설정`. |
| Brand logo / title (`Knowledge Engine`), `홈` link, header search input, and `window` `Ctrl+K`/`Cmd+K` listener | Dropped | Owned by the embedding host shell so Note GUI does not duplicate top-bar branding/search or hijack the host's global command shortcut. |

## Core data and operations

All IDs and cursors are opaque strings. `revision` is a host-issued, positive
integer. Each returned object is an authorized snapshot. The host owns final
authorization, transaction isolation, revisions and persistence; the GUI does
not authorize a write merely because `canEdit` is true.

`Note` contains `id`, `spaceId`, `title`, `revision`, `bodyJson`, `visibility`,
`canEdit` and nullable `parentId`. `bodyJson` is a complete Tiptap `JSONContent`
document. `Revision` contains `id`, `revision`, `title`, `createdAt` and
`bodyJson`. Both allow optional `presentation: { bodyOrigin?:
'HUMAN' | 'LEGACY_UNCLASSIFIED' }`. The historical optional `bodyOrigin` alias
remains readable for complete adapters. Presentation metadata takes precedence.
Missing classification implies neither HUMAN nor legacy status and produces no
authorship notice. The core save request never supplies a classification.
`Revision.editorName` optionally carries the nullable authoritative editor name;
absence or null does not identify the current account as the editor. KMS history
reads its existing `NoteRevision.editorName` field rather than deriving an actor.

`Space` retains `id`, `name`, `accessEpoch` and `myRole`
(`OWNER | EDITOR | VIEWER`). `Visibility` retains `SPACE | PRIVATE |
ADMINISTRATORS`. These existing structural values are not new host permissions.
`Page<T>` has `items: T[]` and `nextCursor: string | null`. Supply null for the
first page and pass the returned cursor unchanged for the next one. Only null
ends pagination; an empty string or numeric-looking string is still a supplied
continuation token. Trees/files
use pages of up to 50; history/comments/context/relations use up to 20. Core
readable-title search returns up to 20 results. Empty successful results mean
authorized emptiness; denial/unavailability must reject.

```ts
interface NoteCoreApi {
  spaces(): Promise<Space[]>;
  tree(spaceId: string, parentId: string | null, cursor: string | null): Promise<Page<TreeNote>>;
  ancestors(id: string): Promise<NoteSummary[]>;
  note(id: string): Promise<Note>;
  findNotes(spaceId: string, query: string): Promise<NoteSummary[]>;
  create(input: CreateNote): Promise<Note>;
  save(id: string, input: SaveNote): Promise<Note>;
  move(ids: string[], parentId: string | null, spaceId: string): Promise<void>;
  history(id: string, cursor: string | null): Promise<Page<Revision>>;
  restore(id: string, revision: number, expectedRevision: number): Promise<Note>;
  comments(id: string, cursor: string | null): Promise<CommentPage>;
  comment(id: string, input: AddComment): Promise<void>;
  properties(id: string): Promise<PropertyValue[]>;
  setProperties(id: string, values: PropertyValue[], expectedRevision: number): Promise<void>;
  deleteProperty(noteId: string, propertyId: string, expectedRevision: number): Promise<void>;
  files(id: string, cursor: string | null): Promise<Page<NoteFile>>;
  upload(id: string, file: File, previous?: AttachmentRevision): Promise<AttachmentRevision>;
  attachment(id: string, revision: number): Promise<Blob>;
  foreignAttachment?(id: string): Promise<Blob>;
}
```

| Operation | Required semantics |
| --- | --- |
| `spaces`, `tree`, `ancestors`, `note`, `findNotes` | Current authorized snapshots. Ancestors are root-to-parent, excluding the selected note. `TreeNote.hasChildren` is a navigation hint. `TreeNote` also allows optional `icon?: string` (for example an emoji, shown instead of the default page icon in the tree row) and `iconColor?: string` (a CSS colour for that row icon); omitted keeps the default icon. Hosts that store appearance as note properties supply these here and keep such internal properties out of `properties`. Reads must not expose inaccessible counts or titles. |
| `create` | `CreateNote` has `spaceId`, `title`, nullable `parentId`, `visibility`, `idempotencyKey`. Commit once per intent and return stable identity. A non-null `parentId` is forwarded to the host for child-note creation. |
| `save` | `SaveNote` has `title`, `bodyJson`, `expectedRevision`, `idempotencyKey`. Compare revision and write atomically. Return the committed document and allocated revision. The GUI reuses its pending key and content after uncertain failure, even if the local editor has since changed. After a definite refusal (`CONFLICT`, `INVALID_INPUT`, `NOT_FOUND`, `FORBIDDEN`, `ACCESS_DENIED`) it drops that request, and the next save sends the current draft under a new key. |
| `move` | IDs identify a complete atomic move to the specified space/parent. Validate the current hierarchy, authority and all moved descendants. This retained signature has no caller revision/key. A host that needs per-note revisions must read them and compare within its transport/service operation, as the KMS adapter does. Repeating an already completed placement must be safe. |
| `history`, `restore` | History uses immutable revision identity. Restore copies the selected document into a new revision after checking `expectedRevision`; it never mutates history. Preserve supplied authorship metadata. A stale restore conflicts. The retained signature has no caller idempotency key; after an uncertain outcome reread before offering another restore. |
| `comments`, `comment` | Comments are ordered oldest first. `CommentPage` is `Page<Comment>` plus optional `total?: number`, the count of all authorized comments on the note; the comment tab shows it. The bundled KMS adapter reads it from `noteCommentCount(noteId: UUID!): Int!` in the same query as the page. Without `total` the tab shows the loaded count, followed by `+` while more pages exist. `AddComment` has `body` and `idempotencyKey`. Exact replay creates one comment. After acknowledgement the GUI rereads note metadata and the comments from the first page through the last one, and shows the newest comment. |
| `properties`, `setProperties`, `deleteProperty` | Properties have optional `id`, `key`, `valueType` (`TEXT | NUMBER | BOOLEAN | DATE`) and string `value`. Set upserts only supplied names; omitted names remain. The GUI sends one field at a time. Delete requires the property's identity and current note revision. Check revisions atomically and advance note metadata. No caller key is present: after acknowledgement, retry reload rather than repeating the write. |
| `files`, `upload`, `attachment` | Files list all authorized immutable files, including retained versions not embedded in the document. `NoteFile` also allows optional `canDelete?: boolean` (omitted means allowed as before; `false` hides the delete button in the attachments tab without affecting the inline block's document-removal button). An `AttachmentRevision` has `attachmentId`, `revision`, `name`, `mimeType`; uploads may identify a previous immutable revision. Validate it before creating a successor. In the current editor, file IDs identify immutable blobs and their dereference revision is 1; `NoteFile.revision` is the displayed chain revision. Return actual bytes, never an unchecked URL. Upload does not commit a document reference: save the note separately. Upload has no caller key; an uncertain failure may leave an unreferenced stored blob and must not be reported as undone. |

For idempotent operations, the host binds a key to the caller, operation, target
and exact intent. Exact replay returns the original committed result; changed
intent with the same key rejects. A transport may allocate additional internal
keys for retained signatures, but must not claim that they provide caller replay
guarantees. There is no automatic merge. A conflict preserves the editor draft
and lets the member inspect the latest version.

## Optional knowledge context and relations

```ts
interface NoteKnowledgeContextApi {
  provenance(note: Note): Promise<Provenance>;
  accumulations(id: string, cursor: string | null): Promise<Page<NoteAccumulation>>;
  currentKnowledge(id: string, cursor: string | null): Promise<CurrentKnowledgePage>;
  accumulationChange(id: string): Promise<NoteAccumulationChange>;
}
interface NoteRelationsApi {
  findRelationNotes(noteId: string, query: string, cursor: string | null): Promise<RelationTargetPage>;
  relations(id: string, cursor: string | null): Promise<Page<Relation>>;
  relationEvidence(id: string, cursor: string | null): Promise<Page<RelationEvidence>>;
  relate(id: string, targetNoteId: string, predicate: RelationPredicate, validity: RelationValidity): Promise<void>;
  decideRelation(id: string, expectedRevision: number, decision: 'ACCEPTED' | 'REJECTED', reason: string): Promise<void>;
}
```

Each extension is a complete named API, not a bag of optional methods. Omit it
when unsupported. The GUI hides its controls and makes no requests for it. Supply
both extensions for KMS. A supplied extension that rejects shows the actual
failure rather than reporting an empty successful projection. Optional denial
does not classify the core document as inaccessible: the host publishes a
global revocation separately when that is what happened. Unsaved core content
survives extension failures.

`provenance` receives the currently authorized note snapshot. It returns typed
source revisions, rule versions, reviews and actions, without granting access to
their destinations. `accumulations` returns applied operations, immutable
evidence, rules and result revisions. `currentKnowledge` returns the selected
note ID/revision, explicit body origin and current items; authored text is never
inferred to be current knowledge. The GUI also reads its first page whenever a note
opens, its revision changes or `note-changed` fires, and shows the item count
(`+` while more pages exist) beside the note status; the count opens the knowledge
panel. No items or a failed read show nothing. `accumulationChange` selects an accumulation
operation ID and returns its proposal, saved before/after comparison and recorded
policy. All extension models, including evidence scope, source/application
times and truncated-quote markers, are exported from the root.

Relations preserve `DERIVED_FROM | SUPPORTS | SUPERSEDES | RELATED_TO`,
`RECORDED | INFERRED | UNCERTAIN`, and `PROPOSED | ACCEPTED | REJECTED` semantics.
`findRelationNotes` authorizes the anchor before filtering/counting/paging
eligible targets; generic title search is not a substitute. `relate` records
the supplied endpoints, predicate and nullable ISO validity interval under
current host policy. Its retained signature has no revision/key, so policy and
duplicate handling are host-owned and uncertain writes require rereading.
`decideRelation` checks the relation's expected revision, final decision and
nonempty reason atomically. `relationEvidence` uses the relation ID and returns
only currently readable source proof. A target-specific rejection may use
`ApiError.field = 'toNoteId'` so the picker requests a new selection.

## Optional collaboration capabilities

The root exports the types in `src/collaboration.ts`. The `/kms` entry additionally
exports `kmsNotePolicy` and `kmsNoteAssociations`; importing the root does not
select these adapters. Both capabilities are optional in core and legacy mount
options. Their absence preserves the existing controlled/core-only host and
does not issue policy or association requests.

`NotePolicyApi.contentAccess(spaceId)` returns `NoteContentAccess` with exact
`organizationId`, `spaceId`, `mode: CONTROLLED | SHARED`, positive
`policyRevision`, opaque decimal-string `accessEpoch` and boolean capabilities
`read`, `write`, `review`, `manageSource`, `manageRule`. Never convert the epoch
to a JavaScript number. A supplied policy must match the requested space and
contain every capability. Failure blocks that workspace until revalidation;
it does not silently fall back to roles. Each note uses its actual `spaceId`.
Policy changes join the existing access-generation refresh barrier, including
changes to the opaque epoch while the legacy numeric space epoch is unchanged.
Per-record backend `canEdit` and current server authorization remain required.

```ts
interface NoteAssociationsApi {
  targets(noteId: string, query: string, cursor: string | null): Promise<NoteAssociationPage<NoteAssociationTarget>>;
  list(noteId: string, cursor: string | null): Promise<NoteAssociationPage<NoteAssociation>>;
  state(noteId: string, targetNoteId: string): Promise<NoteAssociationState | null>;
  set(noteId: string, input: SetNoteAssociation): Promise<NoteAssociationState>;
}
interface SetNoteAssociation {
  targetNoteId: string; expectedRevision: number; linked: boolean; requestId: string;
}
interface NoteAssociationState {
  id: string; noteId: string; targetNoteId: string; revision: number; linked: boolean;
}
```

Association pages have `noteId`, `total`, `items` and `nextCursor`. Each page
replaces at most 20 rows; authorized target filtering/search precedes paging.
Targets contain note `id`, `title`, `revision`, `bodyOrigin` and `updatedAt`.
List items contain global association `id`/`revision`, `targetNoteId`,
`targetNoteRevision`, `title`, nullable `authoredBody`, `authoredBodyTruncated`,
`bodyOrigin`, `createdAt`, `updatedAt`, original `creatorId` and nullable
`creatorName`. A missing name does not change the creator identity. Authored
previews are bounded to 2,000 characters and never use combined compatibility
content. Unlink/relink retains association identity, revision and original creator.

Null `state` means no link has ever existed. Its first linked command uses
`expectedRevision: 0`; later commands use the retained association revision,
not the target note content revision. `requestId` is a UUID scoped to the actor.
Association writes authorize the target independently of editing the anchor.
With supplied policy, controls follow current content write capability; a
CONTROLLED member may link its own writable private target while the shared
anchor remains read-only. The backend still validates the actual target write.
Identical request ID and input replay the original accepted result even after
another command advances state, provided current authorization still permits
the operation. A changed payload with the same ID conflicts. Unknown outcomes
keep the exact intent for explicit retry or require state readback. A conflict
requires fresh state before a new request identity. Accepted writes followed by
read failure recover through reads only. Paging cannot bypass unresolved writes.

The KMS adapter maps `targetNoteId` to the established `privateNoteId` wire key
and maps bounded offset/`hasNext` results to cursors without changing backend
operation names. No organization-admin role, record audience DTO or missing
actor field is synthesized by these adapters. Missing wider fields remain an
explicit integration requirement rather than an inferred guarantee.
When `hasNext` is true, the next offset is the requested offset plus the number
of returned rows, not the maximum page size. A short authorized page must not
skip the following records.

The new KMS policy/association adapters distinguish scoped permission denial
from identity loss: GraphQL `FORBIDDEN | ACCESS_DENIED` and HTTP 403 reject the
extension without emitting global access loss. HTTP 401 and GraphQL
`UNAUTHENTICATED | UNAUTHORIZED` still revoke identity. Existing core transport
semantics are unchanged. A failed supplied policy still blocks the workspace
until it can revalidate; this distinction never grants authority.

## Host destinations and access

```ts
interface NoteAccessLifecycle {
  onAccessLost(listener: () => void): () => void;
  onAccessRefresh(listener: () => void | Promise<void>): () => void;
}
interface NoteAccessController extends NoteAccessLifecycle {
  readonly generation: number;
  revoke(): void;
  refresh(): Promise<void>;
}
function createNoteAccess(): NoteAccessController;
interface NoteHost {
  access: NoteAccessLifecycle;
  destinations: {
    home?: string;
    login?: string;
    resolve?: (destination: NoteDestination) => string | undefined;
  };
  onNavigate?: (href: string) => boolean;
  onOpenAttachment?: (attachment: NoteAttachmentOpenRequest) => boolean | Promise<boolean>;
  attachmentUrl?: (id: string, revision: number) => string | undefined;
  uploadLimits?: { maxBytes?: number; mediaTypes?: readonly string[] };
}
```

`uploadLimits` names what the server of the host takes. The GUI says so before it sends
a larger file, an empty file or a file of another kind; the server still decides.
`onDelete` in the request of `onOpenAttachment` takes the file out of the note and out of
its text at once and offers "Undo" for eight seconds before the server deletes it. It is
missing when the person may not delete the file, so a viewer shows its button only then.

`NoteDestination` is a discriminated union with these exact cases:

| `kind` | Other required fields |
| --- | --- |
| `home`, `login` | None |
| `ask`, `overview`, `settings`, `ruleImprovements` | `spaceId` |
| `conflicts`, `createAction` | `spaceId`, `noteId` |
| `source` | `spaceId`, `revisionId` |
| `rule` | `spaceId`, `rulesetId`, `versionId` |
| `review` | `spaceId`, `id`, `reviewKind: 'proposal' | 'changeSet'`, optional `operationId` |
| `action` | `spaceId`, `id` |

The host returns actual destinations. Missing product destinations hide shell
links; contextual labels remain readable without a link. No core path constructs
KMS URLs, reads KMS cookies, or performs HTTP by default. `onNavigate` runs only
after dirty confirmation for an ordinary same-window primary click; returning
true means the router handled it. Ctrl/Meta/Shift/Alt, non-primary and new-window
links retain native behavior. Context links retain their existing new-window
behavior. A logo without a home destination is noninteractive and never invokes
dirty confirmation or `onNavigate`. `attachmentUrl`, when supplied, must identify an authorized immutable
native download. The browser performs that download under host policy. Without
it, the GUI reads through `api.attachment` and downloads a temporary object URL.

Hosts publish identity or access revocation with `revoke()`. Each mount creates
its own delivery generation, clears protected drafts/panels/media on revocation
and rejects late results, including responses from adapters that ignore
cancellation. Revocation removes the browser-cached drafts only of the spaces
that mount read through `spaces()`; drafts of other spaces stay. On sign-out or
an identity change the host calls the root export `clearSpaceCachedDrafts()`
without a space to remove every cached draft. A core operation that fails with
`UNAUTHENTICATED | UNAUTHORIZED`, and the bundled KMS transport on HTTP 401,
also remove every cached draft. Revocation is terminal for that mount; a subsequently authenticated
identity needs a new mount. Before an in-place authority revalidation, publish
`await refresh()`: it invalidates older responses and waits for subscribed
revalidation and the actual guarded reads it starts, including React-effect
projection reloads. Cached search titles and selected targets are cleared and
revalidated without changing the search query. The completion barrier includes
context, files, relations, relation targets and visible media/diagram reads;
callbacks and reads settle before it returns. A failed projection rejects the
refresh with its safe error while its panel shows the failure. Optional-context
failure does not itself revoke or discard the core draft. It preserves editor instances and unsaved drafts, reloads note
metadata and contextual projections, and revalidates visible attachment/diagram
bytes. The GUI also checks `spaces()` on focus/visibility and every 30 seconds,
with a 30-second deadline. Removed spaces revoke access. Changed access epochs
trigger the same local refresh. An unavailable access check withholds the
workspace while retaining drafts for retry. Hosts remain responsible for timely
notifications when their authority changes; this is not an authentication server.

Automatic focus/polling and space-epoch revalidation await the same reads but
make the workspace authority decision from core-read and callback failures.
Failures attributed to a guarded optional extension stay visible in its panel
and do not withhold an otherwise authorized core editor. Explicit host refresh
still rejects those projection failures after completing revalidation. Core
failures take precedence when both core and optional reads fail; authorization
loss still revokes access, and an unavailable core check still withholds the
workspace while retaining its draft. This separation uses adapter ownership,
not a catch-all exception handler or an allowlist of error-message/code strings.

Relation-target refresh clears selection and paging before the replacement read
starts. Its returned promise is settled by the read whose result or error is
actually installed for that reset state, including nonempty selected/paged
queries. A pending typing debounce is cancelled for revalidation; it cannot
start a replacement query after refresh has already completed. Only ordinary
user query edits use the typing debounce. Retiring the picker leaves no
projection to install; the session still waits for its guarded adapter work.

An open configured Draw.io frame keeps its URL and native document during a
temporary revalidation. Its edit/view URL depends on the persistent edit
capability, not the temporary read-ready state. The verified frame window is
retained when React detaches a hidden modal's refs, so an already pending autosave
can update the local XML draft while access is checked. Writes remain gated on
successful revalidation. Actual close or revocation retires the frame window;
real edit-capability changes may switch the frame to its appropriate viewer.

All core and extension calls use the mount's guarded adapter. Core
`ACCESS_DENIED | UNAUTHENTICATED | UNAUTHORIZED | FORBIDDEN` errors revoke the
mount, except `FORBIDDEN` on an attachment upload or delete, which is an
action-level refusal rather than loss of workspace access; optional-extension
errors show a panel failure. A generation change or disposal retires delivery
with `STALE_ACCESS`. Revocation/cleanup never asserts that server work was
cancelled or a committed write rolled back.

## Errors

`new ApiError(message, code, field?)` is exported from the root. Use a safe,
member-readable message without credentials, stack traces or private server
details. Known codes are `CONFLICT`, `NOT_FOUND`, `INVALID_INPUT`,
`ACCESS_DENIED`, `UNAUTHENTICATED`, `UNAUTHORIZED`, `FORBIDDEN`, `STALE_ACCESS`,
`NETWORK` and `STORAGE`. Adapters may preserve additional codes. Every operation
rejects on failure; never replace denial/unavailability with an empty page or
successful acknowledgement. Network failures after dispatch can have an
uncertain write outcome. Only documented idempotent operations may replay their
same key without first resolving that uncertainty.

## KMS compatibility and migration

The optional `/kms` compatibility adapter follows the **KMS official HTTP transport standard (ADR 0012)**:

- **`POST /graphql`**: the single standard API for all business, control, management, and non-binary operations (notes, revisions, comments, properties, relations, knowledge context, policy/associations, file metadata listings, and any non-binary file lifecycle or deletion mutations).
- **`POST /api/files`**, **`PUT /api/files/{uploadId}`**, and **`GET /api/files/{id}`**: the only binary file transfer paths (multipart binary upload, direct single-use grant binary upload when used, and authorized binary file download / streaming). `DELETE /api/files/{id}` and ad-hoc JSON REST endpoints are prohibited and rejected by the KMS transport (`INVALID_PATH`).
- **`GET /api/csrf`**: browser CSRF cookie bootstrap protocol exception.

The complete KMS adapter requires `knowledgeCurrentItems`,
`KnowledgeNote.authoredBody`, and `bodyOrigin` on notes and revisions. Relation
target lookup requires `knowledgeRelationTargets(noteId, query, offset, limit)`.
The backend authorizes both notes and filters same-space targets before counting
or paging. CONTROLLED mode also requires matching visibility and, for private
notes, the same owner. SHARED mode uses current shared-space authority instead
of treating historical visibility or ownership as an audience boundary.
The adapter uses returned
`total` and `hasNext` with20-row pages; generic readable-note search cannot replace
this operation. Targets remain subject to current authorization at mutation time.
A host selecting this adapter must provide a backend compatible with these
operations and fields. The consuming project owns backend rollout and client
adoption. F02/F06/F07 in the functional specification own the corresponding
editor, relationship and projection behavior.

History restoration preserves edits made while a restore is pending. A
clean pane still opens the restored revision. A pane edited before delivery
keeps its draft and editor instance; its existing content revision remains the
save guard when restored content differs. Saving then reports the normal
revision conflict, and the member can inspect the latest server version.
This behavior requires no host API, import or storage migration. Consumers choose
their release and integration checks under their own project policy.

The library distinguishes failed comment/history reads from authorized
empty results and offers an explicit read retry without replaying mutations or
clearing an unsent comment. Its stylesheet supplies the Korean/CJK glyph fallback
on hosts without a Korean font; the existing Latin font stack and native layout
are preserved. The font bytes remain under their original SIL OFL license.

Comment drafts, in-flight state and uncertain retry identities belong to their
note tab inside each pane. Switching tabs does not abandon them or allocate a
new key. Comment-only edits participate in tab-close and host-departure dirty
confirmation. Revocation clears them together with the protected pane drafts.

Typed property drafts and acknowledged-write readback state have the same tab
ownership. A tab switch retains unsaved values and their original revision
guard. Retrying an acknowledged property's readback performs reads only;
unavailable initial reads never claim that the property list is empty.
Closing and reopening the same note creates a new tab owner. A retired
acknowledgement cannot update that new tab or start its follow-up reads; a
retired latest-version lookup likewise cannot install an old comparison.

Supported relation-list and supporting-proof failures offer explicit read
retries. After an uncertain keyless relation mutation, writes stay withheld
until the list is reread; a rejected target must be explicitly selected again.
Read recovery never replays a relation mutation or clears the authored draft.

Property readback also checks note revisions before and after reading values;
an intervening commit withholds the inconsistent result for another read.
After an uncertain property write, matching named/type/value content can be
adopted from a consistent current snapshot without replaying the write. This
confirms the observed content, not which request or actor committed it. A real
property conflict preserves the input and offers an explicit property-only
reset to the inspected snapshot without replacing an independent body draft.

```ts
import {
  kmsNoteApi, createKmsNoteHost, clearAccess, refreshAccess,
} from '@saerosoft/note-gui/kms';

const host = createKmsNoteHost(href => { router.push(href); return true; });
const mounted = mountNoteCoreGui(container, {
  api: kmsNoteApi,
  knowledgeContext: kmsNoteApi,
  relations: kmsNoteApi,
  host,
  timeZone: workspaceTimeZone,
});
```

The KMS runtime entry is `dist/kms.js` and its declarations are
`dist/types/kms.d.ts`. It exports the existing complete public adapter and the
historical same-origin GraphQL/file/CSRF transport, its access notifications and
KMS destinations. It needs no generated private client. `createKmsNoteHost`
subscribes to that same transport lifecycle, so compatibility media/core/context
reads share revocation. Hosts with their own transport supply their own
`NoteHost.access` and all three APIs instead. Do not combine an unrelated
lifecycle with the KMS adapter.

`mountNoteGui(container)` and `mountNoteGui(container, { api, onNavigate,
timeZone })` remain complete legacy entrypoints. The default adapter still
prefers `richBody`, then `authoredBody ?? body`, preserving intentionally empty
authored text. It supplies classification from the same response as optional
presentation metadata and the compatibility alias, without another request or
implicit HUMAN default. History and legacy warnings retain their semantics.
Each consuming project selects its host framework, routes, version and
integration checks. Its adoption workflow is not a library completion condition.

## Independent persistent example

After `make bootstrap` and `make build` (or `make verify-full` / `make verify`),
run `pnpm example` and open `http://127.0.0.1:18139/example/`.
`examples/independent.html` imports the built module/CSS and supplies only
`NoteCoreApi`, a lifecycle and one home destination. The static example server
serves no KMS API, requires no cookie or database and does not run Vite.
`pnpm test:independent` (also included in `make verify-full`) owns and stops
its own instance.
That browser gate also builds a configured Draw.io test bundle under
`.tmp/drawio-dist` and intercepts its approved HTTPS origin with an offline
protocol fixture. The normal `dist` remains unconfigured. This checks iframe
document/state retention, delayed autosave and successor upload plus note save;
it does not claim acceptance of a remote Draw.io deployment.

`createLocalNoteApi({ namespace, storage?, locks? }): NoteCoreApi` implements
every core operation. It persists notes, immutable history, comments, property
upserts, tree moves, actual file bytes/checksums and idempotency receipts in
browser localStorage. Web Locks serialize revision checks and commits across
tabs. Default dependencies are `window.localStorage` and `navigator.locks`;
missing Web Locks, corrupt/unsupported storage and quota failures reject
explicitly. The example uses one `local` workspace and one local user. Visibility
values are stored labels in this single-user example, not multi-user protection.
It does not implement knowledge/relation APIs, production authentication,
cross-device sync, encryption or scalable file storage. Browser eviction and
quota apply. No KMS host uses this store unless explicitly configured to do so.
