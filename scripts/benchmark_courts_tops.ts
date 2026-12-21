// Banc du Training « 4 et 5 lettres » : quelle part des mots donne une grille dont le mot est le vrai top ?
// Usage (depuis frontend_new) : LOT=1 node -e "require('jiti')(process.cwd()+'/x.js')('../scripts/benchmark_courts_tops.ts')"
import fs from 'fs';
import path from 'path';
const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { COURTS_BRUT } = jiti('../frontend_new/src/data/motsCourtsDb.ts');

const lex = Lexicon.fromFrontCoded(fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8'));
const pool = new WordPool(lex);
const lot = Number(process.env.LOT || 1);
const fiches: string[][] = COURTS_BRUT.split('\n').slice((lot - 1) * 30, lot * 30).map((l: string) => l.split(' ').map((m: string) => m.split('|')[0]));
const temps: number[] = []; const echecs: string[] = [];
for (const f of fiches) {
    const mot = f[Math.floor(Math.random() * f.length)];
    const t0 = performance.now();
    const s = NaturalFlow.genererSituationNaturelle(mot, [...mot].sort(), lex, pool);
    temps.push(performance.now() - t0);
    if (!s) echecs.push(mot);
}
temps.sort((a, b) => a - b);
console.log(`lot ${lot} : ${fiches.length - echecs.length}/${fiches.length} grilles, mediane ${temps[temps.length >> 1].toFixed(0)} ms, pire ${temps[temps.length - 1].toFixed(0)} ms ; echecs ${echecs.join(' ')}`);
