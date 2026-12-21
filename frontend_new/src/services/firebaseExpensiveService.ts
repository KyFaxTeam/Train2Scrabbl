import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getDatabase,
  ref,
  get,
  set,
  onValue,
  push,
  runTransaction,
  type Database,
  type Unsubscribe,
} from './databaseTransport';
import {
  FIREBASE_CONFIG,
  type ActiveSessionData,
  type PlayerVerbBadges,
  type PlayerVerbProfile,
  type ClubActivityEvent,
  type WordStat,
  type WordStatsTree,
} from './firebaseVerbsService';

export type PlayerExpensiveProfile = PlayerVerbProfile;
export type ExpensiveActivityEvent = ClubActivityEvent;
export type { ActiveSessionData, PlayerVerbBadges, WordStat, WordStatsTree };

class FirebaseExpensiveService {
  private app: FirebaseApp | null = null;
  private db: Database | null = null;
  private isConnected = false;

  private readonly prefixe: string;
  private readonly playersPath: string;
  private readonly activityPath: string;
  private readonly wordStatsPath: string;
  private readonly trainingStatsPath: string;

  /** Un programme du club = un prefixe : `cheres`, `sept`, `longs`, `courts`. */
  constructor(prefixe: string) {
    this.prefixe = prefixe;
    this.playersPath = `verb_mastery/${prefixe}_players`;
    this.activityPath = `verb_mastery/${prefixe}_activity`;
    this.wordStatsPath = `verb_mastery/${prefixe}_word_stats`;
    this.trainingStatsPath = `verb_mastery/${prefixe}_training_stats`;
    this.init();
  }

  /** Copie du profil gardee sur l'appareil. */
  public cleLocale(slug: string): string {
    return `${this.prefixe}_player_${slug}`;
  }

  private init() {
    try {
      if (!getApps().length) {
        this.app = initializeApp(FIREBASE_CONFIG);
      } else {
        this.app = getApp();
      }
      this.db = getDatabase(this.app);
      this.isConnected = true;
    } catch (err) {
      console.warn('Firebase RTDB (Lettres Chères) fallback to local storage:', err);
      this.isConnected = false;
    }
  }

  public slugify(name: string): string {
    let s = (name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    s = s.toUpperCase().replace(/[^A-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
    if (!s) s = 'MEMBRE';
    return s.slice(0, 60);
  }

  private normalizeProfile(raw: unknown, slug: string, defaultName: string): PlayerExpensiveProfile {
    const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<PlayerExpensiveProfile>;
    return {
      displayName: data.displayName || defaultName,
      slug,
      currentBatch: typeof data.currentBatch === 'number' ? data.currentBatch : 0,
      completedBatches: typeof data.completedBatches === 'number' ? data.completedBatches : 0,
      validatedBatches: Array.isArray(data.validatedBatches) ? data.validatedBatches : [],
      drawIndex: typeof data.drawIndex === 'number' ? data.drawIndex : 0,
      drawWords: Array.isArray(data.drawWords) ? data.drawWords : [],
      masteredWordsCount: typeof data.masteredWordsCount === 'number' ? data.masteredWordsCount : 0,
      streakDays: typeof data.streakDays === 'number' ? data.streakDays : 1,
      lastActive: data.lastActive || new Date().toISOString(),
      stats: data.stats || { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 0 },
      activeSession: data.activeSession || null,
      pantheonCelebrated: data.pantheonCelebrated === true,
      badges: data.badges || {},
      streak30Count: typeof data.streak30Count === 'number' ? data.streak30Count : 0,
      blacklistedVerbs: Array.isArray(data.blacklistedVerbs) ? data.blacklistedVerbs : [],
    };
  }

  public async resetStreak30(slug: string): Promise<void> {
    const localKey = this.cleLocale(slug);
    try {
      const rawLocal = localStorage.getItem(localKey);
      if (rawLocal) {
        const p = JSON.parse(rawLocal);
        p.streak30Count = 0;
        localStorage.setItem(localKey, JSON.stringify(p));
      }
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        await set(ref(this.db, `${this.playersPath}/${slug}/streak30Count`), 0);
      } catch (err) {
        console.warn('Erreur reset streak30Count (cheres):', err);
      }
    }
  }

  public async loadOrCreateProfile(slug: string, displayName: string): Promise<PlayerExpensiveProfile | null> {
    if (!slug || ['ANTIGRAVITY', 'JOUEUR', 'MEMBRE'].includes(slug.toUpperCase())) {
      return null;
    }

    const localKey = this.cleLocale(slug);
    if (this.db) {
      try {
        const snap = await get(ref(this.db, `${this.playersPath}/${slug}`));
        if (snap.exists()) {
          const profile = this.normalizeProfile(snap.val(), slug, displayName);
          localStorage.setItem(localKey, JSON.stringify(profile));
          return profile;
        }
      } catch (err) {
        console.warn('Erreur lecture profil Lettres Chères:', err);
      }
    }

    // Auto-création transparente pour un membre déjà identifié au club
    return this.createPlayerProfile(displayName);
  }

  public async createPlayerProfile(displayName: string): Promise<PlayerExpensiveProfile> {
    const slug = this.slugify(displayName);
    const newProfile: PlayerExpensiveProfile = {
      displayName: displayName.trim().toUpperCase(),
      slug,
      currentBatch: 0,
      completedBatches: 0,
      validatedBatches: [],
      drawIndex: 0,
      drawWords: [],
      masteredWordsCount: 0,
      streakDays: 1,
      lastActive: new Date().toISOString(),
      stats: { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 0 },
      badges: {},
      streak30Count: 0,
      blacklistedVerbs: [],
    };
    await this.savePlayerProfile(newProfile);
    return newProfile;
  }

  public async savePlayerProfile(profile: PlayerExpensiveProfile): Promise<void> {
    const localKey = this.cleLocale(profile.slug);
    profile.lastActive = new Date().toISOString();
    try {
      localStorage.setItem(localKey, JSON.stringify(profile));
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        await set(ref(this.db, `${this.playersPath}/${profile.slug}`), profile);
      } catch (err) {
        console.warn('Erreur sauvegarde profil Lettres Chères:', err);
      }
    }
  }

  public async recordBatchValidation(
    slug: string,
    playerName: string,
    batchNumber: number,
    score: number,
    extraUpdates?: { badges?: PlayerVerbBadges; streak30Count?: number }
  ): Promise<PlayerExpensiveProfile> {
    const applyValidation = (data: unknown): PlayerExpensiveProfile => {
      const base = (data && typeof data === 'object' ? { ...(data as Record<string, unknown>) } : {}) as Record<string, unknown>;
      const list: number[] = Array.isArray(base.validatedBatches) ? [...(base.validatedBatches as number[])] : [];
      if (!list.includes(batchNumber)) list.push(batchNumber);
      list.sort((a, b) => a - b);
      base.displayName = (base.displayName as string) || playerName.trim().toUpperCase();
      base.slug = slug;
      base.validatedBatches = list;
      base.completedBatches = list.length;
      base.masteredWordsCount = list.length * 30;
      base.currentBatch = Math.max(typeof base.currentBatch === 'number' ? base.currentBatch : 0, batchNumber);
      base.drawIndex = 0;
      base.drawWords = [];
      base.activeSession = null;
      base.lastActive = new Date().toISOString();
      if (!base.stats) base.stats = { totalDrawsAttempted: 0, totalDrawsCorrect: 0, bestValidationScore: 0 };
      if (typeof base.streakDays !== 'number') base.streakDays = 1;
      if (extraUpdates?.badges) base.badges = { ...((base.badges as Record<string, unknown>) || {}), ...extraUpdates.badges };
      if (typeof extraUpdates?.streak30Count === 'number') base.streak30Count = extraUpdates.streak30Count;
      return base as unknown as PlayerExpensiveProfile;
    };

    let profile: PlayerExpensiveProfile | null = null;
    if (this.isConnected && this.db) {
      try {
        const result = await runTransaction(ref(this.db, `${this.playersPath}/${slug}`), (current) => applyValidation(current));
        if (result.committed && result.snapshot.exists()) {
          profile = this.normalizeProfile(result.snapshot.val(), slug, playerName);
        }
      } catch (err) {
        console.warn('Erreur transaction validation Lettres Chères:', err);
      }
    }
    if (!profile) {
      let local: unknown = null;
      try {
        local = JSON.parse(localStorage.getItem(this.cleLocale(slug)) || 'null');
      } catch { /* ignore */ }
      profile = this.normalizeProfile(applyValidation(local), slug, playerName);
    }

    try {
      localStorage.setItem(this.cleLocale(slug), JSON.stringify(profile));
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        const event: ExpensiveActivityEvent = {
          player: profile.displayName,
          type: 'BATCH_VALIDATED',
          batchNumber,
          score: `${score}/30`,
          timestamp: Date.now(),
        };
        await push(ref(this.db, this.activityPath), event);
      } catch (err) {
        console.warn('Erreur enregistrement activité Lettres Chères:', err);
      }
    }

    return profile;
  }

  public async saveActiveSession(slug: string, session: ActiveSessionData | null): Promise<void> {
    const localKey = this.cleLocale(slug);
    try {
      const rawLocal = localStorage.getItem(localKey);
      if (rawLocal) {
        const p = JSON.parse(rawLocal);
        p.activeSession = session;
        localStorage.setItem(localKey, JSON.stringify(p));
      }
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        await set(ref(this.db, `${this.playersPath}/${slug}/activeSession`), session);
      } catch (err) {
        console.warn('Erreur sauvegarde session active Lettres Chères:', err);
      }
    }
  }

  public async markPantheonCelebrated(slug: string): Promise<void> {
    const localKey = this.cleLocale(slug);
    try {
      const rawLocal = localStorage.getItem(localKey);
      if (rawLocal) {
        const p = JSON.parse(rawLocal);
        p.pantheonCelebrated = true;
        localStorage.setItem(localKey, JSON.stringify(p));
      }
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        await set(ref(this.db, `${this.playersPath}/${slug}/pantheonCelebrated`), true);
      } catch (err) {
        console.warn('Erreur markPantheonCelebrated (cheres):', err);
      }
    }
  }

  public async updateBlacklistedWords(slug: string, words: string[]): Promise<void> {
    const localKey = this.cleLocale(slug);
    try {
      const rawLocal = localStorage.getItem(localKey);
      if (rawLocal) {
        const p = JSON.parse(rawLocal);
        p.blacklistedVerbs = words;
        localStorage.setItem(localKey, JSON.stringify(p));
      }
    } catch { /* ignore */ }

    if (this.isConnected && this.db) {
      try {
        await set(ref(this.db, `${this.playersPath}/${slug}/blacklistedVerbs`), words);
      } catch (err) {
        console.warn('Erreur mise à jour Bêtes Noires Lettres Chères:', err);
      }
    }
  }

  public async addToBlacklist(slug: string, newWords: string[]): Promise<string[]> {
    if (!newWords.length) return [];
    let next: string[] = [];
    if (this.isConnected && this.db) {
      try {
        const result = await runTransaction(ref(this.db, `${this.playersPath}/${slug}/blacklistedVerbs`), (current) => {
          const list: string[] = Array.isArray(current) ? [...current] : [];
          for (const w of newWords) if (!list.includes(w)) list.push(w);
          return list;
        });
        if (result.committed && Array.isArray(result.snapshot.val())) {
          next = result.snapshot.val();
        }
      } catch (err) {
        console.warn('Erreur ajout Bêtes Noires Lettres Chères:', err);
      }
    }
    if (!next.length) {
      try {
        const rawLocal = localStorage.getItem(this.cleLocale(slug));
        const existing: string[] = rawLocal ? JSON.parse(rawLocal).blacklistedVerbs || [] : [];
        next = Array.from(new Set([...existing, ...newWords]));
      } catch {
        next = [...newWords];
      }
    }
    try {
      const rawLocal = localStorage.getItem(this.cleLocale(slug));
      if (rawLocal) {
        const p = JSON.parse(rawLocal);
        p.blacklistedVerbs = next;
        localStorage.setItem(this.cleLocale(slug), JSON.stringify(p));
      }
    } catch { /* ignore */ }
    return next;
  }

  public async recordWordAttempt(
    slug: string,
    word: string,
    outcome: { failed: boolean; wrongInputs: number; seconds: number }
  ): Promise<void> {
    if (!this.isConnected || !this.db || !slug || !word) return;
    const secs = Math.max(0, Math.min(30, Math.round(outcome.seconds)));
    try {
      await runTransaction(ref(this.db, `${this.wordStatsPath}/${word}/${slug}`), (cur: WordStat | null) => ({
        a: (cur?.a || 0) + 1,
        f: (cur?.f || 0) + (outcome.failed ? 1 : 0),
        w: (cur?.w || 0) + Math.max(0, outcome.wrongInputs),
        t: (cur?.t || 0) + secs,
        last: Date.now(),
      }));
    } catch { /* non-blocking stats */ }
  }

  public async recordTrainingOutcome(
    slug: string,
    word: string,
    outcome: { passed: boolean; seconds: number }
  ): Promise<void> {
    if (!this.isConnected || !this.db || !slug || !word) return;
    const secs = Math.max(0, Math.min(180, Math.round(outcome.seconds)));
    try {
      await runTransaction(ref(this.db, `${this.trainingStatsPath}/${word}/${slug}`), (cur: WordStat | null) => ({
        a: (cur?.a || 0) + 1,
        f: (cur?.f || 0) + (outcome.passed ? 0 : 1),
        w: cur?.w || 0,
        t: (cur?.t || 0) + secs,
        last: Date.now(),
        r: outcome.passed ? 1 : 0,
      }));
    } catch { /* non-blocking stats */ }
  }

  public async loadWordStats(): Promise<WordStatsTree> {
    if (!this.isConnected || !this.db) return {};
    try {
      const snap = await get(ref(this.db, this.wordStatsPath));
      return snap.exists() ? (snap.val() as WordStatsTree) : {};
    } catch {
      return {};
    }
  }

  public async loadTrainingStats(): Promise<WordStatsTree> {
    if (!this.isConnected || !this.db) return {};
    try {
      const snap = await get(ref(this.db, this.trainingStatsPath));
      return snap.exists() ? (snap.val() as WordStatsTree) : {};
    } catch {
      return {};
    }
  }

  public async loadAllPlayers(): Promise<Record<string, PlayerExpensiveProfile>> {
    if (!this.isConnected || !this.db) return {};
    try {
      const snap = await get(ref(this.db, this.playersPath));
      if (!snap.exists()) return {};
      const raw = snap.val() as Record<string, unknown>;
      const out: Record<string, PlayerExpensiveProfile> = {};
      for (const [slug, val] of Object.entries(raw)) {
        if (!val || ['ANTIGRAVITY', 'JOUEUR', 'MEMBRE'].includes(slug.toUpperCase())) continue;
        out[slug] = this.normalizeProfile(val, slug, slug);
      }
      return out;
    } catch {
      return {};
    }
  }

  public subscribeToLeaderboard(callback: (players: PlayerExpensiveProfile[]) => void): Unsubscribe {
    if (!this.isConnected || !this.db) {
      callback([]);
      return () => {};
    }
    return onValue(ref(this.db, this.playersPath), (snapshot) => {
      const val = snapshot.val();
      if (!val) {
        callback([]);
        return;
      }
      const list: PlayerExpensiveProfile[] = Object.entries(val)
        .filter(([slug]) => !['ANTIGRAVITY', 'JOUEUR', 'MEMBRE'].includes(slug.toUpperCase()))
        .map(([slug, data]) => this.normalizeProfile(data, slug, slug))
        .sort((a, b) => (b.completedBatches || 0) - (a.completedBatches || 0));
      callback(list);
    });
  }

  public subscribeToActivity(callback: (events: ExpensiveActivityEvent[]) => void): Unsubscribe {
    if (!this.isConnected || !this.db) {
      callback([]);
      return () => {};
    }
    return onValue(ref(this.db, this.activityPath), (snapshot) => {
      const val = snapshot.val();
      if (!val) {
        callback([]);
        return;
      }
      const list: ExpensiveActivityEvent[] = Object.entries(val)
        .map(([id, data]) => ({ id, ...(data as ExpensiveActivityEvent) }))
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 60);
      callback(list);
    });
  }
}

export const firebaseExpensiveService = new FirebaseExpensiveService('cheres');
export const firebaseSeptService = new FirebaseExpensiveService('sept');
export const firebaseLongsService = new FirebaseExpensiveService('longs');
export const firebaseCourtsService = new FirebaseExpensiveService('courts');
