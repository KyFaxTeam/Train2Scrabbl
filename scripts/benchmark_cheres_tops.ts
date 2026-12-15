// Banc du mode Lettres cheres : pour des mots du programme, un plateau ou le mot est le VRAI top ?
// Usage (depuis frontend_new) : N=30 node -e "require('jiti')(process.cwd()+'/x.js')('../scripts/benchmark_cheres_tops.ts')"
import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { MoveChecker } = jiti('../frontend_new/src/engine/services/MoveChecker.ts');
const { EXPENSIVE_WORDS_DB } = jiti('../frontend_new/src/data/expensiveWordsDb.ts');

const lex = Lexicon.fromFrontCoded(fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8'));
const pool = new WordPool(lex);
const n = Number(process.env.N || 30);
const words = [...EXPENSIVE_WORDS_DB].sort(() => Math.random() - 0.5).slice(0, n).map((e: any) => e.word);

let ok = 0; const times: number[] = [];
for (const w of words) {
    const t0 = performance.now();
    const s = NaturalFlow.genererSituationNaturelle(w, [...w].sort(), lex, pool, {
        profondeurRespiration: 8, distributionMots: { court: 0.5, moyen: 0.35, long: 0.15 }, maxTentatives: 15,
    });
    const dt = performance.now() - t0; times.push(dt);
    if (!s) { console.log(`${w.padEnd(7)} ECHEC ${dt.toFixed(0)} ms`); continue; }
    const top = MoveChecker.fromGrid(lex, s.grille).findBestMove(s.tirage);
    const vrai = top && s.meilleurScore >= top.score;
    if (vrai) ok++;
    console.log(`${w.padEnd(7)} ${s.tirage.join('')} ${s.meilleurScore} pts (top ${top?.word} ${top?.score}) ${vrai ? 'OK' : 'PAS TOP'} essais=${s.metadata.tentatives} ${dt.toFixed(0)} ms`);
}
times.sort((a, b) => a - b);
console.log(`top garanti ${ok}/${n} ; mediane ${times[n >> 1].toFixed(0)} ms ; p90 ${times[Math.floor(n * 0.9)].toFixed(0)} ms`);
