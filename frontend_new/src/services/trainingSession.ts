import type { Puzzle, TrainingMode } from './trainingService';
import type { CleRevue, RevueLot } from './trainingProgressService';
import type { LigneBilan } from '../components/Training/cheres';

/**
 * L'entrainement en cours, garde sur l'appareil : une session par joueur et par
 * categorie. Changer d'onglet, de club, ou laisser le telephone fermer la page
 * ne fait plus perdre la grille : on la retrouve avec ses jetons poses, et un
 * lot en revision reprend la ou il en etait.
 */
export interface SessionTraining {
    puzzles: Puzzle[];
    index: number;
    poses: { row: number; col: number; char: string; rackId: number }[];
    chevalet: { char: string; id: number; used: boolean }[];
    /** Temps deja passe sur la grille, sans compter l'absence. */
    ecoule: number;
    /** La grille affichee est deja enregistree : y revenir la compterait deux fois. */
    finie: boolean;
    solutionVue: boolean;
    correction: { word: string; row: number; col: number; direction: 'H' | 'V'; score: number } | null;
    monCoup: { word: string; score: number } | null;
    bilan: LigneBilan[];
    voirBilan: boolean;
    serie: number;
    revue: { cle: CleRevue; lot: number; etat: RevueLot | null } | null;
}

const VERSION = 1;
const cle = (slug: string, mode: TrainingMode) => `faizers_training_session:${slug || 'invite'}:${mode}`;

/** Le training CAP depend des cartes du defi, relues a chaque ouverture : il ne se garde pas. */
export function lireSession(slug: string, mode: TrainingMode): SessionTraining | null {
    if (mode === 'cap') return null;
    try {
        const s = JSON.parse(localStorage.getItem(cle(slug, mode)) || 'null');
        if (s?.v !== VERSION || !Array.isArray(s.puzzles)) return null;
        if (s.puzzles.length > 0 ? !s.puzzles[s.index] : !s.revue) return null;
        return s as SessionTraining;
    } catch {
        return null;
    }
}

export function garderSession(slug: string, mode: TrainingMode, s: SessionTraining): void {
    if (mode === 'cap') return;
    try {
        localStorage.setItem(cle(slug, mode), JSON.stringify({ v: VERSION, ...s }));
    } catch { /* stockage plein ou interdit : la grille ne survivra pas au changement d'onglet */ }
}

export function oublierSession(slug: string, mode: TrainingMode): void {
    try { localStorage.removeItem(cle(slug, mode)); } catch { /* sans consequence */ }
}

/**
 * La grille vient d'etre enregistree. Ecrit directement dans la session gardee :
 * le joueur a pu changer d'onglet pendant l'enregistrement, et la page n'est
 * alors plus la pour le faire.
 */
export function marquerFinie(slug: string, mode: TrainingMode, puzzleId: string): void {
    const s = lireSession(slug, mode);
    if (s && s.puzzles[s.index]?.id === puzzleId) garderSession(slug, mode, { ...s, finie: true });
}

// ---------- lot a reviser ou grilles melangees ----------

const cleMelange = (slug: string, mode: TrainingMode) => `faizers_training_melange:${slug || 'invite'}:${mode}`;

/** Le joueur a demande « tout melanger » : le Training ne lui ouvre plus un lot de lui-meme. */
export function melangeChoisi(slug: string, mode: TrainingMode): boolean {
    try { return localStorage.getItem(cleMelange(slug, mode)) === '1'; } catch { return false; }
}

export function choisirMelange(slug: string, mode: TrainingMode, oui: boolean): void {
    try {
        if (oui) localStorage.setItem(cleMelange(slug, mode), '1');
        else localStorage.removeItem(cleMelange(slug, mode));
    } catch { /* preference non conservee */ }
}

// ---------- onglet Training du club ----------

const cleOnglet = (club: string) => `faizers_onglet:${club}`;

/** Le joueur etait sur le Training de ce club : il y revient. `?vue=` dans l'adresse l'emporte. */
export function surLeTraining(club: string): boolean {
    const vue = new URLSearchParams(window.location.search).get('vue');
    if (vue) return vue === 'plateau';
    try { return sessionStorage.getItem(cleOnglet(club)) === 'plateau'; } catch { return false; }
}

export function retenirOnglet(club: string, onglet: string): void {
    try {
        if (onglet === 'plateau') sessionStorage.setItem(cleOnglet(club), onglet);
        else sessionStorage.removeItem(cleOnglet(club));
    } catch { /* sans consequence */ }
}
