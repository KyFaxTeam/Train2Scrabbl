import { expect, test } from '@playwright/test';

test.use({ screenshot: 'off' });

test('CAP 125 : inscription, primes automatiques, quotas et premier finisseur', async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  page.setDefaultTimeout(10_000);
  const viewport = testInfo.project.name;
  const errors: string[] = [];
  const productionRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/firebaseio\.com|firebasedatabase\.app|firebaseinstallations\.googleapis\.com|identitytoolkit\.googleapis\.com/.test(request.url())) productionRequests.push(request.url());
  });
  await page.route('**/*', route => {
    const hostname = new URL(route.request().url()).hostname;
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname) ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem('faizers_cap125_relance_2026_affiche_vue_v2', '1');
    if (!localStorage.getItem('cap125-preview-clock-v1')) localStorage.setItem('cap125-preview-clock-v1', JSON.stringify({ simulatedAt: Date.parse('2026-10-28T12:00:00+01:00'), realAt: Date.now() }));
  });
  await page.goto('http://127.0.0.1:5173/verbs');
  await expect(page.getByText('Espace Joueur Club', { exact: true })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(async () => {
    const url = '/src/services/firebaseVerbsService.ts';
    const { firebaseVerbsService } = await import(url);
    const profile = await firebaseVerbsService.createPlayerProfile('TEST_UI');
    profile.currentBatch = 40; profile.completedBatches = 40;
    profile.validatedBatches = Array.from({ length: 40 }, (_, index) => index + 1);
    profile.masteredWordsCount = 1200;
    await firebaseVerbsService.savePlayerProfile(profile);
  });
  await page.getByPlaceholder('Ex: MARIE, ALEX, FARES...').fill('TEST_UI');
  await page.getByRole('button', { name: /Reprendre en tant que TEST_UI/ }).click();
  await page.getByRole('button', { name: "Je m'inscris", exact: true }).click();
  const join = page.getByTestId('cap125-join-modal');
  await expect(join).toContainText('40 lots personnels restent conservés');
  await expect(join).toContainText('0 lot et 0 F');
  await expect(join).toContainText('30 octobre');
  await join.screenshot({ path: `e2e/screenshots/cap125-${viewport}-inscription.png`, animations: 'disabled' });
  await join.getByRole('button', { name: "Je m'inscris gratuitement", exact: true }).click();
  const progress = page.getByTestId('cap125-progress');
  const wallet = page.getByTestId('cap125-wallet');
  const coach = page.getByTestId('cap125-coach');
  await expect(progress).toContainText('0/125');
  await expect(wallet).toContainText('0 F acquis');
  await page.reload();
  await expect(progress).toContainText('0/125');
  await expect(wallet).toContainText('0 F acquis');
  await coach.screenshot({ path: `e2e/screenshots/cap125-${viewport}-coach.png`, animations: 'disabled' });

  await page.getByText('Essayer les étapes', { exact: true }).click();
  await page.getByTestId('cap125-preview-active').click();
  await expect(page.getByTestId('cap125-mission-action')).toHaveText(/Continuer mon prochain lot/);
  await page.getByTestId('cap125-mission-action').click();
  await expect(page.getByText('Certification Officielle du Lot', { exact: true })).toBeVisible();
  await expect(page.getByTestId('verb-timer')).toHaveText('18s');
  const batch = await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem('cap125-local-db-v1') || '{}');
    const edition = Object.values(data.verb_mastery.challenges)[0] as { sessions: Record<string, { batchIndex: number }> };
    return edition.sessions.TEST_UI.batchIndex;
  });
  expect(batch).toBe(0);
  await page.reload();
  await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  await expect(page.getByTestId('verb-timer')).toHaveText('18s');
  const answers = await page.evaluate(async () => {
    const url = '/src/data/masterVerbsDb.ts';
    const { ANAGRAM_MAP, getAnagramRack } = await import(url);
    const data = JSON.parse(localStorage.getItem('cap125-local-db-v1') || '{}');
    const session = data.verb_mastery.challenges['cap125-2026-10'].sessions.TEST_UI;
    return ANAGRAM_MAP[getAnagramRack(session.sessionWords[session.currentIndex])].map((entry: { word: string }) => entry.word);
  });
  const answerInput = page.getByRole('searchbox', { name: /Proposer un infinitif/ });
  for (const answer of answers) await answerInput.fill(answer);
  await expect(answerInput).not.toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('verb-timer')).toHaveText('18s');
  await page.getByText('Essayer les étapes', { exact: true }).click();

  await page.getByTestId('cap125-preview-quota').click();
  await expect(progress).toContainText('48/48');
  await expect(wallet).toContainText('900 F acquis');
  await expect(coach).toContainText('Tes lots du jour sont faits');
  await expect(page.getByTestId('cap125-mission-action')).toHaveCount(0);
  await page.getByTestId('cap125-practice-action').click();
  await expect(page.getByText('Entraînement libre : les validations de cette séance ne comptent pas dans CAP 125.', { exact: true })).toBeVisible();

  await page.getByTestId('cap125-preview-milestone').click();
  await expect(progress).toContainText('8/125');
  await expect(wallet).toContainText('150 F acquis');
  await expect(page.getByTestId('cap125-review')).toHaveCount(0);
  await coach.screenshot({ path: `e2e/screenshots/cap125-${viewport}-palier.png`, animations: 'disabled' });
  await page.reload();
  await expect(progress).toContainText('8/125');
  await expect(wallet).toContainText('150 F acquis');

  await page.getByText('Essayer les étapes', { exact: true }).click();
  await page.getByTestId('cap125-preview-winner').click();
  await expect(progress).toContainText('125/125');
  await expect(wallet).toContainText(/5\s*250 F acquis/);
  await expect(coach).toContainText('Premier à boucler le défi');
  await expect(coach).toContainText('Le groupe continue son parcours');
  await coach.getByRole('button', { name: 'Le groupe', exact: true }).click();
  const board = page.getByTestId('cap125-board');
  await expect(board).toContainText('Tes paliers continuent à rapporter');
  await board.screenshot({ path: `e2e/screenshots/cap125-${viewport}-gagnant.png`, animations: 'disabled' });

  await page.evaluate(async () => {
    const url = '/src/services/firebaseVerbsService.ts';
    const { firebaseVerbsService } = await import(url);
    await firebaseVerbsService.createPlayerProfile('BADO');
    localStorage.setItem('faizers_verb_user', 'BADO');
    const challengeUrl = '/src/services/challengeService.ts';
    const { challengeService, CHALLENGE_START_MS } = await import(challengeUrl);
    challengeService.setPreviewTime(CHALLENGE_START_MS - 86_400_000);
  });
  await page.reload();
  await page.getByRole('button', { name: "Je m'inscris", exact: true }).click();
  await expect(join).toContainText('Bado est hors concours et hors dotation');
  await expect(join.getByRole('button', { name: 'Inscription indisponible', exact: true })).toBeDisabled();
  await page.keyboard.press('Shift+Tab');
  await expect(join.getByRole('button', { name: 'Plus tard', exact: true })).toBeFocused();
  const layout = await page.evaluate(() => {
    const dialog = document.querySelector('[data-testid="cap125-join-modal"]')!;
    const bounds = dialog.getBoundingClientRect();
    const outside = document.querySelector('header button') as HTMLButtonElement | null;
    outside?.focus();
    return { documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth, dialogLeft: bounds.left, dialogRight: bounds.right, focusContained: dialog.contains(document.activeElement) };
  });
  expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.dialogLeft).toBeGreaterThanOrEqual(0);
  expect(layout.dialogRight).toBeLessThanOrEqual(layout.viewportWidth);
  expect(layout.focusContained).toBe(true);
  expect(productionRequests).toEqual([]);
  expect(errors).toEqual([]);
});
