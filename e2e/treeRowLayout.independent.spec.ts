import { expect, test, type Page } from '@playwright/test';

async function openDrawerIfNarrow(page: Page, width: number) {
  if (width !== 390) return;
  const tree = page.getByRole('navigation', { name: '노트 트리', exact: true });
  await page.getByRole('button', { name: '페이지 탐색', exact: true }).filter({ visible: true }).first().click();
  await expect(tree).toBeVisible();
  await expect.poll(async () => {
    const box = await tree.boundingBox();
    return box ? Math.round(box.x) : -1;
  }).toBeGreaterThanOrEqual(0);
}

for (const width of [1600, 390]) {
  test(`keeps focus-subtree button and selection checkbox disjoint and independently clickable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./');
    await page.waitForFunction(() => !!window.noteExample);

    const longParentTitle =
      '매우 긴 상위 노트 제목으로 좁은 사이드바와 모바일 서랍에서도 말줄임표로 잘리고 포커스 버튼과 체크박스가 겹치지 않아야 하는 검증용 상위 노트 01';
    const longChildTitle =
      '매우 긴 하위 노트 제목으로 하위 트리에 집중했을 때 표시되어야 하는 검증용 하위 노트 01';
    const siblingTitle = '형제 상위 노트 02';
    const siblingChildTitle = '형제 하위 노트 02';

    await page.evaluate(async ({ longParentTitle, longChildTitle, siblingTitle, siblingChildTitle }) => {
      const api = window.noteExample.api;
      const create = (title: string, parentId: string | null = null) =>
        api.create({ spaceId: 'local', title, parentId, visibility: 'SPACE', idempotencyKey: crypto.randomUUID() });
      const parent = await create(longParentTitle);
      await create(longChildTitle, parent.id);
      const sibling = await create(siblingTitle);
      await create(siblingChildTitle, sibling.id);
    }, { longParentTitle, longChildTitle, siblingTitle, siblingChildTitle });

    await page.goto('?space=local');
    await page.waitForFunction(() => !!window.noteExample);
    await openDrawerIfNarrow(page, width);

    const tree = page.getByRole('navigation', { name: '노트 트리', exact: true });
    await expect(tree.getByRole('treeitem', { name: longParentTitle, exact: true })).toBeVisible();

    async function assertIndependentRowControls(expectedSelected: boolean) {
      const treeItem = tree.getByRole('treeitem', { name: longParentTitle, exact: true });
      const treeRow = treeItem.locator('..');
      const focusButton = treeRow.getByRole('button', { name: `${longParentTitle} 하위 트리에 집중`, exact: true });
      const checkbox = treeRow.getByRole('checkbox', { name: `${longParentTitle} 선택`, exact: true });

      await expect(treeItem).toBeVisible();
      await expect(treeRow).toHaveClass(/\btree-row\b/);
      if (expectedSelected) {
        await expect(treeItem).toHaveAttribute('aria-selected', 'true');
      }

      const truncation = await treeItem.locator('span[title]').evaluate(el => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(truncation.scrollWidth).toBeGreaterThan(truncation.clientWidth);

      const rowBox = (await treeRow.boundingBox())!;
      const focusBox = (await focusButton.boundingBox())!;
      const checkboxBox = (await checkbox.boundingBox())!;
      expect(rowBox.width).toBeGreaterThan(0);
      expect(focusBox.width).toBeGreaterThan(0);
      expect(focusBox.height).toBeGreaterThan(0);
      expect(checkboxBox.width).toBeGreaterThan(0);
      expect(checkboxBox.height).toBeGreaterThan(0);

      // Both controls stay inside the row bounds and never overlap horizontally.
      expect(focusBox.x).toBeGreaterThanOrEqual(rowBox.x - 1);
      expect(checkboxBox.x + checkboxBox.width).toBeLessThanOrEqual(rowBox.x + rowBox.width + 1);
      expect(focusBox.y).toBeGreaterThanOrEqual(rowBox.y - 1);
      expect(focusBox.y + focusBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 1);
      expect(checkboxBox.y).toBeGreaterThanOrEqual(rowBox.y - 1);
      expect(checkboxBox.y + checkboxBox.height).toBeLessThanOrEqual(rowBox.y + rowBox.height + 1);
      expect(focusBox.x + focusBox.width).toBeLessThanOrEqual(checkboxBox.x);

      // Direct checkbox check/uncheck without prior .hover() must only toggle selection.
      await checkbox.check();
      await expect(checkbox).toBeChecked();
      await expect(tree.locator('summary')).toHaveText('선택한 노트 이동 · 1');
      await expect(tree.locator('.breadcrumb')).toHaveCount(0);

      await checkbox.uncheck();
      await expect(checkbox).not.toBeChecked();
      await expect(tree.locator('summary')).toHaveText('선택한 노트 이동 · 0');

      // Direct focus-subtree click without prior .hover() must only focus the subtree.
      await focusButton.click();
      await expect(tree.locator('.breadcrumb')).toHaveText(longParentTitle);
      await expect(tree.getByRole('treeitem', { name: longChildTitle, exact: true })).toBeVisible();
      await expect(tree.locator('summary')).toHaveText('선택한 노트 이동 · 0');
    }

    // 1. Unselected row state
    await assertIndependentRowControls(false);

    // 2. Return to root, select the long-title row, and verify again when selected
    await tree.getByRole('button', { name: '루트', exact: true }).click();
    await expect(tree.locator('.breadcrumb')).toHaveCount(0);
    await tree.getByRole('treeitem', { name: longParentTitle, exact: true }).click();
    await expect(page.getByRole('textbox', { name: '노트 제목', exact: true })).toHaveText(longParentTitle);
    await openDrawerIfNarrow(page, width);
    await assertIndependentRowControls(true);

    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await page.screenshot({ path: `.tmp/tree-row-layout-${width}.png` });
  });
}
