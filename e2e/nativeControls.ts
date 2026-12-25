import { expect, type Locator, type Page } from '@playwright/test';

export function noteWorkspace(page: Page) { return page.locator('[data-note-gui-host], #root'); }

/** Switches the page into manual-save mode for tests that explicitly assert unsaved drafts or manual save retries. */
export async function manualSave(page: Page) {
  await page.evaluate(async () => {
    const entry = '/note-gui/note-gui.js';
    const gui: typeof import('../src/index') = await import(entry);
    gui.writeAutoSavePreference({ enabled: false });
  });
}

/** Triggers an immediate save in default auto-save mode and waits for the saved indicator. */
export async function saveNote(page: Page, scope: Page | Locator = page) {
  await page.keyboard.press('Control+s');
  await expect(scope.locator('.note-save-status')).toHaveText('저장됨');
}

export async function openToolbar(page: Page) {
  if (await page.getByRole('toolbar', { name: '편집기 도구 모음', exact: true }).isVisible()) return;
  if (await page.getByRole('toolbar', { name: '모바일 편집 툴바', exact: true }).isVisible()) return;
  await page.getByRole('button', { name: '페이지 메뉴', exact: true }).click();
  await page.getByRole('menuitem', { name: '서식 도구 모음 표시', exact: true }).click();
}

export async function openDetails(scope: Page | Locator) {
  const trigger = scope.getByRole('button', { name: '댓글 및 노트 상세', exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
}

export async function openKnowledge(page: Page) {
  await page.getByRole('button', { name: '페이지 메뉴', exact: true }).click();
  await page.getByRole('menuitem', { name: '현재 정리·근거·누적 이력', exact: true }).click();
}

/** Answers the question of the product, with a reason where it asks for one. */
export async function answerQuestion(page: Page, button: string, reason?: string) {
  const question = page.locator('.note-question');
  if (reason !== undefined) await question.getByRole('textbox').fill(reason);
  await question.getByRole('button', { name: button, exact: true }).click();
}
