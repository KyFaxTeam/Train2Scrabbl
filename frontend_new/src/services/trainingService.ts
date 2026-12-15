import { getDueForReview } from './learningStore';
import { EngineWorkerClient } from '../engine/WorkerClient';
import { verbesCandidats, type VerbSource, type VerbCandidate } from './verbTargetsService';
import { motsCheresCandidats, type ExpensiveSource } from './expensiveTargetsService';
import { fichesApprises, lettresPosees, resteAuChevalet } from '../data/programmesClub';

/**
 * `verbes` : des conjugaisons des verbes que le club peine a trouver.
 * `cheres` : des mots a lettres cheres (J, K, Q, W, X, Y, Z) issus du programme du club.
 * `libre` : des scrabbles de 7 lettres, dont ceux des lots appris dans /scrabbles.
 * `longs` : des scrabbles de 8 lettres et plus, appuyes sur la grille, tires des memes lots.
 * `cap` : uniquement les verbes rates par le joueur dans ses lots du CAP 125, encore a retrouver.
 */
export type TrainingMode = 'verbes' | 'cheres' | 'libre' | 'longs' | 'cap';

/** Le training CAP 125 a donner au moteur : verbes encore a retrouver, les plus resistants d'abord. */
export interface CapTrainingInput {
    verbes: { verbe: string; lot: number; misses: number }[];
}

/** D'ou vient l'exercice quand il provient d'un programme du club. */
export interface VerbOrigin {
    verbe: string;
    source: VerbSource | ExpensiveSource;
    raison: string;
}

export interface PuzzleSolution {
    word: string;
    row: number;
    col: number;
    direction: 'H' | 'V';
    score: number;
}

export interface Puzzle {
    id: string;
    rack: string[];
    boardConfig: {
        rows: number;
        cols: number;
        initialTiles: { row: number; col: number; char: string }[];
    };
    /** Le MEILLEUR collage du mot attendu, reference pour le debriefing. */
    solution: PuzzleSolution;
    metadata: {
        /**
         * `naturalityScore` a disparu : il valait 1 en dur. Ce qui suit est
         * mesure sur le plateau reellement produit.
         */
        wordsOnBoard: string[];
        tilesOnBoard: number;
        /** Nombre de collages legaux du mot : l'exercice n'a pas une reponse, il en a plusieurs. */
        legalPlacements: number;
        difficulty: 'facile' | 'moyen' | 'difficile';
        generationMs: number;
    };
    origine?: VerbOrigin;
}

interface TargetWord {
    word: string;
    draw: string;
    /** Rallonge : mot deja pose sur la grille. */
    base?: string;
    origine?: VerbOrigin;
}

/**
 * Formes conjuguées de 7 ou 8 lettres par verbe retenu.
 * Pour une forme de 8 lettres, 1 lettre d'appui reste sur la grille et les 7 autres forment le tirage (scrabble 7+1).
 */
const choisirConjugaisons = async (
    size: number,
    worker: EngineWorkerClient,
    enCours: Promise<VerbCandidate[]>,
    melangerLeHaut = false
): Promise<TargetWord[]> => {
    const candidats = await enCours;
    // Training CAP : les plus resistants d'abord, un peu brasses pour ne pas revoir le meme ordre
    if (melangerLeHaut) {
        const haut = candidats.slice(0, size * 2);
        for (let i = haut.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [haut[i], haut[j]] = [haut[j], haut[i]];
        }
        candidats.splice(0, haut.length, ...haut);
    }
    const verbes = candidats.map(c => c.verbe);
    const [formes7, formes8] = await Promise.all([
        worker.conjugate(verbes, 7),
        worker.conjugate(verbes, 8),
    ]);
    const cibles: TargetWord[] = [];
    for (const c of candidats) {
        if (cibles.length >= size) break;
        const liste7 = formes7[c.verbe] || [];
        const liste8 = formes8[c.verbe] || [];
        const toutes = [...liste7, ...liste8];
        if (toutes.length === 0) continue;
        const word = toutes[Math.floor(Math.random() * toutes.length)];

        let draw: string;
        if (word.length === 8) {
            // Pour un mot de 8 lettres, 1 lettre sert d'appui sur le plateau, les 7 autres vont au chevalet
            const letters = [...word];
            const appuiIdx = Math.floor(Math.random() * letters.length);
            letters.splice(appuiIdx, 1);
            draw = letters.sort().join('');
        } else {
            draw = [...word].sort().join('');
        }

        cibles.push({ word, draw, origine: { verbe: c.verbe, source: c.source, raison: c.raison } });
    }
    return cibles;
};


/**
 * Les mots a faire travailler : d'abord ceux que la repetition espacee reclame,
 * puis des scrabbles tires dans le lexique du moteur.
 *
 * La page ne lit plus `scrabble_dict.txt` (2,68 Mo bruts, 757 Ko gzip) : cet
 * index de tirages contient exactement 32 230 solutions de sept lettres, soit
 * exactement les 32 230 mots de sept lettres de l'ODS8 - et le tirage d'un mot
 * n'est rien d'autre que ses lettres triees. Le fichier ne disait rien que le
 * lexique ne sache deja, et c'etait desormais le plus gros telechargement du
 * mode.
 */
const choisirMots = async (size: number, worker: EngineWorkerClient): Promise<TargetWord[]> => {
    const cibles: TargetWord[] = [];

    try {
        const dues = await getDueForReview();
        for (let i = dues.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            [dues[i], dues[j]] = [dues[j], dues[i]];
        }
        for (const m of dues) {
            if (cibles.length >= size) break;
            // Les fiches d'avant la correction de la cle de repetition espacee
            // ont un `word` vide : la cle etait decoupee en trois champs alors
            // que l'entrainement n'en ecrivait que deux. Les servir revient a
            // demander au moteur de construire un exercice pour la chaine vide,
            // qui echoue quinze fois puis disparait sans un mot.
            if (!m.word || m.word.length < 2) continue;
            cibles.push({ word: m.word, draw: m.drawId || m.word });
        }
    } catch (e) {
        console.warn('Revisions indisponibles, on tire dans le dictionnaire', e);
    }

    // Puis les tirages des lots appris, trois au plus : le reste du lot reste au hasard
    for (const f of fichesApprises('sept', Math.min(3, size - cibles.length))) {
        const mots = f.mots ?? [f.word];
        const word = mots[Math.floor(Math.random() * mots.length)];
        cibles.push({ word, draw: [...word].sort().join('') });
    }

    if (cibles.length < size) {
        const mots = await worker.randomTargets(size - cibles.length, 7);
        for (const word of mots) {
            cibles.push({ word, draw: [...word].sort().join('') });
        }
    }

    if (cibles.length === 0) {
        throw new Error("Aucun mot a travailler : le lexique n a pas pu etre lu.");
    }

    return cibles;
};

/** Scrabbles de 8 lettres et plus : une lettre d'appui, ou un mot a rallonger. Des cibles en reserve si une grille echoue. */
const choisirLongs = (size: number): TargetWord[] => fichesApprises('longs', size * 2).map((f) => (
    { word: f.word, draw: resteAuChevalet(f.word, lettresPosees(f)), base: f.base }
));

/**
 * Genere le lot d'exercices.
 *
 * `onPuzzle` est appele des qu'un exercice est pret : la page affiche le
 * premier pendant que les suivants se calculent. La version precedente
 * generait les cinq en serie avant d'afficher quoi que ce soit, soit cinq fois
 * le temps de generation avant le premier pixel utile.
 */
export const generateBatch = async (
    size: number = 5,
    onPuzzle?: (puzzle: Puzzle, index: number) => void,
    mode: TrainingMode = 'libre',
    cap?: CapTrainingInput
): Promise<Puzzle[]> => {
    // Les cibles du joueur se lisent dans Firebase PENDANT que le moteur charge
    // son lexique : les deux attentes se recouvrent au lieu de s'additionner.
    const candidats = mode === 'verbes' ? verbesCandidats(size)
        : mode === 'cap' ? Promise.resolve((cap?.verbes || []).map((v): VerbCandidate => ({
            verbe: v.verbe,
            source: 'cap',
            raison: `Lot ${v.lot} du CAP 125 · une réussite suffit`,
        })))
            : null;
    const cheresPromise = mode === 'cheres' ? motsCheresCandidats(size) : null;
    candidats?.catch(() => { /* l'erreur remonte plus bas, a l'await */ });
    cheresPromise?.catch(() => { /* l'erreur remonte plus bas, a l'await */ });
    const worker = EngineWorkerClient.getInstance();
    await worker.initialize();

    // En mode verbes, uniquement des verbes deja joues par le joueur : jamais de
    // mot tire au hasard pour completer le lot. `AucunVerbeJoue` remonte a la page.
    // En mode cheres, des mots a lettres cheres issus du programme Lettres Cheres.
    // En mode CAP, uniquement ses verbes rates au CAP, dans l'ordre donne.
    const cibles: TargetWord[] = mode === 'libre'
        ? await choisirMots(size, worker)
        : mode === 'longs' ? choisirLongs(size)
        : mode === 'cheres'
            ? (await cheresPromise!).map((c) => ({
                word: c.word,
                draw: [...c.word].sort().join(''),
                origine: { verbe: c.word, source: c.source, raison: c.raison },
            }))
            : await choisirConjugaisons(size, worker, candidats!, mode === 'cap');
    if (cibles.length === 0) {
        throw new Error(mode === 'cap'
            ? "Aucune conjugaison disponible pour ces cartes dans le dictionnaire du jeu. Tes cartes sont conservées : consulte-les et signale ce problème à l’organisateur."
            : mode === 'cheres'
                ? "Aucun mot à lettre chère disponible pour l’instant."
                : "Aucun de tes verbes n'a de conjugaison de sept lettres : valide d'autres lots dans Verbes Club.");
    }

    const puzzles: Puzzle[] = [];
    const echecs: string[] = [];

    for (const cible of cibles) {
        if (puzzles.length >= size) break;
        try {
            const { result, timeMs } = await worker.generateNaturalFlow(cible.word, cible.draw.split(''), 8, cible.base);
            if (!result) {
                echecs.push(cible.word);
                continue;
            }

            const initialTiles: { row: number; col: number; char: string }[] = [];
            for (let r = 0; r < result.grille.length; r++) {
                for (let c = 0; c < result.grille[r].length; c++) {
                    const char = result.grille[r][c];
                    if (char !== null) initialTiles.push({ row: r, col: c, char });
                }
            }

            const best = result.solutions[0];
            const puzzle: Puzzle = {
                id: `${cible.draw}-${cible.word}-${Date.now()}-${puzzles.length}`,
                rack: result.tirage,
                boardConfig: { rows: 15, cols: 15, initialTiles },
                solution: {
                    word: best.mot,
                    row: best.position[0],
                    col: best.position[1],
                    direction: best.direction,
                    score: best.score,
                },
                metadata: {
                    wordsOnBoard: result.metadata.motsPlateau,
                    tilesOnBoard: result.metadata.jetonsPlateau,
                    legalPlacements: result.metadata.collagesLegaux,
                    difficulty: result.metadata.difficulte,
                    generationMs: Math.round(timeMs),
                },
                origine: cible.origine,
            };

            onPuzzle?.(puzzle, puzzles.length);
            puzzles.push(puzzle);
        } catch (err) {
            console.error('Generation impossible pour', cible.word, err);
            echecs.push(cible.word);
        }
    }

    // Un lot vide n'est pas une reussite : c'est ce silence qui laissait la page
    // sur "Chargement..." indefiniment, sans erreur ni recours.
    if (puzzles.length === 0) {
        throw new Error(
            `Aucun exercice n a pu etre construit (${echecs.length} tentative(s) : ${echecs.slice(0, 3).join(', ')}).`
        );
    }

    return puzzles;
};
