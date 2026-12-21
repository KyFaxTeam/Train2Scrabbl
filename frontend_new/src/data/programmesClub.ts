/**
 * Les programmes du club joues dans la meme page (ClubExpensivePage) : memes lots de 30,
 * meme certification 30/30, memes Betes Noires. Seuls changent les mots et quelques textes.
 */
import {
  EXPENSIVE_ANAGRAM_MAP, EXPENSIVE_WORDS_DB, ELITE_TIER_BATCHES, ELITE_TIER_WORDS,
  MASTER_TIER_BATCHES, MASTER_TIER_WORDS, getAnagramRack, getExpensiveBatchWords,
} from './expensiveWordsDb';
import { LONGS_BRUT, SEPT_BRUT } from './grandsScrabblesDb';
import { COURTS_BRUT, FICHES_COURTES_A_APPRENDRE, LOTS_COURTS_MAITRE } from './motsCourtsDb';
import { firebaseCourtsService, firebaseExpensiveService, firebaseLongsService, firebaseSeptService } from '../services/firebaseExpensiveService';

export type CleProgramme = 'cheres' | 'sept' | 'longs' | 'courts';

/** Une fiche du lot. `word` l'identifie (Betes Noires, reprise de partie). */
export interface FicheClub {
  word: string;
  length: number;
  points: number;
  frontHooks: string;
  backHooks: string;
  invariable: boolean;
  letters: string;
  /** Scrabbles : tous les mots admis pour ce tirage, `word` en tete. */
  mots?: string[];
  /** Rallonge : mot deja pose sur la grille. */
  base?: string;
  /** 4 et 5 lettres : pour chaque mot du tirage, les lettres qui le rallongent devant et derriere. */
  rallonges?: Record<string, { avant: string; arriere: string }>;
}

export interface ProgrammeClub {
  cle: CleProgramme;
  service: typeof firebaseExpensiveService;
  fiches: FicheClub[];
  fiche: (word: string) => FicheClub | undefined;
  lotsMaitre: number;
  lotsElite: number;
  fichesMaitre: number;
  fichesElite: number;
  lot: (index: number) => FicheClub[];
  /** Les mots acceptes pour ce tirage. */
  solutions: (word: string) => string[];
  /** Vrai : toutes les anagrammes sont exigees. Faux : un scrabble suffit, comme en partie. */
  toutesExigees: boolean;
  secondes: number;
  /** Secondes en plus par anagramme a retrouver au-dela de la premiere. */
  secondesParMot?: number;
  plateau: string;
  longueurs: number[];
  textes: {
    marque: string;
    sousTitre: string;
    nom: string;
    titreLot: string;
    titreElite: string;
    descriptionLot: string;
    elite: string;
    palier1: string;
    unite: string;
    jauge: string;
    saisie: string;
    recherche: string;
    modal: string;
  };
}

const parIndex = (fiches: FicheClub[]) => {
  const carte = new Map(fiches.map((f) => [f.word, f]));
  return (word: string) => carte.get(word);
};

const VALEURS: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 10, L: 1, M: 2,
  N: 1, O: 1, P: 3, Q: 8, R: 1, S: 1, T: 1, U: 1, V: 4, W: 10, X: 10, Y: 10, Z: 10,
};

const lire = (brut: string): FicheClub[] => brut.split('\n').map((ligne) => {
  const [a, b] = ligne.split(':');
  const mots = (b ?? a).split(' ');
  return {
    word: mots[0], mots, base: b ? a : undefined, length: mots[0].length,
    points: [...mots[0]].reduce((s, c) => s + VALEURS[c], 0),
    frontHooks: '', backHooks: '', invariable: false, letters: '',
  };
});

const SEPT = lire(SEPT_BRUT);
const LONGS = lire(LONGS_BRUT);
const enLots = (fiches: FicheClub[]) => (i: number) => fiches.slice(i * 30, i * 30 + 30);
/** 4 et 5 lettres : `MOT|avant|arriere`, toutes les anagrammes du tirage sur la ligne. */
const COURTS: FicheClub[] = COURTS_BRUT.split('\n').map((ligne) => {
  const mots = ligne.split(' ').map((m) => m.split('|'));
  const word = mots[0][0];
  return {
    word, mots: mots.map(([m]) => m), length: word.length,
    points: [...word].reduce((s, c) => s + VALEURS[c], 0),
    frontHooks: '', backHooks: '', invariable: false, letters: '',
    rallonges: Object.fromEntries(mots.map(([m, avant, arriere]) => [m, { avant, arriere }])),
  };
});
const LOTS_COURTS = Math.ceil(COURTS.length / 30);
/** Le dernier lot, incomplet, reprend le debut du palier 2 : un lot fait toujours 30 tirages. */
const lotCourt = (i: number) => {
  const lot = COURTS.slice(i * 30, i * 30 + 30);
  return i < LOTS_COURTS && lot.length < 30
    ? [...lot, ...COURTS.slice(LOTS_COURTS_MAITRE * 30, LOTS_COURTS_MAITRE * 30 + 30 - lot.length)]
    : lot;
};
const ficheCourte = parIndex(COURTS);
/** Premier lot (1 = le premier) fait uniquement de mots courants. */
export const LOT_DES_COURANTS = Math.ceil(FICHES_COURTES_A_APPRENDRE / 30) + 1;

const ficheSept = parIndex(SEPT);
const ficheLongs = parIndex(LONGS);

export const PROGRAMMES: Record<CleProgramme, ProgrammeClub> = {
  cheres: {
    cle: 'cheres',
    service: firebaseExpensiveService,
    fiches: EXPENSIVE_WORDS_DB,
    fiche: parIndex(EXPENSIVE_WORDS_DB),
    lotsMaitre: MASTER_TIER_BATCHES,
    lotsElite: ELITE_TIER_BATCHES,
    fichesMaitre: MASTER_TIER_WORDS,
    fichesElite: ELITE_TIER_WORDS,
    lot: getExpensiveBatchWords,
    solutions: (word) => (EXPENSIVE_ANAGRAM_MAP[getAnagramRack(word)] || []).map((m) => m.word),
    toutesExigees: true,
    secondes: 18,
    plateau: '/cheres?vue=plateau',
    longueurs: [2, 3, 4, 5, 6],
    textes: {
      marque: 'CHÈRES',
      sousTitre: 'J · K · Q · W · X · Y · Z — Racines 2 à 6 lettres',
      nom: 'Lettres Chères',
      titreLot: 'Programme de 30 mots Lettres Chères',
      titreElite: 'Lot bonus : 30 mots de 6 lettres',
      descriptionLot: 'Révisez le lot, consolidez vos réflexes d’anagramme, puis passez la Certification officielle du lot.',
      elite: '6 lettres',
      palier1: '2–5 lettres',
      unite: 'mot',
      jauge: 'Mots uniques de 2 à 5 lettres (J, K, Q, W, X, Y, Z) conquis par le Club Faizers.',
      saisie: 'Un mot à lettre chère…',
      recherche: 'Rechercher un mot ou un tirage (ex. WAX, AJK, FJORD)…',
      modal: 'Lettres Chères',
    },
  },
  sept: {
    cle: 'sept',
    service: firebaseSeptService,
    fiches: SEPT,
    fiche: ficheSept,
    lotsMaitre: 40,
    lotsElite: 60,
    fichesMaitre: 1200,
    fichesElite: 1800,
    lot: enLots(SEPT),
    solutions: (word) => ficheSept(word)?.mots ?? [],
    toutesExigees: false,
    secondes: 25,
    plateau: '/scrabbles?vue=plateau',
    longueurs: [],
    textes: {
      marque: '7 LETTRES',
      sousTitre: 'Les tirages les plus probables et tous leurs scrabbles',
      nom: 'Scrabbles de 7',
      titreLot: 'Programme de 30 tirages de 7 lettres',
      titreElite: 'Lot bonus : 30 tirages plus rares',
      descriptionLot: 'Apprenez tous les scrabbles de chaque tirage, puis passez la Certification du lot : un scrabble trouvé par tirage, comme en partie.',
      elite: 'tirages plus rares',
      palier1: 'tirages les plus probables',
      unite: 'tirage',
      jauge: 'Tirages de 7 lettres du palier 1 conquis par le Club Faizers.',
      saisie: 'Un scrabble…',
      recherche: 'Rechercher un mot ou un tirage (ex. RETINAS, AEINRST)…',
      modal: 'Scrabbles',
    },
  },
  longs: {
    cle: 'longs',
    service: firebaseLongsService,
    fiches: LONGS,
    fiche: ficheLongs,
    lotsMaitre: 40,
    lotsElite: 10,
    fichesMaitre: 1200,
    fichesElite: 300,
    lot: enLots(LONGS),
    solutions: (word) => ficheLongs(word)?.mots ?? [],
    toutesExigees: false,
    secondes: 40,
    plateau: '/scrabbles/8?vue=plateau',
    longueurs: [8, 9, 10, 11, 12, 13, 14, 15],
    textes: {
      marque: '8 ET +',
      sousTitre: 'Tes 7 lettres + ce qui est déjà posé : raccords et rallonges',
      nom: 'Scrabbles de 8 et +',
      titreLot: 'Programme de 30 scrabbles de 8 lettres et +',
      titreElite: 'Lot bonus : 30 scrabbles plus rares',
      descriptionLot: '18 mots de 8 lettres (une lettre déjà posée) et 12 rallonges d’un mot déjà posé. Apprenez-les, puis passez la Certification du lot.',
      elite: 'scrabbles plus rares',
      palier1: 'scrabbles les plus probables',
      unite: 'scrabble',
      jauge: 'Scrabbles de 8 lettres et + du palier 1 conquis par le Club Faizers.',
      saisie: 'Le mot entier…',
      recherche: 'Rechercher un mot, un tirage ou une base (ex. REMPLACEMENT, PLACE)…',
      modal: 'Scrabbles',
    },
  },
  courts: {
    cle: 'courts',
    service: firebaseCourtsService,
    fiches: COURTS,
    fiche: ficheCourte,
    lotsMaitre: LOTS_COURTS_MAITRE,
    lotsElite: LOTS_COURTS - LOTS_COURTS_MAITRE,
    fichesMaitre: LOTS_COURTS_MAITRE * 30,
    fichesElite: COURTS.length - LOTS_COURTS_MAITRE * 30,
    lot: lotCourt,
    solutions: (word) => ficheCourte(word)?.mots ?? [],
    toutesExigees: true,
    secondes: 18,
    secondesParMot: 8,
    plateau: '/courts?vue=plateau',
    longueurs: [4, 5],
    textes: {
      marque: '4-5 L',
      sousTitre: 'Les mots courts qui font les bons coups, du plus utile au moins utile',
      nom: '4 et 5 lettres',
      titreLot: 'Programme de 30 tirages de 4 et 5 lettres',
      titreElite: 'Lot bonus : 30 tirages moins utiles',
      descriptionLot: 'Apprenez les mots du lot, puis passez la Certification : toutes les anagrammes de chaque tirage. 30/30 pour valider le lot.',
      elite: 'mots moins utiles, puis mots courants',
      palier1: 'les plus utiles',
      unite: 'tirage',
      jauge: 'Tirages de 4 et 5 lettres du palier 1 conquis par le Club Faizers.',
      saisie: 'Ton mot…',
      recherche: 'Rechercher un mot ou un tirage (ex. LEHM, EHLM)…',
      modal: '4 et 5 lettres',
    },
  },
};

/** Les lettres de `mot` moins celles de `pose` : ce qu'il faut avoir au chevalet. */
export function resteAuChevalet(mot: string, pose: string): string {
  const lettres = [...mot];
  for (const c of pose) lettres.splice(lettres.indexOf(c), 1);
  return lettres.sort().join('');
}

/**
 * Ce qui est deja sur la grille. Pour un mot de 8 lettres, la lettre change a chaque
 * passage : en partie, on ne choisit pas celle qui traine.
 */
export function lettresPosees(fiche: FicheClub | undefined): string {
  if (!fiche?.mots) return '';
  if (fiche.base) return fiche.base;
  return fiche.length === 8 ? fiche.word[Math.floor(Math.random() * 8)] : '';
}

/**
 * Les fiches a rejouer sur plateau : lots valides et lot en cours du joueur, lus dans la
 * copie que la page du programme garde sur l'appareil. Sans compte, le lot 1.
 */
export function fichesApprises(cle: 'sept' | 'longs' | 'courts', combien: number): FicheClub[] {
  const p = PROGRAMMES[cle];
  const lots = new Set<number>();
  try {
    const slug = p.service.slugify(localStorage.getItem('faizers_verb_user') || '');
    const profil = JSON.parse(localStorage.getItem(p.service.cleLocale(slug)) || 'null');
    for (const n of profil?.validatedBatches ?? []) lots.add(n - 1);
    lots.add(profil?.currentBatch ?? 0);
  } catch {
    lots.add(0);
  }
  const fiches = [...lots].flatMap((i) => p.lot(i));
  for (let i = fiches.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [fiches[i], fiches[j]] = [fiches[j], fiches[i]];
  }
  return fiches.slice(0, combien);
}
