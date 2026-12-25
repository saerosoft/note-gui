import { test, expect, type Page } from '@playwright/test';
import type { NoteCoreApi } from '../src/model';
import type { MountedNoteGui, NoteColorScheme, NoteHost } from '../src/host';
import type { NoteAccessController } from '../src/access';

declare global {
  interface Window {
    noteExample: {
      api: NoteCoreApi;
      access: NoteAccessController;
      host: NoteHost;
      mounted: MountedNoteGui;
    };
  }
}

interface ContrastEntry {
  block: string;
  role: string;
  text: string;
  fg: string;
  bg: string;
  ratio: number;
}

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAAWklEQVR42u3PQQ0AAAACIBD/p3bCAxR8bWZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZmZm5g8BfwABqL8c1AAAAABJRU5ErkJggg==';

async function seedAllBlocksNote(page: Page) {
  return page.evaluate(async (pngBase64: string) => {
    const api = window.noteExample.api;
    const note = await api.create({
      spaceId: 'local',
      title: '모든 블록 대비 검증 노트',
      parentId: null,
      visibility: 'SPACE',
      idempotencyKey: `contrast-note-${crypto.randomUUID()}`,
    });

    const uploadText = (name: string, content: string, mime = 'text/plain') =>
      api.upload(note.id, new File([content], name, { type: mime }));

    const mermaidFile = await uploadText('diagram.mmd', 'graph TD\n  A[Start] --> B[Done]');
    const brokenMermaidFile = await uploadText('broken.mmd', 'graph TD\n  A[ -->');
    const excalidrawFile = await uploadText(
      'drawing.excalidraw',
      JSON.stringify({
        type: 'excalidraw',
        version: 2,
        elements: [{
          id: 'rect-1', type: 'rectangle', x: 10, y: 10, width: 120, height: 60, angle: 0,
          strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid',
          strokeWidth: 2, strokeStyle: 'solid', roughness: 1, opacity: 100,
          groupIds: [], frameId: null, roundness: null, seed: 1, version: 1, versionNonce: 1,
          isDeleted: false, boundElements: null, updated: 1, link: null, locked: false,
        }],
        appState: { viewBackgroundColor: '#ffffff' },
        files: {},
      }),
      'application/json',
    );
    const drawioFile = await uploadText(
      'diagram.drawio',
      '<mxfile><diagram name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="n1" value="API" vertex="1" parent="1"><mxGeometry x="20" y="20" width="120" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>',
      'application/xml',
    );
    const attachmentFile = await uploadText('spec-notes.pdf', '%PDF-1.4\n1 0 obj\n<<>>\nendobj\n', 'application/pdf');
    const pngBytes = Uint8Array.from(atob(pngBase64), ch => ch.charCodeAt(0));
    const pictureFile = await api.upload(note.id, new File([pngBytes], 'diagram-preview.png', { type: 'image/png' }));

    await api.save(note.id, {
      title: '모든 블록 대비 검증 노트',
      expectedRevision: note.revision,
      idempotencyKey: `contrast-save-${crypto.randomUUID()}`,
      bodyJson: {
        type: 'doc',
        content: [
          { type: 'mermaid', attrs: { fileId: mermaidFile.attachmentId, source: 'graph TD\n  A[Start] --> B[Done]' } },
          { type: 'mermaid', attrs: { fileId: brokenMermaidFile.attachmentId, source: 'graph TD\n  A[ -->' } },
          { type: 'excalidraw', attrs: { fileId: excalidrawFile.attachmentId } },
          { type: 'drawio', attrs: { fileId: drawioFile.attachmentId } },
          { type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: 'const contrast = 4.5;\n// comment' }] },
          {
            type: 'table',
            content: [
              { type: 'tableRow', content: [
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '항목' }] }] },
                { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: '상태' }] }] },
              ] },
              { type: 'tableRow', content: [
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '대비 검증' }] }] },
                { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '정상' }] }] },
              ] },
            ],
          },
          { type: 'attachment', attrs: { fileId: attachmentFile.attachmentId, title: 'spec-notes.pdf' } },
          { type: 'image', attrs: { fileId: pictureFile.attachmentId, alt: '샘플 이미지', title: 'diagram-preview.png', size: 'medium' } },
          { type: 'callout', attrs: { type: 'info' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '안내 콜아웃 본문' }] }] },
          { type: 'callout', attrs: { type: 'note' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '메모 콜아웃 본문' }] }] },
          { type: 'callout', attrs: { type: 'success' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '성공 콜아웃 본문' }] }] },
          { type: 'callout', attrs: { type: 'warning' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '주의 콜아웃 본문' }] }] },
          { type: 'callout', attrs: { type: 'danger' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '위험 콜아웃 본문' }] }] },
          { type: 'callout', attrs: { type: 'default' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: '기본 콜아웃 본문' }] }] },
          { type: 'blockMath', attrs: { latex: 'E = mc^2' } },
          { type: 'paragraph', content: [{ type: 'text', text: '인라인 수식: ' }, { type: 'inlineMath', attrs: { latex: 'a^2 + b^2 = c^2' } }] },
        ],
      },
    });
    return note.id;
  }, PNG_BASE64);
}

async function mountDocumentChrome(page: Page, noteId: string, colorScheme: NoteColorScheme) {
  await page.evaluate(async ({ noteId, colorScheme }) => {
    const entry = '/note-gui/note-gui.js';
    const gui: typeof import('../src/index') = await import(entry);
    const { api, access, host, mounted } = window.noteExample;
    mounted.unmount();

    const container = document.getElementById('notes')!;
    container.innerHTML = '';
    // Apply the exact CSS tokens the knowledge-engine host provides in light and dark themes.
    const tokens = colorScheme === 'dark'
      ? {
          '--note-canvas': '#0d0f12',
          '--note-panel': '#12151a',
          '--note-surface': '#15181e',
          '--note-hover': '#1c2028',
          '--note-ink': '#f3f4f6',
          '--note-ink-soft': '#cdd4de',
          '--note-muted': '#9ca3af',
          '--note-line': '#262b33',
          '--note-line-strong': '#3b4250',
          '--note-primary': '#f3f4f6',
          '--note-primary-ink': '#0d0f12',
          '--note-accent': '#60a5fa',
          '--note-accent-soft': '#13223b',
          '--note-error': '#f87171',
          '--note-warning-soft': '#2a210d',
          '--note-scrim': '#00000099',
        }
      : {
          '--note-canvas': '#ffffff',
          '--note-panel': '#fafafa',
          '--note-surface': '#ffffff',
          '--note-hover': '#f2f2f2',
          '--note-ink': '#0a0a0a',
          '--note-ink-soft': '#3d3d3d',
          '--note-muted': '#636363',
          '--note-line': '#e5e5e5',
          '--note-line-strong': '#d4d4d4',
          '--note-primary': '#171717',
          '--note-primary-ink': '#fafafa',
          '--note-accent': '#155dfc',
          '--note-accent-soft': '#e8effe',
          '--note-error': '#c81e1e',
          '--note-warning-soft': '#fdf6e3',
          '--note-scrim': '#00000029',
        };
    for (const [k, v] of Object.entries(tokens)) container.style.setProperty(k, v);
    container.style.background = tokens['--note-canvas'];
    container.style.height = '100vh';
    document.body.style.margin = '0';
    document.body.style.background = tokens['--note-canvas'];

    const nextMounted = gui.mountNoteCoreGui(container, {
      api,
      host,
      location: { spaceId: 'local', noteId },
      onLocationChange: () => {},
      appearance: { colorScheme, chrome: 'document' },
    });
    window.noteExample = { api, access, host, mounted: nextMounted };
  }, { noteId, colorScheme });
}

async function measureControlsInContainers(
  page: Page,
  targets: Array<{ block: string; selector: string }>,
  fallbackBg: [number, number, number],
): Promise<{ checked: ContrastEntry[]; violations: ContrastEntry[] }> {
  return page.evaluate(({ targets, fallbackBg }) => {
    type RGBA = [number, number, number, number];
    function parseColor(value: string): RGBA | null {
      const m = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i);
      if (!m) return null;
      const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4]);
      return [Number(m[1]), Number(m[2]), Number(m[3]), a];
    }
    function composite(fg: RGBA, bg: RGBA): RGBA {
      const a = fg[3] + bg[3] * (1 - fg[3]);
      if (a === 0) return [0, 0, 0, 0];
      return [
        (fg[0] * fg[3] + bg[0] * bg[3] * (1 - fg[3])) / a,
        (fg[1] * fg[3] + bg[1] * bg[3] * (1 - fg[3])) / a,
        (fg[2] * fg[3] + bg[2] * bg[3] * (1 - fg[3])) / a,
        a,
      ];
    }
    function luminance([r, g, b]: RGBA): number {
      const lin = (c: number) => {
        const v = c / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    }
    function contrast(fg: RGBA, bg: RGBA): number {
      const eff = fg[3] < 1 ? composite(fg, bg) : fg;
      const l1 = luminance(eff);
      const l2 = luminance(bg);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function effectiveBackground(el: Element): RGBA {
      const layers: RGBA[] = [];
      for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        const style = getComputedStyle(cur);
        const bg = parseColor(style.backgroundColor);
        const op = Number(style.opacity);
        if (bg && bg[3] > 0) layers.push([bg[0], bg[1], bg[2], bg[3] * (Number.isFinite(op) ? op : 1)]);
      }
      let result: RGBA = [fallbackBg[0], fallbackBg[1], fallbackBg[2], 1];
      for (let i = layers.length - 1; i >= 0; i--) result = composite(layers[i], result);
      return result;
    }
    function effectiveOpacity(el: Element): number {
      let op = 1;
      for (let cur: Element | null = el; cur; cur = cur.parentElement) {
        const v = Number(getComputedStyle(cur).opacity);
        if (Number.isFinite(v)) op *= v;
      }
      return op;
    }
    function isHidden(el: HTMLElement): boolean {
      for (let cur: HTMLElement | null = el; cur; cur = cur.parentElement) {
        const s = getComputedStyle(cur);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return true;
        if (cur.hasAttribute('disabled') || cur.getAttribute('aria-disabled') === 'true' || cur.hasAttribute('data-disabled')) return true;
      }
      const r = el.getBoundingClientRect();
      return r.width <= 1 || r.height <= 1;
    }

    const checked: ContrastEntry[] = [];
    const violations: ContrastEntry[] = [];

    for (const { block, selector } of targets) {
      const containers = Array.from(document.querySelectorAll(selector));
      const seen = new Set<HTMLElement>();
      for (const container of containers) {
        // Check all buttons, icon buttons, links, inputs, alerts, labels, headings, cells, and visible text elements inside this block.
        const candidates = Array.from(container.querySelectorAll<HTMLElement>(
          'button, a, input, select, textarea, label, strong, th, td, p, span, code, [role="button"], [role="alert"], [role="status"]',
        ));
        for (const el of candidates) {
          if (seen.has(el)) continue;
          seen.add(el);
          if (isHidden(el)) continue;
          // Skip KaTeX internal invisible accessibility / mathml spans
          if (el.closest('.katex-mathml, .sr-only')) continue;
          // Only inspect leaf text elements, buttons/links with icons or text, and form controls
          const isControl = el.matches('button, a, input, select, textarea, [role="button"]');
          const directText = Array.from(el.childNodes)
            .filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent?.trim() ?? '')
            .join(' ')
            .trim();
          const hasIcon = Boolean(el.querySelector('svg'));
          const inputValue = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? (el.value || el.placeholder) : '';
          if (!isControl && !directText) continue;
          if (isControl && !directText && !hasIcon && !inputValue && !el.textContent?.trim()) continue;
          // Skip image wrapper buttons whose only visible child is an <img>
          if (el.matches('button') && !directText && !el.textContent?.trim() && !hasIcon) continue;

          const style = getComputedStyle(el);
          const rawFg = parseColor(style.color);
          if (!rawFg || rawFg[3] === 0) continue;
          const op = effectiveOpacity(el);
          const fg: RGBA = [rawFg[0], rawFg[1], rawFg[2], rawFg[3] * op];
          const bg = effectiveBackground(el);
          const ratio = Number(contrast(fg, bg).toFixed(2));
          const label = (directText || el.getAttribute('aria-label') || inputValue || el.textContent?.trim() || el.tagName).slice(0, 60);
          const entry: ContrastEntry = {
            block,
            role: el.tagName.toLowerCase(),
            text: label,
            fg: style.color,
            bg: `rgb(${Math.round(bg[0])}, ${Math.round(bg[1])}, ${Math.round(bg[2])})`,
            ratio,
          };
          checked.push(entry);
          if (ratio < 4.5) violations.push(entry);
        }
      }
    }
    return { checked, violations };
  }, { targets, fallbackBg });
}

test('every button and label across all 9 block types meets >= 4.5:1 contrast in light and dark themes', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForFunction(() => !!window.noteExample);
  const noteId = await seedAllBlocksNote(page);

  for (const scheme of ['light', 'dark'] as const) {
    await mountDocumentChrome(page, noteId, scheme);
    const body = page.getByRole('textbox', { name: '노트 본문', exact: true });
    await expect(body).toBeVisible();

    // Wait for Mermaid, Excalidraw, Draw.io, Attachment, Image, and Formula blocks to finish loading.
    const mermaidEditBtn = page.getByRole('button', { name: '원본 편집', exact: true }).first();
    await expect(mermaidEditBtn).toBeEnabled({ timeout: 15000 });
    await expect(page.locator('.node-mermaid [role="alert"]')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: '드로잉 편집', exact: true })).toBeEnabled({ timeout: 15000 });
    await expect(page.getByRole('button', { name: '다이어그램 편집', exact: true })).toBeEnabled({ timeout: 15000 });
    await expect(page.locator('.node-image img')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('.node-attachment')).toContainText('spec-notes.pdf', { timeout: 15000 });
    await expect(page.locator('.node-blockMath .katex')).toBeVisible({ timeout: 15000 });

    const fallbackBg: [number, number, number] = scheme === 'dark' ? [13, 15, 18] : [255, 255, 255];

    // Measure blocks that are always visible first (mermaid, code, table, file, callout, formula).
    const baseAudit = await measureControlsInContainers(page, [
      { block: 'mermaid', selector: '.node-mermaid' },
      { block: 'code', selector: '.node-codeBlock' },
      { block: 'table', selector: '.tableWrapper' },
      { block: 'file', selector: '.node-attachment' },
      { block: 'callout', selector: '.node-callout' },
      { block: 'formula', selector: '.node-blockMath, .node-inlineMath' },
    ], fallbackBg);

    // Hover Excalidraw card and wait for its drawing-tools overlay transition to finish (opacity === 1).
    const excalidrawCard = page.locator('.node-excalidraw .mantine-Card-root');
    await excalidrawCard.scrollIntoViewIfNeeded();
    await excalidrawCard.hover();
    await expect.poll(async () => page.locator('.node-excalidraw .note-drawing-tools').evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const excalidrawAudit = await measureControlsInContainers(page, [{ block: 'excalidraw', selector: '.node-excalidraw' }], fallbackBg);

    // Hover Draw.io card and wait for its drawing-tools overlay to reach full opacity.
    const drawioCard = page.locator('.node-drawio .mantine-Card-root');
    await drawioCard.scrollIntoViewIfNeeded();
    await drawioCard.hover();
    await expect.poll(async () => page.locator('.node-drawio .note-drawing-tools').evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const drawioAudit = await measureControlsInContainers(page, [{ block: 'drawio', selector: '.node-drawio' }], fallbackBg);

    // Click image to reveal its size toolbar and measure all picture controls.
    await page.locator('.node-image button').first().scrollIntoViewIfNeeded();
    await page.locator('.node-image button').first().click();
    await expect(page.getByRole('toolbar', { name: '이미지 크기', exact: true })).toBeVisible();
    const pictureAudit = await measureControlsInContainers(page, [{ block: 'picture', selector: '.node-image' }], fallbackBg);

    const inlineAudit = {
      checked: [...baseAudit.checked, ...excalidrawAudit.checked, ...drawioAudit.checked, ...pictureAudit.checked],
      violations: [...baseAudit.violations, ...excalidrawAudit.violations, ...drawioAudit.violations, ...pictureAudit.violations],
    };

    // Ensure every single one of the 9 block types was actually measured.
    const measuredBlocks = new Set(inlineAudit.checked.map(entry => entry.block));
    for (const expectedBlock of ['mermaid', 'excalidraw', 'drawio', 'code', 'table', 'file', 'picture', 'callout', 'formula']) {
      expect(measuredBlocks.has(expectedBlock), `${scheme}: expected block "${expectedBlock}" to be measured`).toBe(true);
    }
    expect(inlineAudit.violations, `${scheme} inline block contrast violations:\n${JSON.stringify(inlineAudit.violations, null, 2)}`).toEqual([]);

    // Close image toolbar and check Table BubbleMenu controls.
    await page.keyboard.press('Escape');
    await page.locator('.tableWrapper td').first().scrollIntoViewIfNeeded();
    await page.locator('.tableWrapper td').first().click();
    const tableMenuBtn = page.getByRole('button', { name: '왼쪽 열 추가', exact: true });
    await expect(tableMenuBtn).toBeVisible();
    const tableMenuAudit = await measureControlsInContainers(page, [
      { block: 'table-menu', selector: '[class*="toolbar"]:has(button[aria-label="왼쪽 열 추가"])' },
    ], fallbackBg);
    expect(tableMenuAudit.checked.length).toBeGreaterThan(0);
    expect(tableMenuAudit.violations, `${scheme} table menu contrast violations:\n${JSON.stringify(tableMenuAudit.violations, null, 2)}`).toEqual([]);

    // Open Formula popover and verify its buttons (취소, 완료) and label (LaTeX 원문).
    await page.locator('.node-blockMath [role="button"]').scrollIntoViewIfNeeded();
    await page.locator('.node-blockMath [role="button"]').click();
    await expect(page.getByRole('button', { name: '완료', exact: true })).toBeVisible();
    await expect.poll(async () => page.locator('.mantine-Popover-dropdown[role="dialog"]').evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const formulaAudit = await measureControlsInContainers(page, [
      { block: 'formula-popover', selector: '.mantine-Popover-dropdown[role="dialog"]' },
    ], fallbackBg);
    expect(formulaAudit.checked.length).toBeGreaterThan(0);
    expect(formulaAudit.violations, `${scheme} formula popover contrast violations:\n${JSON.stringify(formulaAudit.violations, null, 2)}`).toEqual([]);
    await page.keyboard.press('Escape');

    // Open Mermaid modal and verify its buttons (취소, 저장) and label (Mermaid 원본).
    await mermaidEditBtn.scrollIntoViewIfNeeded();
    await mermaidEditBtn.click();
    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeVisible();
    await expect.poll(async () => page.locator('.mantine-Modal-content').filter({ visible: true }).first().evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const mermaidModalAudit = await measureControlsInContainers(page, [
      { block: 'mermaid-modal', selector: '.mantine-Modal-content' },
    ], fallbackBg);
    expect(mermaidModalAudit.checked.length).toBeGreaterThan(0);
    expect(mermaidModalAudit.violations, `${scheme} mermaid modal contrast violations:\n${JSON.stringify(mermaidModalAudit.violations, null, 2)}`).toEqual([]);
    await page.keyboard.press('Escape');

    // Open Excalidraw modal and verify its header/toolbar buttons (취소, 저장).
    await excalidrawCard.scrollIntoViewIfNeeded();
    await excalidrawCard.hover();
    await page.getByRole('button', { name: '드로잉 편집', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Excalidraw', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeEnabled({ timeout: 15000 });
    await expect.poll(async () => page.locator('.mantine-Modal-content').filter({ visible: true }).first().evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const excalidrawModalAudit = await measureControlsInContainers(page, [
      { block: 'excalidraw-modal', selector: '.mantine-Modal-header, .mantine-Modal-body > .mantine-Group-root' },
    ], fallbackBg);
    expect(excalidrawModalAudit.checked.length).toBeGreaterThan(0);
    expect(excalidrawModalAudit.violations, `${scheme} excalidraw modal contrast violations:\n${JSON.stringify(excalidrawModalAudit.violations, null, 2)}`).toEqual([]);
    await page.getByRole('button', { name: 'Excalidraw 닫기', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Excalidraw', exact: true })).toHaveCount(0);

    // Open Draw.io modal and verify its buttons (취소, 저장) and labels.
    await drawioCard.scrollIntoViewIfNeeded();
    await drawioCard.hover();
    const drawioEditBtn = page.getByRole('button', { name: '다이어그램 편집', exact: true });
    await drawioEditBtn.click();
    await expect(page.getByRole('button', { name: '저장', exact: true })).toBeVisible();
    await expect.poll(async () => page.locator('.mantine-Modal-content').filter({ visible: true }).first().evaluate(el => Number(getComputedStyle(el).opacity))).toBe(1);
    const drawioModalAudit = await measureControlsInContainers(page, [
      { block: 'drawio-modal', selector: '.mantine-Modal-content' },
    ], fallbackBg);
    expect(drawioModalAudit.checked.length).toBeGreaterThan(0);
    expect(drawioModalAudit.violations, `${scheme} drawio modal contrast violations:\n${JSON.stringify(drawioModalAudit.violations, null, 2)}`).toEqual([]);
    await page.keyboard.press('Escape');
  }
});
