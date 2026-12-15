import { Board } from '../../engine/models/Board';
import { SquareType } from '../../engine/models/Types';

/** Les lettres chères du Scrabble francophone : 8 points (J, Q) ou 10 (K, W, X, Y, Z). */
export const LETTRES_CHERES = new Set(['J', 'K', 'Q', 'W', 'X', 'Y', 'Z']);
export const VALEUR_CHERE: Record<string, number> = { J: 8, Q: 8, K: 10, W: 10, X: 10, Y: 10, Z: 10 };

const INTRO_KEY = 'faizers_cheres_intro_vue';

export function introCheresVue(): boolean {
    try { return localStorage.getItem(INTRO_KEY) === '1'; } catch { return true; }
}

export function marquerIntroCheresVue() {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* sans stockage, l'intro reviendra */ }
}

/** Une grille du lot jouée, pour le bilan de fin de lot. */
export interface LigneBilan {
    mot: string;
    statut: 'top' | 'rate' | 'passe';
    /** Score du joueur (top trouvé) ; 0 sinon. */
    score: number;
    top: number;
}

/** Lien direct vers le mode, pour inviter le club. */
export function lienCheres(): string {
    return `${window.location.origin}${import.meta.env.BASE_URL}training?mode=cheres`;
}

/**
 * Ce qui fait le top : où la lettre chère est tombée. C'est la leçon du mode -
 * une lettre à 10 points sur une case « lettre compte triple », à la croisée de
 * deux mots, vaut 60 points à elle seule.
 */
export function leconDuTop(
    initialTiles: { row: number; col: number; char: string }[],
    coup: { word: string; row: number; col: number; direction: 'H' | 'V' }
): string | null {
    const occupees = new Set(initialTiles.map(t => `${t.row},${t.col}`));
    const plateau = new Board();
    for (let i = 0; i < coup.word.length; i++) {
        const row = coup.row + (coup.direction === 'V' ? i : 0);
        const col = coup.col + (coup.direction === 'H' ? i : 0);
        const lettre = coup.word[i];
        if (!LETTRES_CHERES.has(lettre) || occupees.has(`${row},${col}`)) continue;

        // Un voisin dans l'autre sens : la lettre forme aussi un mot croisé
        const voisins = coup.direction === 'H'
            ? [[row - 1, col], [row + 1, col]]
            : [[row, col - 1], [row, col + 1]];
        const croise = voisins.some(([r, c]) => occupees.has(`${r},${c}`));

        const type = plateau.getSquareType(row, col);
        const v = VALEUR_CHERE[lettre];
        const ou = type === SquareType.TRIPLE_LETTER ? `sur une case lettre compte triple (${v * 3} pts)`
            : type === SquareType.DOUBLE_LETTER ? `sur une case lettre compte double (${v * 2} pts)`
            : type === SquareType.TRIPLE_WORD ? 'sur une case mot compte triple'
            : type === SquareType.DOUBLE_WORD || type === SquareType.START ? 'sur une case mot compte double'
            : null;

        if (ou && croise) return `Le ${lettre} (${v} pts) tombe ${ou} et compte dans deux mots : c'est ce qui fait le top.`;
        if (ou) return `Le ${lettre} (${v} pts) tombe ${ou} : c'est ce qui fait le top.`;
        if (croise) return `Le ${lettre} (${v} pts) compte dans deux mots à la fois : c'est ce qui fait le top.`;
        return `Le ${lettre} vaut ${v} pts à lui seul : un mot court qui le place rapporte plus qu'un long mot sans lui.`;
    }
    return null;
}
