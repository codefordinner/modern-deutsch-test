import { expect, test } from '@playwright/test';
import { createTestSession } from './testSession';

test('native modal keeps focus, closes with Escape and restores focus', async ({ page }) => {
  await createTestSession(page);
  await page.goto('/#/numbers');
  const opener = page.getByRole('button', { name: /Настройки/ });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Настройки чисел' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('input[type="checkbox"]').first()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();

  await opener.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(dialog).toHaveCount(0);
});

test('modal stays within the mobile viewport with its close action visible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await createTestSession(page);
  await page.goto('/#/numbers');
  await page.getByRole('button', { name: /Настройки/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Настройки чисел' });
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  expect(bounds).not.toBeNull();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(780);
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).last().click();
  await expect(dialog).toHaveCount(0);
});

test('nested confirmation stays open on backdrop click and returns focus to settings', async ({ page }) => {
  await createTestSession(page);
  await page.goto('/#/articles');
  await page.getByRole('button', { name: /Настройки/ }).click();
  const settings = page.getByRole('dialog', { name: 'Настройки тренировки артиклей' });
  const reset = settings.getByRole('button', { name: 'Сбросить прогресс SRS' });
  await reset.click();
  const confirm = page.getByRole('dialog', { name: 'Сбросить прогресс' });
  await expect(confirm.getByRole('button', { name: 'Отмена' })).toBeFocused();
  await page.mouse.click(2, 2);
  await expect(confirm).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(confirm).toHaveCount(0);
  await expect(settings).toBeVisible();
  await expect(reset).toBeFocused();
});
