/** Pure rules for CAP 125. Storage and authoritative identity checks live outside this module. */
export const CHALLENGE_ID = 'cap125-2026-10';
export const CHALLENGE_NAME = 'CAP 125';
export const CHALLENGE_START_MS = Date.parse('2026-10-30T20:00:00+01:00');
export const CHALLENGE_END_MS = Date.parse('2026-11-08T23:59:59.999+01:00');
export const CHALLENGE_LEARNING_END_MS = CHALLENGE_END_MS;
export const CHALLENGE_LOTS = 125;
export const MILESTONE_PRIZE = 150;
export const FIRST_PRIZE = 5250;
export const FOLLOWER_PRIZE = 2250;
export const BUDGET = 23250;
export const MAX_PARTICIPANTS = 9;
export const DAILY_LIMIT = 48;
export const HOURLY_LIMIT = 8;
export const CHALLENGE_FIRST_PRIZE = FIRST_PRIZE;
export const CHALLENGE_FOLLOWER_PRIZE = FOLLOWER_PRIZE;
export const CHALLENGE_BUDGET = BUDGET;
export const CHALLENGE_MAX_PARTICIPANTS = MAX_PARTICIPANTS;
export const CHALLENGE_DAILY_LIMIT = DAILY_LIMIT;
export const CHALLENGE_HOURLY_LIMIT = HOURLY_LIMIT;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CLUB_OFFSET_MS = HOUR_MS;

export interface ChallengeParticipant {
  slug: string;
  displayName: string;
  joinedAt: number;
  /** Admission and lot counters checked by the production database rules. */
  admissionIndex?: number;
  lotCount?: number;
  validatedBatches: number[];
  /** First successful validation of each distinct lot, indexed by its 1-based number. */
  validationTimes: Record<string, number>;
  /** Zero-based index of the next training lot. */
  currentBatch: number;
  lastValidatedAt: number;
  finishedAt?: number;
  /** Authoritative transaction order of finishers, including equal-millisecond finishes. */
  finishOrder?: number;
  /** Legacy completion ledger from when training counted toward the prize. */
  completedAt?: number;
  completionOrder?: number;
  prizeEligible: boolean;
}

/** One verb missed during a challenge lot. It stays in the training until found again. */
export interface ChallengeTrainingCard {
  /** Compare-and-set version for concurrent devices. */
  revision?: number;
  /** Challenge lot (1-125) where the verb was missed. */
  lot: number;
  addedAt: number;
  /** Times the verb was missed in challenge lots. */
  misses: number;
  lastMissedAt: number;
  /** Training draws played, found and postponed. */
  reviews: number;
  hits: number;
  passes: number;
  lastReviewedAt?: number;
  /** Set when the verb is found in training; removed when it is missed again in a lot. */
  clearedAt?: number;
}

export type ChallengeTrainingCards = Record<string, ChallengeTrainingCard>;

export interface ChallengeTrainingSummary {
  pending: number;
  cleared: number;
  total: number;
  reviews: number;
  hits: number;
  passes: number;
  misses: number;
}

export interface ChallengeRankRow extends ChallengeParticipant {
  lots: number;
  /** Verbs still to find in the challenge training. */
  trainingPending: number;
  trainingTotal: number;
  /** All 125 lots were validated within the edition. */
  complete: boolean;
  earnedPrize: number;
  pendingPrize: number;
  rank: number;
  /** Progression money plus 3,000 F for the first eligible finisher only. */
  prize: number;
  /** Order of arrival among participants who have validated all 125 lots. */
  finishRank?: number;
  /** Order of arrival among participants who have validated all 125 lots. */
  completeRank?: number;
}

export interface ChallengeMilestone {
  id: number;
  fromBatch: number;
  toBatch: number;
  batches: number[];
  lotCount: number;
  prize: number;
}

export interface ChallengeMilestoneStatus extends ChallengeMilestone {
  validatedLots: number;
  complete: boolean;
  earned: boolean;
}

export interface ChallengeQuota {
  dailyUsed: number;
  hourlyUsed: number;
  dailyRemaining: number;
  hourlyRemaining: number;
  canValidate: boolean;
  /** Earliest first validation, or null when no further validation can be admitted. */
  nextAvailableAt: number | null;
}

function canonicalSlug(slug: string): string {
  return slug.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/gi, '').toUpperCase();
}

export function isExcludedSlug(slug: string): boolean {
  return canonicalSlug(slug) === 'BADO';
}

function validBatchNumbers(validated?: number[] | null): number[] {
  if (!Array.isArray(validated)) return [];
  return [...new Set(validated.filter((batch) => Number.isInteger(batch) && batch >= 1 && batch <= CHALLENGE_LOTS))];
}

export function countChallengeLots(validated?: number[] | null): number {
  return validBatchNumbers(validated).length;
}

export function isTrainingCardPending(card: Partial<ChallengeTrainingCard> | null | undefined): boolean {
  return !!card && !(typeof card.clearedAt === 'number' && Number.isFinite(card.clearedAt));
}

const count = (value: unknown) => (Number.isFinite(value) ? Math.max(0, Math.floor(value as number)) : 0);

export function summarizeTraining(cards: ChallengeTrainingCards | null | undefined): ChallengeTrainingSummary {
  const summary: ChallengeTrainingSummary = { pending: 0, cleared: 0, total: 0, reviews: 0, hits: 0, passes: 0, misses: 0 };
  for (const card of Object.values(cards || {})) {
    if (!card || typeof card !== 'object') continue;
    summary.total += 1;
    if (isTrainingCardPending(card)) summary.pending += 1; else summary.cleared += 1;
    summary.reviews += count(card.reviews);
    summary.hits += count(card.hits);
    summary.passes += count(card.passes);
    summary.misses += count(card.misses);
  }
  return summary;
}

/** Only first validations recorded during this edition and already reached by the clock count. */
function validEditionBatches(participant: ChallengeParticipant, now: number): number[] {
  return validBatchNumbers(participant.validatedBatches).filter((batch) => {
    const time = participant.validationTimes[String(batch)];
    return Number.isFinite(time) && time >= CHALLENGE_START_MS && time >= participant.joinedAt
      && time <= CHALLENGE_END_MS && time <= now;
  });
}

/** The +50% progression bonus applies to every participant, including prior validations. */
export function getMilestones(): ChallengeMilestone[] {
  return Array.from({ length: 15 }, (_, index) => {
    const fromBatch = index * 8 + 1;
    const toBatch = index === 14 ? CHALLENGE_LOTS : fromBatch + 7;
    const lotCount = toBatch - fromBatch + 1;
    return {
      id: index + 1,
      fromBatch,
      toBatch,
      batches: Array.from({ length: lotCount }, (_unused, offset) => fromBatch + offset),
      lotCount,
      prize: MILESTONE_PRIZE,
    };
  });
}

/** Automatic progression value for a sequential, validated journey. */
export function getProgressPrize(lots: number): number {
  const bounded = Number.isFinite(lots) ? Math.max(0, Math.min(CHALLENGE_LOTS, Math.floor(lots))) : 0;
  return getMilestones().filter((milestone) => milestone.toBatch <= bounded).reduce((sum, milestone) => sum + milestone.prize, 0);
}

export function getNextChallengeBatch(participant: ChallengeParticipant): number | null {
  const validated = new Set(validBatchNumbers(participant.validatedBatches));
  for (let batch = 1; batch <= CHALLENGE_LOTS; batch += 1) {
    if (!validated.has(batch)) return batch;
  }
  return null;
}

/** Porto-Novo is UTC+1 throughout this edition; this does not depend on the host timezone. */
export function getDayKey(time: number): string {
  return Number.isFinite(time) ? new Date(time + CLUB_OFFSET_MS).toISOString().slice(0, 10) : '';
}

export function getQuota(participant: ChallengeParticipant, now: number): ChallengeQuota {
  const times = validEditionBatches(participant, now).map((batch) => participant.validationTimes[String(batch)]);
  const dayKey = getDayKey(now);
  const dailyUsed = times.filter((time) => getDayKey(time) === dayKey).length;
  // A validation at exactly now - 60 min has left the rolling window.
  const hourlyTimes = times.filter((time) => time > now - HOUR_MS).sort((a, b) => a - b);
  const hourlyUsed = hourlyTimes.length;
  const dailyRemaining = Math.max(0, DAILY_LIMIT - dailyUsed);
  const hourlyRemaining = Math.max(0, HOURLY_LIMIT - hourlyUsed);
  let nextAvailableAt: number | null = null;
  if (Number.isFinite(now) && getNextChallengeBatch(participant) !== null && !isExcludedSlug(participant.slug)) {
    let candidate = Math.max(now, CHALLENGE_START_MS, participant.joinedAt);
    if (dailyRemaining === 0) {
      const nextMidnight = (Math.floor((now + CLUB_OFFSET_MS) / DAY_MS) + 1) * DAY_MS - CLUB_OFFSET_MS;
      candidate = Math.max(candidate, nextMidnight);
    }
    if (hourlyRemaining === 0) {
      candidate = Math.max(candidate, hourlyTimes[hourlyUsed - HOURLY_LIMIT] + HOUR_MS);
    }
    if (candidate <= CHALLENGE_LEARNING_END_MS) nextAvailableAt = candidate;
  }
  return {
    dailyUsed,
    hourlyUsed,
    dailyRemaining,
    hourlyRemaining,
    canValidate: nextAvailableAt !== null && nextAvailableAt <= now,
    nextAvailableAt,
  };
}

/** Replays are allowed independently of the quota and never create a second validation. */
export function canValidateChallengeBatch(participant: ChallengeParticipant, batch: number, now: number): boolean {
  if (!Number.isInteger(batch) || batch < 1 || batch > CHALLENGE_LOTS) return false;
  if (validBatchNumbers(participant.validatedBatches).includes(batch)) return true;
  return batch === getNextChallengeBatch(participant) && getQuota(participant, now).canValidate;
}

export function getMilestoneStatus(participant: ChallengeParticipant, now: number): ChallengeMilestoneStatus[] {
  const validated = new Set(validEditionBatches(participant, now));
  return getMilestones().map((milestone) => {
    const validatedLots = milestone.batches.filter((batch) => validated.has(batch)).length;
    const complete = validatedLots === milestone.lotCount;
    return {
      ...milestone,
      validatedLots,
      complete,
      earned: complete && participant.prizeEligible && !isExcludedSlug(participant.slug),
    };
  });
}

function stableNameCompare(a: ChallengeParticipant, b: ChallengeParticipant): number {
  const aName = `${canonicalSlug(a.displayName)}:${a.slug}`;
  const bName = `${canonicalSlug(b.displayName)}:${b.slug}`;
  return aName < bName ? -1 : aName > bName ? 1 : 0;
}

function completionTime(participant: ChallengeParticipant, now: number): number | null {
  const batches = validEditionBatches(participant, now);
  return batches.length === CHALLENGE_LOTS
    ? Math.max(...batches.map((batch) => participant.validationTimes[String(batch)])) : null;
}

function validFinishOrder(order: number | undefined): order is number {
  return Number.isInteger(order) && order! >= 1 && order! <= MAX_PARTICIPANTS;
}

/** After the lot deadline, only players with all 125 timely validations can continue. */
export function canTrainChallenge(participant: ChallengeParticipant | null | undefined, now: number): boolean {
  return !!participant && participant.prizeEligible && !isExcludedSlug(participant.slug)
    && now >= CHALLENGE_START_MS
    && (now <= CHALLENGE_END_MS || validEditionBatches(participant, now).length === CHALLENGE_LOTS);
}

export function rankChallenge(
  list: ChallengeParticipant[],
  now: number = Date.now(),
  training: Record<string, ChallengeTrainingSummary> = {},
): {
  rows: ChallengeRankRow[];
  winner: ChallengeRankRow | null;
  winners: ChallengeRankRow[];
  /** Legacy callers can keep reading this field; there is no post-winner deadline. */
  followerDeadline: null;
} {
  const seen = new Set<string>();
  const participants = list.filter((participant) => {
    const key = canonicalSlug(participant.slug);
    if (!key || seen.has(key) || isExcludedSlug(participant.slug)) return false;
    seen.add(key);
    return true;
  });
  // Admission order protects the nine-place budget; completion determines the champion.
  const eligibleSlugs = new Set(participants.filter((participant) => participant.prizeEligible)
    .sort((a, b) => a.joinedAt - b.joinedAt || stableNameCompare(a, b))
    .slice(0, MAX_PARTICIPANTS).map((participant) => participant.slug));
  const rows: ChallengeRankRow[] = participants.map((participant) => {
    const statuses = getMilestoneStatus(participant, now);
    const prizeEligible = eligibleSlugs.has(participant.slug);
    const earnedPrize = prizeEligible ? statuses.filter((status) => status.earned)
      .reduce((sum, milestone) => sum + milestone.prize, 0) : 0;
    const finished = completionTime(participant, now);
    const summary = training[participant.slug];
    return {
      ...participant,
      prizeEligible,
      finishedAt: finished ?? undefined,
      complete: finished !== null,
      trainingPending: summary?.pending ?? 0,
      trainingTotal: summary?.total ?? 0,
      lots: validEditionBatches(participant, now).length,
      earnedPrize,
      pendingPrize: 0,
      prize: earnedPrize,
      rank: 0,
    };
  });
  rows.sort((a, b) => {
    if (a.complete !== b.complete) return a.complete ? -1 : 1;
    if (a.complete && b.complete) {
      if (validFinishOrder(a.finishOrder) && validFinishOrder(b.finishOrder) && a.finishOrder !== b.finishOrder) {
        return a.finishOrder - b.finishOrder;
      }
      if (a.finishedAt !== b.finishedAt) return a.finishedAt! - b.finishedAt!;
    }
    return b.lots - a.lots || stableNameCompare(a, b);
  });
  let lastLots = -1;
  let progressRank = 0;
  rows.forEach((row, index) => {
    if (row.complete) {
      row.rank = row.finishRank = row.completeRank = index + 1;
    } else {
      if (row.lots !== lastLots) progressRank = index + 1;
      row.rank = progressRank;
    }
    lastLots = row.lots;
  });
  // Award the bonus using the existing order of verified lot finishes.
  const winner = rows.find((row) => row.complete && row.prizeEligible) ?? null;
  if (winner) winner.prize = winner.earnedPrize + FIRST_PRIZE - FOLLOWER_PRIZE;
  return { rows, winner, winners: winner ? [winner] : [], followerDeadline: null };
}
