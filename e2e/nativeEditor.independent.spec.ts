import { expect, test } from '@playwright/test';
import { answerQuestion, manualSave, openToolbar, saveNote } from './nativeControls';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';

function countNonWhitePngPixels(png: Buffer, region: { x: number; y: number; width: number; height: number }): number {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (png.length < 24 || !png.subarray(0, 8).equals(sig)) throw new Error('Invalid PNG buffer');
  let offset = 8;
  let imgWidth = 0;
  let imgHeight = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks: Buffer[] = [];
  while (offset + 8 <= png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (type === 'IHDR') {
      imgWidth = png.readUInt32BE(dataStart);
      imgHeight = png.readUInt32BE(dataStart + 4);
      bitDepth = png[dataStart + 8];
      colorType = png[dataStart + 9];
    } else if (type === 'IDAT') {
      idatChunks.push(png.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = imgWidth * bpp;
  const raw = inflateSync(Buffer.concat(idatChunks));
  const recon = Buffer.alloc(imgHeight * stride);
  for (let y = 0; y < imgHeight; y++) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + x];
      const left = x >= bpp ? recon[outStart + x - bpp] : 0;
      const up = y > 0 ? recon[outStart - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? recon[outStart - stride + x - bpp] : 0;
      let decoded = val;
      if (filter === 1) decoded = (val + left) & 0xff;
      else if (filter === 2) decoded = (val + up) & 0xff;
      else if (filter === 3) decoded = (val + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        const paeth = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
        decoded = (val + paeth) & 0xff;
      }
      recon[outStart + x] = decoded;
    }
  }
  const x0 = Math.max(0, Math.floor(region.x));
  const y0 = Math.max(0, Math.floor(region.y));
  const x1 = Math.min(imgWidth, Math.ceil(region.x + region.width));
  const y1 = Math.min(imgHeight, Math.ceil(region.y + region.height));
  let nonWhite = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = y * stride + x * bpp;
      if (recon[idx] < 245 || recon[idx + 1] < 245 || recon[idx + 2] < 245) nonWhite++;
    }
  }
  return nonWhite;
}

for (const width of [1600, 390]) test(`keeps native modal portals inside correctly arranged split panes at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto('./'); await page.waitForFunction(() => !!window.noteExample);
  const id = await page.evaluate(async () => {
    const api = window.noteExample.api;
    const note = await api.create({ spaceId: 'local', title: 'Native split layout', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    await api.save(note.id, { title: note.title, expectedRevision: 1, idempotencyKey: crypto.randomUUID(), bodyJson: { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Native split layout body.' }] },
      { type: 'mermaid', attrs: { source: 'graph TD\n Original --> Diagram' } },
      { type: 'drawio' }, { type: 'excalidraw' },
    ] } });
    return note.id;
  });
  await page.goto(`?space=local&note=${id}&right=${id}`);
  const panes = page.locator('.note-gui-pane');
  const left = panes.first();
  const right = panes.last().getByRole('textbox', { name: '노트 본문', exact: true });
  await expect(left.getByRole('button', { name: '원본 편집', exact: true })).toBeEnabled();
  await right.fill('Keep the independent layout draft.');
  await expect(right).toHaveText('Keep the independent layout draft.');
  const originalRight = await right.elementHandle();
  async function expectPaneLayout() {
    const boxes = await panes.evaluateAll(nodes => nodes.map(node => {
      const box = node.getBoundingClientRect();
      return { x: box.x, y: box.y, width: box.width, height: box.height, bottom: box.bottom };
    }));
    expect(boxes).toHaveLength(2);
    if (width === 1600) {
      expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0);
      expect(boxes[1].x).toBeGreaterThanOrEqual(boxes[0].x + boxes[0].width - 1);
      expect(boxes.every(box => box.height >= 700)).toBe(true);
    } else {
      expect(boxes[1].x).toBeCloseTo(boxes[0].x, 0);
      expect(boxes[1].width).toBeCloseTo(boxes[0].width, 0);
      expect(boxes[1].y).toBeGreaterThanOrEqual(boxes[0].bottom - 1);
    }
  }
  await expectPaneLayout();
  await left.locator('.node-excalidraw').scrollIntoViewIfNeeded();
  await left.getByRole('button', { name: '드로잉 편집', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Excalidraw', exact: true });
  await expect(dialog).toBeVisible();
  await expect.poll(async () => {
    const box = await dialog.boundingBox();
    return box && Math.abs(box.x) < .5 && Math.abs(box.y) < .5 && Math.abs(box.width - width) < .5 && box.height >= 999;
  }).toBe(true);
  const modal = (await dialog.boundingBox())!;
  expect(modal.x).toBeCloseTo(0, 0); expect(modal.y).toBeCloseTo(0, 0);
  expect(modal.width).toBeCloseTo(width, 0); expect(modal.height).toBeGreaterThanOrEqual(999);
  await page.getByRole('button', { name: 'Excalidraw 닫기', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expectPaneLayout();
  await expect(right).toHaveText('Keep the independent layout draft.');
  expect(await right.evaluate((node, original) => node === original, originalRight)).toBe(true);
  await page.screenshot({ path: `.tmp/native-split-layout-${width}.png`, fullPage: true });
});

for (const width of [1600, 390]) test(`persists native slash, toolbar, table, link and upload edits at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto('./'); await page.waitForFunction(() => !!window.noteExample);
  const note = await page.evaluate(() => window.noteExample.api.create({ spaceId: 'local', title: 'Native control document', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() }));
  await page.goto(`?space=local&note=${note.id}`);
  const body = page.getByRole('textbox', { name: '노트 본문', exact: true });
  await expect(body).toBeVisible(); await body.click(); await body.press('/');
  await expect(page.getByRole('listbox', { name: '슬래시 명령어', exact: true })).toBeVisible();
  await body.pressSequentially('heading');
  await page.getByRole('option', { name: /제목 2/ }).click();
  await body.pressSequentially('Native section'); await body.press('Enter');
  await openToolbar(page);
  const narrow = width < 768;
  const toolbar = page.getByRole('toolbar', { name: narrow ? '모바일 편집 툴바' : '편집기 도구 모음', exact: true });
  await toolbar.getByRole('button', { name: '굵게', exact: true }).click();
  await body.pressSequentially('Toolbar bold text');
  await toolbar.getByRole('button', { name: '굵게', exact: true }).click();
  await body.press('Enter'); await body.pressSequentially('Linked document'); await body.press('Shift+Home');
  const linkBtn = narrow ? page.getByRole('button', { name: '링크 추가', exact: true }) : toolbar.getByRole('button', { name: '링크 추가', exact: true });
  await linkBtn.click();
  const link = page.getByRole('combobox', { name: '링크 추가', exact: true });
  await link.fill('https://example.org/native-evidence'); await link.press('Enter');
  await expect(link).not.toBeVisible();
  if (!narrow) {
    await toolbar.getByRole('button', { name: '링크 추가', exact: true }).click();
    await expect(link).toHaveValue(''); await link.press('Escape');
  }
  await body.press('ArrowRight'); await body.press('End'); await body.press('Enter'); await body.pressSequentially('/code');
  await page.getByRole('option', { name: /코드.*코드/ }).click();
  await body.pressSequentially('const nativeValue = 7;'); await body.press('ArrowDown'); await body.press('ArrowDown');
  await body.press('Control+End'); await body.press('Enter'); await body.press('Enter'); await body.press('Enter');
  if (narrow) {
    await toolbar.getByRole('button', { name: '블록 추가', exact: true }).click();
    await page.getByRole('dialog', { name: '블록 추가', exact: true }).getByRole('button', { name: '표', exact: true }).click();
  } else {
    await toolbar.getByRole('button', { name: '표', exact: true }).click();
  }
  await body.locator('th').first().click(); await page.keyboard.type('Header value');
  await body.locator('td').first().click(); await page.keyboard.type('Cell value');
  await body.press('Control+End'); await body.press('ArrowDown');
  const choosing = page.waitForEvent('filechooser');
  if (narrow) {
    await toolbar.getByRole('button', { name: '블록 추가', exact: true }).click();
    await page.getByRole('dialog', { name: '블록 추가', exact: true }).getByRole('button', { name: '파일 첨부', exact: true }).click();
  } else {
    await toolbar.getByRole('button', { name: '미디어 삽입', exact: true }).click();
    await page.getByRole('menuitem', { name: '파일 첨부', exact: true }).click();
  }
  await (await choosing).setFiles({ name: 'native-control.txt', mimeType: 'text/plain', buffer: Buffer.from('Native upload bytes\n') });
  await expect(body.getByRole('link', { name: '다운로드', exact: true })).toBeVisible();
  await saveNote(page); await page.reload();
  await expect(body.locator('h2')).toHaveText('Native section');
  await expect(body.locator('strong')).toHaveText('Toolbar bold text');
  await expect(body.getByRole('link', { name: 'Linked document', exact: true })).toHaveAttribute('href', 'https://example.org/native-evidence');
  await expect(body.locator('pre code')).toHaveText('const nativeValue = 7;');
  await expect(body.locator('table')).toHaveCount(1); await expect(body.locator('th').first()).toHaveText('Header value'); await expect(body.locator('td').first()).toHaveText('Cell value');
  const downloading = page.waitForEvent('download'); await body.getByRole('link', { name: '다운로드', exact: true }).click();
  const download = await downloading; expect(download.suggestedFilename()).toBe('native-control.txt');
  expect(await readFile((await download.path())!, 'utf8')).toBe('Native upload bytes\n');
  const saved = await page.evaluate(id => window.noteExample.api.note(id), note.id);
  expect(saved.revision).toBeGreaterThanOrEqual(2); expect(JSON.stringify(saved.bodyJson)).toContain('native-control.txt');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: `.tmp/native-editor-controls-${width}.png`, fullPage: true });
});

test('protects a native diagram draft through cancelled navigation, explicit discard and reopening while the other pane stays dirty', async ({ page }) => {
  await page.goto('./'); await page.waitForFunction(() => !!window.noteExample);
  await manualSave(page);
  const ids = await page.evaluate(async () => {
    const api = window.noteExample.api;
    const diagram = await api.create({ spaceId: 'local', title: 'Native modal draft', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    await api.save(diagram.id, { title: diagram.title, expectedRevision: 1, idempotencyKey: crypto.randomUUID(), bodyJson: { type: 'doc', content: [{ type: 'mermaid', attrs: { source: 'graph TD\n Original --> Diagram' } }, { type: 'paragraph' }] } });
    const other = await api.create({ spaceId: 'local', title: 'Other native navigation target', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    const right = await api.create({ spaceId: 'local', title: 'Independent right pane note', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    return { diagram: diagram.id, other: other.id, right: right.id };
  });
  await page.goto(`?space=local&note=${ids.diagram}&right=${ids.right}`);
  const right = page.getByRole('region', { name: '오른쪽 편집 창', exact: true }).getByRole('textbox', { name: '노트 본문', exact: true });
  await right.fill('Independent right-pane draft.');
  const originalRight = await right.elementHandle();
  await page.getByRole('button', { name: '원본 편집', exact: true }).click();
  const source = page.getByLabel('Mermaid 원본', { exact: true });
  await source.fill('graph TD\n Preserve --> UnappliedDraft');
  await source.press('Control+k');
  const search = page.getByRole('dialog', { name: '노트 검색', exact: true });
  await search.getByLabel('노트 제목', { exact: true }).fill('Other native navigation target');
  await search.getByRole('button', { name: 'Other native navigation target', exact: true }).click();
  await answerQuestion(page, '취소');
  await expect(source).toHaveValue('graph TD\n Preserve --> UnappliedDraft');
  await expect(page.getByRole('tab', { name: 'Native modal draft •', exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.get('note')).toBe(ids.diagram);
  await expect(right).toHaveText('Independent right-pane draft.');
  expect(await right.evaluate((element, original) => element === original, originalRight)).toBe(true);
  await page.evaluate(() => window.noteExample.access.refresh());
  await expect(source).toHaveValue('graph TD\n Preserve --> UnappliedDraft');
  await expect(page.getByRole('tab', { name: 'Native modal draft •', exact: true })).toBeVisible();
  const saved = await page.evaluate(id => window.noteExample.api.note(id), ids.diagram);
  expect(saved.revision).toBe(2); expect(JSON.stringify(saved.bodyJson)).not.toContain('UnappliedDraft');
  await source.press('Control+k'); await search.getByLabel('노트 제목', { exact: true }).fill('Other native navigation target');
  await search.getByRole('button', { name: 'Other native navigation target', exact: true }).click(); await answerQuestion(page, '버리기');
  const left = page.getByRole('region', { name: '왼쪽 편집 창', exact: true });
  await expect(left.getByRole('textbox', { name: '노트 본문', exact: true })).toHaveText('');
  await expect(source).toHaveCount(0);
  await expect(right).toHaveText('Independent right-pane draft.');
  await page.getByRole('treeitem', { name: 'Native modal draft', exact: true }).click();
  await left.getByRole('button', { name: '원본 편집', exact: true }).click();
  await expect(source).toHaveValue('graph TD\n Original --> Diagram');
  await expect(left.getByRole('tab', { name: 'Native modal draft', exact: true })).toBeVisible();
  await expect(right).toHaveText('Independent right-pane draft.');
  expect(await right.evaluate((element, original) => element === original, originalRight)).toBe(true);
  await source.fill('graph TD\n Revoked --> NativeDraft');
  expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(true);
  await page.evaluate(() => window.noteExample.access.revoke());
  await expect(source).toHaveCount(0); await expect(page.getByRole('textbox', { name: '노트 본문', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented; })).toBe(false);
});

test('renders Excalidraw canvas visibly while drawing and after reopening under host CSS resets', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('./');
  await page.waitForFunction(() => !!window.noteExample);
  const id = await page.evaluate(async () => {
    const api = window.noteExample.api;
    const note = await api.create({ spaceId: 'local', title: 'Excalidraw visible proof', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    await api.save(note.id, {
      title: note.title,
      expectedRevision: 1,
      idempotencyKey: crypto.randomUUID(),
      bodyJson: { type: 'doc', content: [{ type: 'excalidraw', attrs: { fileId: null, source: '' } }, { type: 'paragraph' }] },
    });
    return note.id;
  });
  const injectHostResets = async () => {
    await page.addStyleTag({
      content: [
        '@layer utilities { .static { position: static; } }',
        '@layer base { body { overflow-wrap: anywhere; } input:not([type="checkbox"]):not([type="radio"]):not([type="file"]) { height: 32px; min-height: 32px; padding: 0 10px; border: 1px solid #888; } }',
      ].join('\n'),
    });
  };
  await page.goto(`?space=local&note=${id}`);
  await injectHostResets();
  await page.getByRole('button', { name: '드로잉 편집', exact: true }).click();
  await page.locator('.excalidraw canvas.interactive').waitFor({ state: 'visible' });
  await page.locator('.excalidraw label[title*="사각형"], .excalidraw label[title*="Rectangle"]').first().click();
  await page.mouse.move(450, 350);
  await page.mouse.down();
  await page.mouse.move(650, 470, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);

  const drawnMetrics = await page.evaluate(() => {
    const wrapper = document.querySelector('.excalidraw .excalidraw__canvas-wrapper') as HTMLElement | null;
    const stat = document.querySelector('.excalidraw canvas.static') as HTMLCanvasElement | null;
    const bubble = document.querySelector('.excalidraw .value-bubble') as HTMLElement | null;
    const range = document.querySelector('.excalidraw .range-input') as HTMLInputElement | null;
    let nonWhite = 0;
    if (stat) {
      const data = stat.getContext('2d')?.getImageData(0, 0, stat.width, stat.height).data ?? [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0 && (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250)) nonWhite++;
      }
    }
    return {
      wrapperWidth: wrapper?.getBoundingClientRect().width ?? 0,
      statPos: stat ? getComputedStyle(stat).position : '',
      statWidth: stat?.getBoundingClientRect().width ?? 0,
      nonWhite,
      bubbleHeight: bubble?.getBoundingClientRect().height ?? 0,
      bubbleWhiteSpace: bubble ? getComputedStyle(bubble).whiteSpace : '',
      rangeHeight: range?.getBoundingClientRect().height ?? 0,
    };
  });
  expect(drawnMetrics.wrapperWidth).toBeGreaterThan(1000);
  expect(drawnMetrics.statPos).toBe('absolute');
  expect(drawnMetrics.statWidth).toBeGreaterThan(1000);
  expect(drawnMetrics.nonWhite).toBeGreaterThan(200);
  expect(drawnMetrics.rangeHeight).toBeLessThanOrEqual(6);
  expect(drawnMetrics.bubbleWhiteSpace).toBe('nowrap');
  expect(drawnMetrics.bubbleHeight).toBeLessThan(28);
  const drawingShot = await page.screenshot({ path: '.tmp/excalidraw-drawing.png' });
  const drawnVisiblePixels = countNonWhitePngPixels(drawingShot, { x: 430, y: 330, width: 240, height: 160 });
  expect(drawnVisiblePixels).toBeGreaterThan(200);

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await page.locator('.excalidraw').waitFor({ state: 'hidden' });
  await saveNote(page);

  await page.reload();
  await injectHostResets();
  await page.getByRole('button', { name: '드로잉 편집', exact: true }).click();
  await page.locator('.excalidraw canvas.interactive').waitFor({ state: 'visible' });
  await page.waitForTimeout(500);
  const reopenedMetrics = await page.evaluate(() => {
    const wrapper = document.querySelector('.excalidraw .excalidraw__canvas-wrapper') as HTMLElement | null;
    const stat = document.querySelector('.excalidraw canvas.static') as HTMLCanvasElement | null;
    let nonWhite = 0;
    if (stat) {
      const data = stat.getContext('2d')?.getImageData(0, 0, stat.width, stat.height).data ?? [];
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 0 && (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250)) nonWhite++;
      }
    }
    return {
      wrapperWidth: wrapper?.getBoundingClientRect().width ?? 0,
      statWidth: stat?.getBoundingClientRect().width ?? 0,
      nonWhite,
    };
  });
  expect(reopenedMetrics.wrapperWidth).toBeGreaterThan(1000);
  expect(reopenedMetrics.statWidth).toBeGreaterThan(1000);
  expect(reopenedMetrics.nonWhite).toBeGreaterThan(200);
  const reopenedShot = await page.screenshot({ path: '.tmp/excalidraw-reopened.png' });
  const reopenedVisiblePixels = countNonWhitePngPixels(reopenedShot, { x: 450, y: 260, width: 540, height: 420 });
  expect(reopenedVisiblePixels).toBeGreaterThan(200);
});

test('keeps mobile header title wide and Note GUI chrome z-index below host modals', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./');
  await page.waitForFunction(() => !!window.noteExample);
  const id = await page.evaluate(async () => {
    const api = window.noteExample.api;
    const note = await api.create({ spaceId: 'local', title: 'Mobile Header Title Check', parentId: null, visibility: 'PRIVATE', idempotencyKey: crypto.randomUUID() });
    window.noteExample.mounted.setAppearance({ chrome: 'embedded', titlePlacement: 'header' });
    return note.id;
  });
  await page.goto(`?space=local&note=${id}`);
  await page.evaluate(() => window.noteExample.mounted.setAppearance({ chrome: 'embedded', titlePlacement: 'header' }));
  const titleInput = page.getByRole('textbox', { name: '페이지 제목', exact: true });
  await expect(titleInput).toBeVisible();
  const titleBox = await titleInput.boundingBox();
  expect(titleBox).not.toBeNull();
  expect(titleBox!.width).toBeGreaterThan(240);

  const zValues = await page.evaluate(() => {
    const header = document.querySelector('[data-page-header="true"]') as HTMLElement | null;
    const navbar = document.querySelector('#page-navigation') as HTMLElement | null;
    const mobileBar = document.querySelector('[data-mobile-touch-toolbar="true"]') as HTMLElement | null;
    const parseZ = (el: HTMLElement | null) => {
      if (!el) return 0;
      const z = Number.parseInt(getComputedStyle(el).zIndex, 10);
      return Number.isFinite(z) ? z : 0;
    };
    return { header: parseZ(header), navbar: parseZ(navbar), mobileBar: parseZ(mobileBar) };
  });
  expect(zValues.header).toBeLessThan(100);
  expect(zValues.navbar).toBeLessThan(100);
  expect(zValues.mobileBar).toBeLessThan(100);
});
