import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Plugin } from 'vite';

const apiOrigin = process.env.NOTE_GUI_API_ORIGIN || 'http://127.0.0.1:9086';
const apiUrl = new URL(apiOrigin);
if (!['http:', 'https:'].includes(apiUrl.protocol) || apiUrl.origin !== apiOrigin) throw new Error('NOTE_GUI_API_ORIGIN must be an HTTP(S) origin without credentials, a path or query.');

const webPort = process.env.NOTE_GUI_WEB_PORT ?? process.env.FRONTEND_WEB_PORT ?? '9088';
if (!/^[1-9]\d{0,4}$/.test(webPort) || Number(webPort) > 65535) throw new Error('NOTE_GUI_WEB_PORT or FRONTEND_WEB_PORT must be a port from 1 to 65535.');

function excalidrawFonts(): Plugin {
  const fonts = fileURLToPath(new URL('./node_modules/@excalidraw/excalidraw/dist/prod/fonts', import.meta.url));
  return { name: 'pinned-excalidraw-fonts', apply: 'build', async generateBundle() {
    const emit = async (directory: string) => {
      for (const item of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, item.name);
        if (item.isDirectory()) await emit(path);
        else if (item.isFile()) this.emitFile({ type: 'asset', fileName: `excalidraw/fonts/${relative(fonts, path).split('\\').join('/')}`, source: await readFile(path) });
      }
    };
    await emit(fonts);
  } };
}

/** Every supported browser reads woff2; the older copies of the formula fonts would only make the stylesheet larger. */
function formulaFonts(): Plugin {
  return { name: 'formula-fonts', enforce: 'pre', transform(code, id) {
    if (/katex[^?]*\.css/.test(id)) return { code: code.replace(/,url\([^)]+\.(?:woff|ttf)\) format\("(?:woff|truetype)"\)/g, ''), map: null };
  } };
}

export default defineConfig({
  base: process.env.NOTE_GUI_BASE_PATH || '/',
  plugins: [react(), excalidrawFonts(), formulaFonts()],
  define: { 'import.meta.env.VITE_WEB_PORT': JSON.stringify(webPort) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src/vendor/docmost/client', import.meta.url)), '@knowledge': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    allowedHosts: [process.env.PUBLIC_WEB_URL, process.env.NOTE_GUI_PUBLIC_ORIGIN].filter(Boolean).map(origin => new URL(origin!).hostname),
    host: '127.0.0.1', port: 9090, strictPort: true,
    watch: { ignored: ['**/.tmp/**', '**/public/source/**'] },
    proxy: { '/graphql': apiOrigin, '/api': apiOrigin },
  },
  build: { sourcemap: true },
  test: {
    maxWorkers: Math.max(1, Number.parseInt(process.env.VITEST_MAX_WORKERS ?? '', 10) || 2),
    exclude: [...configDefaults.exclude, 'e2e/**', '.tmp/**'],
    setupFiles: ['./src/test/browserLayout.ts'],
    server: { deps: { inline: [/@excalidraw\//, /roughjs/] } },
  },
});
