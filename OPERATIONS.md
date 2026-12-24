# Releases and consumption

## Project ownership

Note GUI owns its development, public contract, qualification and releases as
an independent project. Consuming projects choose their versions and integration
and qualify their own backend, deployment and product behavior. KMS milestones,
Jenkins routing, consumer dependency updates and business-data validation are
outside this repository's completion criteria. Historical integration evidence
does not authorize work in a consuming repository.

## Development-first, one-way promotion

`main` is this repository's main development branch. All implementation, defect fixes, tests and documentation start there, including defects discovered in a released version. Do not develop fixes directly on `version/*` or create temporary work branches.

The only promotion direction is `main -> version/MAJOR.MINOR`. The release operator works on the receiving version branch, selects reviewed main-origin commits compatible with that line, merges the eligible development snapshot, and records its source SHAs. Do not merge a newer contract into an older patch line; if unrelated development changes prevent a safe merge, select only eligible development-origin changes with explicit provenance or require a new minor line.

`version/* -> main` is forbidden: never merge a release branch into main, rebase main onto it, or cherry-pick/copy release-branch commits into development. If release integration exposes a defect requiring implementation changes, fix and test it on main first, then promote forward again. Release conflict resolutions only integrate the selected development changes while preserving the receiving contract; they are not an independent development path.

Qualify the exact clean release-branch result after promotion, not just its development source. Record selected development SHAs and the final release SHA. Only that tested result receives new immutable tags/assets. A release merge commit can differ from main; it must not flow back into development. Keep `main` and `version/*` as the maintained project branches. Track the original repository separately through `upstream/main`; imported branch names are not maintained in this fork.

`main` holds the latest development. `version/MAJOR.MINOR` holds a qualified
minor contract and receives only patches that preserve it. Each release has an
immutable annotated `release/vMAJOR.MINOR.PATCH` tag and is published as
`@saerosoft/note-gui` under the SemVer version declared in `package.json`.

## Version policy

The current minor contract is `version/0.21` (`0.21.0`). It adds
[the note as a page](CONTRACT.md#the-note-as-a-page) and changes
[saving](CONTRACT.md#saving) for every host: it is automatic unless a person has switched
it off, and a conflict joins both texts.

The prior `version/0.20` line (`0.20.0`, `0.20.1`) added the optional
[image width](CONTRACT.md#image-width-in-rich-notes), which hosts that save or sync rich
notes must keep.

The prior `version/0.19` line (`0.19.0`) added the `disableDrawio` mount option (on `NoteCoreGuiOptions` and `NoteGuiOptions`) and `MountedNoteGui.setDrawioOrigin?(origin, options?)` so hosts can explicitly disable Draw.io embedding and capture or update the Draw.io origin in place without falling back to `VITE_DRAWIO_ORIGIN` or remounting. The prior `0.18` line (`0.18.0`–`0.18.6`, tags `release/v0.18.0`, `release/v0.18.1`, `release/v0.18.4`) added unified header host controls, `closeNote`, `dismissNoteDetails`, structured property schema UI, and editor/saving/assistant hardening. The prior `version/0.17` line (`0.17.0`, tag `release/v0.17.0`) added `NoteHost.onOpenAttachment` (`NoteAttachmentOpenRequest`) so clicking attachments in Note details or inline attachment blocks opens the host's built-in file viewer, and replaced inline full-document history rendering with a compact representative text diff plus a read-only rendered detail modal (`View details`). The prior `version/0.16` line (`0.16.1`, tag `release/v0.16.1`), which adds `MountedNoteGui.openNote(noteId, options?)` (`NoteOpenOptions`: optional `spaceId` and `pane`) so embedded hosts can open notes in new tabs (or focus existing tabs) in place without unmounting or remounting the workspace, remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.15` line (`0.15.0`, tag `release/v0.15.0`), which adds rich HTML copy/paste normalization (`transformPastedHTML`) and persistent TipTap style extensions (`textStyle` color, `highlight` background color, `subscript`, `superscript`, `textAlign` on paragraphs/headings/table cells, and table cell `backgroundColor`) with safe CSS/URI/image sanitization, remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.14` line (`0.14.0`, tag `release/v0.14.0`), which adds `NoteAppearance.toolbarMode` (`'manual' | 'always' | 'mobile'`), `NoteAppearance.hideTabs`, a keyboard-aware mobile touch formatting & block-insert toolbar with bottom sheet, and `NoteApplyDraftPatch.mode` (`'replace_document' | 'replace_selection' | 'insert_below'`) for contextual inline AI editing, remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.13` line (`0.13.0`, tag `release/v0.13.0`), which updates `NoteDiagramCaptureResult` to return raw binary `pngBlob?: Blob` (`canvas.toBlob` / Excalidraw `exportToBlob`) without browser-side Base64 encoding so hosts can transmit visual previews via binary multipart uploads, remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.12` line (`0.12.0`, tag `release/v0.12.0`), which added the backward-compatible, host-neutral assistant extension contract (`assistant` mount options, active-pane context subscription and snapshot reads, non-destructive undoable draft apply and diagram upload handles, DOM portal slots for document sidebars and Mermaid/Excalidraw/Draw.io modals, immediate state teardown on `onAccessLost`, and browser-side WYSIWYG diagram render, structural check, and PNG capture APIs), remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.11` line (latest qualified patch `0.11.1`, tag `release/v0.11.1`; prior `0.11.0` at `release/v0.11.0`), which added the optional host `locale` (`ko-KR` | `en-US`) with live `MountedNoteGui.setLocale`, the optional runtime `drawioOrigin` mount option, and workspace time-zone revision/comment times, remains immutable on GitHub Releases and GitHub Packages. The prior `version/0.10` line (latest patch `0.10.3`, tag `release/v0.10.3`) added host-controlled `appearance` (`colorScheme` and `chrome`) and live `MountedNoteGui.setAppearance` updates to `@saerosoft/note-gui` published on GitHub Packages npm (`https://npm.pkg.github.com`), enforces the KMS official HTTP transport standard (`POST /graphql`, `POST /api/files`, `GET`/`PUT /api/files/{id}`, `GET /api/csrf`; ADR 0012) in the optional `/kms` transport, removes deprecated static release/evidence files (`release.json`, `docs/producer-evidence.json`), keeps bundled runtime dependencies in `devDependencies`, and declares only `@tiptap/core` / `@tiptap/pm` in `dependencies` for public `JSONContent` type compatibility. The prior `0.10.2` (`release/v0.10.2`, commit `d37441a47fed5ada197ef690a911f6a4c8d8e50e`), `0.10.1` (`release/v0.10.1`, commit `0df3463934e971a26d9796bbc629d99b315f2cab`), and `0.10.0` (`release/v0.10.0`, commit `17c86c5667a3583b19f060896971506aa7f223e0`) releases remain immutable on GitHub Releases and GitHub Packages.

The prior 0.9.x contract line (`version/0.9`, latest qualified patch [release/v0.9.3](https://github.com/saerosoft/note-gui/releases/tag/release/v0.9.3) at `78fe988515293b845afc521849f2f882241c2cbd`, annotated tag object `0f3891b7acdb6c91c8f4b94525cd20ab4015e52a`) remains immutable on GitHub Releases and GitHub Packages.

The prior 0.8.x contract line (`@knowledge-engine/note-gui`, private repository consumption) remains immutable. Its qualified patch is [release/v0.8.3](https://github.com/saerosoft/note-gui/releases/tag/release/v0.8.3)
at `eb6f80843db21ea6878ecde9838ad277e12009b5`, with annotated tag object
`f7435ccc48cbeff92d1da54b6e8587c9ea78e968`. It updates affected dependencies within the
intended 0.8 protocol and retains the opaque-cursor and native-layout repairs.
Normal Make verification, 46 independent browser cases, five actual Draw.io cases,
strict extracted-package checks and additional sequence/math compatibility checks
pass. Its dependency audit reports zero known findings. All seven downloaded
assets match qualification and checksums. Consumer adoption remains separate.

The prior 0.8.2 cursor repair at `41595cfaacb762a8165046069ce09c78b6bf13b1`
retains tag object `2d581c52ccd52e8294cd9ae4cfda76b17b74d0ce`. The 0.8.1 native
layout repair at `07db42d5eff379cf2141e463c7f723c14ce185e1` retains tag object
`f24188816ecc86091a5400877604ceb90ac7eecc`. Their source, assets and evidence
remain available to consumers retaining those exact pins.

The original 0.8.0 annotated tag `a327c46c3c8ba92f81b6cb6bc911112eb9ae4749`
still resolves to `b9c1ae1d544194fe9dc0bfe5490992be79182cbe`. Preserve its assets
and source for consumers retaining that pin. Publishing a patch does not update
an existing consumer automatically.

- Increment MAJOR for a substantial redesign of the library's concept or
  responsibility, then reset MINOR and PATCH.
- Increment MINOR and reset PATCH for every public contract change, including
  additions, removed operations, limits, errors, defaults, timing and lifecycle
  guarantees. Compatibility across arbitrary minor versions is not promised.
- Increment PATCH only for defect repairs within the unchanged intended minor
  contract. Bring main-origin repairs forward to their version line, rerun its
  complete qualification and publish a new tag and assets.

The core/context/relations split and explicit host contract added to package
0.6 establish the 0.7.0 contract. Its line is `version/0.7` and its tag is
`release/v0.7.0`. Docmost's upstream `v0.7.0` tag is unrelated to this library release.
Upstream tag names are not retained in this fork; provenance records retain
their original names and exact commits.

The exact overrides in `pnpm-workspace.yaml` apply only to affected versions.
Nano ID 4 moves to 5 because its corrected release is on that line; the converter
uses its synchronous API. KaTeX 0.18 uses its public renderer API. Verify actual
Mermaid-to-Excalidraw conversion and mathematical rendering when changing these
resolutions, retain the existing Excalidraw patch, and regenerate matching source
and dependency notices. A clean dependency audit describes the advisories known
at that run; it is not a guarantee against future vulnerabilities.

## Consumer identity

For `0.9.0` and later, consume `@saerosoft/note-gui` exclusively through standard npm/pnpm dependency management (`package.json` and `pnpm-lock.yaml`) under its GitHub Packages identity (`https://npm.pkg.github.com`, configured with `@saerosoft:registry=https://npm.pkg.github.com`). While GitHub Packages refuses downloads, the package reaches consumers through the local pnpm store instead; see [Local installation while GitHub Packages is blocked](#local-installation-while-github-packages-is-blocked). Because `@saerosoft/note-gui` is imported as a package, its exact version is completely determined at import time by `package.json` and `pnpm-lock.yaml`. The published tarball contains `package.json`, `LICENSE`, `NOTICE`, `CONTRACT.md`, `OPERATIONS.md`, and the complete `dist/` tree (ES module entries, CSS, chunks, fonts, declarations, source offer, and notices).

Per KMS ecosystem integration standards (ADR 0012):
- Do **not** maintain, publish, or require static version, fingerprint, or manual checksum documents (`release.json`, `contract-identity.json`, `client-release.json`, `capabilities/releases.json`, `RELEASE_CHECKSUMS.txt`, `compatibility.json`, `producer-evidence.json`, `qualification.json`, `CONTRACT-SHA256SUMS`, `SHA256SUMS`, `*.lock.json`, `*.tgz.sha256`).
- Runtime service-to-service compatibility (for network-called HTTP/GraphQL servers only) is governed solely by Spring configuration (`application.yml` + `supplier-compatibility.properties` SemVer ranges + `SupplierVersionRange`), not by package-level static fingerprints.
- Retained integrity artifacts are strictly standard package lockfiles (`pnpm-lock.yaml`), runtime uploaded-file content SHA-256 (`NoteFile.checksum`), and AGPL corresponding-source archive self-integrity (`LICENSE`, `NOTICE`, `upstream-manifest.json`, `public/source.html`, `dist/source/note-gui-source.zip`, `dist/source/archive.json`, `dependency-notices/*`).

Hosts serving static browser assets copy the entire `dist/` tree from the installed package and load its stylesheet before mounting. The default asset base is `/note-gui/`; a different base requires a separately qualified build.

The prior 0.8.3 reproducible identity (`version/0.8`, tag `release/v0.8.3`, commit `eb6f80843db21ea6878ecde9838ad277e12009b5`) and `knowledge-engine-note-gui-0.8.3.tgz` release archive remain immutable for historical consumers.

Keep the matching corresponding-source archive, lockfile, patches, provenance,
AGPL license and dependency notices available with the delivered GUI. The public
archive covers this library. It does not declare a consuming product exempt from
its own source obligations. See [README.md](README.md#source-distribution).

## Qualification

Use Node.js 26 for release qualification, with pnpm 12.21.0, Python 3.11 or later
and GNU Make. Install frozen dependencies with `make bootstrap`. Keep logs and
generated qualification files under `.tmp/release/`. Keep credentials and local
host configuration outside published assets. Run `pnpm audit --json` against the frozen lockfile and retain
its result. When changing transitive overrides, verify their actual installed
graph and the affected conversion/rendering paths.

1. Update the `package.json` version, `CONTRACT.md`, and operational
   references on `main`. Review status, diff and history, then commit intended
   public files. In the release session, promote eligible main-origin commits
   into the receiving version branch; record their source SHAs. Implementation
   corrections must return to main first and be promoted again.
2. During development and before pushing, run `make verify-push` for the fast
   TypeScript + source-offer + unit/component gate without building `dist/` or
   launching browsers. On the exact clean release-branch result, run
   `make verify-full` (or its alias `make verify`). This runs the source-offer
   exclusion tests, all unit/component tests, TypeScript checks, a single shared
   declaration and production build with distribution verification,
   `make import-check` (a fresh package-name consumer with `skipLibCheck: false`
   and root/KMS/CSS export resolution), and `pnpm test:independent` against that
   same built `dist/`.
3. The `pnpm test:independent` Chromium suite (included in `make verify-full`,
   or runnable directly after `make build`) uses built assets and real
   revision-checked browser persistence without KMS or Vite. Its scenarios
   include reloads, comments/files, competing Web Locks writers, retained
   drafts, access revalidation, both named extensions, desktop/narrow layouts
   and configured diagram retention. Draw.io's remote protocol is an offline
   fixture; the optional extensions use deterministic fixtures around the real
   core store.
4. Pack with `npm pack --ignore-scripts --pack-destination .tmp/release --json`.
   Inspect the actual tarball, compare every shipped distribution file and every
   public source-archive file with the qualified commit/build, and exercise the
   packed exports from a fresh external consumer. Exclude all KMS/private
   configuration, environment files, temporary files and unrelated applications.
5. Publish the qualified `@saerosoft/note-gui` package to GitHub Packages npm
   (`https://npm.pkg.github.com`), unless publishing is suspended (see
   [Local installation while GitHub Packages is blocked](#local-installation-while-github-packages-is-blocked)),
   and attach the corresponding AGPL source archive
   (`dist/source/note-gui-source.zip` and `dist/source/archive.json`) to the
   GitHub release as needed. Do not maintain or publish static `release.json`,
   `qualification.json`, `CONTRACT-SHA256SUMS`, or manual `SHA256SUMS` fingerprint
   files; package version identity comes from `package.json` and the SemVer
   `release/vMAJOR.MINOR.PATCH` tag, while AGPL source-archive integrity remains
   in `dist/source/archive.json`.

The independent browser gate qualifies this public library and example. Product
Next.js `/notes/` adoption, backend compatibility and product visual acceptance
remain separate checks owned by the consumer.

## Local installation while GitHub Packages is blocked

Since 2026-12-18 the `saerosoft` organisation's GitHub billing limit is used up.
GitHub Packages still answers registry metadata, but refuses every package
download with HTTP 403 ("Account has reached its billing limit"), and publishing
must be assumed blocked. GitHub Actions do not run (this repository has no
workflows or Jenkinsfile; releases are published by hand). Builds only succeed
with what local caches already hold.

`make install` (alias of `make install-npm`) packs the declared version and puts
it into the pnpm store of the machine it runs on:

1. If the store already holds `@saerosoft/note-gui@<version>`, it reports
   "already installed" and stops.
2. If the registry metadata lists that version as released (or a
   `release/v<version>` tag exists, or the registry cannot be asked), it refuses:
   a rebuild of HEAD has other bytes than the release. Bump the version first.
   A registry-identical tarball recovered from another cache can be seeded with
   `TARBALL=<path>`; its sha512 must equal the registry `dist.integrity`.
3. Otherwise it runs `pnpm build`, packs with
   `npm pack --ignore-scripts --pack-destination .tmp/release` and keeps that
   tarball. A later registry publish must upload this same file
   (`npm publish .tmp/release/saerosoft-note-gui-<version>.tgz`), not a rebuild.
4. pnpm only accepts a store entry that arrived through a registry fetch, so
   `scripts/local-registry.mjs` serves the tarball once on `127.0.0.1` to a
   scratch project that installs it into the store.
5. It prints the version, the sha512 `integrity`, the sha1, the git SHA with
   clean/dirty state, and the consumer lockfile entry.

`FORCE=1` overrides steps 1 and 2. Same version means same bytes: changed
content needs a new version, not `FORCE=1`. Overridable locations:
`PNPM_STORE_DIR` (default: the store pnpm uses for this repository's disk,
currently `/mnt/storage/.pnpm-store`, shared by projects on the same disk) and
`PACK_DIR` (default `.tmp/release`). Run `make bootstrap` first; the build needs
the installed dependencies. Plain-npm consumers do not exist, so the npm cache is
not filled.

Consumers keep the registry form in `pnpm-lock.yaml`, using the printed values:

```yaml
'@saerosoft/note-gui@<version>':
  resolution: {integrity: <sha512>, tarball: https://npm.pkg.github.com/download/@saerosoft/note-gui/<version>/<sha1>}
```

and install with `pnpm install --frozen-lockfile --trust-lockfile` against the
same store. `--trust-lockfile` is required because lockfile verification against
registry metadata fails for a version the registry does not hold. A `file:`
dependency does not satisfy a registry-form lockfile entry. Builders that mount
their own store (for example a Docker volume) need `make install` with
`PNPM_STORE_DIR` pointing at that store.

Never prune or delete a pnpm store (`pnpm store prune`, removing store
directories or builder volumes) while the limit lasts: cached packages cannot be
downloaded again.

When billing is restored, publish each locally installed version from its kept
tarball so registry and store hold the same bytes, verify
`npm view @saerosoft/note-gui@<version> dist.integrity` equals the printed
integrity, then let consumers drop `--trust-lockfile`.

## Publication and patch recovery

Before creating or pushing anything, inspect remote `main`, the intended
version branch/tag and the GitHub release. An unexpected existing identity or
non-fast-forward rejection stops publication for review. Never force-push,
rewrite a published tag, overwrite a release asset or delete unrelated refs.

Create a new version line from an eligible main snapshot or advance its existing
line only with reviewed main-origin changes. Qualify that result before tagging.
Publish main development and the intended release refs separately, never in the
reverse direction, then create the GitHub release with
`gh release create --verify-tag`. For repositories whose SSH key is read-only,
use direct HTTPS and the `gh auth git-credential` helper through command-local
Git options; do not modify global or repository Git configuration or bypass hooks.
Verify remote peeled refs, the published npm package on GitHub Packages, and the AGPL source archive (`dist/source/archive.json`) after publication.

If publication is interrupted, inspect the existing refs and assets before
resuming. Keep any published identity immutable. A source defect needs a new
qualified patch within the same contract, or a new minor/major for a changed
contract. Consumers can revert to a prior published package version through their
package manager; they must retain the corresponding assets and source offer.
