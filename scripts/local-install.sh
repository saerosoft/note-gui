#!/usr/bin/env bash
# Builds and packs @saerosoft/note-gui at the version declared in package.json and seeds the
# pnpm store with it under its registry identity, so consumers whose lockfile points at
# https://npm.pkg.github.com resolve it without downloading from GitHub Packages.
#
# pnpm only accepts a store entry that came through a registry fetch, so the tarball is
# served once by a throwaway local registry (scripts/local-registry.mjs) to a scratch project.
#
# Environment:
#   PNPM            pnpm command (default: pnpm)
#   PNPM_STORE_DIR  target store directory (default: the store pnpm uses for this repository's
#                   filesystem, which is the one sibling projects on the same disk use)
#   PACK_DIR        directory that keeps the packed tarball (default: .tmp/release)
#   TARBALL         seed this .tgz instead of building, for example a registry-identical copy
#                   recovered from another cache; it must match the registry integrity
#   FORCE=1         install even if the version is already in the store or already released
#                   (a released version rebuilt from HEAD has other bytes than the release)
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$root"

pnpm_cmd=${PNPM:-pnpm}
pack_dir=$(realpath -m "${PACK_DIR:-.tmp/release}")
force=${FORCE:-}
if [ -n "${PNPM_STORE_DIR:-}" ]; then
  store_dir=$(realpath -m "$PNPM_STORE_DIR")
else
  store_dir=$(dirname "$("$pnpm_cmd" store path)")
fi

name=$(node -p 'require("./package.json").name')
version=$(node -p 'require("./package.json").version')
tarball="$pack_dir/saerosoft-note-gui-$version.tgz"
info="$pack_dir/saerosoft-note-gui-$version.local-install.json"
store_path=$("$pnpm_cmd" store path --store-dir "$store_dir")

# Prints the integrities the store index holds for name@version, one per line.
store_integrities() {
  node --no-warnings --input-type=module -e '
    import fs from "node:fs";
    import { DatabaseSync } from "node:sqlite";
    const [db, id] = process.argv.slice(1);
    if (!fs.existsSync(db)) process.exit(0);
    const rows = new DatabaseSync(db, { readOnly: true })
      .prepare("SELECT key FROM package_index WHERE key LIKE ?").all(`%\t${id}`);
    for (const { key } of rows) if (key.endsWith(`\t${id}`)) console.log(key.split("\t")[0]);
  ' "$store_path/index.db" "$name@$version"
}

existing=$(store_integrities)
if [ -n "$existing" ] && [ "$force" != "1" ]; then
  printf 'already installed: %s@%s in %s\n' "$name" "$version" "$store_path"
  printf '  integrity %s\n' $existing
  printf 'Skipped. Same version means same bytes; changed content needs a new version (FORCE=1 overrides).\n'
  exit 0
fi

mkdir -p .tmp/local-install
work=$(mktemp -d "$root/.tmp/local-install/run.XXXXXX")
registry_pid=
cleanup() {
  [ -z "$registry_pid" ] || kill "$registry_pid" 2>/dev/null || true
  rm -rf "$work"
}
trap cleanup EXIT

sha512_of() {
  node -e 'const c = require("node:crypto"), f = require("node:fs");
    console.log("sha512-" + c.createHash("sha512").update(f.readFileSync(process.argv[1])).digest("base64"))' "$1"
}

# Registry metadata still answers while artifact downloads are refused, so it tells
# whether this version was already released.
registry_url=$(node -p 'require("./package.json").publishConfig.registry')
released_integrity=
if released_integrity=$(npm view "$name@$version" dist.integrity --registry "$registry_url" 2>"$work/view.err") \
  && [ -n "$released_integrity" ]; then
  release_state=released
elif grep -q E404 "$work/view.err"; then
  release_state=unreleased
elif git rev-parse -q --verify "refs/tags/release/v$version" >/dev/null; then
  release_state=released
else
  release_state=unknown
fi

if [ -n "${TARBALL:-}" ]; then
  tarball=$(realpath "$TARBALL")
  tar -xzf "$tarball" -C "$work" package/package.json
  node -e 'const p = require(process.argv[1]);
    if (`${p.name}@${p.version}` !== process.argv[2]) { console.error(`TARBALL holds ${p.name}@${p.version}, not ${process.argv[2]}`); process.exit(1); }' \
    "$work/package/package.json" "$name@$version"
  given_integrity=$(sha512_of "$tarball")
  if [ "$force" != "1" ] && { [ "$release_state" = unknown ] \
    || { [ -n "$released_integrity" ] && [ "$given_integrity" != "$released_integrity" ]; }; }; then
    printf 'refused: TARBALL %s is not confirmed registry-identical for %s@%s\n' "$tarball" "$name" "$version" >&2
    printf '  registry %s, tarball %s (FORCE=1 overrides)\n' "${released_integrity:-unknown}" "$given_integrity" >&2
    exit 1
  fi
  info=
elif [ "$release_state" != unreleased ] && [ "$force" != "1" ]; then
  if [ "$release_state" = released ]; then
    printf 'refused: %s@%s is already released (registry integrity %s).\n' "$name" "$version" "${released_integrity:-unknown}" >&2
    printf '  A rebuild from HEAD has other bytes than the release: bump the version first,\n' >&2
    printf '  or seed a registry-identical copy with TARBALL=<path>. FORCE=1 overrides.\n' >&2
  else
    printf 'refused: could not confirm with %s that %s@%s is unreleased:\n' "$registry_url" "$name" "$version" >&2
    sed -n '1,3p' "$work/view.err" >&2
    printf '  Fix registry access (npm auth for %s) or set FORCE=1.\n' "$registry_url" >&2
  fi
  exit 1
elif [ -f "$tarball" ] && [ "$force" != "1" ]; then
  printf 'Reusing packed tarball %s\n' "$tarball"
else
  git_sha=$(git rev-parse HEAD)
  git_dirty=false
  [ -z "$(git status --porcelain)" ] || git_dirty=true
  "$pnpm_cmd" build
  rm -f "$tarball"
  mkdir -p "$pack_dir"
  npm pack --ignore-scripts --pack-destination "$pack_dir" --json >/dev/null
  node -e '
    const fs = require("node:fs");
    const [out, sha, dirty] = process.argv.slice(1);
    fs.writeFileSync(out, JSON.stringify({ gitSha: sha, dirty: dirty === "true", packedAt: new Date().toISOString() }, null, 2) + "\n");
  ' "$info" "$git_sha" "$git_dirty"
fi

rm -rf "$work/package"
tar -xzf "$tarball" -C "$work" package/package.json
node scripts/local-registry.mjs "$tarball" "$work/package/package.json" >"$work/registry.out" &
registry_pid=$!
for _ in $(seq 1 50); do [ -s "$work/registry.out" ] && break; sleep 0.1; done
registry=$(cat "$work/registry.out")
port=$(node -p 'JSON.parse(process.argv[1]).port' "$registry")
integrity=$(node -p 'JSON.parse(process.argv[1]).integrity' "$registry")
shasum=$(node -p 'JSON.parse(process.argv[1]).shasum' "$registry")

mkdir "$work/seed"
printf '@saerosoft:registry=http://127.0.0.1:%s/\n' "$port" >"$work/seed/.npmrc"
printf '{"name":"note-gui-local-install-seed","private":true,"dependencies":{"%s":"%s"}}\n' \
  "$name" "$version" >"$work/seed/package.json"
(cd "$work/seed" && "$pnpm_cmd" install --ignore-workspace --prefer-offline \
  --cache-dir "$work/cache" --store-dir "$store_dir" >"$work/seed.log" 2>&1) || {
  cat "$work/seed.log" >&2
  exit 1
}

if ! store_integrities | grep -qxF "$integrity"; then
  printf 'Store %s has no %s@%s entry with %s after seeding\n' "$store_path" "$name" "$version" "$integrity" >&2
  exit 1
fi

printf 'installed: %s@%s\n' "$name" "$version"
printf '  store     %s\n' "$store_path"
printf '  tarball   %s\n' "$tarball"
printf '  integrity %s\n' "$integrity"
printf '  sha1      %s\n' "$shasum"
[ ! -f "$info" ] || node -e '
  const i = require(process.argv[1]);
  console.log(`  git       ${i.gitSha} (${i.dirty ? "dirty" : "clean"} tree, packed ${i.packedAt})`);
' "$info"
printf 'Consumer pnpm-lock.yaml entry (install with --frozen-lockfile --trust-lockfile):\n'
printf "  '%s@%s':\n" "$name" "$version"
printf '    resolution: {integrity: %s, tarball: https://npm.pkg.github.com/download/%s/%s/%s}\n' \
  "$integrity" "$name" "$version" "$shasum"
