import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { Lexicon } from '../src/engine/models/Lexicon';
import { MoveChecker, type PlacedTile } from '../src/engine/services/MoveChecker';
import { formesConjuguees } from '../src/engine/modules/Conjugaisons';

const lexicon = Lexicon.fromFrontCoded(readFileSync('public/data/lexicon.txt', 'utf8'));

function tiles(word: string, row: number, col: number, vertical = false): PlacedTile[] {
    return [...word].map((char, index) => ({
        char,
        row: row + (vertical ? index : 0),
        col: col + (vertical ? 0 : index),
    }));
}

test('GENRIEZ is playable and is a seven-letter conjugation of GENRER', () => {
    const checker = new MoveChecker(lexicon, tiles('FRAI', 11, 0));
    expect(checker.check(tiles('GENRIEZ', 6, 4, true))).toMatchObject({
        legal: true, tilesUsed: 7, wordsFormed: ['GENRIEZ', 'FRAIE'], score: 92,
    });
    expect(formesConjuguees('GENRER', word => lexicon.has(word), 7)).toContain('GENRIEZ');
});

test('the best scrabble includes other words and letters already on the board', () => {
    const rows = [
        'S',
        'A.H...G',
        'N.E.C.REDON',
        'SURIRAIT',
        '..B.A.G',
        '..A.C.OVE',
        'MUSC.PUE',
        '...U...X',
        '...V...O',
        '...A...N',
        '.......S',
    ];
    const initialTiles = rows.flatMap((line, row) => tiles(line, row, 0).filter(tile => tile.char !== '.'));
    const checker = new MoveChecker(lexicon, initialTiles);
    const rack = [...'AEIRRST'];
    expect(checker.check(tiles('SERTIRA', 5, 9, true))).toMatchObject({
        legal: true, wordsFormed: ['SERTIRA', 'OVES'], score: 70,
    });
    const target = checker.findPlacements('SERTIRA', rack).find(move => move.tilesUsed === 7);
    const top = checker.findBestFullRackMove(rack);
    expect(target?.score).toBe(73);
    expect(top).toMatchObject({ word: 'TRISSERA', score: 92, row: 10, col: 3, direction: 'H', tilesUsed: 7 });
    const placed = tiles('TRISSERA', 10, 3).filter(tile => tile.col !== 7);
    expect(checker.check(placed)).toMatchObject({ legal: true, score: 92, tilesUsed: 7 });
});

test('RADIEES scores its three legal cross-words with their premiums', () => {
    const checker = new MoveChecker(lexicon, tiles('CHOMAMES', 5, 13, true));
    expect(checker.check(tiles('RADIEES', 1, 14, true))).toMatchObject({
        legal: true, wordsFormed: ['RADIEES', 'CE', 'HE', 'OS'], score: 95, tilesUsed: 7,
    });
});
