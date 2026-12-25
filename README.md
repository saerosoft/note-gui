# Note GUI

[OPERATIONS.md](OPERATIONS.md#development-first-one-way-promotion) defines
development on `main` and forward-only release promotion. The
[functional specification](docs/functional-specification.md) and
[host contract](CONTRACT.md) define library behavior.

Note GUI is an independent browser library adapted from the AGPL core of
[docmost/docmost](https://github.com/docmost/docmost). It distributes the retained
application shell, page editor, navigation and styles through a typed host API.
Hosts supply `NoteCoreApi` and may enable the named knowledge-context, relation
and collaboration capabilities. The optional `/kms` compatibility adapter is one
integration option. Each consuming project decides how to use the library and
owns its authentication, backend, routes, deployment and product acceptance.
KMS adoption, data validation and release milestones are outside this project's
completion criteria.
See [CONTRACT.md](CONTRACT.md) for exact operations, lifecycle, errors and migration.
See [OPERATIONS.md](OPERATIONS.md) for contract-led SemVer versions, release
promotion and qualification. Package identity is declared solely in `package.json`
and resolved at import time via `package.json` / `pnpm-lock.yaml` from GitHub
Packages (`@saerosoft/note-gui`); static version/fingerprint documents are
prohibited. Consumer adoption remains a separate check.
Hosts choose their own web framework; Vite is an optional development and demo
harness. Preserve the retained original Docmost stylesheets;
host-specific layout additions support tabs, panes and embedding rather than
redesigning the workspace.

The distributed stylesheet includes a local Noto Sans KR fallback for Korean
and CJK glyphs, including hosts without a system Korean font. Its character
ranges preserve the retained Latin and monospace font stacks, including code
blocks and textual revision comparisons. No font CDN is required.

The upstream baseline is **Docmost v0.96.0**, commit
[`9b3e5dd3dc21588fa20c02c5b8646d2f46ee73af`](https://github.com/docmost/docmost/commit/9b3e5dd3dc21588fa20c02c5b8646d2f46ee73af).
The initial extracted client comes from Knowledge Engine commit
`7de5cadb978bd7318bf6b72956a3d460d011ef9e`, directory `note-gui`.
`upstream-manifest.json` records the retained upstream paths, original hashes
and modifications. Upstream history remains available in Git.

## Functional scope

[The functional specification](docs/functional-specification.md) owns the
required editor, tab/pane/navigation, context/proof, native diagram/file,
authority/shared-collaboration and delivery behavior. The [qualification record](docs/note-gui-acceptance.md) maps the requirements to the verified release and records its limits.

The working tree excludes Docmost's server, Enterprise modules, account and
organization management, workspace setup, cloud integration, email templates
and product deployment stack. The original Docmost database and collaboration
server are not required. The consuming host owns authentication, permissions,
storage, revisions, search, rules and actions. The client uses the authorized
spaces, data and destinations supplied through its public contract. The
independent single-user example uses explicitly selected browser persistence.
Trilium is a behavioral reference for navigation additions.

The local functional specification and public contract define this project's
requirements. Historical KMS screen plans document extraction and integration
context; they do not define this library's goals or completion authority.

## Build the library

Use Node.js 26, pnpm 12.21.0 and Python 3.11 or later. Keep the release
lockfile and dependency patch. The default Python command on Linux is `python3`.
Set `PYTHON` to use a different command. Windows OS support is outside the
required scope.

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm build
```

The root Makefile provides `make bootstrap`, `make typecheck`, `make test`,
`make build`, `make import-check`, `make verify-push`, `make verify-full` and
`make verify` (alias of `make verify-full`) for this public library. `make test`
runs the Python source-offer exclusion check and Vitest unit/component tests
(capped via `VITEST_MAX_WORKERS`, default `2`); set Make's `PYTHON` variable to
the available Python command when needed. `make verify-push` is the fast
push-time gate (`typecheck` + `test`) with no build output or browser launches.
The build generates the source offer, checks TypeScript, emits declarations,
runs `vite.library.config.ts`, copies declaration support files and verifies
the distribution. `make import-check` builds once and runs `pnpm test:package`:
a fresh consumer resolves the root, KMS and CSS package exports from copied
distribution files and type-checks public imports with `skipLibCheck: false`.
`make verify-full` (and `make verify`) runs `make test`, `make import-check`
and `pnpm test:independent` against that single shared `dist/` build.

The package is published as `@saerosoft/note-gui` to GitHub Packages npm (`https://npm.pkg.github.com`).
Configure `@saerosoft:registry=https://npm.pkg.github.com` in the consuming project's `.npmrc`,
manage the version solely through standard `package.json` / `pnpm-lock.yaml` dependency resolution
(no static release/fingerprint/checksum files are published or required),
and retain its bundled `dist/` tree, notices, and corresponding-source offer.
Prior historical releases (such as [0.8.3](https://github.com/saerosoft/note-gui/releases/tag/release/v0.8.3)) remain
immutable on GitHub Releases and GitHub Packages; release history is recorded in [OPERATIONS.md](OPERATIONS.md).
While GitHub Packages refuses downloads (billing limit, since 2026-12-18), `make install`
puts the declared version into the local pnpm store instead; see
[OPERATIONS.md](OPERATIONS.md#local-installation-while-github-packages-is-blocked).

## Host the public library

The package exports are:

| Export | Built entry | Purpose |
| --- | --- | --- |
| `.` | `dist/note-gui.js`, with `dist/types/index.d.ts` | ES module and public TypeScript declarations |
| `./style.css` | `dist/note-gui.css` | Required Mantine, native editor and integration styles |
| `./drawing` | `dist/drawing.js`, with `dist/types/drawing.d.ts` | `drawDiagram(kind, source, options)`: draws a stored diagram on a page without the editor |
| `./kms` | `dist/kms.js`, with `dist/types/kms.d.ts` | Complete compatibility adapter, KMS routes and access notifications |

The module exports `mountNoteCoreGui`, `mountNoteGui`, `createNoteAccess`,
`createLocalNoteApi`, `ApiError` and the public model/host declarations.
Use `mountNoteCoreGui(container, { api, host })` for an injected host, or
`mountNoteGui(container, options?)` for the complete compatibility entrypoint.
[The host contract](CONTRACT.md#imports-and-mount-lifetime) defines the optional
capabilities, time zone, `locale` (`ko-KR` or `en-US`), runtime `drawioOrigin`,
host-controlled `appearance` (`colorScheme` and `chrome`),
navigation callbacks and returned mount handle, including `unmount()`,
`hasUnsavedChanges()`, `saveAll()`, `setAppearance(appearance)` and `setLocale(locale)`. Its public types include
`NoteApi`, `NoteGuiOptions`, `NoteColorScheme`, `NoteAppearance`, `NoteLocale`,
`MountedNoteGui` and `NoteGuiHostModule`.

Consumers installing the published package from GitHub Packages import types/modules from
`@saerosoft/note-gui`, `@saerosoft/note-gui/kms`, and CSS from `@saerosoft/note-gui/style.css`.

Copy the complete `dist/` tree to the host's served asset location. The library
asset base defaults to `/note-gui/`; set `NOTE_GUI_ASSET_BASE` before building
only when the served asset path differs. Keep generated chunks, local
Excalidraw fonts and source-offer files at their generated relative paths. The
host's application route is distinct from this static asset directory.

One existing KMS integration uses a Next.js client boundary at `/notes/`: it loads
`/note-gui/note-gui.css`, dynamically imports `/note-gui/note-gui.js`, waits for
the stylesheet and then calls `mountNoteGui`. Its effect guards against a late
load after navigation and calls `unmount()` and removes its stylesheet during
cleanup. Server rendering does not call the mount function. A browser host
can use the same lifecycle:

```js
const stylesheet = document.createElement('link');
stylesheet.rel = 'stylesheet';
stylesheet.href = '/note-gui/note-gui.css';
const cssReady = new Promise((resolve, reject) => {
  stylesheet.onload = resolve;
  stylesheet.onerror = reject;
});
document.head.append(stylesheet);

const [gui] = await Promise.all([
  import('/note-gui/note-gui.js'),
  cssReady,
]);
const mounted = gui.mountNoteGui(container);

// Run during host cleanup, after protecting any unsaved drafts.
mounted.unmount();
stylesheet.remove();
```

`container` is a real host element. Framework effects additionally need
cancellation/error handling so a completed import cannot mount after cleanup.
Use `NoteGuiHostModule` for the browser-host type contract when needed. Loading
the module alone does not load the separately emitted stylesheet.

For a KMS-free persistence example, run `pnpm example` after building and open
`http://127.0.0.1:18139/example/`. It serves built assets without Vite, uses actual
revision-checked browser storage and Web Locks, and supplies no contextual stubs.
`pnpm test:independent` runs its isolated browser checks. The example is
single-user, subject to browser quota/eviction and separate from product storage.

`pnpm test:native-drawio` additionally exercises the actual approved Draw.io
static application over an isolated HTTPS loopback host. Supply
`NOTE_GUI_DRAWIO_WEB_ROOT`, `NOTE_GUI_DRAWIO_CERT`, `NOTE_GUI_DRAWIO_KEY` and
`NOTE_GUI_DRAWIO_SPKI` for that fixture. The browser trusts only the supplied
certificate public-key pin and grants local-network permission only to the
isolated example origin. The fixture gate edits, saves, reloads and reopens
native canvas content at desktop/narrow widths and checks the read-only viewer.
It neither configures nor qualifies a production Draw.io deployment.

The optional KMS adapter follows the KMS official HTTP transport standard (ADR 0012):
all business, control, and non-binary operations use same-origin `POST /graphql`;
binary file transfer uses `POST /api/files` (multipart upload), `PUT /api/files/{uploadId}`
(direct grant upload when used), and `GET /api/files/{id}` (authorized download),
with `GET /api/csrf` for browser CSRF cookie bootstrap (`DELETE /api/files/{id}` and
non-standard JSON REST endpoints are prohibited). Its consuming project owns the route,
server configuration and integration checks. Other hosts inject their own API and
destinations. Keep the matching source distribution available for the delivered library.

## Optional Vite development and demo harness

```sh
pnpm dev
```

`make start-all` in this public repository also starts that harness. It does
not start the product or prove product-host integration.

The optional development server binds to `127.0.0.1:9090` and proxies `/graphql` and
`/api` to `127.0.0.1:9086`. `NOTE_GUI_API_ORIGIN` can select another HTTP(S)
API origin for an explicitly selected KMS-adapter demo. That demo requires an
externally configured compatible API and session; the consuming project chooses
and provisions those services. The independent example described above needs
neither a KMS backend nor its cookies.

Product navigation can use the configured browser-safe `VITE_WEB_ORIGIN`.
Without that origin, the adapter preserves the current protocol/hostname and
uses `NOTE_GUI_WEB_PORT`, then `FRONTEND_WEB_PORT`, then the demo fallback
`9088`; the selected port is exposed as `VITE_WEB_PORT`. A port must be an
integer from 1 to 65535. The host build must use the actual product origin so
links stay on the intended product/session. Rebuild the library after changing
its inlined public settings; restart the demo when changing its proxy settings.
Keep credentials out of every browser-visible setting.

## Domain API and diagrams

Hosts choosing the KMS adapter provide a compatible backend.
[KMS compatibility prerequisites](CONTRACT.md#kms-compatibility-and-migration)
identify its required current-item, authored-body, origin and relation-target
transport. [F02, F06 and F07](docs/functional-specification.md) own the editing,
relationship and current-knowledge behavior.

An explicitly used separate-origin demo must be permitted by the API
`CORS_ALLOWED_ORIGINS`, alongside the product web origins. For the optional
local demo:

```dotenv
CORS_ALLOWED_ORIGINS=http://localhost:9088,http://127.0.0.1:9088,http://localhost:9090,http://127.0.0.1:9090
```

Restart the API after changing that setting. The development proxy preserves
the browser's Origin and the API's CSRF checks.

`VITE_DRAWIO_ORIGIN` selects an approved HTTPS embed origin at build time; a host's
`drawioOrigin` mount option overrides it at runtime. Preserve the pinned
SDK patch and local font assets when building. Native diagram behavior belongs
to [F08](docs/functional-specification.md#f08-native-diagrams-and-files);
[CONTRACT.md](CONTRACT.md) defines the exact configured-origin/file protocol.

## Browser verification

Library qualification uses `pnpm test:independent` and the package checks above.
The following optional real-API suite documents an existing KMS integration;
its provisioning and product acceptance belong to the consuming project. Set
`NOTE_GUI_E2E_BASE_URL` to the configured product URL ending in `/notes/`
(including its trailing slash). `NOTE_GUI_E2E_SPACE` selects an isolated writable
space for the note-creation scenarios. Demo-only checks may instead target the
optional development server, but do not establish product-host acceptance. Use
a test account with permission to create, edit and archive isolated notes. Set
`NOTE_GUI_E2E_EMAIL` and `NOTE_GUI_E2E_PASSWORD` in the environment, or point
`NOTE_GUI_E2E_STORAGE_STATE` to a Playwright state file containing only the
local application's session cookies. Keep that file under `.tmp/`.

```sh
pnpm exec playwright install chromium
pnpm test:browser
```

Set `NOTE_GUI_E2E_CHANNEL=chrome` to use an installed Chrome instead. The suite
uses the real API. It creates its own notes, verifies their stored contents
and archives those notes after each test. It does not reset the database or
call an LLM. Browser profiles, screenshots, traces and reports stay in `.tmp/`.

## Source distribution

`pnpm build` produces the importable `dist/note-gui.js`, emitted CSS and
declarations, plus `dist/source.html`, the matching modified library source
archive, AGPL license, provenance, dependency notices and local fonts.
`pnpm source` regenerates the source offer separately. Serve the complete
distribution at the library asset base and retain the GUI's source link; the
product supplies its normal API routing. Vite's development server is not a
production host.

The source archive includes this client, build scripts, tests, package manifest,
lockfile and dependency notices. Environment files, temporary files and
unrelated applications are excluded. Keep temporary logs and snapshots under
`.tmp/`. Generated release assets in `public/source/` and `dist/` are ignored.

Preserve [LICENSE](LICENSE), [NOTICE](NOTICE), `third-party/` and
`upstream-manifest.json`. Covered library modifications are distributed under
AGPL-3.0-only. Upstream Enterprise code is outside this extraction. The archive
describes this public library's source; it does not declare the consuming
product's source obligations discharged. A separate package, isolated React
root, browser chunk or process is not a claimed host exemption. Assess the
actual integration and distribution and provide the corresponding source
required for that delivered work.

## Acceptance and work status

The [qualification record](docs/note-gui-acceptance.md) records the completed F01–F10/G01–G11 audit, exact release and retained limitations.
[The consumer packet](docs/consumer-acceptance.md) explains the library/consumer
responsibility boundary. Historical integration records retain their original
limits. Consumer deployment, adoption and business-data
checks do not block this independent project's completion.
