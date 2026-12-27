import { get, ref, runTransaction } from './databaseTransport';
import { base, cleMot, motsDuLot, statsDesMots, type CleRevue, type RevueLot } from './trainingProgressService';
import { journalComplet, type ExerciceJoue } from './trainingHistory';
import { getAllDailyActivity } from './learningStore';
import { MASTER_TIER_BATCHES } from '../data/masterVerbsDb';
import { PROGRAMMES } from '../data/programmesClub';
import { firebaseVerbsService, type ClubActivityEvent, type PlayerVerbProfile } from './firebaseVerbsService';

/**
 * Ce que l'onglet Stats montre d'un joueur : son activite dans les
 * categories, jour par jour, lue en base sous son pseudo.
 *
 * - `activite/{slug}/{jour}/{categorie}` : les tirages du jour (tests, Betes Noires).
 *   Compte depuis le 16-12-2026 ; avant, seuls les lots valides avaient une date.
 * - `*_activity` : les lots valides. `training_log/{slug}` : les grilles sur plateau.
 */

export const CATEGORIES: CleRevue[] = ['cheres', 'courts', 'verbes', 'sept', 'longs'];
/** Premier jour ou chaque tirage est compte. */
export const DEBUT_DU_COMPTE = '2026-12-16';

export const jourLocal = (d: Date | number = Date.now()): string => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};
/** Midi : un changement d'heure ne fait pas sauter de jour. */
export const dateDuJour = (jour: string) => new Date(`${jour}T12:00:00`);
export const ajouterJours = (jour: string, n: number): string => {
    const d = dateDuJour(jour);
    d.setDate(d.getDate() + n);
    return jourLocal(d);
};
/** Le lundi de la semaine de ce jour. */
export const lundiDe = (jour: string) => ajouterJours(jour, -((dateDuJour(jour).getDay() + 6) % 7));

const prefixe = (cle: CleRevue) => (cle === 'verbes' ? '' : `${cle}_`);

interface CompteTirages { n: number; ok: number; t?: number }

/** Un tirage termine, au compte du jour. */
export async function noterTirage(slug: string, cle: CleRevue, trouve: boolean, secondes: number): Promise<void> {
    const d = base();
    if (!d || !slug) return;
    try {
        await runTransaction(ref(d, `verb_mastery/activite/${slug}/${jourLocal()}/${cle}`), (cur: CompteTirages | null) => ({
            n: (cur?.n ?? 0) + 1,
            ok: (cur?.ok ?? 0) + (trouve ? 1 : 0),
            t: Math.round((cur?.t ?? 0) + Math.min(60, Math.max(0, secondes))),
        }));
    } catch { /* le tirage compte quand meme pour le lot */ }
}

export interface JourStats {
    tirages: Partial<Record<CleRevue, CompteTirages>>;
    lots: Partial<Record<CleRevue, number[]>>;
    /** Lots repasses pendant un Challenge du club. */
    lotsDefi: number[];
    grilles: ExerciceJoue[];
    /** Tirages et grilles du jour ; avant le compte, 30 par lot valide. */
    volume: number;
}

export interface PlaceCategorie {
    cle: CleRevue;
    valides: number[];
    total: number;
    /** Lot en cours d'apprentissage (1 = premier). */
    lot: number;
    /** Tirages deja passes dans le test commence, s'il y en a un. */
    tirage: number | null;
    betes: number;
    /** Lots ouverts sur plateau, le plus recent d'abord. */
    plateau: { lot: number; trouves: number; mots: number }[];
    plateauFinis: number;
}

export interface StatsJoueur {
    places: PlaceCategorie[];
    jours: Record<string, JourStats>;
    serie: number;
    record: number;
    journal: ExerciceJoue[];
    /** Derniere validation de chaque lot (ms). */
    validations: Partial<Record<CleRevue, Record<number, number>>>;
}

/** Jours d'affilee : la serie tient tant qu'hier est actif. */
export function series(actifs: Set<string>, aujourdhui = jourLocal()): { serie: number; record: number } {
    let record = 0;
    let suite = 0;
    let avant = '';
    for (const j of [...actifs].sort()) {
        suite = avant && ajouterJours(avant, 1) === j ? suite + 1 : 1;
        record = Math.max(record, suite);
        avant = j;
    }
    const tient = avant === aujourdhui || avant === ajouterJours(aujourdhui, -1);
    return { serie: tient ? suite : 0, record };
}

export async function lireStatsJoueur(slug: string): Promise<StatsJoueur> {
    const d = base();
    const lire = async <T,>(chemin: string): Promise<T | null> => {
        if (!d) return null;
        const snap = await get(ref(d, `verb_mastery/${chemin}`));
        return snap.exists() ? (snap.val() as T) : null;
    };
    const [activite, revues, journal, local, parCategorie] = await Promise.all([
        lire<Record<string, Partial<Record<CleRevue, CompteTirages>>>>(`activite/${slug}`),
        lire<Partial<Record<CleRevue, Record<string, RevueLot | null>>>>(`lot_reviews/${slug}`),
        journalComplet(),
        getAllDailyActivity().catch(() => []),
        Promise.all(CATEGORIES.map(async (cle) => {
            const [profil, evenements] = await Promise.all([
                lire<PlayerVerbProfile>(`${prefixe(cle)}players/${slug}`),
                lire<Record<string, ClubActivityEvent>>(cle === 'verbes' ? 'club_activity' : `${cle}_activity`),
            ]);
            return {
                cle, profil,
                evenements: Object.values(evenements ?? {})
                    .filter(e => e?.type === 'BATCH_VALIDATED' && e.player && firebaseVerbsService.slugify(e.player) === slug),
            };
        })),
    ]);

    const jours: Record<string, JourStats> = {};
    const jour = (id: string) => (jours[id] ??= { tirages: {}, lots: {}, lotsDefi: [], grilles: [], volume: 0 });
    for (const [id, tirages] of Object.entries(activite ?? {})) jour(id).tirages = tirages;
    for (const g of journal) jour(jourLocal(g.date)).grilles.push(g);

    const validations: StatsJoueur['validations'] = {};
    for (const { cle, evenements } of parCategorie) {
        const dates: Record<number, number> = (validations[cle] = {});
        for (const e of evenements) {
            const j = jour(jourLocal(e.timestamp));
            const liste = e.challenge ? j.lotsDefi : (j.lots[cle] ??= []);
            if (!liste.includes(e.batchNumber)) liste.push(e.batchNumber);
            dates[e.batchNumber] = Math.max(dates[e.batchNumber] ?? 0, e.timestamp);
        }
    }
    for (const j of Object.values(jours)) {
        j.volume = j.grilles.length + CATEGORIES.reduce((s, cle) => {
            const lots = (j.lots[cle]?.length ?? 0) + (cle === 'verbes' ? j.lotsDefi.length : 0);
            return s + Math.max(j.tirages[cle]?.n ?? 0, lots * 30);
        }, 0);
    }
    // L'Arena ne compte que sur l'appareil (elle compte aussi les grilles : on garde le plus grand)
    for (const a of local) if (a.reviewCount > 0) jour(a.id).volume = Math.max(jour(a.id).volume, a.reviewCount);

    const places = parCategorie.map(({ cle, profil }): PlaceCategorie => {
        const session = profil?.activeSession;
        const ouvertes = Object.entries(revues?.[cle] ?? {}).filter((e): e is [string, RevueLot] => !!e[1]?.debut);
        return {
            cle,
            valides: [...new Set(profil?.validatedBatches ?? [])],
            total: cle === 'verbes' ? MASTER_TIER_BATCHES : PROGRAMMES[cle].lotsMaitre,
            lot: (session ? session.batchIndex : profil?.currentBatch ?? 0) + 1,
            tirage: session && session.currentIndex < 30 ? session.currentIndex : null,
            betes: profil?.blacklistedVerbs?.length ?? 0,
            plateau: ouvertes.filter(([, r]) => !r.fin)
                .sort(([, a], [, b]) => Math.max(b.debut ?? 0, ...Object.values(b.trouves ?? {})) - Math.max(a.debut ?? 0, ...Object.values(a.trouves ?? {})))
                .map(([lot, r]) => ({ lot: Number(lot), trouves: Object.keys(r.trouves ?? {}).length, mots: motsDuLot(cle, Number(lot)).length })),
            plateauFinis: ouvertes.filter(([, r]) => r.fin).length,
        };
    });

    return { places, jours, journal, validations, ...series(new Set(Object.keys(jours).filter(id => jours[id].volume > 0))) };
}

/** Lots valides et jours joues depuis lundi. */
export function semaineEnCours(jours: StatsJoueur['jours']): { lots: number; actifs: number } {
    const lundi = lundiDe(jourLocal());
    const semaine = Array.from({ length: 7 }, (_, i) => jours[ajouterJours(lundi, i)]).filter(Boolean);
    return {
        lots: semaine.reduce((n, j) => n + j.lotsDefi.length + CATEGORIES.reduce((m, c) => m + (j.lots[c]?.length ?? 0), 0), 0),
        actifs: semaine.filter(j => j.volume > 0).length,
    };
}

// ---------- plateau, semaine par semaine ----------

export interface SemainePlateau { lundi: string; grilles: number; trouvees: number; points: number; secondes: number | null }

export function plateauParSemaine(journal: ExerciceJoue[]): SemainePlateau[] {
    const semaines = new Map<string, ExerciceJoue[]>();
    for (const g of journal) {
        const l = lundiDe(jourLocal(g.date));
        semaines.set(l, [...(semaines.get(l) ?? []), g]);
    }
    return [...semaines].sort(([a], [b]) => b.localeCompare(a)).map(([lundi, gs]) => {
        const trouvees = gs.filter(g => g.statut === 'trouve');
        const top = gs.reduce((s, g) => s + (g.top || 0), 0);
        // Au-dela de dix minutes, la grille etait restee ouverte : ce n'est pas un temps de recherche
        const temps = trouvees.map(g => g.secondes ?? 0).filter(t => t > 0 && t <= 600).sort((a, b) => a - b);
        return {
            lundi, grilles: gs.length, trouvees: trouvees.length,
            points: top ? Math.round((gs.reduce((s, g) => s + Math.min(g.score || 0, g.top || 0), 0) / top) * 100) : 0,
            secondes: temps.length ? Math.round((temps[(temps.length - 1) >> 1] + temps[temps.length >> 1]) / 2) : null,
        };
    });
}

// ---------- memoire ----------

export interface MemoireCategorie {
    cle: CleRevue;
    mots: number;
    /** Dernier passage : moins de 7 jours, 7 a 30, plus de 30. */
    recents: number;
    moyens: number;
    anciens: number;
    /** Les lots valides laisses le plus longtemps, plus ancien d'abord. */
    lots: { lot: number; jours: number }[];
}

const JOUR = 86_400_000;

/** Quand chaque mot des lots valides est passe pour la derniere fois (test ou plateau). */
export async function lireMemoire(slug: string, s: StatsJoueur): Promise<MemoireCategorie[]> {
    const maintenant = Date.now();
    const surPlateau = new Map<string, number>();
    for (const g of s.journal) if (g.origine) {
        const k = cleMot(g.origine);
        surPlateau.set(k, Math.max(surPlateau.get(k) ?? 0, g.date));
    }
    const actives = s.places.filter(p => p.valides.length > 0);
    return Promise.all(actives.map(async ({ cle, valides }): Promise<MemoireCategorie> => {
        const stats = await statsDesMots(cle);
        const m: MemoireCategorie = { cle, mots: 0, recents: 0, moyens: 0, anciens: 0, lots: [] };
        for (const lot of valides) {
            const ages = motsDuLot(cle, lot).map((mot) => {
                const vu = Math.max(stats?.[mot]?.[slug]?.last ?? 0, s.validations[cle]?.[lot] ?? 0, surPlateau.get(cleMot(mot)) ?? 0);
                return Math.floor((maintenant - vu) / JOUR);
            }).sort((a, b) => a - b);
            m.mots += ages.length;
            m.recents += ages.filter(a => a < 7).length;
            m.moyens += ages.filter(a => a >= 7 && a <= 30).length;
            m.anciens += ages.filter(a => a > 30).length;
            const median = ages[ages.length >> 1];
            if (median > 30) m.lots.push({ lot, jours: median });
        }
        m.lots.sort((a, b) => b.jours - a.jours || a.lot - b.lot);
        return m;
    }));
}
