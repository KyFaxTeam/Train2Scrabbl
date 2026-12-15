import { expect, test, type Page } from '@playwright/test';

type ServiceModule = typeof import('../src/services/challengeService');
type Participant = import('../src/services/challengeRules').ChallengeParticipant;
const previewUrl = 'http://127.0.0.1:5173/verbs';
const databaseRequests = new WeakMap<Page, string[]>();
const databaseUrl = /firebaseio\.com|firebasedatabase\.app/i;

test.describe('CAP 125 simple local service', () => {
  test.beforeEach(async ({ page, context }) => {
    const requests: string[] = [];
    databaseRequests.set(page, requests);
    context.on('request', request => { if (databaseUrl.test(request.url())) requests.push(request.url()); });
    page.on('websocket', socket => { if (databaseUrl.test(socket.url())) requests.push(socket.url()); });
    await context.route('**/*', route => {
      const hostname = new URL(route.request().url()).hostname;
      return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname) ? route.continue() : route.abort();
    });
    await page.goto(previewUrl, { waitUntil: 'domcontentloaded' });
  });
  test.afterEach(async ({ page }) => {
    expect(databaseRequests.get(page), 'Local preview must never contact production RTDB').toEqual([]);
  });

  test('concurrent admission reserves nine places, excludes Bado and keeps rejoining idempotent', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const read = () => new Promise<Participant[]>(resolve => {
        const off = service.subscribe(list => { off(); resolve(list); });
      });
      service.setPreviewTime(module.CHALLENGE_START_MS - 60_000);
      let badoError = '';
      try { await service.join('BADO', 'BADO'); } catch (error) { badoError = String(error); }
      const admissions = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => service.join(`PLAYER_${i}`, `Player ${i}`)));
      const before = await read();
      service.setPreviewTime(module.CHALLENGE_START_MS + 60_000);
      await service.join(before[0].slug, 'A CHANGED NAME');
      return { local: module.IS_LOCAL_PREVIEW, badoError, accepted: admissions.filter(item => item.status === 'fulfilled').length, rejected: admissions.filter(item => item.status === 'rejected').length, before, after: await read() };
    });
    expect(result.local).toBe(true); expect(result.badoError).toMatch(/Bado.*hors concours/i);
    expect(result.accepted).toBe(9); expect(result.rejected).toBe(3);
    expect(result.before).toHaveLength(9); expect(result.after).toEqual(result.before);
    expect(result.before.every(p => p.prizeEligible && p.validatedBatches.length === 0)).toBe(true);
  });

  test('48 daily and 8 rolling hourly validations, midnight and replays preserve quota semantics', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const minute = 60_000, hour = 60 * minute, day = 24 * hour;
      const reject = async (action: () => Promise<unknown>) => { try { await action(); return ''; } catch (error) { return String(error); } };
      const validate = async (batch: number) => { await service.reserveValidation('TEST', batch); return (await service.recordValidation('TEST', 'TEST', batch))!; };
      service.setPreviewTime(module.CHALLENGE_START_MS - hour); await service.join('TEST', 'TEST');
      service.setPreviewTime(module.CHALLENGE_START_MS + 12 * hour);
      const first = await validate(1);
      const replay = (await service.recordValidation('TEST', 'TEST', 1))!;
      const skipError = await reject(() => service.reserveValidation('TEST', 3));
      let participant = replay;
      for (let batch = 2; batch <= 8; batch++) participant = await validate(batch);
      const eight = module.getQuota(participant, service.now());
      const hourError = await reject(() => service.reserveValidation('TEST', 9));
      service.setPreviewTime(service.now() + 61 * minute);
      for (let batch = 9; batch <= 16; batch++) participant = await validate(batch);
      const midnight = (Math.floor((service.now() + hour) / day) + 1) * day - hour;
      for (let batch = 17; batch <= 40; batch++) {
        if ((batch - 1) % 8 === 0) service.setPreviewTime(service.now() + 61 * minute);
        participant = await validate(batch);
      }
      service.setPreviewTime(midnight - 20 * minute);
      for (let batch = 41; batch <= 48; batch++) participant = await validate(batch);
      const fortyEight = module.getQuota(participant, service.now());
      const dayError = await reject(() => service.reserveValidation('TEST', 49));
      service.setPreviewTime(midnight);
      const atMidnight = module.getQuota(participant, service.now());
      const midnightError = await reject(() => service.reserveValidation('TEST', 49));
      service.setPreviewTime(atMidnight.nextAvailableAt! + 100);
      const nextDay = await validate(49);
      return { first, replay, skipError, eight, hourError, fortyEight, dayError, atMidnight, midnightError, nextDay, earliestAfterMidnight: participant.validationTimes['41'] + hour };
    });
    expect(result.replay).toEqual(result.first); expect(result.skipError).toMatch(/prochain lot|ordre/i);
    expect(result.eight).toMatchObject({ dailyUsed: 8, hourlyUsed: 8, canValidate: false });
    expect(result.hourError).toMatch(/huit.*heure/i);
    expect(result.fortyEight).toMatchObject({ dailyUsed: 48, dailyRemaining: 0, hourlyUsed: 8, canValidate: false });
    expect(result.dayError).toMatch(/48.*jour/i);
    expect(result.atMidnight).toMatchObject({ dailyUsed: 0, dailyRemaining: 48, hourlyUsed: 8, canValidate: false });
    expect(result.atMidnight.nextAvailableAt).toBe(result.earliestAfterMidnight);
    expect(result.midnightError).toMatch(/huit.*heure/i);
    expect(result.nextDay.validatedBatches).toHaveLength(49);
  });

  test('the eighth 30/30 lot earns 150 immediately and wallet plus session survive reload', async ({ page }) => {
    const initial = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      service.setPreviewTime(module.CHALLENGE_START_MS - 60_000); await service.join('TEST', 'TEST');
      service.setPreviewTime(module.CHALLENGE_START_MS + 30 * 60_000);
      let participant: Participant | null = null;
      for (let batch = 1; batch <= 8; batch++) { await service.reserveValidation('TEST', batch); participant = await service.recordValidation('TEST', 'TEST', batch); }
      await service.saveActiveSession('TEST', { batchIndex: 8, currentIndex: 3, sessionWords: ['TESTER'], validationScore: 3, sessionErrors: [], lastSaved: Date.now() });
      return { participant, row: module.rankChallenge([participant!], service.now()).rows[0], apiHasQuiz: 'startQuiz' in service || 'getQuiz' in service || 'answerQuiz' in service };
    });
    expect(initial.apiHasQuiz).toBe(false);
    expect(initial.row).toMatchObject({ lots: 8, earnedPrize: 150, prize: 150, pendingPrize: 0 });
    expect(initial.participant).not.toHaveProperty('confirmedMilestones');
    expect(initial.participant).not.toHaveProperty('milestoneAttempts');
    await page.reload({ waitUntil: 'domcontentloaded' });
    const reloaded = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const list = await new Promise<Participant[]>(resolve => { const off = service.subscribe(items => { off(); resolve(items); }); });
      const session = await new Promise<unknown>(resolve => { const off = service.subscribeSession('TEST', item => { off(); resolve(item); }); });
      return { row: module.rankChallenge(list, service.now()).rows[0], session };
    });
    expect(reloaded.row).toEqual(initial.row);
    expect(reloaded.session).toMatchObject({ batchIndex: 8, currentIndex: 3, validationScore: 3 });
  });

  test('the first real 125-lot finisher earns 5250 immediately, second 2250, order never changes', async ({ page }) => {
    test.setTimeout(120_000);
    const initial = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const minute = 60_000, day = 86_400_000;
      service.setPreviewTime(module.CHALLENGE_START_MS - minute);
      await Promise.all(['FIRST', 'SECOND'].map(slug => service.join(slug, slug)));
      let participants: Participant[] = [];
      for (let batch = 1; batch <= 125; batch++) {
        const index = batch - 1;
        service.setPreviewTime(module.CHALLENGE_START_MS + 30 * minute + Math.floor(index / 24) * day + Math.floor((index % 24) / 8) * 61 * minute + (index % 8) * 2 * minute);
        await Promise.all(['FIRST', 'SECOND'].map(slug => service.reserveValidation(slug, batch)));
        participants = (await Promise.all(['FIRST', 'SECOND'].map(slug => service.recordValidation(slug, slug, batch)))).filter((p): p is Participant => p !== null);
      }
      const immediate = module.rankChallenge(participants, service.now());
      const finishTime = service.now();
      service.setPreviewTime(module.CHALLENGE_END_MS + 1);
      const replay = await service.recordValidation('FIRST', 'FIRST', 125);
      await service.previewScenario('LATER', 'LATER', 'winner');
      const list = await new Promise<Participant[]>(resolve => { const off = service.subscribe(items => { off(); resolve(items); }); });
      return { immediate, finishTime, end: module.CHALLENGE_END_MS, replay, afterPreview: module.rankChallenge(list, service.now()), localNow: service.now() };
    });
    expect(initial.finishTime).toBeLessThan(initial.end);
    expect(initial.immediate.winner).toMatchObject({ slug: 'FIRST', finishOrder: 1, earnedPrize: 2250, prize: 5250 });
    expect(initial.immediate.rows.find(p => p.slug === 'SECOND')).toMatchObject({ finishOrder: 2, prize: 2250, pendingPrize: 0 });
    expect(initial.replay?.finishedAt).toBe(initial.immediate.winner?.finishedAt);
    expect(initial.replay?.finishOrder).toBe(1);
    expect(initial.afterPreview.winner?.slug).toBe('FIRST');
    expect(initial.afterPreview.rows.find(p => p.slug === 'LATER')?.finishOrder).toBe(3);
    expect(initial.localNow).toBeLessThan(initial.end);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const reloaded = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const list = await new Promise<Participant[]>(resolve => { const off = service.subscribe(items => { off(); resolve(items); }); });
      return module.rankChallenge(list, service.now());
    });
    expect(reloaded.winner).toMatchObject({ slug: 'FIRST', finishOrder: 1, prize: 5250 });
    expect(reloaded.rows.find(p => p.slug === 'SECOND')?.prize).toBe(2250);
  });

  test('registration and validation obey start, expiry and closing boundaries; scenarios have valid proofs', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const url = '/src/services/challengeService.ts';
      const module = await import(url) as ServiceModule, service = module.challengeService;
      const reject = async (action: () => Promise<unknown>) => { try { await action(); return ''; } catch (error) { return String(error); } };
      service.setPreviewTime(module.CHALLENGE_START_MS - 60_000); await service.join('TEST', 'TEST');
      const beforeStart = await reject(() => service.reserveValidation('TEST', 1));
      service.setPreviewTime(module.CHALLENGE_START_MS + 60_000);
      const lateJoin = await reject(() => service.join('LATE', 'LATE'));
      await service.reserveValidation('TEST', 1);
      service.setPreviewTime(service.now() + 31 * 60_000);
      const expired = await reject(() => service.recordValidation('TEST', 'TEST', 1));
      await service.reserveValidation('TEST', 1);
      service.setPreviewTime(module.CHALLENGE_END_MS + 1);
      const closedRecord = await reject(() => service.recordValidation('TEST', 'TEST', 1));
      const closedReserve = await reject(() => service.reserveValidation('TEST', 1));
      const closedJoin = await reject(() => service.join('CLOSED', 'CLOSED'));
      const read = () => new Promise<Participant[]>(resolve => { const off = service.subscribe(items => { off(); resolve(items); }); });
      await service.previewScenario('TEST', 'TEST', 'milestone');
      const milestone = module.rankChallenge(await read(), service.now()).rows.find(p => p.slug === 'TEST');
      await service.previewScenario('TEST', 'TEST', 'quota');
      const quotaPlayer = (await read()).find(p => p.slug === 'TEST')!;
      const quota = module.getQuota(quotaPlayer, service.now());
      await service.previewScenario('TEST', 'TEST', 'winner');
      const winner = (await read()).find(p => p.slug === 'TEST')!;
      const validProofs = winner.validatedBatches.every(batch => {
        const at = winner.validationTimes[String(batch)];
        const prior = { ...winner, validatedBatches: winner.validatedBatches.filter(item => item < batch) };
        return module.getQuota(prior, at).canValidate;
      });
      const openWinner = module.rankChallenge(await read(), service.now()).winner;
      await service.previewScenario('TEST', 'TEST', 'results');
      const closedWinner = module.rankChallenge(await read(), service.now()).winner;
      return { beforeStart, lateJoin, closedJoin, expired, closedRecord, closedReserve, milestone, quota, validProofs, openWinner, closedWinner, now: service.now(), end: module.CHALLENGE_END_MS };
    });
    expect(result.beforeStart).toMatch(/départ commun/i); expect(result.lateJoin).toBe('');
    expect(result.closedJoin).toMatch(/inscriptions sont closes/i);
    expect(result.expired).toMatch(/certification a expiré/i);
    expect(result.closedRecord).toMatch(/période.*fermée/i); expect(result.closedReserve).toMatch(/période.*fermée/i);
    expect(result.milestone).toMatchObject({ lots: 8, earnedPrize: 150, prize: 150, pendingPrize: 0 });
    expect(result.quota).toMatchObject({ dailyUsed: 48, hourlyUsed: 8, canValidate: false });
    expect(result.validProofs).toBe(true);
    expect(result.openWinner).toMatchObject({ slug: 'TEST', prize: 5250 });
    expect(result.closedWinner).toMatchObject({ slug: 'TEST', prize: 5250 }); expect(result.now).toBeGreaterThan(result.end);
  });
});
