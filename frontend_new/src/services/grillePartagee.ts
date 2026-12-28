import { BOARD_SIZE } from '../constants';
import { EngineWorkerClient } from '../engine/WorkerClient';
import type { Puzzle } from './trainingService';

/**
 * Une grille du Training dans un lien : /training?grille=112KAPOK108-AEINRST.
 *
 * Le code decrit le plateau case par case (un nombre = autant de cases vides),
 * puis le chevalet. Rien n'est garde en ligne et la reponse n'y est pas : celui
 * qui ouvre le lien cherche le top, que son appareil calcule.
 */
type Jeton = { row: number; col: number; char: string };
export interface Grille { initialTiles: Jeton[]; rack: string[] }

const CASES = BOARD_SIZE * BOARD_SIZE;

export function coderGrille({ initialTiles, rack }: Grille): string {
    const cases = new Array<string>(CASES).fill('');
    for (const t of initialTiles) cases[t.row * BOARD_SIZE + t.col] = t.char.toUpperCase();
    const plateau = cases.map(c => c || ' ').join('').replace(/ +/g, vides => String(vides.length));
    return `${plateau}-${[...rack].sort().join('').toUpperCase()}`;
}

/** null si le lien est abime (coupe en le copiant, par exemple). */
export function lireGrille(code: string): Grille | null {
    const m = /^([0-9A-Z]{1,500})-([A-Z]{1,7})$/.exec(code.trim().toUpperCase());
    if (!m) return null;
    const initialTiles: Jeton[] = [];
    let i = 0;
    for (const [morceau] of m[1].matchAll(/\d+|[A-Z]/g)) {
        if (/\d/.test(morceau)) {
            i += Number(morceau);
        } else {
            if (i >= CASES) return null;
            initialTiles.push({ row: Math.floor(i / BOARD_SIZE), col: i % BOARD_SIZE, char: morceau });
            i++;
        }
    }
    return i === CASES && initialTiles.length > 0 ? { initialTiles, rack: [...m[2]] } : null;
}

export const lienGrille = (g: Grille) =>
    `${window.location.origin}${import.meta.env.BASE_URL}training?grille=${coderGrille(g)}`;

/** La grille du lien, prete a jouer ; null si le lien est abime ou sans aucun coup possible. */
export async function chargerGrille(code: string): Promise<Puzzle | null> {
    const g = lireGrille(code);
    if (!g) return null;
    const top = await EngineWorkerClient.getInstance().meilleurCoup(g.initialTiles, g.rack);
    if (!top) return null;
    return {
        id: `partage-${coderGrille(g)}`,
        rack: g.rack,
        boardConfig: { rows: BOARD_SIZE, cols: BOARD_SIZE, initialTiles: g.initialTiles },
        solution: { word: top.word, row: top.row, col: top.col, direction: top.direction, score: top.score },
        metadata: { wordsOnBoard: [], tilesOnBoard: g.initialTiles.length, legalPlacements: 0, difficulty: 'moyen', generationMs: 0 },
    };
}
