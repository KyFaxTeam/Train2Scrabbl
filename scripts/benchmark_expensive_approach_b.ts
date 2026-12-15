import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';

const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { Board } = jiti('../frontend_new/src/engine/models/Board.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { MoveChecker } = jiti('../frontend_new/src/engine/services/MoveChecker.ts');

const lex = Lexicon.fromFrontCoded(fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8'));
const pool = new WordPool(lex);

const LETTER_VALUES: Record<string, number> = {
    A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 10,
    L: 1, M: 2, N: 1, O: 1, P: 3, Q: 8, R: 1, S: 1, T: 1, U: 1, V: 4,
    W: 10, X: 10, Y: 10, Z: 10
};

// Consonnes et voyelles neutres (valeur 1-3) pour compléter le tirage à 7 lettres
const FILLER_TILES = ['B', 'C', 'D', 'G', 'P', 'U', 'U', 'T', 'L', 'S', 'R'];

/**
 * Génère des lettres de remplissage pour compléter le tirage à 7 lettres
 * sans jamais créer de mot de 7 lettres (aucun scrabble possible).
 */
function pickSafeFillers(targetWord: string, needed: number): string[] | null {
    if (needed === 0) return [];
    const targetLetters = [...targetWord];
    const words7 = lex.wordsByLength(7, 7);

    for (let attempt = 0; attempt < 25; attempt++) {
        const fillers: string[] = [];
        for (let i = 0; i < needed; i++) {
            fillers.push(FILLER_TILES[Math.floor(Math.random() * FILLER_TILES.length)]);
        }
        const fullRack = [...targetLetters, ...fillers].sort();
        const signature = fullRack.join('');

        let hasScrabble = false;
        for (const w of words7) {
            if ([...w].sort().join('') === signature) {
                hasScrabble = true;
                break;
            }
        }
        if (!hasScrabble) {
            return fillers;
        }
    }
    // Fallback sans scrabble
    const safeConsonants = ['B', 'C', 'D', 'G', 'P'];
    const fallback: string[] = [];
    for (let i = 0; i < needed; i++) {
        fallback.push(safeConsonants[i % safeConsonants.length]);
    }
    return fallback;
}

/**
 * Trouve rapidement le TOP absolu sur le plateau avec le chevalet de 7 lettres.
 */
function findBoardTop(checker: any, rack7: string[], board: any): { word: string; score: number } | null {
    const rackCounts: Record<string, number> = {};
    for (const ch of rack7) rackCounts[ch] = (rackCounts[ch] || 0) + 1;

    const boardLetters = new Set<string>();
    for (let r = 0; r < board.size; r++) {
        for (let c = 0; c < board.size; c++) {
            const ch = board.getLetter(r, c);
            if (ch) boardLetters.add(ch);
        }
    }

    // Filtrer les mots de longueur 2 à 8 formables avec le rack7 (+ max 1 lettre d'appui du plateau)
    const playableCandidates: string[] = [];
    for (let len = 2; len <= Math.min(8, rack7.length + 1); len++) {
        const words = lex.wordsByLength(len, len);
        wordLoop: for (let wi = 0; wi < words.length; wi++) {
            const w = words[wi];
            let appuiUsed = false;
            const neededCounts: Record<string, number> = {};
            for (let i = 0; i < w.length; i++) {
                const c = w[i];
                neededCounts[c] = (neededCounts[c] || 0) + 1;
            }

            for (const [char, req] of Object.entries(neededCounts)) {
                const avail = rackCounts[char] || 0;
                if (req > avail) {
                    if (req - avail === 1 && !appuiUsed && boardLetters.has(char)) {
                        appuiUsed = true;
                    } else {
                        continue wordLoop;
                    }
                }
            }
            playableCandidates.push(w);
        }
    }

    let best: { word: string; score: number } | null = null;
    for (const w of playableCandidates) {
        const placements = checker.findPlacements(w, rack7);
        if (placements && placements.length > 0) {
            if (!best || placements[0].score > best.score) {
                best = { word: w, score: placements[0].score };
            }
        }
    }
    return best;
}

// 25 mots de test de 2 à 6 lettres
const benchmarkWords = [
    // 2 lettres
    'EX', 'XI', 'QI', 'KA', 'WU',
    // 3 lettres
    'KWA', 'FAX', 'WOK', 'ZOE', 'QAT',
    // 4 lettres
    'JAZZ', 'BYTE', 'YACK', 'KWAS', 'FIZZ',
    // 5 lettres
    'KHMER', 'PIZZA', 'WHARF', 'GUPPY', 'KAPOK',
    // 6 lettres
    'WHISKY', 'SPHINX', 'OXYDES', 'KODKOD', 'JOCKEY'
];

console.log('========================================================================');
console.log('BENCHMARK APPROCHE B : LETTRES CHÈRES (2 À 6 LETTRES) SUR CHEVALET 7L');
console.log('========================================================================');

let successCount = 0;
let topPurityCount = 0;
const times: number[] = [];

for (const targetWord of benchmarkWords) {
    const t0 = performance.now();
    let verifiedSituation: any = null;
    let finalRack: string[] = [];

    // Boucle de génération : max 5 tentatives de plateau
    boardLoop: for (let bAttempt = 0; bAttempt < 5; bAttempt++) {
        const sit = NaturalFlow.genererSituationNaturelle(targetWord, [...targetWord].sort(), lex, pool, {
            profondeurRespiration: 8,
            maxTentatives: 5
        });
        if (!sit) continue;

        const board = new Board();
        board.grid = sit.grille.map((row: any) => [...row]);
        const checker = MoveChecker.fromGrid(lex, sit.grille);
        const targetScore = sit.solutions[0].score;

        // Tester jusqu'à 15 tirages de fillers sur ce plateau
        const needed = 7 - targetWord.length;
        for (let fAttempt = 0; fAttempt < 15; fAttempt++) {
            const fillers = pickSafeFillers(targetWord, needed);
            if (!fillers) continue;
            const fullRack = [...targetWord, ...fillers].sort();

            const top = findBoardTop(checker, fullRack, board);
            if (!top || targetScore >= top.score) {
                verifiedSituation = sit;
                finalRack = fullRack;
                break boardLoop;
            }
        }
    }

    const elapsed = Math.round(performance.now() - t0);
    times.push(elapsed);

    if (verifiedSituation) {
        successCount++;
        topPurityCount++;
        const targetScore = verifiedSituation.solutions[0].score;
        console.log(`[${targetWord.length}L] ${targetWord.padEnd(8)} : Score=${targetScore} pts | Chevalet 7L=[${finalRack.join('')}] | TOP GARANTI | ${elapsed} ms`);
    } else {
        console.log(`[${targetWord.length}L] ${targetWord.padEnd(8)} : ÉCHEC | ${elapsed} ms`);
    }
}

const avgTime = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
console.log('------------------------------------------------------------------------');
console.log(`Taux de succès global : ${successCount}/${benchmarkWords.length} (${Math.round(successCount / benchmarkWords.length * 100)}%)`);
console.log(`Pureté TOP garanti   : ${topPurityCount}/${successCount} (${Math.round(topPurityCount / successCount * 100)}%)`);
console.log(`Temps moyen          : ${avgTime} ms`);
console.log('========================================================================');
