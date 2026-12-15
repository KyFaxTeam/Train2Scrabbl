import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';

const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { Board } = jiti('../frontend_new/src/engine/models/Board.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { MoveChecker } = jiti('../frontend_new/src/engine/services/MoveChecker.ts');
const { EXPENSIVE_WORDS_DB } = jiti('../frontend_new/src/data/expensiveWordsDb.ts');

const lex = Lexicon.fromFrontCoded(fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8'));
const pool = new WordPool(lex);

function getPlayableCandidates(rack: string[], boardLetters: Set<string>): string[] {
    const candidates: string[] = [];
    const rackCounts: Record<string, number> = {};
    for (const ch of rack) rackCounts[ch] = (rackCounts[ch] || 0) + 1;

    for (let len = 2; len <= Math.min(8, rack.length + 1); len++) {
        const words = lex.wordsByLength(len, len);
        wordsLoop: for (const w of words) {
            let appuiUsed = false;
            const neededCounts: Record<string, number> = {};
            for (let i = 0; i < w.length; i++) {
                const c = w[i];
                neededCounts[c] = (neededCounts[c] || 0) + 1;
            }

            for (const [char, needed] of Object.entries(neededCounts)) {
                const availableInRack = rackCounts[char] || 0;
                if (needed > availableInRack) {
                    const diff = needed - availableInRack;
                    if (diff === 1 && !appuiUsed && boardLetters.has(char)) {
                        appuiUsed = true;
                    } else {
                        continue wordsLoop;
                    }
                }
            }
            candidates.push(w);
        }
    }
    return candidates;
}

function findTrueAbsoluteTop(checker: any, rack: string[], board: any): { word: string; score: number } | null {
    const boardLetters = new Set<string>();
    for (let r = 0; r < board.size; r++) {
        for (let c = 0; c < board.size; c++) {
            const ch = board.getLetter(r, c);
            if (ch) boardLetters.add(ch);
        }
    }

    const words = getPlayableCandidates(rack, boardLetters);
    let best: any = null;

    for (const w of words) {
        const placements = checker.findPlacements(w, rack);
        if (placements && placements.length > 0) {
            const p = placements[0];
            if (!best || p.score > best.score) {
                best = { word: w, score: p.score };
            }
        }
    }
    return best;
}

// Sélection d'échantillons variés de 2 à 6 lettres
const sampleWords = [
    // 2 lettres
    'EX', 'XI', 'WU', 'AY', 'KA', 'QI',
    // 3 lettres
    'KWA', 'ZOE', 'QAT', 'FAX', 'FEZ', 'WOK',
    // 4 lettres
    'JAZZ', 'YACK', 'BYTE', 'BUZZ', 'COQ', 'DOCK',
    // 5 lettres
    'KHMER', 'FJORD', 'PIZZA', 'KAYAK', 'BIJOU', 'JAPON',
    // 6 lettres
    'WHISKY', 'OXYDES', 'QUARTZ', 'SPHINX', 'JOCKEY', 'BLITZ'
];

console.log(`\n=============================================================`);
console.log(`BENCHMARK LETTRES CHÈRES : TEST DE VÉRIFICATION DU TOP ABSOLU`);
console.log(`Échantillon de ${sampleWords.length} mots (longueurs 2, 3, 4, 5, 6)`);
console.log(`=============================================================`);

let successCount = 0;
let topCount = 0;
const times: number[] = [];
const solveTimes: number[] = [];
const results = [];

for (const word of sampleWords) {
    const rack = [...word].sort();
    const t0 = performance.now();
    const sit = NaturalFlow.genererSituationNaturelle(word, rack, lex, pool, {
        profondeurRespiration: 8,
        maxTentatives: 20
    });
    const genMs = Math.round(performance.now() - t0);
    times.push(genMs);

    if (!sit) {
        results.push({ word, length: word.length, success: false, genMs, isTop: false });
        continue;
    }

    successCount++;
    const targetScore = sit.solutions[0].score;

    const board = new Board();
    board.grid = sit.grille.map((row: any) => [...row]);
    const checker = MoveChecker.fromGrid(lex, sit.grille);

    const tSolve0 = performance.now();
    const trueTop = findTrueAbsoluteTop(checker, rack, board);
    const solveMs = Math.round(performance.now() - tSolve0);
    solveTimes.push(solveMs);

    const isTop = trueTop ? targetScore >= trueTop.score : true;
    if (isTop) topCount++;

    results.push({
        word,
        length: word.length,
        success: true,
        targetScore,
        topWord: trueTop?.word || word,
        topScore: trueTop?.score || targetScore,
        isTop,
        genMs,
        solveMs
    });

    console.log(`[${word.length}L] ${word.padEnd(7)} : Cible=${targetScore} pts | Top=${trueTop?.word} (${trueTop?.score} pts) | Top=${isTop ? 'OUI (100%)' : 'NON'} | Gen=${genMs}ms, Solv=${solveMs}ms`);
}

console.log(`\n-------------------------------------------------------------`);
console.log(`RÉSUMÉ DU BENCHMARK`);
console.log(`-------------------------------------------------------------`);
console.log(`- Taux de succès génération : ${successCount}/${sampleWords.length} (${Math.round((successCount / sampleWords.length) * 100)}%)`);
console.log(`- Pureté du TOP ABSOLU     : ${topCount}/${successCount} (${Math.round((topCount / successCount) * 100)}%)`);
const avgGen = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
const avgSolve = Math.round(solveTimes.reduce((a, b) => a + b, 0) / (solveTimes.length || 1));
console.log(`- Temps moyen génération   : ${avgGen} ms`);
console.log(`- Temps moyen solveur      : ${avgSolve} ms`);
console.log(`=============================================================\n`);
