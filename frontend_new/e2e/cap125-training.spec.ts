import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Lexicon } from '../src/engine/models/Lexicon';
import { formesConjuguees } from '../src/engine/modules/Conjugaisons';
import { MASTER_VERBS_DB } from '../src/data/masterVerbsDb';
import { isCapTrainingVerb } from '../src/data/capTrainingVerbs';

const slug = 'TRAINING_TEST';
const url = 'http://127.0.0.1:5173';
type Service = typeof import('../src/services/challengeService');
type Generated = { targetWord: string; result: { grille: (string | null)[][]; tirage: string[]; solutions: { mot: string; position: [number, number]; direction: 'H' | 'V' }[] } };

test('eligibility exactly matches seven-letter conjugations for all 3741 CAP verbs', () => {
  const lexicon = Lexicon.fromFrontCoded(readFileSync('public/data/lexicon.txt', 'utf8'));
  for (const { word } of MASTER_VERBS_DB.slice(0, 3741)) {
    expect(isCapTrainingVerb(word), word).toBe(formesConjuguees(word, candidate => lexicon.has(candidate), 7).length > 0);
  }
  expect(isCapTrainingVerb('AIMER')).toBe(true); // infinitive length does not matter
  expect(isCapTrainingVerb('ACHEVER')).toBe(true); // also an expected anagram of a CAP draw
  expect(isCapTrainingVerb('RAVOIR')).toBe(false);
  expect(isCapTrainingVerb('SCRABBLER')).toBe(false);
  expect(formesConjuguees('AVOIR', candidate => lexicon.has(candidate), 7)).not.toContain('AVIS');
});

test.beforeEach(async ({ page }) => {
  await page.route('**/*', route => ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  // Observe actual worker responses; generation and checking are never mocked.
  await page.addInitScript(() => {
    const OriginalWorker = window.Worker;
    (window as any).__capGenerated = [];
    window.Worker = class extends OriginalWorker {
      requests = new Map<string, any>();
      constructor(...args: ConstructorParameters<typeof Worker>) {
        super(...args);
        this.addEventListener('message', event => {
          const request = this.requests.get(event.data.callId);
          if (event.data.type === 'GENERATE_SUCCESS' && request?.type === 'GENERATE_NATURAL_FLOW') {
            (window as any).__capGenerated.push({ targetWord: request.payload.targetWord, result: event.data.payload });
          }
        });
      }
      postMessage(message: any, options?: any) {
        this.requests.set(message.callId, message);
        if (options) super.postMessage(message, options);
        else super.postMessage(message);
      }
    } as typeof Worker;
    localStorage.setItem('faizers_cap125_relance_2026_affiche_vue_v2', '1');
  });
});

async function seed(page: Page, scenario: 'active' | 'lotsDone' | 'quota' | 'training' | 'overtime' | 'expired' = 'active', words = ['AIMER']) {
  await page.goto(`${url}/verbs`);
  await page.evaluate(async ({ slug, scenario, words }) => {
    const profileUrl = '/src/services/firebaseVerbsService.ts';
    const { firebaseVerbsService } = await import(profileUrl);
    await firebaseVerbsService.createPlayerProfile(slug);
    localStorage.setItem('faizers_verb_user', slug);
    const serviceUrl = '/src/services/challengeService.ts';
    const { challengeService, CHALLENGE_END_MS } = await import(serviceUrl) as Service;
    await challengeService.previewScenario(slug, slug, scenario);
    const afterDeadline = scenario === 'overtime' || scenario === 'expired';
    if (afterDeadline) challengeService.setPreviewTime(CHALLENGE_END_MS - 60_000);
    const transportUrl = '/src/services/databaseTransport.ts';
    const { getDatabase, ref, set } = await import(transportUrl);
    await set(ref(getDatabase(), `verb_mastery/challenges/cap125-2026-10-training/${slug}`), null);
    for (const word of words) await challengeService.recordTrainingMiss(slug, word, 1);
    if (afterDeadline) challengeService.setPreviewTime(CHALLENGE_END_MS + 86_400_000);
  }, { slug, scenario, words });
}

async function cards(page: Page) {
  return page.evaluate(async slug => {
    const serviceUrl = '/src/services/challengeService.ts';
    const { challengeService } = await import(serviceUrl) as Service;
    return challengeService.readTraining(slug);
  }, slug);
}

async function firstPuzzle(page: Page) {
  await expect(page.getByTestId('training-cap-strip')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as any).__capGenerated.length)).toBeGreaterThan(0);
  return page.evaluate(() => (window as any).__capGenerated[0]) as Promise<Generated>;
}

async function place(page: Page, puzzle: Generated) {
  const solution = puzzle.result.solutions[0];
  for (let index = 0; index < solution.mot.length; index++) {
    const row = solution.position[0] + (solution.direction === 'V' ? index : 0);
    const col = solution.position[1] + (solution.direction === 'H' ? index : 0);
    if (puzzle.result.grille[row][col]) continue;
    await page.locator(`button[aria-label="Jeton ${solution.mot[index]}"]:enabled`).first().click();
    await page.locator(`[data-cell="${row}-${col}"]`).click();
  }
}

test('unsupported verbs never enter training; pass and reveal preserve history across reload', async ({ page }) => {
  await seed(page, 'active', ['AIMER', 'RAVOIR', 'SCRABBLER']);
  expect(Object.keys(await cards(page))).toEqual(['AIMER']);
  await page.goto(`${url}/training?mode=cap`);
  await firstPuzzle(page);
  await page.getByRole('button', { name: 'Passer, sans voir la réponse', exact: true }).click();
  await expect.poll(async () => (await cards(page)).AIMER.passes).toBe(1);
  await expect(page.getByTestId('training-cap-pending')).toHaveText('1');
  await page.reload();
  await firstPuzzle(page);
  await page.getByRole('button', { name: 'Voir la solution', exact: true }).click();
  await expect(page.getByTestId('training-cap-verdict')).toContainText('reste dans ton training');
  const after = (await cards(page)).AIMER;
  expect(after).toMatchObject({ passes: 1, reviews: 1, hits: 0 });
  expect(after.clearedAt).toBeUndefined();
  await page.goto(`${url}/verbs?vue=training`);
  await expect(page.getByTestId('cap125-training-hub')).toBeVisible();
  await expect(page.getByTestId('cap125-training-pending')).toHaveText('1');
  await expect(page.getByTestId('cap125-training-start')).toHaveCount(0);
});

test('a CAP timeout adds only the expected infinitive that was not found', async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, 'active', []);
  await page.evaluate(async slug => {
    const serviceUrl = '/src/services/challengeService.ts';
    const { challengeService } = await import(serviceUrl) as Service;
    await challengeService.reserveValidation(slug, 1);
    await challengeService.saveActiveSession(slug, {
      batchIndex: 0, currentIndex: 0, sessionWords: ['LIER', ...Array(29).fill('AIMER')],
      validationScore: 0, sessionErrors: [], lastSaved: Date.now(),
    });
  }, slug);
  await page.clock.install();
  await page.goto(`${url}/verbs`);
  await page.getByRole('button', { name: /Reprendre le Lot/ }).click();
  const input = page.getByRole('searchbox', { name: /Proposer un infinitif/ });
  await input.fill('LIER');
  await expect(input).toHaveValue('');
  await page.clock.runFor(18_100);
  await expect.poll(async () => Object.keys(await cards(page))).toEqual(['LIRE']);
  expect((await cards(page)).LIRE).toMatchObject({ misses: 1, hits: 0, lot: 1 });
});

test('one real conjugation clears an optional card after the challenge has already been won', async ({ page }, info) => {
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.text().includes('Training result could not')) console.log(message.text()); });
  await seed(page, 'lotsDone');
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-coach')).toContainText('Premier à boucler le défi');
  await expect(page.getByTestId('cap125-wallet')).toContainText('5 250 F acquis');
  await page.getByRole('button', { name: 'Le groupe', exact: true }).click();
  await expect(page.getByTestId('cap125-board')).toContainText('TRAINING_TEST boucle le défi en premier');
  await page.goto(`${url}/verbs`);
  await page.getByTestId('cap125-training-primary').click();
  const puzzle = await firstPuzzle(page);
  expect(puzzle.targetWord).not.toBe('AIMER'); expect(puzzle.targetWord).toHaveLength(7);
  await place(page, puzzle);
  await page.getByRole('button', { name: 'Valider le coup', exact: true }).click();
  await expect(page.getByTestId('training-cap-verdict')).toContainText('AIMER sort de ton training CAP');
  expect((await cards(page)).AIMER).toMatchObject({ reviews: 1, hits: 1 });
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-wallet')).toContainText('5 250 F acquis');
  await expect(page.getByTestId('cap125-coach')).toContainText('Premier à boucler le défi');
  await page.reload();
  await expect(page.getByTestId('cap125-wallet')).toContainText('5 250 F acquis');
  expect((await cards(page)).AIMER.hits).toBe(1);
  await page.screenshot({ path: `node_modules/.cache/cap-training-${info.project.name}-winner.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('quota promotes training while the wallet and card statistics stay visible', async ({ page }, info) => {
  await seed(page, 'quota', ['AIMER', 'DANSER']);
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-wallet')).toContainText('900 F acquis');
  await expect(page.getByTestId('cap125-training-primary')).toContainText('2');
  await page.getByTestId('cap125-training-open').click();
  await expect(page.getByTestId('cap125-training-stats')).toContainText('À retrouver');
  await expect(page.getByTestId('cap125-training-card')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `node_modules/.cache/cap-training-${info.project.name}-cards.png`, fullPage: true });
  await page.getByTestId('cap125-training-board').focus();
  await expect(page.getByTestId('cap125-training-board')).toBeFocused();
  await page.keyboard.press('Enter');
  await firstPuzzle(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `node_modules/.cache/cap-training-${info.project.name}-board.png`, fullPage: true });
});

test('two completed milestones trigger a coach reminder without holding the 300 F', async ({ page }) => {
  await seed(page, 'training', ['AIMER']);
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-training-reminder')).toContainText('2 paliers franchis');
  await expect(page.getByTestId('cap125-training-reminder')).toContainText('Tes gains restent acquis');
  await expect(page.getByTestId('cap125-wallet')).toContainText('300 F acquis');
  await page.getByRole('button', { name: 'Travailler mes conjugaisons', exact: true }).click();
  await firstPuzzle(page);
});

test('a different legal scrabble cannot clear the targeted CAP verb', async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, 'active', ['TRIER']);
  // A deterministic, legal board lets both TRIERAI and TIRERAI be placed.
  // Only puzzle generation is fixed; the real worker still arbitrates both moves.
  const fixture = {
    id: 'cap-anagram-fixture', rack: [...'TRIERAI'],
    boardConfig: { rows: 15, cols: 15, initialTiles: [{ row: 7, col: 7, char: 'I' }] },
    solution: { word: 'TRIERAI', row: 6, col: 3, direction: 'H', score: 60 },
    metadata: { wordsOnBoard: [], tilesOnBoard: 1, legalPlacements: 2, difficulty: 'facile', generationMs: 1 },
    origine: { verbe: 'TRIER', source: 'cap', raison: 'Raté au lot 1 du CAP 125' },
  };
  await page.route(/\/src\/services\/trainingService\.ts(?:\?t=\d+)?$/, async route => {
    await route.fulfill({ contentType: 'text/javascript', body: `
      export * from '/src/services/trainingService.ts?fixture-original';
      import {generateBatch as original} from '/src/services/trainingService.ts?fixture-original';
      export const generateBatch = async (size, onPuzzle, mode, cap) => {
        if (mode !== 'cap') return original(size, onPuzzle, mode, cap);
        const puzzle = ${JSON.stringify(fixture)};
        onPuzzle?.(puzzle, 0); return [puzzle];
      };
    ` });
  });
  await page.goto(`${url}/training?mode=cap`);
  await expect(page.getByTestId('training-cap-strip')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('training-cap-objective')).toHaveText('Conjugue TRIER et pose tous les jetons.');
  const grid: (string | null)[][] = Array.from({ length: 15 }, () => Array(15).fill(null));
  grid[7][7] = 'I';
  await place(page, { targetWord: 'TIRERAI', result: { grille: grid, tirage: fixture.rack, solutions: [{ mot: 'TIRERAI', position: [6, 3], direction: 'H' }] } });
  await page.getByRole('button', { name: 'Valider le coup', exact: true }).click();
  await expect(page.getByText(/TIRERAI est bien jouable \(\d+ pts\).*place une conjugaison de TRIER/)).toBeVisible();
  expect((await cards(page)).TRIER.clearedAt).toBeUndefined();
  await page.getByRole('button', { name: 'Reprendre les jetons posés', exact: true }).click();
  await place(page, { targetWord: 'TRIERAI', result: { grille: grid, tirage: fixture.rack, solutions: [{ mot: 'TRIERAI', position: [6, 3], direction: 'H' }] } });
  await page.getByRole('button', { name: 'Valider le coup', exact: true }).click();
  await expect(page.getByTestId('training-cap-verdict')).toContainText('TRIER sort de ton training CAP');
});

for (const state of ['empty', 'error', 'loading'] as const) {
  test(`CAP training stays accessible from the ${state} state of another training mode`, async ({ page }) => {
    await seed(page, 'active');
    await page.evaluate(() => localStorage.setItem('faizers_training_mode', 'verbes'));
    await page.route(/\/src\/services\/trainingService\.ts(?:\?t=\d+)?$/, async route => {
      await route.fulfill({ contentType: 'text/javascript', body: `
        export * from '/src/services/trainingService.ts?access-original';
        import {generateBatch as original} from '/src/services/trainingService.ts?access-original';
        import {AucunVerbeJoue} from '/src/services/verbTargetsService.ts';
        export const generateBatch = async (size, onPuzzle, mode, cap) => {
          if (mode === 'cap') return original(size, onPuzzle, mode, cap);
          ${state === 'empty' ? 'throw new AucunVerbeJoue(true);' : state === 'error' ? "throw new Error('Chargement indisponible pour ce test');" : 'return new Promise(() => {});'}
        };
      ` });
    });
    await page.goto(`${url}/training`);
    await expect(page.getByTestId('training-access')).toBeVisible();
    const capTab = page.getByTestId('training-mode-cap');
    await expect(capTab).toBeVisible();
    await expect(capTab.getByTestId('cap125-training-bubble')).toHaveText('1');
    await capTab.click();
    await firstPuzzle(page);
    await expect(page.getByTestId('training-context')).toHaveCount(0);
    await expect(page.getByTestId('training-cap-strip').getByRole('link', { name: 'Mes cartes' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.getByRole('button', { name: 'Voir la solution', exact: true }).click();
    await expect(page.getByTestId('training-context')).toBeVisible();
  });
}

test('125 lots completed in time allow training and the champion bonus after the deadline', async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, 'overtime');
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-coach')).toContainText('même après la fin des dix jours');
  await expect(page.getByTestId('cap125-wallet')).toContainText('5 250 F acquis');
  await page.getByTestId('cap125-training-primary').click();
  const puzzle = await firstPuzzle(page);
  await place(page, puzzle);
  await page.getByRole('button', { name: 'Valider le coup', exact: true }).click();
  await expect(page.getByTestId('training-cap-verdict')).toContainText('AIMER sort');
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-wallet')).toContainText('5 250 F acquis');
  await expect(page.getByTestId('cap125-coach')).toContainText('Premier à boucler le défi');
});

test('an incomplete 124-lot journey cannot train or validate lot 125 after the deadline', async ({ page }) => {
  await seed(page, 'expired');
  await page.goto(`${url}/verbs`);
  await expect(page.getByTestId('cap125-coach')).toContainText('Validation des lots terminée');
  await expect(page.getByTestId('cap125-wallet')).toContainText('2 100 F acquis');
  await expect(page.getByTestId('cap125-training-primary')).toHaveCount(0);
  await page.getByTestId('cap125-training-open').click();
  await expect(page.getByTestId('cap125-training-hub')).toContainText('Tes cartes restent conservées');
  await expect(page.getByTestId('cap125-training-board')).toHaveCount(0);
  await page.goto(`${url}/training?mode=cap`);
  await expect(page.getByTestId('training-cap-closed')).toBeVisible();
  const errors = await page.evaluate(async slug => {
    const serviceUrl = '/src/services/challengeService.ts';
    const { challengeService } = await import(serviceUrl) as Service;
    const errors: string[] = [];
    for (const action of [() => challengeService.reserveValidation(slug, 125), () => challengeService.recordTrainingResult(slug, 'AIMER', 'hit')]) {
      try { await action(); } catch (error) { errors.push(String(error)); }
    }
    return errors;
  }, slug);
  expect(errors).toHaveLength(2);
  expect((await cards(page)).AIMER.clearedAt).toBeUndefined();
});
