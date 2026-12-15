import type { Lexicon } from '../models/Lexicon';

const trier = (lettres: string) => [...lettres].sort().join('');

/** Les mots de huit lettres que chaque tirage de sept forme avec une lettre de plus, par lettre. */
export function extensionsDesTirages(tirages: string[], lexicon: Lexicon): Record<string, { lettre: string; mots: string[] }[]> {
    const cherches = new Map<string, string[]>();
    for (const tirage of tirages) {
        for (const lettre of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') cherches.set(trier(tirage + lettre), []);
    }
    for (const mot of lexicon.wordsByLength(8, 8)) cherches.get(trier(mot))?.push(mot);

    const resultat: Record<string, { lettre: string; mots: string[] }[]> = {};
    for (const tirage of tirages) {
        resultat[tirage] = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
            .map(lettre => ({ lettre, mots: cherches.get(trier(tirage + lettre))! }))
            .filter(e => e.mots.length > 0);
    }
    return resultat;
}
