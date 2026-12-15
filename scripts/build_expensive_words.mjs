import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(new URL('../frontend_new/package.json', import.meta.url));
const ts = require('typescript');

const loadTs = async (relPath) =>
  import(
    'data:text/javascript;base64,' +
      Buffer.from(
        ts.transpile(readFileSync(new URL(relPath, import.meta.url), 'utf8'), {
          module: ts.ModuleKind.ESNext,
          target: ts.ScriptTarget.ES2022,
        })
      ).toString('base64')
  );

const { Lexicon } = await loadTs('../frontend_new/src/engine/models/Lexicon.ts');
const { formesConjuguees } = await loadTs('../frontend_new/src/engine/modules/Conjugaisons.ts');

const lexText = readFileSync(new URL('../frontend_new/public/data/lexicon.txt', import.meta.url), 'utf8');
const lexicon = Lexicon.fromFrontCoded(lexText);

// Decode full ODS lexicon
const rawLines = lexText.split(/\r?\n/);
const allWords = [];
let prev = '';
for (let i = 1; i < rawLines.length; i++) {
  const line = rawLines[i].trim();
  if (!line) continue;
  const pref = line.charCodeAt(0) - 48;
  const word = prev.slice(0, pref) + line.slice(1);
  allWords.push(word);
  prev = word;
}
const allSet = new Set(allWords);

// Collect all verbs already in Verbes Club and their conjugated forms (2..7 letters)
const verbs = [
  ...readFileSync(new URL('../frontend_new/src/data/masterVerbsDb.ts', import.meta.url), 'utf8').matchAll(
    /word: "([A-Z]+)"/g
  ),
].map((m) => m[1]);
const verbSet = new Set(verbs);

const conjForms = new Set();
for (const v of verbs) {
  for (const len of [2, 3, 4, 5, 6, 7]) {
    for (const f of formesConjuguees(v, (w) => lexicon.has(w), len)) {
      if (f !== v) conjForms.add(f);
    }
  }
}

const EXP_LETTERS = ['J', 'K', 'Q', 'W', 'X', 'Y', 'Z'];
const EXP_RE = /[JKQWXYZ]/;
const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const POINTS = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 10, L: 1, M: 2,
  N: 1, O: 1, P: 3, Q: 8, R: 1, S: 1, T: 1, U: 1, V: 4, W: 10, X: 10, Y: 10, Z: 10,
};

function wordPoints(word) {
  let sum = 0;
  for (const ch of word) sum += POINTS[ch] || 0;
  return sum;
}

function expensiveLettersIn(word) {
  let out = '';
  for (const ch of EXP_LETTERS) {
    if (word.includes(ch)) out += ch;
  }
  return out;
}

function frontHooks(word) {
  let out = '';
  for (const ch of ALPHA) {
    if (allSet.has(ch + word)) out += ch;
  }
  return out;
}

function backHooks(word) {
  let out = '';
  for (const ch of ALPHA) {
    if (allSet.has(word + ch)) out += ch;
  }
  return out;
}

// Build Palier 1 (2..5 letters) and Palier 2 (6 letters)
const tier1 = [];
const tier2 = [];

for (const L of [2, 3, 4, 5, 6]) {
  const words = allWords
    .filter((w) => w.length === L && EXP_RE.test(w))
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const w of words) {
    if (L >= 4) {
      // Exclude pure verb conjugations & verb infinitives already in Verbes Club
      if (conjForms.has(w) || verbSet.has(w)) continue;
      // Exclude regular +S plurals of an (L-1) expensive-letter word (shown via backHooks +S on base word)
      if (w.endsWith('S') && allSet.has(w.slice(0, -1)) && EXP_RE.test(w.slice(0, -1))) continue;
    }
    if (L <= 5) tier1.push(w);
    else tier2.push(w);
  }
}

const allSelected = [...tier1, ...tier2];
const encoded = allSelected.map((w) => {
  const fh = frontHooks(w);
  const bh = backHooks(w);
  return `${w}|${fh}|${bh}`;
});

const outPath = new URL('../frontend_new/src/data/expensiveWordsDb.ts', import.meta.url);
const content = `// Base de données des mots à lettres chères (J, K, Q, W, X, Y, Z) — générée par scripts/build_expensive_words.mjs
// Source : lexique ODS du jeu (frontend_new/public/data/lexicon.txt).
// Palier 1 « Maître Lettres Chères » : ${tier1.length} mots de 2 à 5 lettres (${Math.ceil(tier1.length / 30)} lots de 30).
// Palier 2 « Panthéon Lettres Chères » : ${tier2.length} mots de 6 lettres (${Math.ceil(tier2.length / 30)} lots de 30).
// Hors conjugaisons verbales et pluriels +S triviaux à partir de 4 lettres (indiqués via les rallonges).

export type ExpensiveLetter = 'J' | 'K' | 'Q' | 'W' | 'X' | 'Y' | 'Z';

export const EXPENSIVE_LETTERS: readonly ExpensiveLetter[] = ['J', 'K', 'Q', 'W', 'X', 'Y', 'Z'] as const;

export const LETTER_POINTS: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 10, L: 1, M: 2,
  N: 1, O: 1, P: 3, Q: 8, R: 1, S: 1, T: 1, U: 1, V: 4, W: 10, X: 10, Y: 10, Z: 10,
};

export interface ExpensiveWordEntry {
  word: string;
  length: number;
  points: number;
  /** Lettres chères distinctes présentes dans le mot (ex. "JZ", "WX"). */
  letters: string;
  /** Rallonges avant (1 lettre) dans l'ODS. */
  frontHooks: string;
  /** Rallonges arrière (1 lettre) dans l'ODS. */
  backHooks: string;
  /** Vrai si ni +S ni +X n'est valide dans l'ODS (pour les mots ne finissant pas déjà par S/X/Z). */
  invariable: boolean;
}

const RAW_ENTRIES: readonly string[] = ${JSON.stringify(encoded)};

function computePoints(word: string): number {
  let sum = 0;
  for (let i = 0; i < word.length; i++) sum += LETTER_POINTS[word[i]] || 0;
  return sum;
}

function extractExpensiveLetters(word: string): string {
  let out = '';
  for (const ch of EXPENSIVE_LETTERS) {
    if (word.includes(ch)) out += ch;
  }
  return out;
}

export const EXPENSIVE_WORDS_DB: ExpensiveWordEntry[] = RAW_ENTRIES.map((raw) => {
  const [word, frontHooks, backHooks] = raw.split('|');
  const endsInv = word.endsWith('S') || word.endsWith('X') || word.endsWith('Z');
  const takesPlural = backHooks.includes('S') || backHooks.includes('X');
  return {
    word,
    length: word.length,
    points: computePoints(word),
    letters: extractExpensiveLetters(word),
    frontHooks: frontHooks || '',
    backHooks: backHooks || '',
    invariable: !endsInv && !takesPlural,
  };
});

export const BATCH_SIZE = 30;
export const TOTAL_EXPENSIVE_WORDS = EXPENSIVE_WORDS_DB.length;

// Palier 1 « Maître Lettres Chères » : mots de 2 à 5 lettres
export const MASTER_TIER_WORDS = ${tier1.length};
export const MASTER_TIER_BATCHES = Math.ceil(MASTER_TIER_WORDS / BATCH_SIZE);

// Palier 2 « Panthéon Lettres Chères » : mots de 6 lettres
export const ELITE_TIER_WORDS = TOTAL_EXPENSIVE_WORDS - MASTER_TIER_WORDS;
export const ELITE_TIER_BATCHES = Math.ceil(ELITE_TIER_WORDS / BATCH_SIZE);
export const TOTAL_BATCHES = MASTER_TIER_BATCHES + ELITE_TIER_BATCHES;

export function isEliteBatch(batchIndex: number): boolean {
  return batchIndex >= MASTER_TIER_BATCHES;
}

export const EXPENSIVE_WORD_MAP: Record<string, ExpensiveWordEntry> = {};
EXPENSIVE_WORDS_DB.forEach((entry) => {
  EXPENSIVE_WORD_MAP[entry.word] = entry;
});

export function normalizeStr(str: string): string {
  return str.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toUpperCase();
}

export function getAnagramRack(word: string): string {
  return normalizeStr(word).split('').sort().join('');
}

export const EXPENSIVE_ANAGRAM_MAP: Record<string, ExpensiveWordEntry[]> = {};
EXPENSIVE_WORDS_DB.forEach((entry) => {
  const rack = getAnagramRack(entry.word);
  if (!EXPENSIVE_ANAGRAM_MAP[rack]) {
    EXPENSIVE_ANAGRAM_MAP[rack] = [];
  }
  EXPENSIVE_ANAGRAM_MAP[rack].push(entry);
});

/** Un lot incomplet en fin de palier est complété en reprenant le début de ce même palier. */
export function getExpensiveBatchWords(batchIndex: number): ExpensiveWordEntry[] {
  const elite = isEliteBatch(batchIndex);
  const offset = elite ? MASTER_TIER_WORDS : 0;
  const size = elite ? ELITE_TIER_WORDS : MASTER_TIER_WORDS;
  const localBatch = elite ? batchIndex - MASTER_TIER_BATCHES : batchIndex;
  const start = (localBatch * BATCH_SIZE) % size;
  const out: ExpensiveWordEntry[] = [];
  for (let i = 0; i < BATCH_SIZE; i++) {
    out.push(EXPENSIVE_WORDS_DB[offset + ((start + i) % size)]);
  }
  return out;
}

export function getExpensiveWordsForBatch(batchNumber: number): ExpensiveWordEntry[] {
  return getExpensiveBatchWords(batchNumber - 1);
}

export function shuffleArray<T>(arr: T[]): T[] {
  return [...arr].sort(() => Math.random() - 0.5);
}

export function buildTrainingSequence(words: string[]): string[] {
  return shuffleArray(words).concat(shuffleArray(words));
}

export function countMasterValidated(validatedBatches?: number[]): number {
  if (!validatedBatches) return 0;
  return validatedBatches.filter((b) => b >= 1 && b <= MASTER_TIER_BATCHES).length;
}

export function isPantheonUnlocked(validatedBatches?: number[]): boolean {
  return countMasterValidated(validatedBatches) >= MASTER_TIER_BATCHES;
}

export function clampBatchIndex(target: number, pantheonUnlocked: boolean): number {
  const max = pantheonUnlocked ? TOTAL_BATCHES - 1 : MASTER_TIER_BATCHES - 1;
  return Math.max(0, Math.min(max, target));
}
`;

writeFileSync(outPath, content, 'utf8');
console.log(`Generated expensiveWordsDb.ts: Tier 1 = ${tier1.length} words (${Math.ceil(tier1.length / 30)} batches), Tier 2 = ${tier2.length} words (${Math.ceil(tier2.length / 30)} batches), Total = ${allSelected.length} words.`);
