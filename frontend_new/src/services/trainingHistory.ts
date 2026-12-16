import type { TrainingMode } from './trainingService';
import { getDB } from './learningStore';
import { firebaseVerbsService } from './firebaseVerbsService';
import { pseudoCourant } from './verbTargetsService';
import { lireJournal, pousserExercice } from './trainingProgressService';

/**
 * Journal des exercices joues dans l'entrainement, sur l'appareil.
 *
 * La repetition espacee (IndexedDB `wordMasteries`) savait deja combien de
 * fois chaque mot avait ete teste, mais rien ne le montrait, et elle ne
 * distingue ni le mode, ni un passage d'une solution revelee, ni les points.
 * Ce journal garde chaque exercice tel qu'il s'est termine : sur l'appareil, et
 * en base sous le pseudo du joueur quand il en a un (il le retrouve alors sur
 * tous ses appareils).
 */
export type StatutExercice = 'trouve' | 'rate' | 'passe';

export interface ExerciceJoue {
    /** Le mot attendu par l'exercice. */
    mot: string;
    /** Le mot pose par le joueur quand il a trouve (peut differer du mot attendu). */
    joue?: string;
    tirage: string;
    mode: TrainingMode;
    statut: StatutExercice;
    score: number;
    top: number;
    /** Verbe ou mot du programme du club dont vient l'exercice. */
    origine?: string;
    /** Temps passe sur la grille. */
    secondes?: number;
    /** Revision d'un lot : son numero. */
    lot?: number;
    date: number;
}

const KEY = 'faizers_training_historique';
const MAX = 3000;

export const lireHistorique = (): ExerciceJoue[] => {
    try {
        const brut = localStorage.getItem(KEY);
        const liste = brut ? JSON.parse(brut) : [];
        return Array.isArray(liste) ? liste : [];
    } catch {
        return [];
    }
};

const slugCourant = () => {
    const pseudo = pseudoCourant();
    return pseudo ? firebaseVerbsService.slugify(pseudo) : '';
};

export const noterExercice = (e: Omit<ExerciceJoue, 'date'>): void => {
    // Firebase refuse `undefined` : on retire les champs absents
    const entree = Object.fromEntries(Object.entries({ ...e, mot: e.mot.toUpperCase(), date: Date.now() })
        .filter(([, v]) => v !== undefined)) as unknown as ExerciceJoue;
    try {
        const liste = lireHistorique();
        liste.push(entree);
        localStorage.setItem(KEY, JSON.stringify(liste.slice(-MAX)));
    } catch {
        /* stockage plein ou interdit : l'exercice reste compte par la repetition espacee */
    }
    void pousserExercice(slugCourant(), entree);
};

/**
 * Le journal du joueur : celui en base sous son pseudo, complete par celui de
 * l'appareil (les grilles jouees avant la synchronisation, ou sans connexion).
 */
export const journalComplet = async (): Promise<ExerciceJoue[]> => {
    const local = lireHistorique();
    const distant = await lireJournal<ExerciceJoue>(slugCourant());
    const vus = new Set(distant.map(e => `${e.date}|${e.mot}`));
    return [...distant, ...local.filter(e => !vus.has(`${e.date}|${e.mot}`))];
};

/** Un mot travaille, tous exercices confondus. */
export interface MotRevise {
    mot: string;
    modes: TrainingMode[];
    essais: number;
    trouves: number;
    rates: number;
    passes: number;
    dernier: StatutExercice;
    derniereDate: number;
    meilleurScore: number;
    top: number;
    origine?: string;
    /** Compte repris de la repetition espacee, d'avant le journal : pas de mode ni de points. */
    ancien?: boolean;
}

/**
 * Regroupe le journal par mot. Les mots testes avant le journal sont repris de
 * la repetition espacee (essais et reussites, sans mode ni points).
 */
export const motsRevises = async (): Promise<MotRevise[]> => {
    const parMot = new Map<string, MotRevise>();
    for (const e of await journalComplet()) {
        const m = parMot.get(e.mot) ?? {
            mot: e.mot, modes: [], essais: 0, trouves: 0, rates: 0, passes: 0,
            dernier: e.statut, derniereDate: 0, meilleurScore: 0, top: 0, origine: e.origine,
        };
        m.essais++;
        if (e.statut === 'trouve') m.trouves++;
        else if (e.statut === 'rate') m.rates++;
        else m.passes++;
        if (!m.modes.includes(e.mode)) m.modes.push(e.mode);
        if (e.date >= m.derniereDate) { m.derniereDate = e.date; m.dernier = e.statut; }
        m.meilleurScore = Math.max(m.meilleurScore, e.score);
        m.top = Math.max(m.top, e.top);
        parMot.set(e.mot, m);
    }

    try {
        const db = await getDB();
        for (const f of await db.getAll('wordMasteries')) {
            const mot = (f.word || '').toUpperCase();
            if (!mot || f.testCount === 0 || parMot.has(mot)) continue;
            const rates = f.testCount - f.correctCount;
            parMot.set(mot, {
                mot, modes: [], essais: f.testCount, trouves: f.correctCount, rates, passes: 0,
                // Sans journal, on ne sait pas lequel des essais est le dernier : la maitrise tranche
                dernier: f.correctCount >= rates ? 'trouve' : 'rate',
                derniereDate: f.lastTested ? Date.parse(f.lastTested) : 0,
                meilleurScore: 0, top: 0, ancien: true,
            });
        }
    } catch {
        /* IndexedDB indisponible : le journal suffit */
    }

    return [...parMot.values()].sort((a, b) => b.derniereDate - a.derniereDate);
};
