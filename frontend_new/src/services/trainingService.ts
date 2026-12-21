import { betesAReviser } from './journalErreurs';
import { EngineWorkerClient } from '../engine/WorkerClient';
import { verbesCandidats, type VerbSource, type VerbCandidate } from './verbTargetsService';
import { motsCheresCandidats, type ExpensiveSource } from './expensiveTargetsService';
import { PROGRAMMES, fichesApprises, lettresPosees, resteAuChevalet, type FicheClub } from '../data/programmesClub';
import type { CleRevue } from './trainingProgressService';

/** Reviser un lot : ses mots encore a retrouver, une grille chacun. */
export interface RevueInput {
    cle: CleRevue;
    lot: number;
    mots: string[];
    /** Un mot du lot pour lequel aucune grille n'a pu etre construite. */
    onInjouable?: (mot: string) => void;
}

/**
 * `verbes` : des conjugaisons des verbes que le club peine a trouver.
 * `cheres` : des mots a lettres cheres (J, K, Q, W, X, Y, Z) issus du programme du club.
 * `libre` : des scrabbles de 7 lettres, dont ceux des lots appris dans /scrabbles.
 * `longs` : des scrabbles de 8 lettres et plus, appuyes sur la grille, tires des memes lots.
 * `courts` : des mots de 4 et 5 lettres du programme du club ; le mot est le top de la grille.
 * `cap` : uniquement les verbes rates par le joueur dans ses lots du CAP 125, encore a retrouver.
 */
export type TrainingMode = 'verbes' | 'cheres' | 'libre' | 'longs' | 'courts' | 'cap';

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
    /** Revision d'un lot : le mot du lot que la grille fait retrouver. */
    revue?: { cle: CleRevue; lot: number; mot: string };
}

interface TargetWord {
    word: string;
    draw: string;
    /** Rallonge : mot deja pose sur la grille. */
    base?: string;
    origine?: VerbOrigin;
    revue?: { cle: CleRevue; lot: number; mot: string };
}

/**
 * Les cibles d'une revision de lot, dans l'ordre donne. Un verbe se revise par
 * une de ses formes conjuguees de 7 ou 8 lettres ; un verbe qui n'en a aucune
 * est injouable sur plateau.
 */
const ciblesDuLot = async (revue: RevueInput, worker: EngineWorkerClient): Promise<TargetWord[]> => {
    const raison = `Lot ${revue.lot} · révision`;
    const marque = (mot: string) => ({ cle: revue.cle, lot: revue.lot, mot });
    if (revue.cle === 'verbes') {
        const [f7, f8] = await Promise.all([worker.conjugate(revue.mots, 7), worker.conjugate(revue.mots, 8)]);
        const cibles: TargetWord[] = [];
        for (const verbe of revue.mots) {
            const formes = [...(f7[verbe] || []), ...(f8[verbe] || [])];
            if (formes.length === 0) { revue.onInjouable?.(verbe); continue; }
            const word = formes[Math.floor(Math.random() * formes.length)];
            const lettres = [...word];
            if (word.length === 8) lettres.splice(Math.floor(Math.random() * 8), 1);
            cibles.push({ word, draw: lettres.sort().join(''), origine: { verbe, source: 'lot', raison }, revue: marque(verbe) });
        }
        return cibles;
    }
    if (revue.cle === 'cheres') {
        return revue.mots.map(word => ({
            word, draw: [...word].sort().join(''), origine: { verbe: word, source: 'cheres-lot', raison }, revue: marque(word),
        }));
    }
    const programme = PROGRAMMES[revue.cle];
    return revue.mots.map(mot => {
        const f = programme.fiche(mot);
        // 4 et 5 lettres : n'importe quelle anagramme du tirage, le mot a retenir reste la fiche
        if (revue.cle === 'courts') return { ...cibleCourte(f, mot), revue: marque(mot) };
        return { word: mot, draw: resteAuChevalet(mot, lettresPosees(f)), base: f?.base, revue: marque(mot) };
    });
};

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
 * Les tirages a faire travailler, tous pris au palier du joueur en 7 lettres : ses
 * Betes noires (carnet, puis deja resolues), puis ses lots appris. Le lexique du
 * moteur ne complete que s'il n'y a pas assez de fiches.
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

    // D'abord ses Betes noires des 7 lettres, puis celles deja resolues. Avant, le
    // training partait de la file de repetition commune a tous les modes, ou les
    // conjugaisons ratees au training Verbes passaient devant les lots de 7 lettres.
    for (const f of await betesDuProgramme('sept', Math.ceil(size * 0.6))) {
        const mots = f.mots ?? [f.word];
        const word = mots[Math.floor(Math.random() * mots.length)];
        cibles.push({ word, draw: [...word].sort().join('') });
    }

    // Puis les tirages des lots appris : le reste du lot reste au hasard
    const dejaPris = new Set(cibles.map(c => c.draw));
    for (const f of fichesApprises('sept', Math.max(0, size - cibles.length) + 3)) {
        if (cibles.length >= size) break;
        if (dejaPris.has([...f.word].sort().join(''))) continue;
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

/**
 * Les fiches d'un programme du club qui ont ete des Betes noires du joueur : carnet
 * actuel d'abord, puis les resolues, dans la limite de `combien`.
 */
const betesDuProgramme = async (cle: 'sept' | 'longs' | 'courts', combien: number) => {
    const p = PROGRAMMES[cle];
    let slug = '';
    try { slug = p.service.slugify(localStorage.getItem('faizers_verb_user') || ''); } catch { /* sans compte */ }
    if (!slug || combien <= 0) return [];
    const betes = await betesAReviser(slug, cle).catch(() => []);
    // Le carnet en entier, et une part des resolues : elles reviennent, sans tout prendre
    const actuelles = betes.filter(b => !b.resolue);
    const resolues = betes.filter(b => b.resolue).slice(0, Math.max(1, Math.ceil(combien / 3)));
    return [...actuelles, ...resolues].slice(0, combien)
        .map(b => p.fiche(b.mot)).filter((f): f is NonNullable<typeof f> => !!f);
};

/** Scrabbles de 8 lettres et plus : une lettre d'appui, ou un mot a rallonger. Ses Betes d'abord, des cibles en reserve si une grille echoue. */
const choisirLongs = async (size: number): Promise<TargetWord[]> => {
    const betes = await betesDuProgramme('longs', Math.ceil(size * 0.6));
    const prises = new Set(betes.map(f => f.word));
    return [...betes, ...fichesApprises('longs', size * 2).filter(f => !prises.has(f.word))].map((f) => (
        { word: f.word, draw: resteAuChevalet(f.word, lettresPosees(f)), base: f.base }
    ));
};

function cibleCourte(f: FicheClub | undefined, mot: string): TargetWord {
    const mots = f?.mots ?? [mot];
    const word = mots[Math.floor(Math.random() * mots.length)];
    return { word, draw: [...word].sort().join('') };
}

/** Mots de 4 et 5 lettres : ses Betes d'abord, puis ses lots appris, avec des cibles en reserve. */
const choisirCourts = async (size: number): Promise<TargetWord[]> => {
    const betes = await betesDuProgramme('courts', Math.ceil(size * 0.6));
    const prises = new Set(betes.map(f => f.word));
    return [...betes, ...fichesApprises('courts', size * 3).filter(f => !prises.has(f.word))].map(f => cibleCourte(f, f.word));
};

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
    cap?: CapTrainingInput,
    revue?: RevueInput,
    /** Faux des que la page n'attend plus ces grilles : inutile de calculer les suivantes. */
    continuer: () => boolean = () => true
): Promise<Puzzle[]> => {
    // Les cibles du joueur se lisent dans Firebase PENDANT que le moteur charge
    // son lexique : les deux attentes se recouvrent au lieu de s'additionner.
    const candidats = revue ? null : mode === 'verbes' ? verbesCandidats(size)
        : mode === 'cap' ? Promise.resolve((cap?.verbes || []).map((v): VerbCandidate => ({
            verbe: v.verbe,
            source: 'cap',
            raison: `Lot ${v.lot} du CAP 125 · une réussite suffit`,
        })))
            : null;
    const cheresPromise = !revue && mode === 'cheres' ? motsCheresCandidats(size) : null;
    candidats?.catch(() => { /* l'erreur remonte plus bas, a l'await */ });
    cheresPromise?.catch(() => { /* l'erreur remonte plus bas, a l'await */ });
    const worker = EngineWorkerClient.getInstance();
    await worker.initialize();

    // En mode verbes, uniquement des verbes deja joues par le joueur : jamais de
    // mot tire au hasard pour completer le lot. `AucunVerbeJoue` remonte a la page.
    // En mode cheres, des mots a lettres cheres issus du programme Lettres Cheres.
    // En mode CAP, uniquement ses verbes rates au CAP, dans l'ordre donne.
    const cibles: TargetWord[] = revue ? await ciblesDuLot(revue, worker)
        : mode === 'libre'
        ? await choisirMots(size, worker)
        : mode === 'longs' ? await choisirLongs(size)
        : mode === 'courts' ? await choisirCourts(size)
        : mode === 'cheres'
            ? (await cheresPromise!).map((c) => ({
                word: c.word,
                draw: [...c.word].sort().join(''),
                origine: { verbe: c.word, source: c.source, raison: c.raison },
            }))
            : await choisirConjugaisons(size, worker, candidats!, mode === 'cap');
    if (cibles.length === 0) {
        if (revue) return [];
        throw new Error(mode === 'cap'
            ? "Aucune conjugaison disponible pour ces cartes dans le dictionnaire du jeu. Tes cartes sont conservées : consulte-les et signale ce problème à l’organisateur."
            : mode === 'cheres'
                ? "Aucun mot à lettre chère disponible pour l’instant."
                : "Aucun de tes verbes n'a de conjugaison de sept lettres : valide d'autres lots dans Verbes Club.");
    }

    const puzzles: Puzzle[] = [];
    const echecs: string[] = [];

    for (const cible of cibles) {
        if (puzzles.length >= size || !continuer()) break;
        try {
            const { result, timeMs } = await worker.generateNaturalFlow(cible.word, cible.draw.split(''), 8, cible.base);
            if (!result) {
                echecs.push(cible.word);
                if (cible.revue) revue?.onInjouable?.(cible.revue.mot);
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
                revue: cible.revue,
            };

            onPuzzle?.(puzzle, puzzles.length);
            puzzles.push(puzzle);
        } catch (err) {
            console.error('Generation impossible pour', cible.word, err);
            echecs.push(cible.word);
            if (cible.revue) revue?.onInjouable?.(cible.revue.mot);
        }
    }

    // Un lot vide n'est pas une reussite : c'est ce silence qui laissait la page
    // sur "Chargement..." indefiniment, sans erreur ni recours.
    if (puzzles.length === 0) {
        if (revue || !continuer()) return [];
        throw new Error(
            `Aucun exercice n a pu etre construit (${echecs.length} tentative(s) : ${echecs.slice(0, 3).join(', ')}).`
        );
    }

    return puzzles;
};
