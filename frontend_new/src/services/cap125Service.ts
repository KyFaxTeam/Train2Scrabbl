import { getApp, getApps, initializeApp } from 'firebase/app';
import { getDatabase, ref, get, onValue, set, update as updateDatabase, runTransaction, IS_LOCAL_PREVIEW, type Database, type Unsubscribe } from './databaseTransport';
import { FIREBASE_CONFIG, type ActiveSessionData } from './firebaseVerbsService';
import { isCapTrainingVerb } from '../data/capTrainingVerbs';
import {
  CHALLENGE_ID, CHALLENGE_START_MS, CHALLENGE_END_MS, CHALLENGE_LOTS,
  CHALLENGE_MAX_PARTICIPANTS, CHALLENGE_DAILY_LIMIT, getQuota, getNextChallengeBatch, isExcludedSlug, canTrainChallenge,
  type ChallengeParticipant, type ChallengeTrainingCard, type ChallengeTrainingCards,
} from './challengeRules';

export * from './challengeRules';
export { IS_LOCAL_PREVIEW } from './databaseTransport';
export const CHALLENGE_BONUS_DEADLINE_MS = CHALLENGE_END_MS;
export const PREVIEW_CLOCK_EVENT = 'cap125:clock';

const ROOT = `verb_mastery/challenges/${CHALLENGE_ID}`;
/** Kept beside the edition, never inside it: edition transactions rewrite the whole edition node. */
const TRAINING_ROOT = `verb_mastery/challenges/${CHALLENGE_ID}-training`;
const TRAINING_WORD = /^[A-Z]{2,20}$/;
const CLOCK_KEY = 'cap125-preview-clock-v1';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface StoredParticipant extends ChallengeParticipant {
  reservation?: { batchNumber: number; expiresAt: number };
}
interface ChallengeState {
  participants: Record<string, StoredParticipant>;
  sessions: Record<string, ActiveSessionData>;
  admissionOrder: string[];
  admissionCount: number;
  finishers: string[];
  finisherCount: number;
  /** Legacy completion ledger, preserved when writing the edition. */
  completers?: string[];
  completerCount?: number;
}
export type ChallengePreviewScenario = 'registration' | 'active' | 'milestone' | 'quota' | 'training' | 'lotsDone' | 'overtime' | 'expired' | 'winner' | 'results';
export type TrainingOutcome = 'hit' | 'miss' | 'pass';

/** Ignore obsolete quiz fields when opening a local preview from the previous design. */
function normalize(raw: unknown, slug: string): StoredParticipant {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<StoredParticipant>;
  const batches = Array.isArray(p.validatedBatches)
    ? [...new Set(p.validatedBatches.filter((batch) => Number.isInteger(batch) && batch >= 1 && batch <= CHALLENGE_LOTS))].sort((a, b) => a - b)
    : [];
  const participant: StoredParticipant = {
    slug, displayName: p.displayName || slug,
    joinedAt: typeof p.joinedAt === 'number' ? p.joinedAt : 0,
    lotCount: batches.length,
    validatedBatches: batches,
    validationTimes: p.validationTimes && typeof p.validationTimes === 'object' ? { ...p.validationTimes } : {},
    currentBatch: Math.min(CHALLENGE_LOTS - 1, batches.length),
    lastValidatedAt: typeof p.lastValidatedAt === 'number' ? p.lastValidatedAt : 0,
    prizeEligible: p.prizeEligible !== false && !isExcludedSlug(slug) && !isExcludedSlug(p.displayName || slug),
  };
  if (Number.isInteger(p.admissionIndex) && p.admissionIndex! >= 0) participant.admissionIndex = p.admissionIndex;
  if (typeof p.finishedAt === 'number' && Number.isFinite(p.finishedAt)) participant.finishedAt = p.finishedAt;
  if (Number.isInteger(p.finishOrder) && p.finishOrder! > 0) participant.finishOrder = p.finishOrder;
  if (typeof p.completedAt === 'number' && Number.isFinite(p.completedAt)) participant.completedAt = p.completedAt;
  if (Number.isInteger(p.completionOrder) && p.completionOrder! > 0) participant.completionOrder = p.completionOrder;
  if (p.reservation && Number.isInteger(p.reservation.batchNumber) && Number.isFinite(p.reservation.expiresAt)) participant.reservation = { ...p.reservation };
  return participant;
}

function stateFrom(raw: unknown): ChallengeState {
  const state = (raw && typeof raw === 'object' ? raw : {}) as Partial<ChallengeState>;
  const participants = state.participants && typeof state.participants === 'object' ? state.participants : {};
  const normalized = Object.fromEntries(Object.entries(participants).map(([slug, value]) => [slug, normalize(value, slug)]));
  const list = (value: unknown): string[] => value && typeof value === 'object'
    ? Object.values(value).filter((entry): entry is string => typeof entry === 'string') : [];
  let admissionOrder = list(state.admissionOrder);
  let finishers = list(state.finishers);
  let completers = list(state.completers);
  if (IS_LOCAL_PREVIEW) {
    // Local scenarios may replace one test player; production ledgers are append-only.
    admissionOrder = admissionOrder.filter((slug) => normalized[slug]);
    for (const participant of Object.values(normalized)) {
      if (!admissionOrder.includes(participant.slug)) admissionOrder.push(participant.slug);
      participant.admissionIndex = admissionOrder.indexOf(participant.slug);
    }
    finishers = finishers.filter((slug) => normalized[slug]?.finishedAt !== undefined);
    const missing = Object.values(normalized).filter((participant) => participant.finishedAt !== undefined && !finishers.includes(participant.slug))
      .sort((a, b) => (a.finishOrder || 99) - (b.finishOrder || 99));
    finishers.push(...missing.map((participant) => participant.slug));
    completers = completers.filter((slug) => normalized[slug]?.completedAt !== undefined);
    const missingCompleters = Object.values(normalized).filter((participant) => participant.completedAt !== undefined && !completers.includes(participant.slug))
      .sort((a, b) => (a.completionOrder || 99) - (b.completionOrder || 99));
    completers.push(...missingCompleters.map((participant) => participant.slug));
    completers.forEach((slug, index) => { normalized[slug].completionOrder = index + 1; });
  }
  const result: ChallengeState = {
    participants: normalized,
    sessions: state.sessions && typeof state.sessions === 'object' ? state.sessions : {},
    admissionOrder, admissionCount: admissionOrder.length,
    finishers, finisherCount: finishers.length,
  };
  // Preserve this ledger for editions written by older clients.
  if (completers.length > 0 || typeof state.completerCount === 'number') {
    result.completers = completers;
    result.completerCount = completers.length;
  }
  return result;
}

function trainingCard(raw: unknown): ChallengeTrainingCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<ChallengeTrainingCard>;
  const int = (value: unknown) => (Number.isInteger(value) && (value as number) >= 0 ? value as number : 0);
  if (!Number.isInteger(c.lot) || !Number.isFinite(c.addedAt)) return null;
  const card: ChallengeTrainingCard = {
    lot: c.lot!, addedAt: c.addedAt!, misses: Math.max(1, int(c.misses)),
    lastMissedAt: Number.isFinite(c.lastMissedAt) ? c.lastMissedAt! : c.addedAt!,
    reviews: int(c.reviews), hits: int(c.hits), passes: int(c.passes),
  };
  if (Number.isFinite(c.lastReviewedAt)) card.lastReviewedAt = c.lastReviewedAt;
  if (Number.isFinite(c.clearedAt)) card.clearedAt = c.clearedAt;
  if (Number.isInteger(c.revision)) card.revision = c.revision;
  return card;
}

function trainingCards(raw: unknown): ChallengeTrainingCards {
  if (!raw || typeof raw !== 'object') return {};
  // Read cards saved by the first local prototype as well as the current model.
  if ('cards' in raw) raw = (raw as { cards: unknown }).cards;
  if (!raw || typeof raw !== 'object') return {};
  const cards: ChallengeTrainingCards = {};
  for (const [word, value] of Object.entries(raw)) {
    const card = TRAINING_WORD.test(word) && isCapTrainingVerb(word) ? trainingCard(value) : null;
    if (card) cards[word] = card;
  }
  return cards;
}

function nextFinishOrder(participants: Record<string, StoredParticipant>, exceptSlug: string): number {
  const finishers = Object.values(participants).filter((participant) => participant.slug !== exceptSlug && participant.prizeEligible && participant.validatedBatches.length === CHALLENGE_LOTS && typeof participant.finishedAt === 'number');
  return 1 + Math.max(finishers.length, ...finishers.map((participant) => participant.finishOrder || 0), 0);
}

function assertIdentity(slug: string, displayName: string): void {
  if (!/^[A-Z0-9_]{1,60}$/.test(slug) || !displayName.trim()) throw new Error('Choisis un pseudo de club valide.');
  if (isExcludedSlug(slug) || isExcludedSlug(displayName)) throw new Error('Bado conserve son titre précédent et accompagne cette édition hors concours.');
}

export function formatFcfa(amount: number): string { return `${amount.toLocaleString('fr-FR')} F`; }
export function formatCountdown(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(seconds / 86400), hours = Math.floor((seconds % 86400) / 3600), minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days} j ${String(hours).padStart(2, '0')} h`;
  if (hours) return `${hours} h ${String(minutes).padStart(2, '0')} min`;
  return `${minutes} min ${String(seconds % 60).padStart(2, '0')} s`;
}

class ChallengeService {
  private db: Database;
  private serverOffset = 0;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor() {
    const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
    this.db = getDatabase(app);
    onValue(ref(this.db, '.info/serverTimeOffset'), (snapshot) => { this.serverOffset = Number(snapshot.val()) || 0; });
  }
  public now(): number {
    if (IS_LOCAL_PREVIEW) {
      try {
        const clock = JSON.parse(localStorage.getItem(CLOCK_KEY) || 'null') as { simulatedAt: number; realAt: number } | null;
        if (clock && Number.isFinite(clock.simulatedAt) && Number.isFinite(clock.realAt)) return clock.simulatedAt + Date.now() - clock.realAt;
      } catch { /* Use the real clock if preview storage is unavailable. */ }
    }
    return Date.now() + this.serverOffset;
  }
  public setPreviewTime(time: number | null): void {
    if (!IS_LOCAL_PREVIEW) throw new Error('La simulation est disponible uniquement en local.');
    if (time === null) localStorage.removeItem(CLOCK_KEY);
    else if (Number.isFinite(time)) localStorage.setItem(CLOCK_KEY, JSON.stringify({ simulatedAt: time, realAt: Date.now() }));
    window.dispatchEvent(new Event(PREVIEW_CLOCK_EVENT));
  }
  private assertLocalEdition(): void {
    if (!IS_LOCAL_PREVIEW) throw new Error('La simulation est disponible uniquement en local.');
  }
  private transact(update: (raw: unknown) => ChallengeState) {
    // RTDB can batch same-client transactions into one server write. Keep each
    // admission/validation separate so the server can check every transition.
    const operation = this.writeQueue.then(() => this.commit(update));
    this.writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }
  private async commit(update: (raw: unknown) => ChallengeState) {
    return this.commitAt(ROOT, update);
  }
  private async commitAt<T>(path: string, update: (raw: unknown) => T | undefined) {
    const reference = ref(this.db, path);
    if (IS_LOCAL_PREVIEW) return runTransaction(reference, update, { applyLocally: false });
    // A one-off get can be evicted before RTDB starts a transaction. Keep a full
    // edition listener alive until commit so a cold client sees the actual state.
    let unsubscribe: Unsubscribe | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        unsubscribe = onValue(reference, () => resolve(), reject);
      });
      return await runTransaction(reference, update, { applyLocally: false });
    } finally { unsubscribe?.(); }
  }
  public subscribe(callback: (participants: ChallengeParticipant[]) => void): Unsubscribe {
    return onValue(ref(this.db, `${ROOT}/participants`), (snapshot) => {
      const raw = (snapshot.val() || {}) as Record<string, unknown>;
      callback(Object.entries(raw).map(([slug, value]) => normalize(value, slug)));
    });
  }
  public async join(slug: string, displayName: string): Promise<void> {
    assertIdentity(slug, displayName);
    await this.transact((raw) => {
      const now = this.now();
      const state = stateFrom(raw);
      if (state.participants[slug]) return state;
      if (now >= CHALLENGE_END_MS) throw new Error('Les inscriptions sont closes. Tu peux toujours t’entraîner librement.');
      if (Object.values(state.participants).filter((participant) => participant.prizeEligible).length >= CHALLENGE_MAX_PARTICIPANTS) throw new Error('Les neuf places rémunérées sont déjà réservées. L’entraînement libre reste disponible.');
      state.participants[slug] = normalize({ displayName: displayName.trim().toUpperCase(), joinedAt: now, admissionIndex: state.admissionOrder.length, prizeEligible: true }, slug);
      state.admissionOrder.push(slug);
      state.admissionCount = state.admissionOrder.length;
      return state;
    });
  }
  public async reserveValidation(slug: string, batchNumber: number): Promise<void> {
    await this.transact((raw) => {
      const now = this.now();
      const state = stateFrom(raw), participant = state.participants[slug];
      if (!participant) throw new Error('Inscris-toi à CAP 125 avant de commencer.');
      if (!participant.prizeEligible) throw new Error('Ce profil est hors concours pour cette édition.');
      if (participant.validatedBatches.includes(batchNumber)) return state;
      if (now < CHALLENGE_START_MS) throw new Error('Le départ commun n’a pas encore été donné.');
      if (now > CHALLENGE_END_MS) throw new Error('La période de validation des nouveaux lots est fermée.');
      if (batchNumber !== getNextChallengeBatch(participant)) throw new Error('Continue avec ton prochain lot, dans l’ordre.');
      const quota = getQuota(participant, now);
      if (!quota.canValidate) throw new Error(quota.dailyRemaining === 0 ? `Tes ${CHALLENGE_DAILY_LIMIT} nouveaux lots du jour sont faits. Révisions libres ; reprise à minuit.` : 'Tes huit validations de l’heure sont faites. Revois tes verbes en attendant la prochaine place.');
      participant.reservation = { batchNumber, expiresAt: now + 30 * MINUTE };
      return state;
    });
  }
  /** A successful 30/30 lot is the only validation; gains require no extra test. */
  public async recordValidation(slug: string, _displayName: string, batchNumber: number): Promise<ChallengeParticipant | null> {
    await this.writeQueue;
    const result = await this.transact((raw) => {
      const now = this.now();
      const state = stateFrom(raw), participant = state.participants[slug];
      if (!participant) throw new Error('Ton inscription n’a pas été retrouvée.');
      if (!participant.prizeEligible) throw new Error('Ce profil est hors concours pour cette édition.');
      if (participant.validatedBatches.includes(batchNumber)) return state;
      if (now < CHALLENGE_START_MS || now > CHALLENGE_END_MS) throw new Error('La période de validation des nouveaux lots est fermée.');
      if (batchNumber !== getNextChallengeBatch(participant)) throw new Error('Ce lot ne correspond pas à ta progression.');
      if (!participant.reservation || participant.reservation.batchNumber !== batchNumber || participant.reservation.expiresAt < now) throw new Error('Cette certification a expiré. Reviens aux lots pour la relancer.');
      if (!getQuota(participant, now).canValidate) throw new Error('Ta limite de nouvelles validations est atteinte.');
      participant.validatedBatches.push(batchNumber);
      participant.lotCount = participant.validatedBatches.length;
      participant.validationTimes[String(batchNumber)] = now;
      participant.lastValidatedAt = now;
      participant.currentBatch = Math.min(CHALLENGE_LOTS - 1, batchNumber);
      if (participant.validatedBatches.length === CHALLENGE_LOTS) {
        participant.finishedAt = now;
        state.finishers.push(slug);
        state.finisherCount = state.finishers.length;
        participant.finishOrder = state.finisherCount;
      }
      delete participant.reservation;
      delete state.sessions[slug];
      return state;
    });
    return stateFrom(result.snapshot.val()).participants[slug] || null;
  }
  /** Training cards of every participant, for the board and for one's own training. */
  public subscribeTraining(callback: (training: Record<string, ChallengeTrainingCards>) => void): Unsubscribe {
    return onValue(ref(this.db, TRAINING_ROOT), (snapshot) => {
      const raw = (snapshot.val() || {}) as Record<string, unknown>;
      callback(Object.fromEntries(Object.entries(raw).map(([slug, cards]) => [slug, trainingCards(cards)])));
    });
  }
  public async readTraining(slug: string): Promise<ChallengeTrainingCards> {
    return trainingCards((await get(ref(this.db, `${TRAINING_ROOT}/${slug}`))).val());
  }
  /** Training may outlast the edition when the player's 125 lots were validated in time. */
  public trainingOpen(participant?: ChallengeParticipant | null): boolean {
    const now = this.now();
    return participant ? canTrainChallenge(participant, now) : now >= CHALLENGE_START_MS && now <= CHALLENGE_END_MS;
  }
  /** A verb missed in a challenge lot enters the training, or comes back to it. */
  public async recordTrainingMiss(slug: string, word: string, lot: number): Promise<void> {
    if (!this.trainingOpen() || !isCapTrainingVerb(word) || !Number.isInteger(lot) || lot < 1 || lot > CHALLENGE_LOTS) return;
    await this.changeTraining(slug, word, (cards) => {
      const now = this.now();
      const card = cards[word];
      if (!card) {
        cards[word] = { lot, addedAt: now, misses: 1, lastMissedAt: now, reviews: 0, hits: 0, passes: 0 };
        return;
      }
      const next: ChallengeTrainingCard = { ...card, misses: card.misses + 1, lastMissedAt: now };
      delete next.clearedAt;
      cards[word] = next;
    });
  }
  /** Cards and their pending markers change together. */
  private async changeTraining(slug: string, word: string, update: (cards: ChallengeTrainingCards) => void, review = false) {
    const operation = this.writeQueue.then(async () => {
      const member = (await get(ref(this.db, `${ROOT}/participants/${slug}`))).val() as StoredParticipant | null;
      if (!member || !member.prizeEligible) throw new Error('Le training CAP est réservé aux inscrits.');
      if (!(review ? this.trainingOpen(normalize(member, slug)) : this.trainingOpen())) {
        throw new Error('Après la fin des lots, seuls les joueurs ayant validé les 125 lots dans le délai peuvent terminer leur training CAP.');
      }
      if (IS_LOCAL_PREVIEW) {
        await this.commitAt(`${TRAINING_ROOT}/${slug}`, (raw) => {
          const cards = trainingCards(raw);
          const previous = cards[word];
          const before = JSON.stringify(previous);
          update(cards);
          if (JSON.stringify(cards[word]) === before) return undefined;
          if (cards[word]) cards[word].revision = previous ? (previous.revision || 0) + 1 : 0;
          return { cards, pending: Object.fromEntries(Object.entries(cards).filter(([, card]) => !card.clearedAt).map(([key]) => [key, true])) };
        });
        return;
      }
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const cards = await this.readTraining(slug);
        const previous = cards[word];
        const before = JSON.stringify(previous);
        update(cards);
        const next = cards[word];
        if (!next || JSON.stringify(next) === before) return;
        next.revision = previous ? (previous.revision || 0) + 1 : 0;
        try {
          await updateDatabase(ref(this.db, `${TRAINING_ROOT}/${slug}`), {
            [`cards/${word}`]: next,
            [`pending/${word}`]: next.clearedAt ? null : true,
          });
          return;
        } catch (error) {
          if (attempt === 4 || !(review ? this.trainingOpen(normalize(member, slug)) : this.trainingOpen())) throw error;
          // Another device may have changed this card. Read its new revision.
        }
      }
    });
    this.writeQueue = operation.then(() => undefined, () => undefined);
    await operation;
  }
  /** Found: the verb leaves the training. Missed or postponed: it stays. */
  public async recordTrainingResult(slug: string, word: string, outcome: TrainingOutcome): Promise<void> {
    if (!TRAINING_WORD.test(word)) return;
    await this.changeTraining(slug, word, (cards) => {
      const now = this.now();
      const card = cards[word];
      if (!card || card.clearedAt) return;
      const next: ChallengeTrainingCard = { ...card, lastReviewedAt: now };
      if (outcome === 'pass') next.passes += 1;
      else next.reviews += 1;
      if (outcome === 'hit') { next.hits += 1; next.clearedAt = now; }
      cards[word] = next;
    }, true);
  }
  public subscribeSession(slug: string, callback: (session: ActiveSessionData | null) => void): Unsubscribe {
    return onValue(ref(this.db, `${ROOT}/sessions/${slug}`), (snapshot) => callback(snapshot.val() as ActiveSessionData | null));
  }
  public async saveActiveSession(slug: string, session: ActiveSessionData | null): Promise<void> {
    await set(ref(this.db, `${ROOT}/sessions/${slug}`), session);
  }
  /** Demo fixtures touch only the chosen test player and the isolated preview clock. */
  public async previewScenario(slug: string, displayName: string, scenario: ChallengePreviewScenario): Promise<void> {
    this.assertLocalEdition();
    if (scenario === 'registration') {
      await runTransaction(ref(this.db, ROOT), (raw) => {
        const state = stateFrom(raw);
        if (slug) { delete state.participants[slug]; delete state.sessions[slug]; }
        return stateFrom(state);
      });
      if (slug) await set(ref(this.db, `${TRAINING_ROOT}/${slug}`), null);
      this.setPreviewTime(CHALLENGE_START_MS - 48 * HOUR);
      return;
    }
    assertIdentity(slug, displayName);
    const finished = scenario === 'lotsDone' || scenario === 'overtime' || scenario === 'winner' || scenario === 'results';
    let previewTime = scenario === 'active' ? CHALLENGE_START_MS + 12 * HOUR
      : scenario === 'milestone' ? CHALLENGE_START_MS + 45 * MINUTE
        : scenario === 'quota' ? CHALLENGE_START_MS + 14 * HOUR
          : scenario === 'training' ? CHALLENGE_START_MS + 30 * HOUR
            : scenario === 'lotsDone' ? CHALLENGE_START_MS + 5 * DAY + 12 * HOUR : CHALLENGE_END_MS + 1;
    // Training fixture: a few verbs still to find, some already found again.
    const { getBatchWords } = await import('../data/masterVerbsDb');
    const pendingCount = scenario === 'training' ? 9 : ['lotsDone', 'overtime', 'expired'].includes(scenario) ? 5 : 0;
    const clearedCount = scenario === 'training' ? 4 : finished ? 6 : 0;
    const fixtureLots = scenario === 'training' ? 16 : CHALLENGE_LOTS;
    const cards: ChallengeTrainingCards = {};
    for (let index = 0; index < pendingCount + clearedCount; index++) {
      let lot = 1 + Math.floor(index * fixtureLots / (pendingCount + clearedCount + 1));
      let pool = getBatchWords(lot - 1).filter(entry => isCapTrainingVerb(entry.word));
      if (pool.length === 0) { lot = 1; pool = getBatchWords(0).filter(entry => isCapTrainingVerb(entry.word)); }
      const word = pool[index % pool.length].word;
      const addedAt = CHALLENGE_START_MS + 20 * MINUTE + index * 37 * MINUTE;
      const card: ChallengeTrainingCard = { lot, addedAt, misses: 1 + (index % 3), lastMissedAt: addedAt, reviews: index % 4, hits: 0, passes: index % 2 };
      if (index >= pendingCount) { card.hits = 1; card.reviews += 1; card.clearedAt = addedAt + 3 * HOUR; card.lastReviewedAt = card.clearedAt; }
      cards[word] = card;
    }
    await set(ref(this.db, `${TRAINING_ROOT}/${slug}`), Object.keys(cards).length ? {
      cards, pending: Object.fromEntries(Object.entries(cards).filter(([, card]) => !card.clearedAt).map(([word]) => [word, true])),
    } : null);
    await runTransaction(ref(this.db, ROOT), (raw) => {
      const state = stateFrom(raw);
      if (!state.participants[slug] && Object.values(state.participants).filter((participant) => participant.prizeEligible).length >= CHALLENGE_MAX_PARTICIPANTS) throw new Error('Neuf places sont déjà occupées dans cette démonstration.');
      const previous = state.participants[slug];
      const participant = normalize({ displayName, joinedAt: previous?.joinedAt || CHALLENGE_START_MS - HOUR, prizeEligible: true }, slug);
      const lots = scenario === 'active' ? 0 : scenario === 'milestone' ? 8 : scenario === 'quota' ? CHALLENGE_DAILY_LIMIT : scenario === 'training' ? 16 : scenario === 'expired' ? 124 : CHALLENGE_LOTS;
      for (let batch = 1; batch <= lots; batch++) {
        const index = batch - 1;
        participant.validatedBatches.push(batch);
        participant.validationTimes[String(batch)] = scenario === 'quota'
          ? previewTime - (10 + (Math.ceil(CHALLENGE_DAILY_LIMIT / 8) - 1 - Math.floor(index / 8)) * 70) * MINUTE + (index % 8) * 30_000
          : CHALLENGE_START_MS + 30 * MINUTE + Math.floor(index / 24) * DAY + Math.floor((index % 24) / 8) * HOUR + (index % 8) * 2 * MINUTE;
      }
      participant.currentBatch = Math.min(CHALLENGE_LOTS - 1, lots);
      participant.lastValidatedAt = participant.validationTimes[String(lots)] || 0;
      if (lots === CHALLENGE_LOTS) {
        participant.finishedAt = participant.lastValidatedAt;
        participant.finishOrder = previous?.finishOrder || nextFinishOrder(state.participants, slug);
        if (scenario === 'winner') {
          const latestOther = Math.max(0, ...Object.values(state.participants).map((other) => other.finishedAt || 0));
          previewTime = Math.min(CHALLENGE_END_MS, Math.max(participant.finishedAt + MINUTE, latestOther));
        }
      }
      state.participants[slug] = participant;
      delete state.sessions[slug];
      participant.lotCount = lots;
      return stateFrom(state);
    });
    this.setPreviewTime(previewTime);
  }
}

export const challengeService = new ChallengeService();
