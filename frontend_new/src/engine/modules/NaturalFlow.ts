import { Board } from '../models/Board';
import type { Lexicon } from '../models/Lexicon';
import { Direction } from '../models/Types';
import type {
    NaturalFlowConfig,
    Placement,
    SituationEntrainement,
    Solution,
} from '../models/Situation';
import { MoveChecker } from '../services/MoveChecker';
import { WordValidator } from '../services/WordValidator';
import { WordPool } from '../services/WordPool';
import { ScoreCalculator } from '../services/ScoreCalculator';

/** Le couloir reserve au mot cible : cases vides (plus lettre d'appui si 8L), et rien qui le prolonge. */
interface Couloir {
    row: number;
    col: number;
    direction: 'H' | 'V';
    /** Cases du couloir + les deux cases qui le prolongeraient, interdites au decor. */
    interdites: Set<string>;
    /** Indice de la lettre d'appui dans motCible si 8L (-1 si 7L sec). */
    appuiIndex?: number;
    /** Rallonge : le mot deja pose occupe les cases `baseDebut` a `baseDebut + baseLongueur - 1` du couloir. */
    baseDebut?: number;
    baseLongueur?: number;
}

const cle = (row: number, col: number) => `${row},${col}`;


/**
 * Construction d'un plateau d'entrainement.
 *
 * Le mot cible doit se poser en SCRABBLE : les sept jetons du chevalet sur sept
 * cases vides, prime de 50 comprise. C'est ce que promettent le nom du mode et
 * son lien avec l'Arene, qui enseigne des tirages et leurs scrabbles.
 *
 * L'ancienne construction ne le permettait pas. Elle tirait une lettre du mot
 * cible, la plantait sur le plateau, et ne verifiait ensuite qu'une chose : que
 * le mot reste posable EN PASSANT PAR cette case. Le chevauchement etait donc
 * garanti par construction. Mesure sur 200 exercices de l'ancien generateur :
 *
 *   26 %   des exercices n'admettaient AUCUN placement a sept jetons : vider le
 *          chevalet y etait impossible, l'exercice ne pouvait pas etre reussi ;
 *   26 %   annoncaient une solution qui laissait un jeton au chevalet et
 *          perdait la prime - 23 points en moyenne, contre 84 pour un scrabble ;
 *   100 %  offraient au moins un placement a six jetons ou moins, que l'ancienne
 *          validation acceptait comme une reussite.
 *
 * (Un commentaire precedent avancait 85 % : le chiffre ne se reproduit pas,
 * c'est 26 % sur 200 exercices, banc `bench` sur le chemin de code du worker.)
 *
 * On procede maintenant a l'envers :
 *
 *   COULOIR      on reserve les sept cases ou le mot se posera, plus les deux
 *                cases qui le prolongeraient ;
 *   ACCROCHE     on plante un mot de decor perpendiculaire, colle au couloir,
 *                choisi pour que la soudure soit un mot (mesure : aucun des
 *                300 mots de sept lettres testes n'est sans accroche possible,
 *                mediane 22 911 candidates) ;
 *   RESPIRATION  on meuble le reste du plateau, le couloir restant interdit ;
 *   CENTRE       comme dans toute partie, la case centrale doit etre couverte :
 *                si le decor ne l'a pas atteinte, on pose des mots qui s'en
 *                rapprochent jusqu'a la couvrir, sinon le plateau est refait.
 *                Le couloir, lui, n'y touche jamais. Mesure avant : 20 plateaux
 *                sur 60 seulement couvraient le centre ; apres : 200 sur 200.
 *
 * Tout se joue sur DEUX plateaux menes de front : celui que verra le joueur, et
 * le meme avec le mot cible en place. Chaque mot de decor doit etre valide sur
 * les deux.
 *
 * Ce n'est pas une precaution theorique. En ne validant que le plateau AVEC le
 * mot cible, on obtenait ceci : trois mots verticaux formaient incidemment
 * P-O-R-E sur une ligne, le E etant une lettre du mot cible ; PORE est un mot,
 * le decor passait. Le mot cible retire, la ligne se lisait POR - un plateau
 * livre au joueur avec un mot qui n'existe pas. Mesure : 2 plateaux sur 60.
 *
 * Valider les deux plateaux ferme les deux cotes : le plateau livre ne contient
 * que des mots, et le coup du joueur n'en formera que des mots.
 */
export class NaturalFlow {
    // ------------------------------------------------------------------
    // Couloir
    // ------------------------------------------------------------------

    private static _choisirCouloir(motCible: string, tirage: string[], taille: number, base?: string): Couloir {
        const longueur = motCible.length;
        const centre = Math.floor(taille / 2);

        // Déterminer l'indice de la lettre d'appui si 8L (mot de 8 lettres joué avec 7 jetons)
        const baseDebut = base ? motCible.indexOf(base) : -1;
        const dansBase = (i: number) => base !== undefined && i >= baseDebut && i < baseDebut + base.length;

        let appuiIndex = -1;
        if (!base && longueur === tirage.length + 1) {
            const tirageCopy = [...tirage];
            for (let i = 0; i < motCible.length; i++) {
                const char = motCible[i];
                const idx = tirageCopy.indexOf(char);
                if (idx !== -1) {
                    tirageCopy.splice(idx, 1);
                } else {
                    appuiIndex = i;
                    break;
                }
            }
            if (appuiIndex === -1) appuiIndex = longueur - 1;
        }

        const boardTmp = new Board();
        const candidates: Array<{
            row: number;
            col: number;
            direction: 'H' | 'V';
            score: number;
            interdites: Set<string>;
        }> = [];

        for (const direction of ['H', 'V'] as const) {
            const vertical = direction === 'V';
            // Une case libre de chaque cote, sauf pour 14 et 15 lettres qui vont au bord
            const minDebut = longueur > taille - 2 ? 0 : 1;
            const maxDebut = taille - longueur - minDebut;

            for (let debut = minDebut; debut <= maxDebut; debut++) {
                for (let fixe = 1; fixe < taille - 1; fixe++) {
                    // Éviter de traverser la case centrale (7,7) réservée au décor
                    if (fixe === centre && debut <= centre && centre < debut + longueur) {
                        continue;
                    }

                    const row = vertical ? debut : fixe;
                    const col = vertical ? fixe : debut;

                    // Évaluer le potentiel naturel (multiplicateurs) pour assurer que le mot cible soit le top
                    let score = 0;
                    let maxWordMult = 1;
                    for (let i = 0; i < longueur; i++) {
                        const r = row + (vertical ? i : 0);
                        const c = col + (vertical ? 0 : i);
                        const [lMult, wMult] = boardTmp.getMultiplier(r, c);
                        const val = ScoreCalculator.LETTER_VALUES[motCible[i]] || 1;
                        score += val * lMult;
                        if (wMult > maxWordMult) maxWordMult = wMult;

                        if (val >= 8) {
                            if (lMult === 3) score += 60;
                            else if (lMult === 2) score += 30;
                            if (wMult === 3) score += 80;
                            else if (wMult === 2) score += 40;
                        } else {
                            if (wMult === 3) score += 30;
                            else if (wMult === 2) score += 15;
                            if (lMult === 3) score += 10;
                        }
                    }
                    score *= maxWordMult;

                    const distCentre = Math.abs(fixe - centre);
                    score -= distCentre * 2;

                    if (appuiIndex >= 0) {
                        const rAppui = row + (vertical ? appuiIndex : 0);
                        const cAppui = col + (vertical ? 0 : appuiIndex);
                        const distAppuiCentre = Math.abs(rAppui - centre) + Math.abs(cAppui - centre);
                        score -= distAppuiCentre;
                    }

                    const interdites = new Set<string>();
                    for (let i = -1; i <= longueur; i++) {
                        const r = row + (vertical ? i : 0);
                        const c = col + (vertical ? 0 : i);
                        if (r >= 0 && r < taille && c >= 0 && c < taille) {
                            // Si 8L, la case d'appui sera posée par le mot d'accroche
                            if (appuiIndex >= 0 && i === appuiIndex) continue;
                            // Rallonge : le mot de base est sur la grille, le decor peut s'y croiser
                            if (dansBase(i)) continue;
                            interdites.add(cle(r, c));
                        }
                    }

                    candidates.push({ row, col, direction, score, interdites });
                }
            }
        }

        candidates.sort((a, b) => b.score - a.score);
        // Sélection pondérée : pour mots courts (<7L), restreindre aux meilleurs couloirs
        const poolSize = longueur < 7 ? 3 : 8;
        const topPool = candidates.slice(0, Math.min(poolSize, candidates.length));
        const chosen = topPool.length > 0
            ? topPool[Math.floor(Math.random() * topPool.length)]
            : {
                row: 3,
                col: 3,
                direction: 'H' as const,
                interdites: new Set<string>(),
                score: 0,
            };

        return {
            row: chosen.row,
            col: chosen.col,
            direction: chosen.direction,
            interdites: chosen.interdites,
            appuiIndex,
            baseDebut: base ? baseDebut : undefined,
            baseLongueur: base?.length,
        };
    }

    /**
     * Plante le mot de decor qui servira d'accroche :
     * - Pour 8L : mot perpendiculaire croisant exactement la case d'appui avec la lettre voulue.
     * - Pour 7L : mot perpendiculaire colle a l'une de ses lettres (soudure).
     */
    private static _poserAccroche(
        grille: Board,
        avecCible: Board,
        lexicon: Lexicon,
        wordPool: WordPool,
        couloir: Couloir,
        motCible: string
    ): string | null {
        const vertical = couloir.direction === 'V';
        const taille = grille.size;

        // Rallonge : l'accroche est le mot de base lui-meme, pose dans le couloir
        if (couloir.baseDebut !== undefined && couloir.baseLongueur) {
            const mot = motCible.slice(couloir.baseDebut, couloir.baseDebut + couloir.baseLongueur);
            NaturalFlow._appliquerPlacement(grille, {
                mot,
                position: [
                    couloir.row + (vertical ? couloir.baseDebut : 0),
                    couloir.col + (vertical ? 0 : couloir.baseDebut),
                ],
                direction: couloir.direction,
            });
            return mot;
        }

        if (couloir.appuiIndex !== undefined && couloir.appuiIndex >= 0) {
            const appuiIdx = couloir.appuiIndex;
            const hookRow = couloir.row + (vertical ? appuiIdx : 0);
            const hookCol = couloir.col + (vertical ? 0 : appuiIdx);
            const lettreAppui = motCible[appuiIdx];

            const candidats = wordPool.getMotsContenantLettre(lettreAppui, 3, 5);
            if (!candidats || candidats.length === 0) return null;

            const shuffled = [...candidats].sort(() => Math.random() - 0.5).slice(0, 40);

            for (const mot of shuffled) {
                const indices: number[] = [];
                for (let k = 0; k < mot.length; k++) {
                    if (mot[k] === lettreAppui) indices.push(k);
                }

                for (const k of indices) {
                    const debutRow = vertical ? hookRow : hookRow - k;
                    const debutCol = vertical ? hookCol - k : hookCol;
                    const finRow = vertical ? debutRow : debutRow + mot.length - 1;
                    const finCol = vertical ? debutCol + mot.length - 1 : debutCol;

                    if (debutRow < 0 || debutCol < 0 || finRow >= taille || finCol >= taille) continue;

                    let libre = true;
                    for (let p = 0; p < mot.length; p++) {
                        const r = debutRow + (vertical ? 0 : p);
                        const c = debutCol + (vertical ? p : 0);
                        if (r === hookRow && c === hookCol) continue;
                        if (couloir.interdites.has(cle(r, c)) || grille.getLetter(r, c) !== null) {
                            libre = false;
                            break;
                        }
                    }
                    if (!libre) continue;

                    const placement: Placement = {
                        mot,
                        position: [debutRow, debutCol],
                        direction: vertical ? 'H' : 'V',
                    };

                    NaturalFlow._appliquerPlacement(grille, placement);
                    NaturalFlow._appliquerPlacement(avecCible, placement);
                    return mot;
                }
            }
            return null;
        }

        const candidats = wordPool.getMotsCourts(60).concat(wordPool.getMotsMoyens(40));

        const positions = Array.from({ length: motCible.length }, (_, i) => i);
        for (let i = positions.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [positions[i], positions[j]] = [positions[j], positions[i]];
        }

        for (const mot of candidats) {
            for (const i of positions) {
                const hookRow = couloir.row + (vertical ? i : 0);
                const hookCol = couloir.col + (vertical ? 0 : i);
                const lettre = motCible[i];

                for (const avant of [true, false]) {
                    // `avant` : le decor precede la lettre du couloir, la soudure
                    // se lit `mot + lettre`. Sinon elle se lit `lettre + mot`.
                    const soudure = avant ? mot + lettre : lettre + mot;
                    if (!lexicon.has(soudure)) continue;

                    // Le decor s'etend perpendiculairement au couloir.
                    const pas = avant ? -1 : 1;
                    const debutRow = vertical ? hookRow : hookRow + pas * (avant ? mot.length : 1);
                    const debutCol = vertical ? hookCol + pas * (avant ? mot.length : 1) : hookCol;

                    const finRow = vertical ? debutRow : debutRow + mot.length - 1;
                    const finCol = vertical ? debutCol + mot.length - 1 : debutCol;
                    if (debutRow < 0 || debutCol < 0 || finRow >= taille || finCol >= taille) continue;

                    // La case qui prolongerait la soudure doit rester libre de
                    // bord : sinon le mot de decor deborderait du plateau.
                    const placement: Placement = {
                        mot,
                        position: [debutRow, debutCol],
                        direction: vertical ? 'H' : 'V',
                    };

                    let libre = true;
                    for (let k = 0; k < mot.length; k++) {
                        const r = debutRow + (vertical ? 0 : k);
                        const c = debutCol + (vertical ? k : 0);
                        if (couloir.interdites.has(cle(r, c)) || grille.getLetter(r, c) !== null) {
                            libre = false;
                            break;
                        }
                    }
                    if (!libre) continue;

                    NaturalFlow._appliquerPlacement(grille, placement);
                    NaturalFlow._appliquerPlacement(avecCible, placement);
                    return mot;
                }
            }
        }

        return null;
    }


    // ------------------------------------------------------------------
    // Respiration
    // ------------------------------------------------------------------

    static phaseBreathe(
        grille: Board,
        avecCible: Board,
        lexicon: Lexicon,
        wordPool: WordPool,
        interdites: Set<string>,
        profondeur: number = 8
    ): string[] {
        const motsPlaces: string[] = [];

        const distribution = [
            { category: 'court', proba: 0.50 },
            { category: 'moyen', proba: 0.35 },
            { category: 'long', proba: 0.15 },
        ];

        for (let coup = 0; coup < profondeur; coup++) {
            const categorie = NaturalFlow._choisirCategorie(distribution);
            let candidats: string[];

            // Ces tailles sont celles que l'ancienne version obtenait au final :
            // elle tirait 100/80/50 mots puis en re-echantillonnait 50 au plus.
            if (categorie === 'court') candidats = wordPool.getMotsCourts(50);
            else if (categorie === 'moyen') candidats = wordPool.getMotsMoyens(40);
            else candidats = wordPool.getMotsLongs(25);

            if (candidats.length === 0) continue;

            const placement = NaturalFlow._trouverPlacementNaturel(
                grille,
                new WordValidator(lexicon, grille),
                new WordValidator(lexicon, avecCible),
                candidats,
                interdites
            );
            if (!placement) continue;

            NaturalFlow._appliquerPlacement(grille, placement);
            NaturalFlow._appliquerPlacement(avecCible, placement);
            motsPlaces.push(placement.mot);
        }

        return motsPlaces;
    }

    /**
     * Couvre la case centrale, comme le premier mot de toute partie.
     *
     * Le decor pousse a partir de l'accroche, qui peut naitre loin du centre.
     * On pose donc des mots de decor qui s'en rapprochent, jusqu'a ce que l'un
     * d'eux passe par la case centrale. Faux si on n'y arrive pas : le plateau
     * est alors refait.
     */
    static couvrirCentre(
        grille: Board,
        avecCible: Board,
        lexicon: Lexicon,
        wordPool: WordPool,
        interdites: Set<string>,
        etapes = 4
    ): boolean {
        const centre = Math.floor(grille.size / 2);
        if (grille.getLetter(centre, centre)) return true;
        if (interdites.has(cle(centre, centre))) return false;

        const distance = (p: Placement) => {
            let d = Infinity;
            for (let i = 0; i < p.mot.length; i++) {
                const r = p.position[0] + (p.direction === 'V' ? i : 0);
                const c = p.position[1] + (p.direction === 'H' ? i : 0);
                d = Math.min(d, Math.abs(r - centre) + Math.abs(c - centre));
            }
            return d;
        };
        let actuelle = Infinity;
        for (const [r, c] of NaturalFlow._getOccupiedCells(grille)) {
            actuelle = Math.min(actuelle, Math.abs(r - centre) + Math.abs(c - centre));
        }

        for (let etape = 0; etape < etapes; etape++) {
            const candidats = wordPool.getMotsCourts(80)
                .concat(wordPool.getMotsMoyens(80), wordPool.getMotsLongs(40));
            const v = new WordValidator(lexicon, grille);
            const vc = new WordValidator(lexicon, avecCible);

            let meilleur: Placement | null = null;
            let meilleureDistance = actuelle;
            const couvrants: Placement[] = [];
            for (const mot of candidats) {
                for (const p of NaturalFlow._genererPlacementsPourMot(mot, grille, v, vc, interdites)) {
                    const d = distance(p);
                    if (d === 0) couvrants.push(p);
                    else if (d < meilleureDistance) {
                        meilleureDistance = d;
                        meilleur = p;
                    }
                }
            }

            const choisi = couvrants.length > 0
                ? couvrants[Math.floor(Math.random() * couvrants.length)]
                : meilleur;
            if (!choisi) return false;

            NaturalFlow._appliquerPlacement(grille, choisi);
            NaturalFlow._appliquerPlacement(avecCible, choisi);
            if (couvrants.length > 0) return true;
            actuelle = meilleureDistance;
        }

        return false;
    }

    private static _choisirCategorie(distribution: { category: string; proba: number }[]): string {
        const r = Math.random();
        let cumul = 0;
        for (const item of distribution) {
            cumul += item.proba;
            if (r <= cumul) return item.category;
        }
        return distribution[distribution.length - 1].category;
    }

    private static _trouverPlacementNaturel(
        grille: Board,
        validator: WordValidator,
        validatorAvecCible: WordValidator,
        candidats: string[],
        interdites: Set<string>
    ): Placement | null {
        const placementsValides: { placement: Placement; score: number }[] = [];

        for (const mot of candidats) {
            for (const placement of NaturalFlow._genererPlacementsPourMot(mot, grille, validator, validatorAvecCible, interdites)) {
                placementsValides.push({ placement, score: NaturalFlow._scoreNaturalitePlacement(placement, grille) });
            }
        }

        if (placementsValides.length === 0) return null;

        placementsValides.sort((a, b) => b.score - a.score);
        const topK = placementsValides.slice(0, 5);
        return topK[Math.floor(Math.random() * topK.length)].placement;
    }

    private static _genererPlacementsPourMot(
        mot: string,
        grille: Board,
        validator: WordValidator,
        validatorAvecCible: WordValidator,
        interdites: Set<string>
    ): Placement[] {
        const placements: Placement[] = [];
        const casesOccupees = NaturalFlow._getOccupiedCells(grille);

        const retenir = (row: number, col: number, direction: 'H' | 'V') => {
            const vertical = direction === 'V';

            // Le couloir du mot cible est intouchable : une seule lettre de
            // decor dedans, et le scrabble ne se pose plus.
            for (let k = 0; k < mot.length; k++) {
                const r = row + (vertical ? k : 0);
                const c = col + (vertical ? 0 : k);
                if (interdites.has(cle(r, c))) return;
            }

            const coup = {
                word: mot,
                row,
                col,
                direction: vertical ? Direction.VERTICAL : Direction.HORIZONTAL,
                score: 0,
            };

            // Le placement n'est retenu que si le mot forme est EXACTEMENT `mot`
            // - un placement qui le prolonge en autre chose ecrit sur le plateau
            // un mot que personne n'a choisi - ET si c'est vrai sur les deux
            // plateaux : celui que verra le joueur, et le meme avec le mot cible
            // en place. Voir l'exemple POR/PORE en tete de fichier.
            const check = validator.validatePlacementComplete(coup, true);
            if (!check.isValid || check.mainWord !== mot) return;

            const checkAvecCible = validatorAvecCible.validatePlacementComplete(coup, true);
            if (!checkAvecCible.isValid || checkAvecCible.mainWord !== mot) return;

            placements.push({ mot, position: [row, col], direction });
        };

        for (const [ancreRow, ancreCol] of casesOccupees) {
            if (interdites.has(cle(ancreRow, ancreCol))) continue; // pas d'appui sur le mot cible
            const lettreAncre = grille.getLetter(ancreRow, ancreCol);

            for (let i = 0; i < mot.length; i++) {
                if (mot[i] !== lettreAncre) continue;

                const startCol = ancreCol - i;
                if (startCol >= 0 && startCol + mot.length <= grille.size) retenir(ancreRow, startCol, 'H');

                const startRow = ancreRow - i;
                if (startRow >= 0 && startRow + mot.length <= grille.size) retenir(startRow, ancreCol, 'V');
            }
        }

        return placements;
    }

    private static _getOccupiedCells(grille: Board): [number, number][] {
        const occupied: [number, number][] = [];
        for (let row = 0; row < grille.size; row++) {
            for (let col = 0; col < grille.size; col++) {
                if (grille.getLetter(row, col)) occupied.push([row, col]);
            }
        }
        return occupied;
    }

    private static _scoreNaturalitePlacement(placement: Placement, grille: Board): number {
        let score = 0;
        const vertical = placement.direction === 'V';

        for (let i = 0; i < placement.mot.length; i++) {
            const r = placement.position[0] + (vertical ? i : 0);
            const c = placement.position[1] + (vertical ? 0 : i);

            if (!grille.getLetter(r, c)) {
                const mult = grille.getSquareMultipliers(r, c);
                if (mult.wordMultiplier > 1) score += 20;
                if (mult.letterMultiplier > 1) score += 10;
            }
        }

        if (placement.mot.length <= 4) score += 15;
        else if (placement.mot.length <= 6) score += 10;

        return score;
    }

    private static _appliquerPlacement(grille: Board, placement: Placement): void {
        for (let i = 0; i < placement.mot.length; i++) {
            const r = placement.position[0] + (placement.direction === 'V' ? i : 0);
            const c = placement.position[1] + (placement.direction === 'H' ? i : 0);
            if (!grille.getLetter(r, c)) grille.placeLetter(r, c, placement.mot[i]);
        }
    }

    /** Les mots de deux lettres ou plus reellement lisibles sur le plateau. */
    static motsLisibles(grid: (string | null)[][]): string[] {
        const mots: string[] = [];
        const size = grid.length;

        for (let i = 0; i < size; i++) {
            let ligne = '';
            let colonne = '';
            for (let j = 0; j < size; j++) {
                ligne += grid[i][j] ?? ' ';
                colonne += grid[j][i] ?? ' ';
            }
            for (const segment of [...ligne.split(' '), ...colonne.split(' ')]) {
                if (segment.length >= 2) mots.push(segment);
            }
        }

        return mots;
    }

    /**
     * Sac de lettres pour completer le chevalet d'un mot court : la distribution
     * du Scrabble francais, sans les lettres cheres (une seule par chevalet, celle
     * du mot cible) ni les jokers.
     *
     * Avant, les jetons d'appoint venaient de neuf consonnes « inertes »
     * (B C D F G H M P V) : des chevalets comme ACCCGUX, ou le mot cible
     * sautait aux yeux puisque c'etait tout ce que l'on pouvait jouer. Ici le
     * chevalet ressemble a une vraie partie, et c'est le moteur (findBestMove,
     * exact) qui garantit que le mot a lettre chere reste le top.
     */
    private static readonly SAC_APPOINT =
        'AAAAAAAAA' + 'BB' + 'CC' + 'DDD' + 'EEEEEEEEEEEEEEE' + 'FF' + 'GG' + 'HH' + 'IIIIIIII' +
        'LLLLL' + 'MMM' + 'NNNNNN' + 'OOOOOO' + 'PP' + 'RRRRRR' + 'SSSSSS' + 'TTTTTT' + 'UUUUUU' + 'VV';
    private static readonly VOYELLES = new Set(['A', 'E', 'I', 'O', 'U', 'Y']);

    /**
     * Complete le mot court en un chevalet de sept lettres, equilibre comme en
     * partie : deux a quatre voyelles, jamais trois fois la meme lettre.
     */
    static chevaletRealiste(word: string, alea: () => number = Math.random): string[] {
        const rack = [...word];
        const compte = (ch: string) => rack.filter(c => c === ch).length;
        const voyelles = () => rack.filter(c => NaturalFlow.VOYELLES.has(c)).length;
        const sac = NaturalFlow.SAC_APPOINT;
        let garde = 0;
        while (rack.length < 7 && garde++ < 500) {
            const ch = sac[Math.floor(alea() * sac.length)];
            const restantes = 7 - rack.length;
            const v = voyelles();
            const estVoyelle = NaturalFlow.VOYELLES.has(ch);
            if (compte(ch) >= 2) continue;
            // Trop de voyelles a venir, ou plus assez de place pour en mettre deux
            if (estVoyelle && v >= 4) continue;
            if (!estVoyelle && v + restantes - 1 < 2) continue;
            rack.push(ch);
        }
        while (rack.length < 7) rack.push('E');
        return rack.sort();
    }

    /** Nombre de chevalets essayes sur un meme plateau avant d'en construire un autre. */
    private static readonly CHEVALETS_PAR_PLATEAU = 8;

    // ------------------------------------------------------------------
    // Assemblage
    // ------------------------------------------------------------------

    static genererSituationNaturelle(
        motCible: string,
        tirage: string[],
        lexicon: Lexicon,
        wordPool: WordPool,
        config: NaturalFlowConfig = {
            profondeurRespiration: 8,
            distributionMots: { court: 0.5, moyen: 0.35, long: 0.15 },
            maxTentatives: 20,
        },
        base?: string
    ): SituationEntrainement | null {
        const jetonsMinimum = config.jetonsMinimum ?? 12;
        const maxTentatives = config.maxTentatives ?? 20;
        if (motCible.length < 2) return null;

        let bestFallback: SituationEntrainement | null = null;
        let bestGap = -Infinity;

        for (let tentative = 1; tentative <= maxTentatives; tentative++) {
            // Deux plateaux menes de front : `grille` est celui que verra le
            // joueur, `avecCible` porte en plus le mot a trouver. Chaque mot de
            // decor doit etre valide sur les deux.
            const grille = new Board();
            const avecCible = new Board();
            const couloir = NaturalFlow._choisirCouloir(motCible, tirage, grille.size, base);

            NaturalFlow._appliquerPlacement(avecCible, {
                mot: motCible,
                position: [couloir.row, couloir.col],
                direction: couloir.direction,
            });

            const accroche = NaturalFlow._poserAccroche(grille, avecCible, lexicon, wordPool, couloir, motCible);
            if (!accroche) continue;

            NaturalFlow.phaseBreathe(
                grille, avecCible, lexicon, wordPool, couloir.interdites, config.profondeurRespiration
            );

            // Regle de toute partie : la case centrale est couverte.
            if (!NaturalFlow.couvrirCentre(grille, avecCible, lexicon, wordPool, couloir.interdites)) continue;

            const jetons = NaturalFlow._getOccupiedCells(grille).length;
            if (jetons < jetonsMinimum) continue;

            const isShortWord = motCible.length < 7;
            const checker = MoveChecker.fromGrid(lexicon, grille.grid);

            let activeRack = tirage;
            let collages: { row: number; col: number; direction: 'H' | 'V'; score: number; tilesUsed: number }[] = [];
            let isTop = false;
            let topScore = 0;

            if (isShortWord) {
                // Mot court (lettres cheres) : on cherche un chevalet realiste dont le
                // mot cible est le VRAI top de la grille - le coup le mieux paye parmi
                // tous les coups jouables, calcule exactement par findBestMove. Pas
                // de repli : un exercice dont le top serait un autre coup enseignerait
                // le mauvais reflexe, on refait plutot le plateau.
                for (let essai = 0; essai < NaturalFlow.CHEVALETS_PAR_PLATEAU && !isTop; essai++) {
                    const rack = NaturalFlow.chevaletRealiste(motCible);
                    const poses = checker
                        .findPlacements(motCible, rack)
                        .filter(p => p.tilesUsed === motCible.length);
                    if (poses.length === 0) break; // le couloir ne depend pas du chevalet
                    const top = checker.findBestMove(rack);
                    if (top && poses[0].score >= top.score) {
                        activeRack = rack;
                        collages = poses;
                        isTop = true;
                        topScore = top.score;
                    }
                }
                if (!isTop) continue;
            } else {
                collages = checker
                    .findPlacements(motCible, activeRack)
                    .filter(p => p.tilesUsed === tirage.length);
                if (collages.length === 0) continue;
                const bestMove = checker.findBestFullRackMove(activeRack);
                topScore = bestMove ? bestMove.score : collages[0].score;
                isTop = collages[0].score >= topScore;
            }
            const targetScore = collages[0].score;

            const solutions: Solution[] = collages.map(c => ({
                mot: motCible,
                position: [c.row, c.col],
                direction: c.direction,
                score: c.score,
            }));

            const situation: SituationEntrainement = {
                grille: grille.grid,
                tirage: activeRack,
                solutions,
                meilleurScore: solutions[0].score,
                metadata: {
                    motCible,
                    jetonsPlateau: jetons,
                    motsPlateau: NaturalFlow.motsLisibles(grille.grid),
                    collagesLegaux: collages.length,
                    difficulte: collages.length <= 1 ? 'difficile' : collages.length <= 3 ? 'moyen' : 'facile',
                    tentatives: tentative,
                },
            };

            // Si c'est le top garanti, on renvoie immédiatement la situation
            if (isTop) {
                return situation;
            }

            const gap = targetScore - topScore; // negatif
            if (gap > bestGap) {
                bestGap = gap;
                bestFallback = situation;
            }
        }

        return bestFallback;
    }
}
