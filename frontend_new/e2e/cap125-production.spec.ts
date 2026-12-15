import { test, expect } from '@playwright/test';
import { build } from 'esbuild';

const databaseUrl = 'http://127.0.0.1:9000';
const namespace = 'wwl-faizers-default-rtdb';
const rootPath = 'verb_mastery/challenges/cap125-2026-10';
const day = 86_400_000;
async function put(path: string, data: unknown) {
  const result = await fetch(`${databaseUrl}/${path}.json?ns=${namespace}`, { method: 'PUT', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  expect(result.status, await result.text()).toBe(200);
}
async function read(path: string) {
  const result = await fetch(`${databaseUrl}/${path}.json?ns=${namespace}`);
  expect(result.status).toBe(200); return result.json();
}
async function harness(shifted = false, closed = false) {
  const { readFile } = await import('node:fs/promises');
  const start = new Date(Date.now() - 10 * day).toISOString();
  const end = new Date(Date.now() + (closed ? -1 : 10) * day).toISOString();
  const result = await build({
    stdin: { contents: "import {challengeService} from './src/services/challengeService'; window.__cap125Test = challengeService;", resolveDir: process.cwd() },
    bundle: true, write: false, format: 'iife', platform: 'browser',
    define: { 'import.meta.env': JSON.stringify({ DEV: false, VITE_CAP125_DATABASE_EMULATOR: 'true' }) },
    plugins: shifted ? [{ name: 'isolated-test-dates', setup(builder) {
      builder.onLoad({ filter: /challengeRules\.ts$/ }, async ({ path }) => ({ loader: 'ts', contents: (await readFile(path, 'utf8')).replace('2026-10-30T20:00:00+01:00', start).replace('2026-11-08T23:59:59.999+01:00', end) }));
    } }] : [],
  });
  return { script: result.outputFiles[0].text, start: Date.parse(start), end: Date.parse(end) };
}
test.beforeEach(async ({ page }) => {
  const { makeChallengeRules } = await import('../../scripts/generate-cap125-rules.mjs');
  await put('', null); await put('.settings/rules', makeChallengeRules());
  await page.route('**/*', route => ['127.0.0.1', 'localhost'].includes(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
});

test('real SDK permits training after the deadline only for players with 125 timely lots', async ({ page }) => {
  const { makeChallengeRules } = await import('../../scripts/generate-cap125-rules.mjs');
  const bundled = await harness(true, true);
  await put('.settings/rules', makeChallengeRules(bundled.start, bundled.end));
  const last = Date.now() - 2 * day;
  const people = ['FIRST', 'SECOND'].map((slug, admissionIndex) => {
    const count = slug === 'FIRST' ? 125 : 124;
    return {
      slug, displayName: slug, admissionIndex, joinedAt: bundled.start - 60_000,
      lotCount: count, currentBatch: 124, lastValidatedAt: last, prizeEligible: true,
      validatedBatches: Array.from({length: count}, (_, i) => i + 1),
      validationTimes: Object.fromEntries(Array.from({length: count}, (_, i) => [i + 1, last - (5 - Math.floor(i / 24)) * day - (4 - i % 24) * 60_000])),
      ...(count === 125 ? {finishedAt: last, finishOrder: 1} : {}),
    };
  });
  people[1].validationTimes['124'] = last;
  await put(rootPath, {admissionCount: 2, admissionOrder: ['FIRST','SECOND'], finisherCount: 1, finishers: ['FIRST'], participants: Object.fromEntries(people.map(p => [p.slug,p]))});
  const trainingRoot = 'verb_mastery/challenges/cap125-2026-10-training';
  const card = {revision: 0, lot: 1, addedAt: last, lastMissedAt: last, misses: 1, hits: 0, reviews: 0, passes: 0};
  for (const slug of ['FIRST','SECOND']) await put(`${trainingRoot}/${slug}`, {cards: {AIMER: card}, pending: {AIMER: true}});
  await page.route('**/sdk-harness.html', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><title>Overtime SDK test</title>'}));
  await page.goto('/sdk-harness.html'); await page.addScriptTag({content: bundled.script});
  const outcome = await page.evaluate(async () => {
    const service = (window as any).__cap125Test;
    const failures: string[] = [];
    for (const action of [() => service.reserveValidation('SECOND',125), () => service.recordTrainingResult('SECOND','AIMER','hit')]) {
      try {await action();} catch (error) {failures.push(String(error));}
    }
    await service.recordTrainingMiss('FIRST','DANSER',1);
    await service.recordTrainingResult('FIRST','AIMER','pass');
    await service.recordTrainingResult('FIRST','AIMER','hit');
    return failures;
  });
  expect(outcome).toHaveLength(2);
  const state = await read(rootPath);
  expect(state.finishers).toEqual(['FIRST']);
  expect(state.participants.FIRST.completedAt).toBeUndefined();
  const training = await read(trainingRoot);
  expect(Object.keys(training.FIRST.cards)).toEqual(['AIMER']);
  expect(training.FIRST.pending).toBeUndefined();
  expect(training.SECOND.pending).toEqual({AIMER: true});
});

test('production build joins with real Firebase SDK, survives reload and enforces nine concurrent places', async ({ page }) => {
  const errors: string[] = [], productionRequests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/https?:\/\/[^/]*(firebase|googleapis)/.test(request.url())) productionRequests.push(request.url()); });
  await page.addInitScript(() => localStorage.setItem('cap125-preview-clock-v1', JSON.stringify({ simulatedAt: Date.parse('2035-01-01'), realAt: Date.now() })));
  await page.goto('/verbs');
  const poster = page.getByTestId('cap125-announcement');
  await expect(poster).toBeVisible({ timeout: 20_000 });
  await expect(poster).toContainText('30 octobre');
  await expect(page.getByTestId('cap125-previewtools')).toHaveCount(0);
  await poster.getByRole('button', { name: "Je m'inscris", exact: true }).click();
  await page.getByPlaceholder('Ex: MARIE, ALEX, FARES...').fill('PRODUCTION_SMOKE');
  await page.getByRole('button', { name: /Créer le profil et commencer/ }).click();
  const join = page.getByTestId('cap125-join-modal');
  await expect(join).toBeVisible();
  await join.getByRole('button', { name: "Je m'inscris gratuitement", exact: true }).click();
  await expect(page.getByTestId('cap125-progress')).toContainText('0/125');
  await expect(page.getByTestId('cap125-wallet')).toContainText('0 F acquis');
  await page.reload();
  await expect(page.getByTestId('cap125-coach')).toContainText('Tu es inscrit');
  await expect(page.getByTestId('cap125-wallet')).toContainText('0 F acquis');
  const original = await read(rootPath);
  expect(original.admissionCount).toBe(1); expect(original.participants.PRODUCTION_SMOKE.lotCount).toBe(0);
  const bundled = await harness(); await page.addScriptTag({ content: bundled.script });
  const result = await page.evaluate(async () => {
    const service = (window as any).__cap125Test;
    let coldError = ''; try { await service.reserveValidation('PRODUCTION_SMOKE', 1); } catch (error) { coldError = String(error); }
    await service.saveActiveSession('PRODUCTION_SMOKE', { batchIndex: 0, currentIndex: 0, sessionWords: ['AIMER'], validationScore: 0, lastSaved: Date.now() });
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => service.join(`CONCURRENT_${i}`, `CONCURRENT_${i}`)));
    return { coldError, accepted: attempts.filter(result => result.status === 'fulfilled').length, clock: service.now() };
  });
  expect(result.coldError).toContain('départ commun'); expect(result.accepted).toBe(8);
  expect(Math.abs(result.clock - Date.now())).toBeLessThan(60_000);
  const state = await read(rootPath); expect(state.admissionCount).toBe(9);
  expect(state.sessions.PRODUCTION_SMOKE.sessionWords).toEqual(['AIMER']);
  expect(productionRequests).toEqual([]); expect(errors).toEqual([]);
});

test('cold real-SDK transactions validate lots and retain the first finisher', async ({ page }) => {
  const { makeChallengeRules } = await import('../../scripts/generate-cap125-rules.mjs');
  const bundled = await harness(true); await put('.settings/rules', makeChallengeRules(bundled.start, bundled.end));
  const last = Date.now() - 2 * 3_600_000;
  const people = ['FIRST', 'SECOND'].map((slug, admissionIndex) => ({
    slug, displayName: slug, admissionIndex, joinedAt: bundled.start - 60_000,
    lotCount: 124, currentBatch: 124, lastValidatedAt: last, prizeEligible: true,
    validatedBatches: Array.from({ length: 124 }, (_, i) => i + 1),
    validationTimes: Object.fromEntries(Array.from({ length: 124 }, (_, i) => [i + 1, last - (5 - Math.floor(i / 24)) * day - (3 - i % 24) * 60_000])),
  }));
  await put(rootPath, { admissionCount: 2, admissionOrder: ['FIRST', 'SECOND'], finisherCount: 0, participants: Object.fromEntries(people.map(p => [p.slug, p])) });
  await page.goto('/'); await page.addScriptTag({ content: bundled.script });
  const outcome = await page.evaluate(async () => {
    const service = (window as any).__cap125Test;
    await service.reserveValidation('FIRST', 125); const first = await service.recordValidation('FIRST', 'FIRST', 125);
    await service.reserveValidation('SECOND', 125); const second = await service.recordValidation('SECOND', 'SECOND', 125);
    const replay = await service.recordValidation('FIRST', 'FIRST', 125);
    return { first, second, replay };
  });
  expect(outcome.first.finishOrder).toBe(1); expect(outcome.second.finishOrder).toBe(2);
  expect(outcome.first.lotCount).toBe(125); expect(outcome.replay).toEqual(outcome.first);
  const state = await read(rootPath); expect(state.finishers).toEqual(['FIRST', 'SECOND']); expect(state.finisherCount).toBe(2);
});

test('real SDK keeps optional training cards atomic while recording the order of lot finishes', async ({ page, context }) => {
  test.setTimeout(120_000);
  const { makeChallengeRules } = await import('../../scripts/generate-cap125-rules.mjs');
  const bundled = await harness(true);
  await put('.settings/rules', makeChallengeRules(bundled.start, bundled.end));
  const last = Date.now() - 2 * 3_600_000;
  const participants = ['FIRST', 'SECOND'].map((slug, admissionIndex) => ({
    slug, displayName: slug, admissionIndex, joinedAt: bundled.start - 60_000,
    lotCount: 124, currentBatch: 124, lastValidatedAt: last, prizeEligible: true,
    validatedBatches: Array.from({ length: 124 }, (_, i) => i + 1),
    validationTimes: Object.fromEntries(Array.from({ length: 124 }, (_, i) => [i + 1, last - (5 - Math.floor(i / 24)) * day - (3 - i % 24) * 60_000])),
  }));
  await put(rootPath, { admissionCount: 2, admissionOrder: ['FIRST', 'SECOND'], finisherCount: 0, participants: Object.fromEntries(participants.map(p => [p.slug, p])) });
  const other = await context.newPage();
  for (const target of [page, other]) {
    await target.route('**/sdk-harness.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Isolated CAP SDK test</title>' }));
    await target.goto('/sdk-harness.html');
    await target.addScriptTag({ content: bundled.script });
  }
  await page.evaluate(async () => {
    const service = (window as any).__cap125Test;
    await service.recordTrainingMiss('FIRST', 'AIMER', 1);
    await service.recordTrainingMiss('FIRST', 'RAVOIR', 1);
  });
  await Promise.all([page, other].map(target => target.evaluate(async () => {
    const service = (window as any).__cap125Test;
    await service.recordTrainingMiss('FIRST', 'AIMER', 1);
  })));
  const trainingPath = 'verb_mastery/challenges/cap125-2026-10-training/FIRST';
  let training = await read(trainingPath);
  expect(Object.keys(training.cards)).toEqual(['AIMER']);
  expect(training.cards.AIMER.misses).toBe(3); expect(training.pending).toEqual({ AIMER: true });
  const outcome = await page.evaluate(async () => {
    const service = (window as any).__cap125Test;
    await service.reserveValidation('FIRST', 125); const first = await service.recordValidation('FIRST', 'FIRST', 125);
    await service.reserveValidation('SECOND', 125); const second = await service.recordValidation('SECOND', 'SECOND', 125);
    await service.recordTrainingResult('FIRST', 'AIMER', 'pass');
    await service.recordTrainingResult('FIRST', 'AIMER', 'hit');
    return { first, second };
  });
  expect(outcome.first.finishedAt).toBeTruthy(); expect(outcome.first.completedAt).toBeUndefined();
  expect(outcome.second.finishOrder).toBe(2);
  const state = await read(rootPath);
  expect(state.finishers).toEqual(['FIRST', 'SECOND']);
  expect(state.participants.FIRST.finishOrder).toBe(1);
  expect(state.completers).toBeUndefined();
  training = await read(trainingPath);
  expect(training.pending).toBeUndefined();
  expect(training.cards.AIMER).toMatchObject({ hits: 1, reviews: 1, passes: 1, misses: 3 });
  await other.close();
});
