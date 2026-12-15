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

console.log('========================================================================');
console.log('TEST DE VÉRIFICATION GLOBALE (LETTRES CHÈRES 2-6L + 7L + 8L)');
console.log('========================================================================');

const testCases = [
    // 2L
    { word: 'EX', draw: ['E', 'X'] },
    { word: 'XI', draw: ['I', 'X'] },
    { word: 'QI', draw: ['I', 'Q'] },
    { word: 'WU', draw: ['U', 'W'] },
    // 3L
    { word: 'KWA', draw: ['A', 'K', 'W'] },
    { word: 'FAX', draw: ['A', 'F', 'X'] },
    { word: 'ZOE', draw: ['E', 'O', 'Z'] },
    // 4L
    { word: 'JAZZ', draw: ['A', 'J', 'Z', 'Z'] },
    { word: 'BYTE', draw: ['B', 'E', 'T', 'Y'] },
    // 5L
    { word: 'PIZZA', draw: ['A', 'I', 'P', 'Z', 'Z'] },
    { word: 'KHMER', draw: ['E', 'H', 'K', 'M', 'R'] },
    // 6L
    { word: 'WHISKY', draw: ['H', 'I', 'K', 'S', 'W', 'Y'] },
    { word: 'SPHINX', draw: ['H', 'I', 'N', 'P', 'S', 'X'] },
    // 7L
    { word: 'AIMERAS', draw: ['A', 'A', 'E', 'I', 'M', 'R', 'S'] },
    { word: 'CHANTER', draw: ['A', 'C', 'E', 'H', 'N', 'R', 'T'] },
    // 8L
    { word: 'AIMERONT', draw: ['A', 'E', 'I', 'M', 'N', 'O', 'R'] } // 7 tiles, 1 appui (T)
];

let totalSuccess = 0;
let totalTop = 0;
const times: number[] = [];

for (const tc of testCases) {
    const t0 = performance.now();
    const situation = NaturalFlow.genererSituationNaturelle(tc.word, tc.draw, lex, pool, {
        profondeurRespiration: 8,
        maxTentatives: 15
    });

    const elapsed = Math.round(performance.now() - t0);
    times.push(elapsed);

    if (!situation) {
        console.log(`❌ [${tc.word.length}L] ${tc.word.padEnd(9)} : ÉCHEC DE GÉNÉRATION (${elapsed} ms)`);
        continue;
    }

    totalSuccess++;
    const targetScore = situation.solutions[0].score;
    const finalRack = situation.tirage;

    // Vérification MoveChecker
    const checker = MoveChecker.fromGrid(lex, situation.grille);
    let topScore = 0;
    let topWord = '';

    if (tc.word.length < 7) {
        // Mode chères : vérifier top parmi les mots formables avec le chevalet 7L
        const board = new Board();
        board.grid = situation.grille.map((r: any) => [...r]);
        // Utiliser le solveur interne
        const top = (NaturalFlow as any)._findAbsoluteBoardTop(checker, finalRack, situation.grille, lex);
        topScore = top ? top.score : targetScore;
        topWord = top ? top.word : tc.word;
    } else {
        const bestMove = checker.findBestFullRackMove(finalRack);
        topScore = bestMove ? bestMove.score : targetScore;
        topWord = bestMove ? bestMove.word : tc.word;
    }

    const isTop = targetScore >= topScore;
    if (isTop) {
        totalTop++;
        console.log(`✅ [${tc.word.length}L] ${tc.word.padEnd(9)} : Score=${targetScore} pts | Chevalet=[${finalRack.join('')}] | TOP GARANTI (vs ${topWord}=${topScore}) | ${elapsed} ms`);
    } else {
        console.log(`⚠️ [${tc.word.length}L] ${tc.word.padEnd(9)} : Score=${targetScore} pts mais TOP=[${topWord}] (${topScore} pts) | ${elapsed} ms`);
    }
}

const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
console.log('------------------------------------------------------------------------');
console.log(`Taux de succès : ${totalSuccess}/${testCases.length} (${Math.round(totalSuccess / testCases.length * 100)}%)`);
console.log(`Pureté TOP     : ${totalTop}/${totalSuccess} (${Math.round(totalTop / totalSuccess * 100)}%)`);
console.log(`Temps moyen    : ${avg} ms`);
console.log('========================================================================');
