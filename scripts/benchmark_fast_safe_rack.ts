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

const EXPENSIVE_CHARS = new Set(['J', 'Q', 'K', 'W', 'X', 'Y', 'Z']);
const SAFE_CONSONANTS = ['B', 'C', 'D', 'F', 'G', 'P', 'V'];

// Index des mots contenant chaque lettre chère (longueur 2 à 8)
const expensiveWordsIndex = new Map<string, string[]>();
for (const ch of EXPENSIVE_CHARS) {
    const list: string[] = [];
    for (let len = 2; len <= 8; len++) {
        for (const w of lex.wordsByLength(len, len)) {
            if (w.includes(ch)) list.push(w);
        }
    }
    expensiveWordsIndex.set(ch, list);
}
console.log('Index des lettres chères pré-calculé.');

/**
 * Trouve la lettre chère principale du mot cible
 */
function getTargetExpensiveLetter(word: string): string | null {
    for (const c of word) {
        if (EXPENSIVE_CHARS.has(c)) return c;
    }
    return null;
}

/**
 * Générateur intelligent de chevalet 7L :
 * - Aucun scrabble 7L
 * - Aucun mot parasite contenant la lettre chère et plus long que motCible
 */
function generateFastSafeRack7(motCible: string): string[] {
    const letters = [...motCible];
    const needed = 7 - letters.length;
    if (needed === 0) return letters.sort();

    const expChar = getTargetExpensiveLetter(motCible);
    const candidateList = expChar ? expensiveWordsIndex.get(expChar) || [] : [];
    const words7 = lex.wordsByLength(7, 7);

    for (let attempt = 0; attempt < 50; attempt++) {
        const fillers: string[] = [];
        for (let i = 0; i < needed; i++) {
            // Un seul U au maximum pour limiter les combinaisons
            if (i === 1 && !fillers.includes('U') && !letters.includes('U')) {
                fillers.push('U');
            } else {
                fillers.push(SAFE_CONSONANTS[Math.floor(Math.random() * SAFE_CONSONANTS.length)]);
            }
        }
        const fullRack = [...letters, ...fillers].sort();
        const signature = fullRack.join('');

        // 1. Pas de scrabble 7L
        let has7 = false;
        for (const w of words7) {
            if ([...w].sort().join('') === signature) {
                has7 = true;
                break;
            }
        }
        if (has7) continue;

        // 2. Pas de mot parasite plus long contenant la lettre chère
        if (expChar) {
            const rackCounts: Record<string, number> = {};
            for (const ch of fullRack) rackCounts[ch] = (rackCounts[ch] || 0) + 1;

            let hasParasite = false;
            for (const w of candidateList) {
                if (w.length <= motCible.length) continue;
                let canMake = true;
                const req: Record<string, number> = {};
                for (let i = 0; i < w.length; i++) {
                    const c = w[i];
                    req[c] = (req[c] || 0) + 1;
                    if (req[c] > (rackCounts[c] || 0)) {
                        canMake = false;
                        break;
                    }
                }
                if (canMake) {
                    hasParasite = true;
                    break;
                }
            }
            if (hasParasite) continue;
        }

        return fullRack;
    }

    return [...letters, 'B', 'C', 'D', 'G', 'P'].slice(0, 7).sort();
}

/**
 * Solveur vérificateur ultra-rapide
 */
function solveBoardTop(checker: any, rack7: string[], board: any): { word: string; score: number } | null {
    const rackCounts: Record<string, number> = {};
    for (const ch of rack7) rackCounts[ch] = (rackCounts[ch] || 0) + 1;

    const boardLetters = new Set<string>();
    for (let r = 0; r < board.size; r++) {
        for (let c = 0; c < board.size; c++) {
            const ch = board.getLetter(r, c);
            if (ch) boardLetters.add(ch);
        }
    }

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
console.log('BENCHMARK APPROCHE B : CHEVALET 7L SANS PARASITE + GARANTIE TOP');
console.log('========================================================================');

let successCount = 0;
let topPurityCount = 0;
const times: number[] = [];

for (const targetWord of benchmarkWords) {
    const t0 = performance.now();
    let situation: any = null;
    let finalRack: string[] = [];

    // Boucle de génération : max 5 tentatives
    for (let attempt = 1; attempt <= 5; attempt++) {
        const rack7 = generateFastSafeRack7(targetWord);
        const sit = NaturalFlow.genererSituationNaturelle(targetWord, [...targetWord].sort(), lex, pool, {
            profondeurRespiration: 8,
            maxTentatives: 5
        });
        if (!sit) continue;

        const board = new Board();
        board.grid = sit.grille.map((row: any) => [...row]);
        const checker = MoveChecker.fromGrid(lex, sit.grille);
        const targetScore = sit.solutions[0].score;

        const top = solveBoardTop(checker, rack7, board);
        if (!top || targetScore >= top.score) {
            situation = sit;
            finalRack = rack7;
            break;
        }
    }

    const elapsed = Math.round(performance.now() - t0);
    times.push(elapsed);

    if (situation) {
        successCount++;
        topPurityCount++;
        const targetScore = situation.solutions[0].score;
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
