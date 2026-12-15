import type { DictionaryCategory, DrawEntry } from '../types/dictionary';
import { loadDictionary } from './loadDictionary';
import {
    enrichAllEntries,
    buildArenaIndexes,
    getEntriesByWorld,
    getEntriesByPremiumLetter,
    getEntriesByVowelCount,
    getEntriesByPremiumAndVowel,
    getEntriesByVowelAndFirstLetter,
    getEntriesByAffixFamily,
    getMorphologyFamily,
    getTopProbabilityEntries,
    getSubcategories,
    getArenaStats,
    isArenaInitialized
} from './arenaService';

// Cache and indexes
let dictionaryPromise: Promise<DictionaryCategory[]> | null = null;
let drawIndex: Map<string, { category: DictionaryCategory; entry: DrawEntry }> = new Map();
let isIndexed = false;

const buildIndexes = (categories: DictionaryCategory[]) => {
    if (isIndexed) return;

    for (const cat of categories) {
        // Build draw index for exact lookups
        for (const entry of cat.entries) {
            drawIndex.set(entry.draw, { category: cat, entry });
        }
    }

    // Enrichir les entrées avec les tags et construire les index Arena
    enrichAllEntries(categories);
    buildArenaIndexes(categories);

    isIndexed = true;
};

export const getDictionary = async (): Promise<DictionaryCategory[]> => {
    if (!dictionaryPromise) {
        dictionaryPromise = loadDictionary().then(cats => {
            buildIndexes(cats);
            return cats;
        });
    }
    return dictionaryPromise;
};

// ============================================================================
// API ARENA - Réexport des fonctions de navigation par Mondes
// ============================================================================

export {
    getEntriesByWorld,
    getEntriesByPremiumLetter,
    getEntriesByVowelCount,
    getEntriesByPremiumAndVowel,
    getEntriesByVowelAndFirstLetter,
    getEntriesByAffixFamily,
    getMorphologyFamily,
    getTopProbabilityEntries,
    getSubcategories,
    getArenaStats,
    isArenaInitialized
};

export const getEntryById = (entryId: string): DrawEntry | null => {
    // Search through all indexed entries
    for (const { entry } of drawIndex.values()) {
        if (entry.id === entryId) {
            return entry;
        }
    }
    return null;
};


