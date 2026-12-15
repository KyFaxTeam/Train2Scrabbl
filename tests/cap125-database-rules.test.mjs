import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { makeChallengeRules } from '../scripts/generate-cap125-rules.mjs';

// All writes, including privileged fixtures, are confined to the local emulator.
const endpoint = 'http://127.0.0.1:9000';
const namespace = 'cap125-rules-tests';
const rootPath = 'verb_mastery/challenges/cap125-2026-10';
const hour = 3_600_000, day = 24 * hour;
let start, end;
async function request(path, value, admin = false) {
  const response = await fetch(`${endpoint}/${path}.json?ns=${namespace}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', ...(admin ? { Authorization: 'Bearer owner' } : {}) }, body: JSON.stringify(value),
  });
  const body = await response.text();
  return { status: response.status, body };
}
async function installRules(open = false, closed = false) {
  start = open ? Date.now() - 10 * day : Date.now() + day;
  end = closed ? Date.now() - 60_000 : Date.now() + 10 * day;
  const result = await request('.settings/rules', makeChallengeRules(start, end), true);
  assert.equal(result.status, 200, result.body);
}
async function accepted(state) {
  const result = await request(rootPath, state);
  assert.equal(result.status, 200, result.body);
}
async function denied(state) {
  const result = await request(rootPath, state);
  assert.equal(result.status, 401, `Unexpected write: ${result.status} ${result.body.slice(0, 200)}`);
}
function participant(slug, index = 0, count = 0, lastTime = Date.now() - 2 * hour) {
  const p = { slug, displayName: slug, joinedAt: count ? start - 60_000 : Date.now(), admissionIndex: index, lotCount: count, currentBatch: Math.min(124, count), lastValidatedAt: count ? lastTime : 0, prizeEligible: true };
  if (count) {
    p.validatedBatches = Array.from({ length: count }, (_, i) => i + 1);
    p.validationTimes = Object.fromEntries(p.validatedBatches.map(lot => [lot, lastTime - (Math.floor((count - 1) / 24) - Math.floor((lot - 1) / 24)) * day - ((count - 1) % 24 - (lot - 1) % 24) * 60_000]));
  }
  return p;
}
function stateOf(...people) { return { participants: Object.fromEntries(people.map(p => [p.slug, p])), admissionOrder: people.map(p => p.slug), admissionCount: people.length, finisherCount: 0 }; }
const clone = value => structuredClone(value);
async function seed(state) { const result = await request(rootPath, state, true); assert.equal(result.status, 200, result.body); }
async function reserve(state, slug) {
  state.participants[slug].reservation = { batchNumber: state.participants[slug].lotCount + 1, expiresAt: Date.now() + 30 * 60_000 };
  await accepted(state);
}
function validate(state, slug) {
  const p = state.participants[slug];
  p.lotCount++;
  p.currentBatch = Math.min(124, p.lotCount);
  (p.validatedBatches ||= []).push(p.lotCount);
  (p.validationTimes ||= {})[p.lotCount] = p.lastValidatedAt = Date.now();
  delete p.reservation;
  if (p.lotCount === 125) {
    (state.finishers ||= []).push(slug);
    p.finishOrder = ++state.finisherCount;
    p.finishedAt = p.lastValidatedAt;
  }
}
beforeEach(async () => { await request('', null, true); await installRules(); });

test('server rules compile and preserve ordinary profiles and the old challenge', async () => {
  assert.equal((await request('verb_mastery/players/EXISTING', { completedBatches: 40 })).status, 200);
  assert.equal((await request('verb_mastery/challenges/old-edition', { old: true })).status, 200);
  assert.equal((await request('unrelated', { value: true })).status, 401);
});

test('free registration starts at zero and is capped at nine immutable admissions', async () => {
  const state = stateOf(participant('FIRST'));
  await accepted(state);
  for (let i = 1; i < 9; i++) {
    const p = participant(`PLAYER_${i}`, i);
    state.participants[p.slug] = p; state.admissionOrder.push(p.slug); state.admissionCount++;
    await accepted(state);
  }
  const tenth = clone(state), p = participant('TENTH', 9);
  tenth.participants.TENTH = p; tenth.admissionOrder.push('TENTH'); tenth.admissionCount++;
  await denied(tenth);
  const removed = clone(state); delete removed.participants.FIRST; await denied(removed);
  const overwritten = clone(state); overwritten.admissionOrder[0] = 'PLAYER_1'; await denied(overwritten);
  await denied(null);
});

test('registration stays open during the challenge and closes at the lot deadline', async () => {
  await installRules(true);
  const state = stateOf(participant('LATE'));
  await accepted(state);
  const backdated = clone(state);
  backdated.participants.LATE.joinedAt = start;
  await denied(backdated);
  await installRules(true, true);
  const closed = clone(state), newcomer = participant('CLOSED', 1);
  closed.participants.CLOSED = newcomer;
  closed.admissionOrder.push('CLOSED'); closed.admissionCount++;
  await denied(closed);
  await accepted(state);
});

test('Bado and forged initial progress are rejected by the server', async () => {
  await denied(stateOf(participant('BADO')));
  await denied(stateOf(participant('B_A_D_O')));
  const p = participant('FORGED'); p.displayName = 'BADO'; await denied(stateOf(p));
  await denied(stateOf(participant('FORGED', 0, 8)));
});

test('server refuses early certification and a fake winner', async () => {
  const state = stateOf(participant('FIRST')); await accepted(state);
  state.participants.FIRST.reservation = { batchNumber: 1, expiresAt: Date.now() + 30 * 60_000 };
  await denied(state);
  delete state.participants.FIRST.reservation;
  state.participants.FIRST.finishedAt = Date.now(); state.participants.FIRST.finishOrder = 1;
  await denied(state);
});

test('a reserved sequential validation passes, replay persists and history cannot be rewritten', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST')); state.participants.FIRST.joinedAt = start - 60_000; await seed(state);
  await reserve(state, 'FIRST'); validate(state, 'FIRST'); await accepted(state); await accepted(state);
  const tampered = clone(state); tampered.participants.FIRST.validationTimes['1']--; await denied(tampered);
  const deleted = clone(state); delete deleted.participants.FIRST.validationTimes['1']; await denied(deleted);
  const skip = clone(state); skip.participants.FIRST.lotCount = 3; await denied(skip);
  const noReservation = clone(state); validate(noReservation, 'FIRST'); await denied(noReservation);
  await reserve(state, 'FIRST'); validate(state, 'FIRST'); await accepted(state);
});

test('eight rolling hourly validations are enforced by the server', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST', 0, 8, Date.now() - 10 * 60_000)); await seed(state);
  await reserve(state, 'FIRST'); const blocked = clone(state); validate(blocked, 'FIRST'); await denied(blocked);
  const elapsed = stateOf(participant('FIRST', 0, 8, Date.now() - hour - 10_000)); await seed(elapsed);
  await reserve(elapsed, 'FIRST'); validate(elapsed, 'FIRST'); await accepted(elapsed);
});

test('the daily ceiling is 48 and resets at Benin midnight', async () => {
  await installRules(true);
  const now = Date.now(), midnight = now + hour - (now + hour) % day - hour;
  if (now - midnight > 2 * hour) {
    const state = stateOf(participant('FIRST', 0, 48, now - 2 * hour)); await seed(state);
    state.participants.FIRST.validationTimes = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [i + 1, now - 2 * hour]));
    await seed(state);
    await reserve(state, 'FIRST'); validate(state, 'FIRST'); await denied(state);
  }
  const reset = stateOf(participant('FIRST', 0, 48, midnight - 2 * hour)); await seed(reset);
  await reserve(reset, 'FIRST'); validate(reset, 'FIRST'); await accepted(reset);
});

test('finishers are appended once, in order, and cannot be replaced', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST', 0, 124, Date.now() - 2 * hour), participant('SECOND', 1, 124, Date.now() - 2 * hour)); await seed(state);
  await reserve(state, 'FIRST'); validate(state, 'FIRST'); await accepted(state);
  await reserve(state, 'SECOND'); validate(state, 'SECOND'); await accepted(state);
  const swap = clone(state); swap.finishers.reverse(); swap.participants.FIRST.finishOrder = 2; swap.participants.SECOND.finishOrder = 1; await denied(swap);
  const erase = clone(state); delete erase.finishers; erase.finisherCount = 0; await denied(erase);
});

test('sessions persist only for admitted players and closure blocks validation', async () => {
  const state = stateOf(participant('FIRST')); await accepted(state);
  const session = { batchIndex: 0, currentIndex: 0, sessionWords: ['AIMER'], validationScore: 0, lastSaved: Date.now() };
  assert.equal((await request(`${rootPath}/sessions/FIRST`, session)).status, 200);
  assert.equal((await request(`${rootPath}/sessions/UNKNOWN`, session)).status, 401);
  await installRules(true, true);
  const closed = stateOf(participant('FIRST')); closed.participants.FIRST.joinedAt = start - 60_000;
  closed.participants.FIRST.reservation = { batchNumber: 1, expiresAt: Date.now() + hour }; await seed(closed);
  validate(closed, 'FIRST'); await denied(closed);
});

const trainingPath = 'verb_mastery/challenges/cap125-2026-10-training';
async function put(path, value) { return (await request(path, value)).status; }
async function trainingWrite(slug, word, value) {
  const response = await fetch(`${endpoint}/${trainingPath}/${slug}.json?ns=${namespace}`, {
    method: 'PATCH', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({ [`cards/${word}`]: value, [`pending/${word}`]: value.clearedAt ? null : true }),
  });
  return response.status;
}
function card(extra = {}) { const now = Date.now(); return { revision: 0, lot: 3, addedAt: now, misses: 1, lastMissedAt: now, reviews: 0, hits: 0, passes: 0, ...extra }; }

test('training cards and pending markers are atomic, reserved to members and never deleted', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST')); state.participants.FIRST.joinedAt = start - 60_000; await seed(state);
  const playerPath = `${trainingPath}/FIRST`;
  const stored = card();
  
  assert.equal(await trainingWrite('FIRST', 'AIMER', stored), 200);
  assert.equal(await trainingWrite('FIRST', 'AIMER', { ...stored, misses: 2 }), 401); // stale revision
  assert.equal(await trainingWrite('UNKNOWN', 'AIMER', stored), 401);
  assert.equal(await trainingWrite('FIRST', 'RAVOIR', stored), 401);
  assert.equal(await trainingWrite('FIRST', 'SCRABBLER', stored), 401);
  assert.equal(await put(`${playerPath}/cards/aimer`, card()), 401);
  assert.equal(await put(`${playerPath}/cards/AIMER`, null), 401);
  assert.equal(await put(playerPath, null), 401);
  assert.equal(await put(`${playerPath}/cards/AIMER/misses`, 0), 401);
  assert.equal(await put(`${playerPath}/cards/AIMER/hits`, 1), 401);
  assert.equal(await put(`${playerPath}/pending/AIMER`, null), 401);
  const at = Date.now();
  const cleared = { ...stored, revision: 1, reviews: 1, hits: 1, clearedAt: at, lastReviewedAt: at };
  assert.equal(await put(`${playerPath}/cards/AIMER`, cleared), 401); // marker still present
  assert.equal(await trainingWrite('FIRST', 'AIMER', cleared), 200);
  assert.equal(await put(`${playerPath}/cards/AIMER/lot`, 4), 401);
  assert.equal(await put(`${playerPath}/cards/AIMER/extra`, 1), 401);
  await installRules(true, true);
  assert.equal(await put(`${playerPath}/cards/CHANTER`, card()), 401);
});

test('pending training allows a verified finish and can be reviewed afterwards', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST', 0, 124, Date.now() - 2 * hour)); await seed(state);
  const stored = card();
  assert.equal(await trainingWrite('FIRST', 'AIMER', stored), 200);
  await reserve(state, 'FIRST'); validate(state, 'FIRST'); await accepted(state);
  const legacy = clone(state); legacy.completers = ['FIRST']; legacy.completerCount = 1;
  legacy.participants.FIRST.completedAt = Date.now(); legacy.participants.FIRST.completionOrder = 1;
  await accepted(legacy);
  const at = Date.now();
  const cleared = { ...stored, revision: 1, reviews: 1, hits: 1, clearedAt: at, lastReviewedAt: at };
  assert.equal(await trainingWrite('FIRST', 'AIMER', cleared), 200);
});

test('the challenge is complete once, after 125 lots, in server order, and cannot be undone', async () => {
  await installRules(true);
  const state = stateOf(participant('FIRST', 0, 124, Date.now() - 2 * hour), participant('SECOND', 1, 124, Date.now() - 2 * hour)); await seed(state);
  // Completion before the 125th lot is refused.
  const early = clone(state); early.completers = ['FIRST']; early.completerCount = 1;
  early.participants.FIRST.completedAt = Date.now(); early.participants.FIRST.completionOrder = 1; await denied(early);
  // Lot 125 with an empty training completes in the same write.
  await reserve(state, 'FIRST'); validate(state, 'FIRST');
  state.completers = ['FIRST']; state.completerCount = 1;
  state.participants.FIRST.completedAt = state.participants.FIRST.finishedAt; state.participants.FIRST.completionOrder = 1;
  await accepted(state);
  // The second finishes lots first, then completes later.
  await reserve(state, 'SECOND'); validate(state, 'SECOND'); await accepted(state);
  const second = clone(state); second.completers.push('SECOND'); second.completerCount = 2;
  second.participants.SECOND.completedAt = Date.now(); second.participants.SECOND.completionOrder = 2;
  const swapped = clone(second); swapped.completers.reverse(); swapped.participants.FIRST.completionOrder = 2; swapped.participants.SECOND.completionOrder = 1;
  await denied(swapped);
  await accepted(second);
  const undone = clone(second); delete undone.participants.SECOND.completedAt; delete undone.participants.SECOND.completionOrder; undone.completers.pop(); undone.completerCount = 1;
  await denied(undone);
  const legacyClient = clone(second); delete legacyClient.completers; delete legacyClient.completerCount; await denied(legacyClient);
  const forgedTime = clone(second); forgedTime.participants.SECOND.completedAt -= 60_000; await denied(forgedTime);
});

test('timely 125-lot finishers can train and complete after the lot deadline, but nobody can add late lots or misses', async () => {
  await installRules(true);
  const first = participant('FIRST', 0, 125, Date.now() - 2 * hour);
  first.finishedAt = first.lastValidatedAt; first.finishOrder = 1;
  const state = stateOf(first, participant('SECOND', 1, 124, Date.now() - 2 * hour));
  state.finishers = ['FIRST']; state.finisherCount = 1; await seed(state);
  const stored = card({ addedAt: Date.now() - hour, lastMissedAt: Date.now() - hour });
  assert.equal(await trainingWrite('FIRST', 'AIMER', stored), 200);
  assert.equal(await trainingWrite('SECOND', 'AIMER', stored), 200);
  await installRules(true, true);
  assert.equal(await trainingWrite('FIRST', 'DANSER', card()), 401);
  assert.equal(await trainingWrite('FIRST', 'AIMER', {...stored, revision: 1, misses: 2}), 401);
  const passed = {...stored, revision: 1, passes: 1, lastReviewedAt: Date.now()};
  assert.equal(await trainingWrite('FIRST', 'AIMER', passed), 200);
  assert.equal(await trainingWrite('SECOND', 'AIMER', passed), 401);
  const forged = clone(state); validate(forged, 'SECOND'); await denied(forged);
  const at = Date.now();
  const cleared = {...passed, revision: 2, hits: 1, reviews: 1, clearedAt: at, lastReviewedAt: at};
  assert.equal(await trainingWrite('FIRST', 'AIMER', cleared), 200);
  const done = clone(state); done.completers = ['FIRST']; done.completerCount = 1;
  done.participants.FIRST.completedAt = Date.now(); done.participants.FIRST.completionOrder = 1;
  await accepted(done);
});
