import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { Lexicon } from '../src/engine/models/Lexicon';
import { WordPool } from '../src/engine/services/WordPool';
import { MoveChecker, type PlacedTile } from '../src/engine/services/MoveChecker';
import { NaturalFlow } from '../src/engine/modules/NaturalFlow';

/**
 * Mode Lettres cheres : le mot a lettre chere doit etre le VRAI top de la
 * grille, et le chevalet doit ressembler a une partie (pas ACCCGUX).
 */
const lexicon = Lexicon.fromFrontCoded(readFileSync('public/data/lexicon.txt', 'utf8'));
const pool = new WordPool(lexicon);

function tiles(word: string, row: number, col: number, vertical = false): PlacedTile[] {
    return [...word].map((char, index) => ({
        char,
        row: row + (vertical ? index : 0),
        col: col + (vertical ? 0 : index),
    }));
}

test.describe.configure({ mode: 'serial' });

test('findBestMove is never beaten by a hand-made move', () => {
    const checker = new MoveChecker(lexicon, [...tiles('MAIS', 6, 3), ...tiles('OUI', 4, 6, true)]);
    const best = checker.findBestMove(['X', 'E', 'T', 'R', 'U', 'N', 'O']);
    expect(best).not.toBeNull();
    // Le meilleur coup bat ou egale n'importe quel coup a la main
    const manual = checker.check(tiles('EX', 5, 4));
    if (manual.legal) expect(best!.score).toBeGreaterThanOrEqual(manual.score!);
});

test('findBestMove matches an exhaustive search on generated boards', () => {
    test.setTimeout(240_000);
    const BAG = 'AAAAAAAAABBCCDDDEEEEEEEEEEEEEEEFFGGHHIIIIIIIIJKLLLLLMMMNNNNNNOOOOOOPPQRRRRRRSSSSSSTTTTTTUUUUUUVVWXYZ';
    const words = lexicon.wordsByLength(2, 15);
    let checked = 0;
    for (const cible of ['KA', 'ZOO', 'QUAI']) {
        const s = NaturalFlow.genererSituationNaturelle(cible, [...cible].sort(), lexicon, pool);
        if (!s) continue;
        const checker = MoveChecker.fromGrid(lexicon, s.grille);
        const rack = Array.from({ length: 7 }, (_, i) => BAG[(i * 37 + cible.length * 11) % BAG.length]);
        const fast = checker.findBestMove(rack);
        let ref = 0;
        for (const w of words) {
            const p = checker.findPlacements(w, rack)[0];
            if (p && p.score > ref) ref = p.score;
        }
        expect(fast?.score ?? 0).toBe(ref);
        checked++;
    }
    expect(checked).toBeGreaterThan(0);
});

test('realistic racks: seven letters, 2 to 4 vowels, never three of a kind', () => {
    for (let i = 0; i < 300; i++) {
        const rack = NaturalFlow.chevaletRealiste(['KA', 'ZOO', 'QUAI', 'JUDOKA', 'WU'][i % 5])!;
        expect(rack).toHaveLength(7);
        const vowels = rack.filter(c => 'AEIOUY'.includes(c)).length;
        expect(vowels).toBeGreaterThanOrEqual(2);
        expect(vowels).toBeLessThanOrEqual(4);
        const counts = new Map<string, number>();
        for (const c of rack) counts.set(c, (counts.get(c) ?? 0) + 1);
        for (const [c, n] of counts) {
            // Les doublons du mot cible (ZOO) peuvent faire deux ; l'appoint n'en ajoute pas un troisieme
            expect(n, `${rack.join('')} : ${c}`).toBeLessThanOrEqual(2);
        }
    }
});

test('generated exercises: the costly-letter word is the true top of the grid', () => {
    test.setTimeout(120_000);
    for (const cible of ['KAPOK', 'QI', 'JAZZ', 'WHIG', 'LYNX', 'ZEBU']) {
        const s = NaturalFlow.genererSituationNaturelle(cible, [...cible].sort(), lexicon, pool, {
            profondeurRespiration: 8, distributionMots: { court: 0.5, moyen: 0.35, long: 0.15 }, maxTentatives: 15,
        });
        if (!s) continue; // un mot sans plateau est saute par le lot, jamais servi faux
        expect(s.tirage).toHaveLength(7);
        const top = MoveChecker.fromGrid(lexicon, s.grille).findBestMove(s.tirage);
        expect(s.meilleurScore, `${cible} / ${s.tirage.join('')}`).toBe(top!.score);
    }
});

test('grille et chevalet sortent du meme sac : jamais deux Y ni trois C', () => {
    test.setTimeout(120_000);
    const SAC = 'AAAAAAAAABBCCDDDEEEEEEEEEEEEEEEFFGGHHIIIIIIIIJKLLLLLMMMNNNNNNOOOOOOPPQRRRRRRSSSSSSTTTTTTUUUUUUVVWXYZ';
    const combien = (lettres: string[], l: string) => lettres.filter(c => c === l).length;
    let grilles = 0;
    // 7 lettres, 8 lettres (une deja posee), rallonge, lettres cheres ; KAYAK demande lui-meme deux K
    for (const [cible, tirage, base] of [
        ['CROYANT', 'ACNORTY'], ['PHYSIQUE', 'EHIPQSU'], ['REMPLACEMENT', 'EEMMNRT', 'PLACE'], ['YEUX', 'EUXY'], ['KAYAK', 'AAKKY'],
    ] as const) {
        for (let i = 0; i < 15; i++) {
            const s = NaturalFlow.genererSituationNaturelle(cible, [...tirage], lexicon, pool, undefined, base);
            if (!s) continue;
            grilles++;
            const lettres = [...s.grille.flat().filter((c): c is string => c !== null), ...s.tirage];
            for (const l of new Set(lettres)) {
                const max = Math.max(combien([...SAC], l), combien([...cible], l));
                expect(combien(lettres, l), `${cible} : ${l}`).toBeLessThanOrEqual(max);
            }
        }
    }
    expect(grilles).toBeGreaterThan(40);
});
