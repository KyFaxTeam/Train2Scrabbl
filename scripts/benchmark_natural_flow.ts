import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';

// Using relative imports for jiti
const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { MoveChecker } = jiti('../frontend_new/src/engine/services/MoveChecker.ts');
const { formesConjuguees } = jiti('../frontend_new/src/engine/modules/Conjugaisons.ts');

const lexiconText = fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8');
const lexicon = Lexicon.fromFrontCoded(lexiconText);
const wordPool = new WordPool(lexicon);

interface BenchmarkWord {
    word: string;
    rack: string[];
    is8Letters: boolean;
    infinitive?: string;
}

export function generateTestSet(count7: number = 30, count8: number = 20): BenchmarkWord[] {
    const words7 = lexicon.wordsByLength(7, 7);
    const testSet: BenchmarkWord[] = [];

    // 7-letter words
    const sample7Indices = new Set<number>();
    while (sample7Indices.size < count7) {
        sample7Indices.add(Math.floor(Math.random() * words7.length));
    }
    for (const idx of sample7Indices) {
        const w = words7[idx];
        testSet.push({
            word: w,
            rack: [...w].sort(),
            is8Letters: false
        });
    }

    // 8-letter verb conjugations from common 5-letter verbs
    const sampleVerbs = [
        'AIMER', 'JOUER', 'LOUER', 'ROUER', 'CEDER', 'PELER', 'MENER', 'SEMER',
        'LAVER', 'RATER', 'PILER', 'DORER', 'CAPER', 'FIXER', 'RODER', 'FUMER',
        'TIRER', 'CASSER', 'DONNER', 'PORTER', 'PASSER', 'GARDER', 'TOMBER', 'VOLER'
    ];

    let found8 = 0;
    for (const verb of sampleVerbs) {
        if (found8 >= count8) break;
        const forms8 = formesConjuguees(verb, (w: string) => lexicon.has(w), 8);
        if (forms8.length > 0) {
            const chosen = forms8[Math.floor(Math.random() * forms8.length)];
            // In Scrabble, an 8-letter word uses 7 rack tiles + 1 board tile.
            // Support letter can be any letter in the word.
            const supportLetter = chosen[chosen.length - 1]; // e.g. T in AIMERONT
            const rack8 = [...chosen];
            const idx = rack8.indexOf(supportLetter);
            rack8.splice(idx, 1);
            rack8.sort();

            testSet.push({
                word: chosen,
                rack: rack8,
                is8Letters: true,
                infinitive: verb
            });
            found8++;
        }
    }

    return testSet;
}

export interface BenchmarkResult {
    total: number;
    successCount: number;
    topCount: number;
    topRate: number; // percentage where target word is TOP
    avgTimeMs: number;
    medianTimeMs: number;
    maxTimeMs: number;
    avgGapWhenNotTop: number;
    details: Array<{
        word: string;
        is8: boolean;
        success: boolean;
        targetScore?: number;
        bestScore?: number;
        bestWord?: string;
        isTop?: boolean;
        gap?: number;
        timeMs: number;
    }>;
}

export function runBenchmark(
    name: string,
    testSet: BenchmarkWord[],
    generatorFn: (word: string, rack: string[]) => any
): BenchmarkResult {
    console.log(`\n========================================`);
    console.log(`Lancement Benchmark : ${name}`);
    console.log(`Échantillon : ${testSet.length} mots (${testSet.filter(w => !w.is8Letters).length} de 7L, ${testSet.filter(w => w.is8Letters).length} de 8L)`);
    console.log(`========================================`);

    const times: number[] = [];
    let successCount = 0;
    let topCount = 0;
    const gaps: number[] = [];
    const details = [];

    for (const item of testSet) {
        const t0 = performance.now();
        let sit: any = null;
        try {
            sit = generatorFn(item.word, item.rack);
        } catch (e) {
            sit = null;
        }
        const timeMs = Math.round(performance.now() - t0);
        times.push(timeMs);

        if (!sit || !sit.solutions || sit.solutions.length === 0) {
            details.push({
                word: item.word,
                is8: item.is8Letters,
                success: false,
                timeMs
            });
            continue;
        }

        successCount++;
        const targetScore = sit.solutions[0].score;
        const checker = MoveChecker.fromGrid(lexicon, sit.grille);
        const bestMove = checker.findBestFullRackMove(item.rack);

        const bestScore = bestMove ? bestMove.score : targetScore;
        const bestWord = bestMove ? bestMove.word : item.word;
        const isTop = targetScore >= bestScore;
        const gap = Math.max(0, bestScore - targetScore);

        if (isTop) {
            topCount++;
        } else {
            gaps.push(gap);
        }

        details.push({
            word: item.word,
            is8: item.is8Letters,
            success: true,
            targetScore,
            bestScore,
            bestWord,
            isTop,
            gap,
            timeMs
        });
    }

    times.sort((a, b) => a - b);
    const avgTimeMs = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
    const medianTimeMs = times[Math.floor(times.length / 2)];
    const maxTimeMs = times[times.length - 1];
    const topRate = successCount > 0 ? Math.round((topCount / successCount) * 100) : 0;
    const avgGapWhenNotTop = gaps.length > 0 ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;

    console.log(`Résultats pour : ${name}`);
    console.log(`- Succès génération : ${successCount}/${testSet.length} (${Math.round((successCount / testSet.length) * 100)}%)`);
    console.log(`  * Mots 7L : ${details.filter(d => !d.is8 && d.success).length}/${testSet.filter(w => !w.is8Letters).length}`);
    console.log(`  * Mots 8L : ${details.filter(d => d.is8 && d.success).length}/${testSet.filter(w => w.is8Letters).length}`);
    console.log(`- Pureté du TOP (mot cible == TOP) : ${topCount}/${successCount} (${topRate}%)`);
    console.log(`- Écart moyen quand pas top : -${avgGapWhenNotTop} points`);
    console.log(`- Temps moyen : ${avgTimeMs} ms (médiane: ${medianTimeMs} ms, max: ${maxTimeMs} ms)`);

    console.log(`\nExemples de cas non-top ou échecs :`);
    let shown = 0;
    for (const d of details) {
        if (!d.success) {
            console.log(`  [Échec génération] ${d.word} (8L: ${d.is8})`);
            if (++shown >= 6) break;
        } else if (!d.isTop) {
            console.log(`  [Pas le TOP] ${d.word} : cible = ${d.targetScore} pts vs VRAI TOP = ${d.bestWord} (${d.bestScore} pts, écart: -${d.gap} pts)`);
            if (++shown >= 6) break;
        }
    }


    return {
        total: testSet.length,
        successCount,
        topCount,
        topRate,
        avgTimeMs,
        medianTimeMs,
        maxTimeMs,
        avgGapWhenNotTop,
        details
    };
}

const testSet = generateTestSet(30, 20);

console.log('>>> DEBUT DU TEST DE VALIDATION SUR NATURALFLOW EN PRODUCTION <<<');

const resProd = runBenchmark('NaturalFlow (intégré en production)', testSet, (word, rack) => {
    return NaturalFlow.genererSituationNaturelle(word, rack, lexicon, wordPool, {
        profondeurRespiration: 8,
        maxTentatives: 20,
    });
});

console.log('\n=============================================================');
console.log('RÉSULTATS DE VALIDATION EN PRODUCTION');
console.log('=============================================================');
console.log(`Succès génération total       : ${resProd.successCount}/${resProd.total} (${Math.round((resProd.successCount/resProd.total)*100)}%)`);
console.log(`Succès 7 lettres              : ${resProd.details.filter(d => !d.is8 && d.success).length}/30`);
console.log(`Succès 8 lettres (appui/conj) : ${resProd.details.filter(d => d.is8 && d.success).length}/20`);
console.log(`Pureté du TOP (cible == TOP)  : ${resProd.topCount}/${resProd.successCount} (${resProd.topRate}%)`);
console.log(`Écart moyen si pas top        : -${resProd.avgGapWhenNotTop} pts`);
console.log(`Temps moyen calcul            : ${resProd.avgTimeMs} ms`);
console.log(`Temps médian calcul           : ${resProd.medianTimeMs} ms`);
console.log('=============================================================');



