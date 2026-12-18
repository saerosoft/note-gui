// Throwaway single-package npm registry. It serves one packed tarball so pnpm can fetch it
// through a registry request and store it under its registry identity.
// Usage: node local-registry.mjs <tgz> <package.json>
// Prints one JSON line {name, version, integrity, shasum, port} once listening.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";

const [, , tgz, manifestPath] = process.argv;
const bytes = fs.readFileSync(tgz);
const integrity = `sha512-${crypto.createHash("sha512").update(bytes).digest("base64")}`;
const shasum = crypto.createHash("sha1").update(bytes).digest("hex");
const pkg = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
// A fixed old publish time keeps pnpm's minimum-release-age policy from rejecting the version.
const published = "2026-01-01T00:00:00.000Z";

const server = http.createServer((request, response) => {
  const url = decodeURIComponent(request.url ?? "");
  if (url.startsWith("/download/")) {
    response.writeHead(200, { "content-type": "application/octet-stream" });
    response.end(bytes);
  } else if (url === `/${pkg.name}`) {
    const { port } = server.address();
    const tarball = `http://127.0.0.1:${port}/download/${pkg.name}/${pkg.version}/${shasum}`;
    const document = {
      name: pkg.name,
      "dist-tags": { latest: pkg.version },
      time: { created: published, modified: published, [pkg.version]: published },
      versions: {
        [pkg.version]: {
          name: pkg.name,
          version: pkg.version,
          dependencies: pkg.dependencies,
          peerDependencies: pkg.peerDependencies,
          engines: pkg.engines,
          dist: { integrity, shasum, tarball },
        },
      },
    };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify(document));
  } else {
    response.writeHead(404, { "content-type": "application/json" });
    response.end("{}");
  }
});

server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  console.log(JSON.stringify({ name: pkg.name, version: pkg.version, integrity, shasum, port }));
});
