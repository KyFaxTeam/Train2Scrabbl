import { Board } from '../models/Board';
import type { Lexicon } from '../models/Lexicon';
import { Direction } from '../models/Types';
import { ScoreCalculator } from './ScoreCalculator';
import { BoardUtils } from '../utils/BoardUtils';
import { WordValidator } from './WordValidator';

export interface PlacedTile {
    row: number;
    col: number;
    char: string;
}

export interface MoveVerdict {
    /** `true` seulement si le coup est REELLEMENT jouable sur ce plateau. */
    legal: boolean;
    /** Pourquoi le coup est refuse, en une phrase adressee au joueur. */
    reason?: string;
    /** Le mot principal forme, lettres du plateau comprises. */
    word?: string;
    row?: number;
    col?: number;
    direction?: 'H' | 'V';
    /** Mot principal + mots transversaux crees par le coup. */
    wordsFormed?: string[];
    score?: number;
    tilesUsed: number;
}

export interface Placement {
    row: number;
    col: number;
    direction: 'H' | 'V';
    score: number;
    /**
     * Jetons du chevalet reellement poses. Un mot de sept lettres pose a travers
     * une lettre deja presente n'en consomme que six : c'est un coup legal, mais
     * ce n'est pas un scrabble, et il ne touche pas la prime de 50.
     */
    tilesUsed: number;
}

export interface ScoredPlacement extends Placement {
    word: string;
}

/**
 * Arbitre du coup joue par l'utilisateur.
 *
 * Ce qui existait avant : `checkAnswer` triait les jetons poses par ligne puis
 * colonne, concatenait les lettres et comparait la chaine au mot attendu. Elle
 * ne verifiait ni l'alignement, ni la contiguite, ni le raccordement au
 * plateau, ni les mots transversaux. Les sept jetons eparpilles aux quatre
 * coins du plateau declenchaient les confettis, pourvu que l'ordre de lecture
 * donne les bonnes lettres.
 *
 * Ici on reconstitue le coup comme le ferait un arbitre : alignement, aucun
 * trou, raccordement au plateau, puis tous les mots formes dans le lexique.
 */
export class MoveChecker {
    private readonly board: Board;
    private readonly lexicon: Lexicon;

    constructor(lexicon: Lexicon, initialTiles: PlacedTile[]) {
        this.lexicon = lexicon;
        this.board = new Board();
        for (const tile of initialTiles) {
            this.board.placeLetter(tile.row, tile.col, tile.char.toUpperCase());
        }
    }

    /** Meme arbitre, a partir d'une grille brute (cote generateur). */
    static fromGrid(lexicon: Lexicon, grid: (string | null)[][]): MoveChecker {
        const checker = new MoveChecker(lexicon, []);
        checker.board.grid = grid.map(line => [...line]);
        return checker;
    }

    check(placed: PlacedTile[]): MoveVerdict {
        return this.evaluate(placed, true);
    }

    /**
     * Les points du coup en cours de pose, SANS consulter le lexique : le
     * joueur voit ce que vaudrait son coup, pas s'il est valide (ce serait
     * lui souffler la reponse). Alignement, contiguite et raccordement restent
     * exiges : sans eux, il n'y a pas de mot a compter.
     */
    preview(placed: PlacedTile[]): MoveVerdict {
        return this.evaluate(placed, false);
    }

    /**
     * L'apercu se calcule dans la page, sans le worker : il ne lit pas le
     * lexique, et le worker peut etre occupe a construire les grilles suivantes.
     */
    static preview(initialTiles: PlacedTile[], placed: PlacedTile[]): MoveVerdict {
        return new MoveChecker(null as unknown as Lexicon, initialTiles).preview(placed);
    }

    private evaluate(placed: PlacedTile[], lexical: boolean): MoveVerdict {
        const refuse = (reason: string): MoveVerdict => ({ legal: false, reason, tilesUsed: placed.length });

        if (placed.length === 0) {
            return refuse('Aucune lettre posée : place tes jetons sur le plateau.');
        }

        for (const tile of placed) {
            if (!this.board.isValidPosition(tile.row, tile.col)) {
                return refuse('Une lettre est hors du plateau.');
            }
            if (this.board.getLetter(tile.row, tile.col) !== null) {
                return refuse('Une lettre est posée sur une case déjà occupée.');
            }
        }

        const rows = new Set(placed.map(t => t.row));
        const cols = new Set(placed.map(t => t.col));
        if (rows.size > 1 && cols.size > 1) {
            return refuse('Toutes les lettres posées doivent être sur une même ligne ou une même colonne.');
        }

        // Une seule lettre posee : la direction est ambigue. On essaie les deux
        // et on garde le meilleur coup legal.
        const directions: ('H' | 'V')[] =
            placed.length === 1 ? ['H', 'V'] : [rows.size === 1 ? 'H' : 'V'];

        let lastRefusal = 'Ce coup ne peut pas être joué.';
        let best: MoveVerdict | null = null;

        for (const direction of directions) {
            const verdict = this.checkInDirection(placed, direction, lexical);
            if (verdict.legal) {
                if (!best || (verdict.score ?? 0) > (best.score ?? 0)) best = verdict;
            } else if (verdict.reason) {
                lastRefusal = verdict.reason;
            }
        }

        return best ?? refuse(lastRefusal);
    }

    private checkInDirection(placed: PlacedTile[], direction: 'H' | 'V', lexical = true): MoveVerdict {
        const refuse = (reason: string): MoveVerdict => ({ legal: false, reason, tilesUsed: placed.length });
        const vertical = direction === 'V';

        const grid = this.board.grid.map(line => [...line]);
        for (const tile of placed) {
            grid[tile.row][tile.col] = tile.char.toUpperCase();
        }

        const fixed = vertical ? placed[0].col : placed[0].row;
        const varying = placed.map(t => (vertical ? t.row : t.col)).sort((a, b) => a - b);

        // Contiguite : les trous entre deux jetons poses doivent etre combles
        // par des lettres deja presentes sur le plateau.
        for (let i = varying[0]; i <= varying[varying.length - 1]; i++) {
            const cell = vertical ? grid[i][fixed] : grid[fixed][i];
            if (cell === null) {
                return refuse('Les lettres posées doivent se suivre, sans case vide entre elles.');
            }
        }

        // Raccordement : au moins un jeton pose touche une lettre du plateau.
        const connected = placed.some(tile => this.board.isAdjacentToLetter(tile.row, tile.col));
        if (!connected && !this.board.isEmpty()) {
            return refuse('Le coup doit toucher une lettre déjà posée sur le plateau.');
        }

        // Mot principal, prolonge des deux cotes par les lettres contigues.
        let start = varying[0];
        while (start > 0 && (vertical ? grid[start - 1][fixed] : grid[fixed][start - 1]) !== null) start--;
        let end = varying[varying.length - 1];
        while (end < this.board.size - 1 && (vertical ? grid[end + 1][fixed] : grid[fixed][end + 1]) !== null) end++;

        let word = '';
        for (let i = start; i <= end; i++) {
            word += vertical ? grid[i][fixed] : grid[fixed][i];
        }

        if (word.length < 2) {
            return refuse('Un coup doit former un mot d’au moins deux lettres.');
        }

        const row = vertical ? start : fixed;
        const col = vertical ? fixed : start;
        const dirEnum = vertical ? Direction.VERTICAL : Direction.HORIZONTAL;

        if (!lexical) {
            return { legal: true, word, row, col, direction, score: this.scoreOf(word, row, col, dirEnum), tilesUsed: placed.length };
        }

        const validator = new WordValidator(this.lexicon, this.board);
        const check = validator.validatePlacementComplete({ word, row, col, direction: dirEnum, score: 0 }, true);
        if (!check.isValid) {
            return refuse(check.message);
        }

        return {
            legal: true,
            word: check.mainWord,
            row,
            col,
            direction,
            wordsFormed: check.wordsFormed,
            score: this.scoreOf(word, row, col, dirEnum),
            tilesUsed: placed.length,
        };
    }

    /**
     * Tous les placements legaux du mot cible sur ce plateau avec ce tirage,
     * du meilleur au moins bon, chacun accompagne du nombre de jetons qu'il
     * consomme (voir `tilesUsed` : sept = scrabble).
     *
     * Sert a deux choses : mesurer l'ambiguite de l'exercice - il y a en general
     * plusieurs collages legaux du meme mot, il est donc faux d'exiger une
     * position precise - et connaitre le MEILLEUR collage, pour dire au joueur
     * ce que son coup valait face au meilleur possible.
     */
    findPlacements(word: string, rack: string[]): Placement[] {
        const found: Placement[] = [];
        const validator = new WordValidator(this.lexicon, this.board);
        const upper = word.toUpperCase();

        for (const direction of ['H', 'V'] as const) {
            const vertical = direction === 'V';
            for (let row = 0; row < this.board.size; row++) {
                for (let col = 0; col < this.board.size; col++) {
                    if (vertical && row + upper.length > this.board.size) continue;
                    if (!vertical && col + upper.length > this.board.size) continue;

                    const available = [...rack];
                    let playable = true;
                    let placedCells = 0;

                    for (let i = 0; i < upper.length; i++) {
                        const r = row + (vertical ? i : 0);
                        const c = col + (vertical ? 0 : i);
                        const existing = this.board.getLetter(r, c);
                        if (existing !== null) {
                            if (existing !== upper[i]) { playable = false; break; }
                        } else {
                            const index = available.indexOf(upper[i]);
                            if (index === -1) { playable = false; break; }
                            available.splice(index, 1);
                            placedCells++;
                        }
                    }
                    if (!playable || placedCells === 0) continue;

                    const dirEnum = vertical ? Direction.VERTICAL : Direction.HORIZONTAL;
                    const check = validator.validatePlacementComplete({ word: upper, row, col, direction: dirEnum, score: 0 }, true);
                    // On exige que le mot forme soit EXACTEMENT le mot cible : un
                    // placement qui le prolonge en un autre mot valide est un
                    // autre coup, pas un collage du mot demande.
                    if (!check.isValid || check.mainWord !== upper) continue;

                    found.push({
                        row,
                        col,
                        direction,
                        score: this.scoreOf(upper, row, col, dirEnum),
                        tilesUsed: placedCells,
                    });
                }
            }
        }

        return found.sort((a, b) => b.score - a.score);
    }

    /** Best placement using the entire rack, including plays through board letters. */
    findBestFullRackMove(rack: string[]): ScoredPlacement | null {
        const signatures = new Map<number, Set<string>>();
        const size = this.board.size;
        const empty = this.board.isEmpty();
        const sortedRack = [...rack].sort();

        // Each possible span contributes the rack plus the letters it goes through.
        for (const vertical of [false, true]) {
            for (let line = 0; line < size; line++) {
                const cells = vertical ? this.board.grid.map(row => row[line]) : this.board.grid[line];
                for (let start = 0; start < size; start++) {
                    if (start > 0 && cells[start - 1] !== null) continue;
                    const fixed: string[] = [];
                    let placed = 0;
                    let connected = false;
                    for (let end = start; end < size; end++) {
                        const letter = cells[end];
                        if (letter) {
                            fixed.push(letter);
                            connected = true;
                        } else {
                            if (++placed > rack.length) break;
                            connected ||= empty || this.board.isAdjacentToLetter(vertical ? end : line, vertical ? line : end);
                        }
                        if (placed !== rack.length || !connected || cells[end + 1]) continue;
                        const length = end - start + 1;
                        const keys = signatures.get(length) ?? new Set<string>();
                        keys.add([...sortedRack, ...fixed].sort().join(''));
                        signatures.set(length, keys);
                    }
                }
            }
        }

        let best: ScoredPlacement | null = null;
        for (const [length, keys] of signatures) {
            words: for (const word of this.lexicon.wordsByLength(length, length)) {
                let previous = '';
                let index = -1;
                for (const letter of sortedRack) {
                    index = word.indexOf(letter, letter === previous ? index + 1 : 0);
                    if (index < 0) continue words;
                    previous = letter;
                }
                if (!keys.has([...word].sort().join(''))) continue;
                const move = this.findPlacements(word, rack).find(p => p.tilesUsed === rack.length);
                if (move && (!best || move.score > best.score)) best = { ...move, word };
            }
        }
        return best;
    }

    /**
     * Le vrai top de la grille : le meilleur coup jouable avec ce chevalet, de
     * un a sept jetons, a travers les lettres du plateau, en appui ou en
     * parallele. `findBestFullRackMove` ne cherche que les scrabbles ; le mode
     * Lettres cheres a besoin du meilleur coup tout court, sinon il annonce
     * comme « top » un coup que le plateau permet de battre.
     *
     * Methode : on enumere les places (segments bornes par des cases vides,
     * relies au plateau, de 1 a 7 cases libres), on demande au lexique les mots
     * que le chevalet peut former avec au plus autant de lettres du plateau, puis
     * chaque mot est confronte aux places de sa longueur - lettres fixes, jetons
     * restants et mots croises (precalcules par case) compris.
     */
    findBestMove(rack: string[]): ScoredPlacement | null {
        const size = this.board.size;
        const grid = this.board.grid;
        const empty = this.board.isEmpty();
        const ALL = (1 << 26) - 1;
        const code = (ch: string) => ch.charCodeAt(0) - 65;

        const rackCounts = new Array<number>(26).fill(0);
        for (const ch of rack) rackCounts[code(ch.toUpperCase())]++;

        // Lettres admises sur une case vide par le mot croise (perpendiculaire)
        const crossCache = new Map<number, number>();
        const crossMask = (r: number, c: number, vertical: boolean): number => {
            const key = (r * size + c) * 2 + (vertical ? 1 : 0);
            const cached = crossCache.get(key);
            if (cached !== undefined) return cached;
            // Le mot croise court dans l'autre sens que le coup
            const cross = vertical ? Direction.HORIZONTAL : Direction.VERTICAL;
            const prefix = BoardUtils.getPrefix(this.board, r, c, cross);
            const suffix = BoardUtils.getSuffix(this.board, r, c, cross);
            let mask = ALL;
            if (prefix || suffix) {
                mask = 0;
                for (let i = 0; i < 26; i++) {
                    if (this.lexicon.has(prefix + String.fromCharCode(65 + i) + suffix)) mask |= 1 << i;
                }
            }
            crossCache.set(key, mask);
            return mask;
        };

        // Valeurs et cases primees, lues une fois : le score se calcule ensuite
        // en ligne, sans recreer de ScoreCalculator a chaque coup essaye.
        const VALUES = ScoreCalculator.LETTER_VALUES;
        const value = new Array<number>(26);
        for (let i = 0; i < 26; i++) value[i] = VALUES[String.fromCharCode(65 + i)] || 0;
        const crossSum = (r: number, c: number, vertical: boolean): number => {
            const cross = vertical ? Direction.HORIZONTAL : Direction.VERTICAL;
            const around = BoardUtils.getPrefix(this.board, r, c, cross) + BoardUtils.getSuffix(this.board, r, c, cross);
            if (!around) return -1;
            let sum = 0;
            for (const ch of around) sum += VALUES[ch] || 0;
            return sum;
        };

        const letterMult: number[] = [];
        const wordMult: number[] = [];
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                const m = this.board.getSquareMultipliers(r, c);
                letterMult.push(m.letterMultiplier);
                wordMult.push(m.wordMultiplier);
            }
        }

        const left = Int8Array.from(rackCounts);
        const ranges: Int32Array[] = Array.from({ length: size + 1 }, () => new Int32Array(2));
        let best: ScoredPlacement | null = null;

        // Parcours en profondeur depuis chaque debut de ligne possible : a chaque
        // case, la lettre fixe du plateau, ou chaque jeton du chevalet admis par
        // le mot croise ; la plage de prefixes du lexique coupe les branches
        // mortes. Le score se calcule en chemin.
        for (const vertical of [false, true]) {
            for (let line = 0; line < size; line++) {
                const cellOf = (i: number) => (vertical ? grid[i][line] : grid[line][i]);
                const rowOf = (i: number) => (vertical ? i : line);
                const colOf = (i: number) => (vertical ? line : i);

                const explore = (
                    start: number, pos: number, placed: number, connected: boolean,
                    main: number, factor: number, crossTotal: number
                ): void => {
                    const depth = pos - start;
                    const range = ranges[depth];
                    // Fin de mot possible ici ?
                    if (placed > 0 && depth >= 2 && connected && (pos === size || cellOf(pos) === null)
                        && this.lexicon.isWordRange(range, depth)) {
                        const score = main * factor + crossTotal + (placed === 7 ? ScoreCalculator.BINGO_BONUS : 0);
                        if (!best || score > best.score) {
                            best = {
                                word: this.lexicon.wordAt(range[0]),
                                row: vertical ? start : line,
                                col: vertical ? line : start,
                                direction: vertical ? 'V' : 'H',
                                score,
                                tilesUsed: placed,
                            };
                        }
                    }
                    if (pos === size) return;

                    const next = ranges[depth + 1];
                    const letter = cellOf(pos);
                    if (letter !== null) {
                        next[0] = range[0]; next[1] = range[1];
                        const ch = letter.charCodeAt(0);
                        if (this.lexicon.narrow(next, depth, ch)) {
                            explore(start, pos + 1, placed, true, main + value[ch - 65], factor, crossTotal);
                        }
                        return;
                    }
                    if (placed === rack.length) return;
                    const r = rowOf(pos);
                    const c = colOf(pos);
                    const mask = crossMask(r, c, vertical);
                    if (mask === 0) return;
                    const cell = r * size + c;
                    const cross = mask === ALL ? -1 : crossSum(r, c, vertical);
                    const touches = connected || this.board.isAdjacentToLetter(r, c)
                        || (empty && r === this.board.center && c === this.board.center);
                    for (let idx = 0; idx < 26; idx++) {
                        if (left[idx] === 0 || ((mask >> idx) & 1) === 0) continue;
                        next[0] = range[0]; next[1] = range[1];
                        if (!this.lexicon.narrow(next, depth, idx + 65)) continue;
                        const tile = value[idx] * letterMult[cell];
                        left[idx]--;
                        explore(
                            start, pos + 1, placed + 1, touches,
                            main + tile, factor * wordMult[cell],
                            crossTotal + (cross >= 0 ? (cross + tile) * wordMult[cell] : 0)
                        );
                        left[idx]++;
                    }
                };

                for (let start = 0; start < size; start++) {
                    if (start > 0 && cellOf(start - 1) !== null) continue;
                    ranges[0][0] = 0;
                    ranges[0][1] = this.lexicon.count;
                    explore(start, start, 0, false, 0, 1, 0);
                }
            }
        }
        return best;
    }

    private scoreOf(word: string, row: number, col: number, direction: Direction): number {
        return new ScoreCalculator(this.board).calculateMoveScore({ word, row, col, direction, score: 0 });
    }
}
