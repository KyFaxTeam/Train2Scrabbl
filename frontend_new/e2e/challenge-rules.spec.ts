import { expect, test } from '@playwright/test';
import {
  BUDGET,
  CHALLENGE_END_MS,
  CHALLENGE_LEARNING_END_MS,
  CHALLENGE_START_MS,
  DAILY_LIMIT,
  HOURLY_LIMIT,
  canValidateChallengeBatch,
  canTrainChallenge,
  countChallengeLots,
  getDayKey,
  getMilestoneStatus,
  getMilestones,
  getNextChallengeBatch,
  getProgressPrize,
  getQuota,
  isExcludedSlug,
  rankChallenge,
  summarizeTraining,
  isTrainingCardPending,
  type ChallengeParticipant,
  type ChallengeTrainingCard,
} from '../src/services/challengeRules';

// Pure tests: no browser or server is needed with --config=e2e.
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MINUTE = 60_000;
const at = (iso: string) => Date.parse(iso);

function participant(overrides: Partial<ChallengeParticipant> = {}): ChallengeParticipant {
  return {
    slug: 'TIBO',
    displayName: 'TIBO',
    joinedAt: CHALLENGE_START_MS - DAY,
    validatedBatches: [],
    validationTimes: {},
    currentBatch: 0,
    lastValidatedAt: 0,
    prizeEligible: true,
    ...overrides,
  };
}

function withLots(count: number, overrides: Partial<ChallengeParticipant> = {}): ChallengeParticipant {
  const p = participant();
  p.validatedBatches = Array.from({ length: count }, (_, index) => index + 1);
  for (const batch of p.validatedBatches) {
    const index = batch - 1;
    p.validationTimes[String(batch)] = CHALLENGE_START_MS + 5 * MINUTE
      + Math.floor(index / 24) * DAY + Math.floor((index % 24) / 8) * HOUR + (index % 8) * MINUTE;
  }
  p.currentBatch = Math.min(count, 124);
  p.lastValidatedAt = count ? p.validationTimes[String(count)] : 0;
  if (count === 125) {
    p.finishedAt = p.lastValidatedAt;
    // By default the training was already empty: the last lot completes the challenge.
    p.completedAt = p.lastValidatedAt;
    if (overrides.finishOrder !== undefined) p.completionOrder = overrides.finishOrder;
  }
  return { ...p, ...overrides };
}

test('the edition runs from Friday at 20:00 to Sunday 23:59:59.999, with limits of 48/day and 8/hour', () => {
  expect(CHALLENGE_START_MS).toBe(at('2026-10-30T20:00:00+01:00'));
  expect(CHALLENGE_END_MS).toBe(at('2026-11-08T23:59:59.999+01:00'));
  expect(CHALLENGE_LEARNING_END_MS).toBe(CHALLENGE_END_MS);
  expect(DAILY_LIMIT).toBe(48);
  expect(HOURLY_LIMIT).toBe(8);
});

test('fourteen eight-lot milestones and the final thirteen-lot milestone total exactly 2250 F', () => {
  const milestones = getMilestones();
  expect(milestones).toHaveLength(15);
  expect(milestones.slice(0, 14).every((m) => m.lotCount === 8 && m.prize === 150)).toBe(true);
  expect(milestones[14]).toMatchObject({ id: 15, fromBatch: 113, toBatch: 125, lotCount: 13, prize: 150 });
  expect(milestones.flatMap((m) => m.batches)).toEqual(Array.from({ length: 125 }, (_, index) => index + 1));
  expect([0, 7, 8, 16, 112, 120, 124, 125, 999].map(getProgressPrize)).toEqual([0, 0, 150, 300, 2100, 2100, 2100, 2250, 2250]);
  expect(getProgressPrize(Number.NaN)).toBe(0);
  expect(getProgressPrize(-8)).toBe(0);
  expect(countChallengeLots([1, 1, 2, 1.5, 0, 126, Number.NaN, Infinity])).toBe(2);
});

test('the eighth successful lot immediately earns the first 150 F without any additional proof', () => {
  const p = withLots(8);
  const eighthAt = p.validationTimes['8'];
  expect(getMilestoneStatus(p, eighthAt - 1)[0]).toMatchObject({ validatedLots: 7, complete: false, earned: false });
  expect(rankChallenge([p], eighthAt - 1).rows[0]).toMatchObject({ lots: 7, earnedPrize: 0, pendingPrize: 0 });
  expect(getMilestoneStatus(p, eighthAt)[0]).toMatchObject({ validatedLots: 8, complete: true, earned: true });
  expect(rankChallenge([p], eighthAt).rows[0]).toMatchObject({ lots: 8, earnedPrize: 150, pendingPrize: 0, prize: 150 });
  expect(rankChallenge([withLots(120)], CHALLENGE_END_MS).rows[0]).toMatchObject({ lots: 120, earnedPrize: 2100, pendingPrize: 0, prize: 2100 });
});

test('duplicate validations neither earn another milestone nor consume another quota place', () => {
  const p = withLots(8);
  const now = p.validationTimes['8'];
  const original = rankChallenge([p], now).rows[0];
  p.validatedBatches.push(8, 8, 1, 1.5, 126);
  expect(rankChallenge([p], now).rows[0]).toMatchObject({ lots: 8, earnedPrize: original.earnedPrize, prize: original.prize });
  expect(getQuota(p, now)).toMatchObject({ dailyUsed: 8, hourlyUsed: 8 });
  expect(canValidateChallengeBatch(p, 8, now)).toBe(true);
  expect(getQuota(p, now)).toMatchObject({ dailyUsed: 8, hourlyUsed: 8 });
});

test('day keys and the forty-eight-lot reset use Porto-Novo midnight rather than the host timezone', () => {
  expect(getDayKey(at('2026-11-02T22:59:59Z'))).toBe('2026-11-02');
  expect(getDayKey(at('2026-11-02T23:00:00Z'))).toBe('2026-11-03');
  const p = withLots(48);
  p.validationTimes = Object.fromEntries(p.validatedBatches.map((batch) => [String(batch),
    at('2026-11-02T08:00:00+01:00') + Math.floor((batch - 1) / 8) * HOUR + ((batch - 1) % 8) * MINUTE]));
  expect(getQuota(p, at('2026-11-02T23:59:59+01:00'))).toMatchObject({
    dailyUsed: 48, dailyRemaining: 0, canValidate: false, nextAvailableAt: at('2026-11-03T00:00:00+01:00'),
  });
  expect(getQuota(p, at('2026-11-03T00:00:00+01:00'))).toMatchObject({ dailyUsed: 0, dailyRemaining: 48, canValidate: true });
});

test('midnight resets the daily quota while the rolling sixty-minute window continues', () => {
  const p = withLots(48);
  p.validationTimes = Object.fromEntries(p.validatedBatches.map((batch) => [String(batch), batch <= 40
    ? at('2026-11-02T08:00:00+01:00') + Math.floor((batch - 1) / 8) * HOUR + ((batch - 1) % 8) * MINUTE
    : at('2026-11-02T23:40:00+01:00') + (batch - 41) * MINUTE]));
  const expected = at('2026-11-03T00:40:00+01:00');
  expect(getQuota(p, at('2026-11-02T23:59:00+01:00'))).toMatchObject({ dailyRemaining: 0, hourlyRemaining: 0, nextAvailableAt: expected });
  expect(getQuota(p, at('2026-11-03T00:00:00+01:00'))).toMatchObject({ dailyUsed: 0, hourlyUsed: 8, canValidate: false, nextAvailableAt: expected });
  expect(getQuota(p, expected)).toMatchObject({ dailyUsed: 0, hourlyUsed: 7, canValidate: true });
});

test('hourly capacity returns exactly sixty minutes after a distinct first validation', () => {
  const time = CHALLENGE_START_MS + 10 * MINUTE;
  const p = withLots(8);
  p.validationTimes = Object.fromEntries(p.validatedBatches.map((batch) => [String(batch), time]));
  p.validationTimes['9'] = time;
  expect(getQuota(p, time + HOUR - 1)).toMatchObject({ dailyUsed: 8, hourlyUsed: 8, canValidate: false, nextAvailableAt: time + HOUR });
  expect(getQuota(p, time + HOUR)).toMatchObject({ hourlyUsed: 0, hourlyRemaining: 8, canValidate: true });
});

test('new validations follow the lot sequence and edition window while replays stay available', () => {
  const p = participant();
  expect(getQuota(p, CHALLENGE_START_MS - 1)).toMatchObject({ canValidate: false, nextAvailableAt: CHALLENGE_START_MS });
  expect(getQuota(p, CHALLENGE_START_MS).canValidate).toBe(true);
  expect(getQuota(p, CHALLENGE_END_MS).canValidate).toBe(true);
  expect(getQuota(p, CHALLENGE_END_MS + 1)).toMatchObject({ canValidate: false, nextAvailableAt: null });
  expect(getNextChallengeBatch(participant({ validatedBatches: [1, 2, 4] }))).toBe(3);
  expect(canValidateChallengeBatch(p, 2, CHALLENGE_START_MS)).toBe(false);
  expect(canValidateChallengeBatch(p, 1, CHALLENGE_START_MS)).toBe(true);
  expect(canValidateChallengeBatch(withLots(8), 8, CHALLENGE_END_MS + DAY)).toBe(true);
  expect(getNextChallengeBatch(withLots(125))).toBeNull();
  expect(getQuota(withLots(125), CHALLENGE_END_MS).nextAvailableAt).toBeNull();
});

test('no champion exists before lot 125, and the first finisher receives 5250 F immediately', () => {
  const p = withLots(125, { finishOrder: 1 });
  const finishedAt = p.validationTimes['125'];
  const before = rankChallenge([p], finishedAt - 1);
  expect(before.winner).toBeNull();
  expect(before.winners).toEqual([]);
  expect(before.rows[0]).toMatchObject({ lots: 124, earnedPrize: 2100, prize: 2100 });
  expect(before.rows[0].finishRank).toBeUndefined();
  const after = rankChallenge([p], finishedAt);
  expect(after.winners).toHaveLength(1);
  expect(after.winner).toMatchObject({ lots: 125, earnedPrize: 2250, prize: 5250, finishRank: 1 });
  expect(after.winner?.prize).not.toBe(5000);
  expect(finishedAt).toBeLessThan(CHALLENGE_END_MS);
});

test('later finishers keep their automatic gains and never replace the first champion', () => {
  const first = withLots(125, { slug: 'ZED', displayName: 'ZED', finishOrder: 1 });
  const second = withLots(125, { slug: 'ALPHA', displayName: 'ALPHA', finishOrder: 2 });
  second.validationTimes['125'] += MINUTE;
  second.finishedAt = second.completedAt = second.validationTimes['125'];
  const alone = rankChallenge([first], first.validationTimes['125']);
  const together = rankChallenge([second, first, withLots(40)], second.validationTimes['125']);
  expect(alone.winner?.slug).toBe('ZED');
  expect(together.winner?.slug).toBe('ZED');
  expect(together.winners).toHaveLength(1);
  expect(together.rows.find((row) => row.slug === 'ALPHA')).toMatchObject({ earnedPrize: 2250, prize: 2250, finishRank: 2 });
  expect(together.rows.find((row) => row.slug === 'TIBO')).toMatchObject({ lots: 40, earnedPrize: 750, prize: 750 });
});

test('two finishes in the same millisecond have one champion selected by authoritative finish order', () => {
  const second = withLots(125, { slug: 'ALPHA', displayName: 'ALPHA', finishOrder: 2 });
  const first = withLots(125, { slug: 'ZED', displayName: 'ZED', finishOrder: 1 });
  expect(first.validationTimes['125']).toBe(second.validationTimes['125']);
  const result = rankChallenge([second, first], first.validationTimes['125']);
  expect(result.rows.map((row) => [row.slug, row.finishRank, row.prize])).toEqual([['ZED', 1, 5250], ['ALPHA', 2, 2250]]);
  expect(result.winners).toHaveLength(1);
  expect(rankChallenge([first, second], CHALLENGE_END_MS).winner?.slug).toBe('ZED');
});

test('without finish order, actual validation completion decides rather than a forged finishedAt', () => {
  const first = withLots(125, { slug: 'ZED', displayName: 'ZED', finishedAt: CHALLENGE_END_MS });
  const second = withLots(125, { slug: 'ALPHA', displayName: 'ALPHA', finishedAt: CHALLENGE_START_MS, finishOrder: 0 });
  second.validationTimes['125'] += MINUTE;
  const result = rankChallenge([second, first], CHALLENGE_END_MS);
  expect(result.winner?.slug).toBe('ZED');
  expect(result.rows[0].finishedAt).toBe(first.validationTimes['125']);
  const forged = withLots(8, { finishedAt: CHALLENGE_START_MS + HOUR, finishOrder: 1 });
  expect(rankChallenge([forged], CHALLENGE_END_MS).winner).toBeNull();
  expect(rankChallenge([forged], CHALLENGE_END_MS).rows[0].finishedAt).toBeUndefined();
});

test('missing, future, pre-edition, post-edition, and pre-registration timestamps earn no extra prize', () => {
  const modifications: Array<(p: ChallengeParticipant) => void> = [
    (p) => { delete p.validationTimes['8']; },
    (p) => { p.validationTimes['8'] = CHALLENGE_START_MS - 1; },
    (p) => { p.validationTimes['8'] = CHALLENGE_END_MS + 1; },
    (p) => { p.joinedAt = p.validationTimes['8'] + 1; },
  ];
  for (const modify of modifications) {
    const p = withLots(8);
    modify(p);
    expect(getMilestoneStatus(p, CHALLENGE_END_MS + DAY)[0].earned).toBe(false);
    expect(rankChallenge([p], CHALLENGE_END_MS + DAY).rows[0].prize).toBe(0);
  }
  const p = withLots(125);
  const now = p.validationTimes['125'] - 1;
  expect(rankChallenge([p], now).winner).toBeNull();
  delete p.validationTimes['125'];
  expect(rankChallenge([p], CHALLENGE_END_MS).winner).toBeNull();
});

test('nine finishers share no champion supplement and remain within the 23250 F budget', () => {
  const participants = Array.from({ length: 9 }, (_, index) => withLots(125, {
    slug: `PLAYER${index}`, displayName: `PLAYER${index}`, finishOrder: index + 1,
  }));
  const result = rankChallenge([...participants].reverse(), CHALLENGE_END_MS);
  expect(result.winner?.slug).toBe('PLAYER0');
  expect(result.winners).toHaveLength(1);
  expect(result.rows.map((row) => row.prize)).toEqual([5250, 2250, 2250, 2250, 2250, 2250, 2250, 2250, 2250]);
  expect(result.rows.reduce((sum, row) => sum + row.prize, 0)).toBe(BUDGET);
  expect(result.rows.every((row) => row.pendingPrize === 0)).toBe(true);
});

test('Bado is excluded, BADO2 remains eligible, and duplicate identities cannot create a tenth paid place', () => {
  expect(isExcludedSlug('  bÁ-d.o! ')).toBe(true);
  expect(isExcludedSlug('BADO2')).toBe(false);
  const bado2 = withLots(125, { slug: 'BADO2', displayName: 'BADO2', finishOrder: 1 });
  expect(rankChallenge([{ ...bado2, slug: 'bádö' }, bado2], CHALLENGE_END_MS).rows.map((row) => row.slug)).toEqual(['BADO2']);
  const participants = Array.from({ length: 10 }, (_, index) => withLots(125, {
    slug: `P${index}`, displayName: `P${index}`, joinedAt: CHALLENGE_START_MS - DAY + index, finishOrder: index + 1,
  }));
  const result = rankChallenge([...participants, { ...participants[0], slug: 'p-0' }], CHALLENGE_END_MS);
  expect(result.rows).toHaveLength(10);
  expect(result.rows.filter((row) => row.prizeEligible)).toHaveLength(9);
  expect(result.rows.find((row) => row.slug === 'P9')).toMatchObject({ prizeEligible: false, earnedPrize: 0, prize: 0 });
  expect(result.rows.reduce((sum, row) => sum + row.prize, 0)).toBe(BUDGET);
});

test('unfinished progress ties share a rank and rule evaluation leaves stored state unchanged', () => {
  const z = withLots(8, { slug: 'ZED', displayName: 'ZED', joinedAt: 1, lastValidatedAt: 1 });
  const a = withLots(8, { slug: 'ALPHA', displayName: 'ALPHA', joinedAt: 2, lastValidatedAt: 2 });
  const participants = [z, withLots(7), a];
  const before = JSON.stringify(participants);
  const result = rankChallenge(participants, CHALLENGE_END_MS);
  expect(result.rows.map((row) => [row.slug, row.rank])).toEqual([['ALPHA', 1], ['ZED', 1], ['TIBO', 3]]);
  expect(JSON.stringify(participants)).toBe(before);
  const milestones = getMilestones();
  milestones[0].batches.push(999);
  expect(getMilestones()[0].batches).toHaveLength(8);
});

const card = (overrides: Partial<ChallengeTrainingCard> = {}): ChallengeTrainingCard => ({
  lot: 3, addedAt: CHALLENGE_START_MS + HOUR, misses: 1, lastMissedAt: CHALLENGE_START_MS + HOUR, reviews: 0, hits: 0, passes: 0, ...overrides,
});

test('the training counts pending and found verbs; a verb missed again is pending again', () => {
  const found = card({ reviews: 2, hits: 1, passes: 1, clearedAt: CHALLENGE_START_MS + 2 * HOUR });
  const missedAgain = { ...found, misses: 2 };
  delete missedAgain.clearedAt;
  expect(isTrainingCardPending(card())).toBe(true);
  expect(isTrainingCardPending(found)).toBe(false);
  expect(isTrainingCardPending(missedAgain)).toBe(true);
  expect(summarizeTraining({ AIMER: card(), CHANTER: found, DANSER: missedAgain })).toEqual({
    pending: 2, cleared: 1, total: 3, reviews: 4, hits: 2, passes: 2, misses: 4,
  });
  expect(summarizeTraining(undefined)).toMatchObject({ pending: 0, total: 0 });
});

test('the first eligible lot finisher wins even with pending training and legacy completion records', () => {
  const zed = withLots(125, { slug: 'ZED', displayName: 'ZED', finishOrder: 1, completedAt: undefined, completionOrder: undefined });
  const alpha = withLots(125, { slug: 'ALPHA', displayName: 'ALPHA', finishOrder: 2, completionOrder: 1 });
  alpha.validationTimes['125'] += HOUR;
  alpha.finishedAt = alpha.completedAt = alpha.validationTimes['125'];
  const now = alpha.finishedAt + MINUTE;
  const training = { ZED: summarizeTraining({ AIMER: card(), CHANTER: card() }) };
  const result = rankChallenge([alpha, withLots(60), zed], now, training);
  expect(result.winner).toMatchObject({ slug: 'ZED', complete: true, prize: 5250, completeRank: 1, finishRank: 1, trainingPending: 2 });
  expect(result.rows.map(row => [row.slug, row.prize])).toEqual([['ZED', 5250], ['ALPHA', 2250], ['TIBO', 1050]]);
  expect(rankChallenge([zed, alpha], zed.finishedAt! - 1, training).winner).toBeNull();
  expect(rankChallenge([zed, alpha], zed.finishedAt!, training).winner?.slug).toBe('ZED');
});

test('the deadline governs lot validation and timely finishers can keep reviewing', () => {
  const early = withLots(124, { completedAt: CHALLENGE_START_MS + DAY, completionOrder: 1 });
  expect(rankChallenge([early], CHALLENGE_END_MS).winner).toBeNull();
  const timely = withLots(125, { completedAt: CHALLENGE_END_MS + 1, completionOrder: 1 });
  expect(rankChallenge([timely], CHALLENGE_END_MS).winner?.prize).toBe(5250);
  expect(canTrainChallenge(timely, CHALLENGE_END_MS + DAY)).toBe(true);
  expect(canTrainChallenge(early, CHALLENGE_END_MS + DAY)).toBe(false);
  const lateLot = withLots(125); lateLot.validationTimes['125'] = CHALLENGE_END_MS + 1;
  expect(canTrainChallenge(lateLot, CHALLENGE_END_MS + DAY)).toBe(false);
  expect(rankChallenge([lateLot], CHALLENGE_END_MS + DAY).winner).toBeNull();
});
