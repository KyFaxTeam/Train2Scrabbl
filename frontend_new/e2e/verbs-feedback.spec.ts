import { test, expect, type Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('faizers_cap125_relance_2026_affiche_vue_v2', '1');
    localStorage.setItem('faizers_verb_user', 'COACH_TEST');
    if (!localStorage.getItem('cap125-local-db-v1')) localStorage.setItem('cap125-local-db-v1', JSON.stringify({ verb_mastery: { players: { COACH_TEST: {
      slug: 'COACH_TEST', displayName: 'COACH_TEST', currentBatch: 0, completedBatches: 0, validatedBatches: [],
      masteredWordsCount: 0, drawIndex: 0, drawWords: [], streakDays: 1, lastActive: new Date().toISOString(),
      stats: { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 0 },
      activeSession: { batchIndex: 0, currentIndex: 0, sessionWords: ['AIMER', 'MANGER'], validationScore: 0, sessionErrors: [], lastSaved: Date.now() },
    } } } }));
    const NativeAudio = window.AudioContext;
    (window as any).__feedbackTones = [];
    (window as any).__allTones = [];
    if (NativeAudio) window.AudioContext = class extends NativeAudio {
      createOscillator() {
        const oscillator = super.createOscillator(), start = oscillator.start.bind(oscillator);
        oscillator.start = (when?: number) => {
          (window as any).__allTones.push(oscillator.frequency.value);
          if ([330, 247].includes(oscillator.frequency.value)) (window as any).__feedbackTones.push(oscillator.frequency.value);
          start(when);
        };
        return oscillator;
      }
    };
  });
});

async function resume(page: Page) {
  await page.goto('http://127.0.0.1:5173/verbs');
  await page.getByRole('button', { name: /Reprendre le Lot/ }).click({ timeout: 20_000 });
  return page.getByRole('searchbox', { name: /Proposer un infinitif/ });
}
async function attempts(page: Page, word = 'AIMER') {
  return page.evaluate(word => JSON.parse(localStorage.getItem('cap125-local-db-v1')!).verb_mastery.word_stats?.[word]?.COACH_TEST, word);
}
async function tones(page: Page) { return page.evaluate(() => (window as any).__feedbackTones.length as number); }
async function useWord(page: Page, word: string) {
  await page.evaluate(async word => {
    const moduleUrl = '/src/services/firebaseVerbsService.ts';
    const { firebaseVerbsService } = await import(moduleUrl);
    const profile = await firebaseVerbsService.loadPlayerProfile('COACH_TEST', 'COACH_TEST');
    profile.activeSession = { batchIndex: 0, currentIndex: 0, sessionWords: [word, 'MANGER'], validationScore: 0, sessionErrors: [], lastSaved: Date.now() };
    await firebaseVerbsService.savePlayerProfile(profile);
  }, word);
  await page.reload();
  await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  return page.getByRole('searchbox', { name: /Proposer un infinitif/ });
}

test('automatic dictionary guidance preserves the guess and never counts an error', async ({ page }, testInfo) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  const input = await resume(page), feedback = page.getByTestId('verb-input-feedback');
  await input.fill('MAIRE');
  await expect(feedback).toHaveAttribute('data-kind', 'known');
  await expect(feedback).toContainText('Mot admis au Scrabble. Cherche un infinitif.');
  await expect(input).toHaveValue('MAIRE'); expect(await tones(page)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath('mot-admis.png'), fullPage: true });
  await input.fill('MARIE'); await expect(feedback).toHaveAttribute('data-kind', 'known');
  await input.fill('AIMR'); await expect(feedback).toHaveAttribute('data-kind', 'neutral');
  await input.fill('AIMRE'); await expect(feedback).toHaveAttribute('data-kind', 'invalid');
  await expect(input).toHaveValue('AIMRE'); await expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(await tones(page)).toBe(2); expect(await attempts(page)).toBeUndefined();
  await page.screenshot({ path: testInfo.outputPath('mot-non-admis.png'), fullPage: true });
  await input.fill('AIMR'); await input.fill('AIMRE');
  await expect(feedback).toHaveAttribute('data-kind', 'invalid'); expect(await tones(page)).toBe(2);
  await input.fill('AIMER'); await expect(input).not.toBeVisible();
  await expect.poll(() => attempts(page)).toMatchObject({ a: 1, f: 0, w: 0 });
  expect(errors).toEqual([]);
});

test('normal quizzes start, resume and advance at 18 seconds, including partial answers', async ({ page }) => {
  await page.clock.install();
  let input = await resume(page); const timer = page.getByTestId('verb-timer');
  await expect(timer).toHaveText('18s');
  await input.fill('AIMER'); await expect(input).not.toBeVisible();
  await page.keyboard.press('Enter'); await expect(timer).toHaveText('18s');
  input = await useWord(page, 'LIER'); await expect(timer).toHaveText('18s');
  await page.clock.runFor(1000);
  await expect(timer).toHaveText('17s');
  await input.fill('LIER'); await expect(input).toHaveValue(''); await expect(timer).toHaveText('18s');
  await page.reload(); await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  await expect(timer).toHaveText('18s');
});

test('only explicit wrong submissions count, and duplicate infinitives stay neutral', async ({ page }) => {
  let input = await resume(page); const feedback = page.getByTestId('verb-input-feedback');
  await input.fill('AIMRE');
  await page.getByTestId('verb-answer-form').getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(feedback).toHaveAttribute('data-kind', 'invalid'); await expect(input).toBeFocused();
  await expect(input).toHaveValue('AIMRE');
  await input.fill('AIMER'); await expect(input).not.toBeVisible();
  await expect.poll(() => attempts(page)).toMatchObject({ a: 1, f: 0, w: 1 });
  input = await useWord(page, 'LIER');
  await input.fill('LIER'); await expect(input).toHaveValue('');
  await input.fill('LIER'); await expect(feedback).toHaveAttribute('data-kind', 'duplicate');
  await page.getByTestId('verb-answer-form').getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(feedback).toHaveAttribute('data-kind', 'duplicate');
  await input.fill('LIRE'); await expect(input).not.toBeVisible();
  await expect.poll(() => attempts(page, 'LIER')).toMatchObject({ a: 1, f: 0, w: 0 });
  await expect.poll(() => attempts(page, 'LIRE')).toMatchObject({ a: 1, f: 0, w: 0 });
});

test('the sound can be disabled and remains disabled after reload', async ({ page }) => {
  let input = await resume(page); const feedback = page.getByTestId('verb-input-feedback');
  const sound = page.getByRole('button', { name: 'Son du parcours' });
  await sound.click(); await expect(sound).toHaveAttribute('aria-pressed', 'false'); await expect(input).toBeFocused();
  await input.fill('AIMRE'); await expect(feedback).toHaveAttribute('data-kind', 'invalid'); expect(await tones(page)).toBe(0);
  await page.reload(); await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  input = page.getByRole('searchbox', { name: /Proposer un infinitif/ });
  await expect(sound).toHaveAttribute('aria-pressed', 'false');
  await input.fill('AIMRE'); await expect(feedback).toHaveAttribute('data-kind', 'invalid'); expect(await tones(page)).toBe(0);
  await sound.click(); await expect(sound).toHaveAttribute('aria-pressed', 'true'); expect(await tones(page)).toBe(0);
  await input.fill('RMAIE'); await expect(feedback).toHaveAttribute('data-kind', 'invalid'); expect(await tones(page)).toBe(2);
});

test('mute silences wrong answers, correct answers and ceremonies as well as dictionary alerts', async ({ page }) => {
  const input = await resume(page);
  await page.getByRole('button', { name: 'Son du parcours' }).click();
  await input.fill('AIMRE');
  await page.getByTestId('verb-answer-form').getByRole('button', { name: 'Valider', exact: true }).click();
  await expect(page.getByTestId('verb-input-feedback')).toHaveAttribute('data-kind', 'invalid');
  await input.fill('AIMER');
  await expect(input).not.toBeVisible();
  await page.evaluate(async () => {
    const url = '/src/utils/ceremonySound.ts';
    const { playFanfare } = await import(url);
    playFanfare();
  });
  expect(await page.evaluate(() => (window as any).__allTones)).toEqual([]);
  await page.reload();
  await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  await expect(page.getByRole('button', { name: 'Son du parcours' })).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('searchbox', { name: /Proposer un infinitif/ }).fill('MANGER');
  expect(await page.evaluate(() => (window as any).__allTones)).toEqual([]);
});

test('a slow dictionary cannot apply an obsolete negative verdict', async ({ page }) => {
  let releaseDictionary = () => {};
  const dictionaryHeld = new Promise<void>(resolve => { releaseDictionary = resolve; });
  await page.route('**/data/lexicon.txt', async route => { await dictionaryHeld; await route.continue(); });
  const input = await resume(page), feedback = page.getByTestId('verb-input-feedback');
  await input.fill('AIMRE'); await expect(feedback).toHaveAttribute('data-kind', 'checking');
  await input.fill('MAIRE'); releaseDictionary(); await expect(feedback).toHaveAttribute('data-kind', 'known');
  await expect(input).toHaveValue('MAIRE'); expect(await tones(page)).toBe(0);
});

test('an unavailable dictionary does not label a word false or block correct answers', async ({ page }) => {
  await page.route('**/data/lexicon.txt', route => route.abort());
  const input = await resume(page), feedback = page.getByTestId('verb-input-feedback');
  await input.fill('AIMRE'); await expect(feedback).toHaveAttribute('data-kind', 'unavailable');
  await expect(input).not.toHaveAttribute('aria-invalid', 'true'); expect(await tones(page)).toBe(0);
  await input.fill('AIMER'); await expect(input).not.toBeVisible();
  await expect.poll(() => attempts(page)).toMatchObject({ a: 1, f: 0, w: 0 });
});

test('racks stay on one line; mobile tiles scale in both dimensions while desktop height stays stable', async ({ page, isMobile }, testInfo) => {
  test.setTimeout(90_000);
  await resume(page);
  const longest = await page.evaluate(async () => {
    const url = '/src/data/masterVerbsDb.ts';
    const { MASTER_VERBS_DB } = await import(url);
    return [...MASTER_VERBS_DB].sort((a, b) => b.word.length - a.word.length)[0].word as string;
  });
  for (const width of isMobile ? [393, 375, 360, 320] : [1280, 650]) {
    await page.setViewportSize({ width, height: width === 650 ? 572 : 812 });
    const heights: number[] = [];
    for (const word of ['MANGER', 'CHIADER', longest]) {
      await useWord(page, word);
      const rack = page.getByTestId('verb-rack');
      await expect(rack.getByTestId('verb-tile')).toHaveCount(word.length);
      const geometry = await rack.evaluate(node => {
        const bounds = node.getBoundingClientRect();
        const tiles = [...node.querySelectorAll('[data-testid="verb-tile"]')].map(child => { const box = child.getBoundingClientRect(); return { left: box.left, right: box.right, top: box.top, width: box.width, height: box.height, font: parseFloat(getComputedStyle(child).fontSize) }; });
        return { tiles, left: bounds.left, right: bounds.right, viewport: innerWidth, bodyWidth: document.documentElement.scrollWidth };
      });
      expect(geometry.bodyWidth, `page width ${width}, ${word}`).toBeLessThanOrEqual(width);
      for (const tile of geometry.tiles) {
        expect(tile.left).toBeGreaterThanOrEqual(geometry.left - 0.1); expect(tile.right).toBeLessThanOrEqual(geometry.right + 0.1);
        expect(tile.font).toBeGreaterThanOrEqual(isMobile ? 16 : 20);
        if (isMobile) expect(tile.height).toBeLessThanOrEqual(44);
        else expect(tile.height).toBe(64);
      }
      expect(new Set(geometry.tiles.map(tile => tile.top)).size, `${word} wraps at ${width}px`).toBe(1);
      expect(new Set(geometry.tiles.map(tile => tile.height)).size).toBe(1);
      heights.push(geometry.tiles[0].height);
      await page.screenshot({ path: testInfo.outputPath(`rack-${width}-${word.length}.png`), fullPage: true });
    }
    if (isMobile) expect(heights[2], `long rack must shrink vertically at ${width}px`).toBeLessThan(heights[0]);
    else expect(new Set(heights).size, `desktop tile height changes at ${width}px`).toBe(1);
  }
  if (isMobile) {
    await page.setViewportSize({width: 360, height: 520});
    const input = await useWord(page, 'CHIADER');
    await input.fill('CHIA');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('CHIA');
    const positions = await page.getByTestId('verb-rack').getByTestId('verb-tile').evaluateAll(tiles => tiles.map(tile => tile.getBoundingClientRect().top));
    expect(new Set(positions).size).toBe(1);
    await page.screenshot({path: testInfo.outputPath('rack-phone-reduced-height.png')});
  }
});

test('leaving the page pauses the clock and the auto-advance until the player resumes', async ({ page }) => {
  await page.clock.install();
  const input = await resume(page); const timer = page.getByTestId('verb-timer');
  await page.clock.runFor(2000); await expect(timer).toHaveText('16s');
  // Switching to WhatsApp: the window loses focus.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const overlay = page.getByTestId('verb-away-pause');
  await expect(overlay).toBeVisible(); await expect(overlay).toContainText('16 s');
  await page.clock.runFor(60_000);
  await expect(timer).toHaveText('16s');
  expect(await attempts(page)).toBeUndefined();
  await page.getByTestId('verb-away-resume').click();
  await expect(overlay).toHaveCount(0); await expect(input).toBeFocused();
  await page.clock.runFor(1000); await expect(timer).toHaveText('15s');
  // Leaving on the solution screen also holds the next word.
  await input.fill('AIMER'); await expect(input).not.toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(30_000);
  await expect(overlay).toBeVisible(); await expect(input).not.toBeVisible();
});
