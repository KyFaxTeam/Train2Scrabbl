import { test, expect } from '@playwright/test';

test('un nouveau joueur rejoint CAP 125 depuis la présentation, sans préparation de profil', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('cap125-preview-clock-v1', JSON.stringify({ simulatedAt: Date.parse('2026-10-26T12:00:00+01:00'), realAt: Date.now() }));
  });
  await page.goto('http://127.0.0.1:5173/verbs');
  const poster = page.getByTestId('cap125-announcement');
  await expect(poster).toBeVisible({ timeout: 15_000 });
  await expect(poster).toContainText('150 F');
  await poster.getByRole('button', { name: "Je m'inscris", exact: true }).click();
  await expect(poster).not.toBeVisible();
  await page.getByPlaceholder('Ex: MARIE, ALEX, FARES...').fill('NOUVEAU_TEST');
  await page.getByRole('button', { name: /Créer le profil et commencer/ }).click();
  const join = page.getByTestId('cap125-join-modal');
  await expect(join).toBeVisible();
  await expect(join).toContainText('0 lot et 0 F');
  await join.getByRole('button', { name: "Je m'inscris gratuitement", exact: true }).click();
  await expect(join).not.toBeVisible();
  await expect(page.getByTestId('cap125-progress')).toContainText('0/125');
  await expect(page.getByTestId('cap125-wallet')).toContainText('0 F acquis');
  await expect(page.getByTestId('cap125-coach')).toContainText('Tu es inscrit');
  expect(errors).toEqual([]);
});
