import { initializeApp, getApps, getApp } from 'firebase/app';
import { getDatabase, ref, get, push, set, runTransaction, type Database } from './databaseTransport';
import { FIREBASE_CONFIG, type PlayerVerbProfile, type WordStatsTree } from './firebaseVerbsService';
import { getBatchWords, TOTAL_BATCHES } from '../data/masterVerbsDb';
import { PROGRAMMES } from '../data/programmesClub';
import type { TrainingMode } from './trainingService';

/**
 * Ce que le joueur fait a l'entrainement, garde en base sous son pseudo :
 *
 * - `training_log/{slug}` : chaque grille terminee (trouvee, ratee, passee), dans
 *   les quatre categories. Avant, seuls les verbes et les lettres cheres
 *   laissaient une trace par joueur ; les scrabbles de 7 et de 8 et + ne
 *   restaient que sur l'appareil.
 * - `lot_reviews/{slug}/{categorie}/{lot}` : la revision d'un lot sur plateau.
 *   Un lot est revise quand chacun de ses mots a ete retrouve sur une grille.
 *   C'est un statut a part : il ne valide pas le lot de l'apprentissage.
 * - `training_totaux/{categorie}/{slug}` : les compteurs de ce journal, que
 *   l'onglet Membres lit pour tout le club sans telecharger chaque grille.
 */

/** Les quatre programmes revisables sur plateau. */
export type CleRevue = 'verbes' | 'cheres' | 'sept' | 'longs';

export const CLE_DU_MODE: Partial<Record<TrainingMode, CleRevue>> = {
    verbes: 'verbes', cheres: 'cheres', libre: 'sept', longs: 'longs',
};

export const NOM_CATEGORIE: Record<CleRevue, string> = {
    verbes: 'Verbes', cheres: 'Lettres chères', sept: '7 lettres', longs: '8 lettres et +',
};

export interface RevueLot {
    /** Mot du lot -> date ou il a ete retrouve sur plateau. */
    trouves?: Record<string, number>;
    /** Mot du lot -> nombre de grilles ratees ou passees avant de le trouver. */
    rates?: Record<string, number>;
    /** Mots dont le moteur n'a pas pu construire de grille : ils ne bloquent pas le lot. */
    injouables?: Record<string, number>;
    debut?: number;
    /** Tous les mots du lot retrouves (ou injouables). */
    fin?: number;
}

export interface EtatLot {
    lot: number;
    mots: string[];
    apprentissage: 'valide' | 'en-cours' | 'pas-appris';
    /** Mots du lot rates a l'apprentissage (Betes Noires ou echec en test). */
    ratesApprentissage: string[];
    revue: RevueLot | null;
}

/** Le mot tel qu'il peut servir de cle en base. */
export const cleMot = (mot: string) => mot.toUpperCase().replace(/[.#$[\]/]/g, '_');

let db: Database | null = null;
export function base(): Database | null {
    if (db) return db;
    try {
        db = getDatabase(getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG));
    } catch (e) {
        console.warn('Suivi de l’entraînement indisponible', e);
    }
    return db;
}

// ---------- journal des grilles ----------

/** L'avancement d'un joueur au training d'une categorie, pour l'onglet Membres. */
export interface TotauxTraining {
    grilles?: number;
    trouves?: number;
    dernier?: number;
    /** Lot -> revision sur plateau (fin absente tant que des mots restent a retrouver). */
    lots?: Record<string, { du1er: number; jouables: number; fin?: number }>;
}

const cheminTotaux = (slug: string, cle: CleRevue) => `verb_mastery/training_totaux/${cle}/${slug}`;

export async function pousserExercice(
    slug: string, entree: { mode?: string; statut?: string; date?: number }
): Promise<void> {
    const d = base();
    if (!d || !slug) return;
    try {
        await push(ref(d, `verb_mastery/training_log/${slug}`), entree);
    } catch { /* l'entree reste sur l'appareil */ }
    const cle = entree.mode === 'cap' ? 'verbes' : CLE_DU_MODE[entree.mode as TrainingMode];
    if (!cle) return;
    try {
        await runTransaction(ref(d, cheminTotaux(slug, cle)), (cur: TotauxTraining | null) => ({
            ...(cur ?? {}),
            grilles: (cur?.grilles ?? 0) + 1,
            trouves: (cur?.trouves ?? 0) + (entree.statut === 'trouve' ? 1 : 0),
            dernier: entree.date ?? Date.now(),
        }));
    } catch { /* le journal suffit ; le compteur se rattrapera a la grille suivante */ }
}

/** Les compteurs de toute la categorie, par joueur. */
export async function lireTotaux(cle: CleRevue): Promise<Record<string, TotauxTraining>> {
    const d = base();
    if (!d) return {};
    try {
        const snap = await get(ref(d, `verb_mastery/training_totaux/${cle}`));
        return snap.exists() ? (snap.val() as Record<string, TotauxTraining>) : {};
    } catch {
        return {};
    }
}

export async function lireJournal<T>(slug: string): Promise<T[]> {
    const d = base();
    if (!d || !slug) return [];
    try {
        const snap = await get(ref(d, `verb_mastery/training_log/${slug}`));
        return snap.exists() ? Object.values(snap.val() as Record<string, T>) : [];
    } catch {
        return [];
    }
}

// ---------- revision des lots ----------

export function motsDuLot(cle: CleRevue, lot: number): string[] {
    if (cle === 'verbes') return getBatchWords(lot - 1).map(v => v.word);
    return PROGRAMMES[cle].lot(lot - 1).map(f => f.word);
}

export function nombreDeLots(cle: CleRevue): number {
    if (cle === 'verbes') return TOTAL_BATCHES;
    return PROGRAMMES[cle].lotsMaitre + PROGRAMMES[cle].lotsElite;
}

/** Ce qui reste a retrouver dans le lot. */
export function restants(mots: string[], revue: RevueLot | null): string[] {
    const faits = new Set([...Object.keys(revue?.trouves ?? {}), ...Object.keys(revue?.injouables ?? {})]);
    return mots.filter(m => !faits.has(cleMot(m)));
}

/** Retrouves du premier coup, sur les mots jouables du lot. */
export function premierCoup(revue: RevueLot | null): { du1er: number; jouables: number } {
    const trouves = Object.keys(revue?.trouves ?? {});
    const rates = revue?.rates ?? {};
    return { du1er: trouves.filter(m => !rates[m]).length, jouables: trouves.length };
}

export type IssueGrille = 'trouve' | 'rate' | 'injouable';

/** L'etat du lot apres une grille. Pur : sert a la transaction et a l'affichage immediat. */
export function appliquerIssue(cur: RevueLot | null, mots: string[], mot: string, issue: IssueGrille): RevueLot {
    const k = cleMot(mot);
    const r: RevueLot = { ...(cur ?? {}) };
    r.debut = r.debut ?? Date.now();
    if (issue === 'trouve') {
        r.trouves = { ...(r.trouves ?? {}), [k]: r.trouves?.[k] ?? Date.now() };
    } else if (issue === 'rate') {
        if (!r.trouves?.[k]) r.rates = { ...(r.rates ?? {}), [k]: (r.rates?.[k] ?? 0) + 1 };
    } else {
        r.injouables = { ...(r.injouables ?? {}), [k]: Date.now() };
    }
    if (!r.fin && restants(mots, r).length === 0) r.fin = Date.now();
    return r;
}

const cheminRevue = (slug: string, cle: CleRevue, lot: number) => `verb_mastery/lot_reviews/${slug}/${cle}/${lot}`;

export async function lireRevue(slug: string, cle: CleRevue, lot: number): Promise<RevueLot | null> {
    const d = base();
    if (!d || !slug) return null;
    try {
        const snap = await get(ref(d, cheminRevue(slug, cle, lot)));
        return snap.exists() ? (snap.val() as RevueLot) : null;
    } catch {
        return null;
    }
}

/**
 * Inscrit l'issue d'une grille du lot et renvoie l'etat a jour. La transaction
 * evite qu'un autre onglet du meme joueur efface ce qui vient d'etre ecrit.
 */
export async function noterGrilleDuLot(
    slug: string, cle: CleRevue, lot: number, mot: string, issue: IssueGrille
): Promise<RevueLot | null> {
    const d = base();
    if (!d || !slug) return null;
    const mots = motsDuLot(cle, lot);
    try {
        const res = await runTransaction(ref(d, cheminRevue(slug, cle, lot)), (cur: RevueLot | null) => appliquerIssue(cur, mots, mot, issue));
        const revue = (res.snapshot.val() as RevueLot | null) ?? null;
        if (revue) {
            const resume: { du1er: number; jouables: number; fin?: number } = premierCoup(revue);
            if (revue.fin) resume.fin = revue.fin;
            void set(ref(d, `${cheminTotaux(slug, cle)}/lots/${lot}`), resume).catch(() => { /* resume recalcule a la grille suivante */ });
        }
        return revue;
    } catch (e) {
        console.warn('Révision du lot non enregistrée', e);
        return null;
    }
}

/**
 * Le lot sur lequel ouvrir le Training : la revision commencee le plus recemment,
 * sinon le lot valide ou le joueur a le plus de Betes Noires et qu'il n'a pas
 * encore revise. Null : rien a reviser (ou base injoignable), on melange.
 * Sans les statistiques du club (1,1 Mo) : l'ouverture doit rester rapide.
 */
export async function lotAReviser(slug: string, cle: CleRevue): Promise<{ lot: number; etat: RevueLot | null } | null> {
    const d = base();
    if (!d || !slug) return null;
    try {
        const [p, r] = await Promise.all([
            get(ref(d, `verb_mastery/${cle === 'verbes' ? '' : `${cle}_`}players/${slug}`)),
            get(ref(d, `verb_mastery/lot_reviews/${slug}/${cle}`)),
        ]);
        const profil = p.val() as PlayerVerbProfile | null;
        const revues = (r.val() ?? {}) as Record<string, RevueLot | null>;
        const finie = (lot: number) => !!revues[lot]?.fin || restants(motsDuLot(cle, lot), revues[lot] ?? null).length === 0;

        const derniere = (x: RevueLot) => Math.max(x.debut ?? 0, ...Object.values(x.trouves ?? {}));
        const entamees = Object.entries(revues)
            .filter((e): e is [string, RevueLot] => !!e[1]?.debut && !finie(Number(e[0])))
            .sort(([, a], [, b]) => derniere(b) - derniere(a));
        if (entamees.length > 0) return { lot: Number(entamees[0][0]), etat: entamees[0][1] };

        const noires = new Set((profil?.blacklistedVerbs ?? []).map(cleMot));
        const rates = [...new Set(profil?.validatedBatches ?? [])]
            .map(lot => ({ lot, n: motsDuLot(cle, lot).filter(m => noires.has(cleMot(m))).length }))
            .filter(x => x.n > 0 && !finie(x.lot))
            .sort((a, b) => b.n - a.n || a.lot - b.lot);
        return rates.length > 0 ? { lot: rates[0].lot, etat: null } : null;
    } catch {
        return null;
    }
}

/**
 * Les statistiques de test du club (1,1 Mo pour les verbes) : gardees dix
 * minutes, pour ne pas les retelecharger a chaque ouverture du choix de lot.
 */
const cacheStats = new Map<string, { quand: number; stats: Promise<WordStatsTree | null> }>();

/** Historique des tirages de la categorie, mot par mot et par joueur. */
export function statsDesMots(cle: CleRevue): Promise<WordStatsTree | null> {
    const chemin = `verb_mastery/${cle === 'verbes' ? '' : `${cle}_`}word_stats`;
    const enCache = cacheStats.get(chemin);
    if (enCache && Date.now() - enCache.quand <= 10 * 60_000) return enCache.stats;
    const d = base();
    const stats = d
        ? get(ref(d, chemin)).then(s => (s.exists() ? (s.val() as WordStatsTree) : null)).catch(() => null)
        : Promise.resolve(null);
    cacheStats.set(chemin, { quand: Date.now(), stats });
    return stats;
}

/**
 * Tous les lots d'une categorie pour ce joueur : ou il en est a l'apprentissage,
 * ce qu'il y a rate, et ou en est la revision sur plateau.
 */
export async function etatDesLots(slug: string, cle: CleRevue): Promise<EtatLot[]> {
    const d = base();
    const prefixe = cle === 'verbes' ? '' : `${cle}_`;
    const lire = async <T,>(chemin: string): Promise<T | null> => {
        if (!d) return null;
        try {
            const snap = await get(ref(d, chemin));
            return snap.exists() ? (snap.val() as T) : null;
        } catch {
            return null;
        }
    };
    const [profil, stats, revues] = await Promise.all([
        lire<PlayerVerbProfile>(`verb_mastery/${prefixe}players/${slug}`),
        statsDesMots(cle),
        lire<Record<string, RevueLot>>(`verb_mastery/lot_reviews/${slug}/${cle}`),
    ]);

    const valides = new Set(profil?.validatedBatches ?? []);
    const enCours = (profil?.currentBatch ?? 0) + 1;
    const noires = new Set((profil?.blacklistedVerbs ?? []).map(cleMot));
    const echoue = (mot: string) => noires.has(cleMot(mot)) || (stats?.[mot]?.[slug]?.f ?? 0) > 0;

    const etats: EtatLot[] = [];
    for (let lot = 1; lot <= nombreDeLots(cle); lot++) {
        const mots = motsDuLot(cle, lot);
        etats.push({
            lot,
            mots,
            apprentissage: valides.has(lot) ? 'valide' : lot === enCours ? 'en-cours' : 'pas-appris',
            ratesApprentissage: mots.filter(echoue),
            revue: revues?.[lot] ?? null,
        });
    }
    return etats;
}
