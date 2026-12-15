// Banc des scrabbles de 8 lettres et plus : la grille se construit-elle, est-elle propre, et le mot est-il le top ?
// Usage (depuis frontend_new) : N=60 node -e "require('jiti')(process.cwd()+'/x.js')('../scripts/benchmark_longs.ts')"
import fs from 'fs';
import path from 'path';
import { performance } from 'perf_hooks';
const jiti = require('../frontend_new/node_modules/jiti')(path.resolve(__filename));
const { Lexicon } = jiti('../frontend_new/src/engine/models/Lexicon.ts');
const { WordPool } = jiti('../frontend_new/src/engine/services/WordPool.ts');
const { NaturalFlow } = jiti('../frontend_new/src/engine/modules/NaturalFlow.ts');
const { MoveChecker } = jiti('../frontend_new/src/engine/services/MoveChecker.ts');
const { LONGS_BRUT } = jiti('../frontend_new/src/data/grandsScrabblesDb.ts');

const lex = Lexicon.fromFrontCoded(fs.readFileSync(path.resolve(__dirname, '../frontend_new/public/data/lexicon.txt'), 'utf-8'));
const pool = new WordPool(lex);
const n = Number(process.env.N || 60);
const toutes = LONGS_BRUT.split('\n').map((l: string) => {
    const [a, b] = l.split(':'); const mots = (b ?? a).split(' ');
    return { id: l, mots, base: b ? a : undefined, longueur: mots[0].length };
});
const resteAuChevalet = (mot: string, pose: string) => { const l = [...mot]; for (const c of pose) l.splice(l.indexOf(c), 1); return l.sort().join(''); };

// Toutes les fiches : mots admis, sept lettres au chevalet, base contenue
let fausses = 0;
for (const f of toutes) for (const m of f.mots) {
    if (!lex.has(m) || (f.base && (!lex.has(f.base) || !m.includes(f.base))) || resteAuChevalet(m, f.base ?? m[0]).length !== 7) { fausses++; console.log('FICHE FAUSSE', f); }
}

const bilan: Record<string, { n: number; ok: number; top: number; sale: number; ms: number[] }> = {};
for (const f of [...toutes].sort(() => Math.random() - 0.5).slice(0, n) as any[]) {
    const b = (bilan[f.longueur] ??= { n: 0, ok: 0, top: 0, sale: 0, ms: [] });
    b.n++;
    const mot = f.mots[0];
    const t0 = performance.now();
    const s = NaturalFlow.genererSituationNaturelle(mot, [...resteAuChevalet(mot, f.base ?? mot[Math.floor(Math.random() * 8)])], lex, pool, {
        profondeurRespiration: 8, distributionMots: { court: 0.5, moyen: 0.35, long: 0.15 }, maxTentatives: 15,
    }, f.base);
    b.ms.push(performance.now() - t0);
    if (!s) { console.log('ECHEC', f.id); continue; }
    b.ok++;
    if (NaturalFlow.motsLisibles(s.grille).some((m: string) => !lex.has(m)) || !s.grille[7][7]) b.sale++;
    const top = MoveChecker.fromGrid(lex, s.grille).findBestMove(s.tirage);
    if (s.meilleurScore >= top.score) b.top++;
    else console.log(`PAS TOP ${mot} ${s.meilleurScore} < ${top.word} ${top.score}`);
}
console.log('fiches fausses', fausses);
for (const [l, b] of Object.entries(bilan)) {
    b.ms.sort((x, y) => x - y);
    console.log(`${l} lettres : ${b.ok}/${b.n} grilles, ${b.top} tops, ${b.sale} sales, mediane ${b.ms[b.ms.length >> 1].toFixed(0)} ms, max ${b.ms[b.ms.length - 1].toFixed(0)} ms`);
}
