import {
  firebaseExpensiveService,
  type PlayerExpensiveProfile,
  type WordStat,
  type WordStatsTree,
} from './firebaseExpensiveService';
import {
  getExpensiveBatchWords,
  MASTER_TIER_BATCHES,
  TOTAL_BATCHES,
  EXPENSIVE_WORD_MAP,
} from '../data/expensiveWordsDb';
import { pseudoCourant } from './verbTargetsService';

export type ExpensiveSource = 'cheres-perso' | 'cheres-club' | 'cheres-lent' | 'cheres-lot';

export interface ExpensiveCandidate {
  word: string;
  source: ExpensiveSource;
  raison: string;
}

const TROIS_JOURS = 3 * 24 * 3600 * 1000;
const SEUIL_LENT = 8;

type Cumul = { a: number; f: number; w: number; t: number };
const vide = (): Cumul => ({ a: 0, f: 0, w: 0, t: 0 });

function ajouter(total: Cumul, s?: WordStat) {
  if (!s) return;
  total.a += s.a || 0;
  total.f += s.f || 0;
  total.w += s.w || 0;
  total.t += s.t || 0;
}

function melanger<T>(t: T[]): T[] {
  for (let i = t.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [t[i], t[j]] = [t[j], t[i]];
  }
  return t;
}

function lotEnCours(profil: PlayerExpensiveProfile): number {
  const valides = profil.validatedBatches || [];
  const haut = Math.max(profil.currentBatch || 0, ...valides, 0);
  const plafond =
    valides.filter((n) => n <= MASTER_TIER_BATCHES).length >= MASTER_TIER_BATCHES
      ? TOTAL_BATCHES
      : MASTER_TIER_BATCHES;
  return Math.min(haut + 1, plafond);
}

/**
 * Sélectionne les mots à lettres chères pour le plateau d'entraînement (/training?mode=cheres).
 * Si le joueur est identifié au club, on pioche prioritairement dans ses Bêtes Noires et ses lots débloqués.
 * Sinon (ou s'il débute), on démarre immédiatement sur les incontournables (lots 1 à 5 : 2–3 lettres + début 4L).
 */
export async function motsCheresCandidats(combien: number): Promise<ExpensiveCandidate[]> {
  const pseudo = pseudoCourant();
  const slug = pseudo ? firebaseExpensiveService.slugify(pseudo) : '';

  const [tirages, exos, membres] = await Promise.all([
    firebaseExpensiveService.loadWordStats().catch(() => ({} as WordStatsTree)),
    firebaseExpensiveService.loadTrainingStats().catch(() => ({} as WordStatsTree)),
    firebaseExpensiveService.loadAllPlayers().catch(() => ({} as Record<string, PlayerExpensiveProfile>)),
  ]);

  const profil = slug ? membres[slug] : undefined;
  const dernierLot = profil ? lotEnCours(profil) : 5;

  const lotDe = new Map<string, number>();
  for (let n = 1; n <= dernierLot; n++) {
    for (const entry of getExpensiveBatchWords(n - 1)) {
      if (!lotDe.has(entry.word)) lotDe.set(entry.word, n);
    }
  }

  const monCarnet = new Set(profil?.blacklistedVerbs || []);
  const carnetsClub = new Map<string, number>();
  for (const [s, p] of Object.entries(membres)) {
    if (s === slug || !p) continue;
    for (const w of p.blacklistedVerbs || []) carnetsClub.set(w, (carnetsClub.get(w) || 0) + 1);
  }

  type Classe = { c: ExpensiveCandidate; d: number };
  const groupes: Classe[][] = [[], [], [], []];
  const reste: ExpensiveCandidate[] = [];
  const maintenant = Date.now();

  for (const [word, lot] of lotDe) {
    const entry = EXPENSIVE_WORD_MAP[word];
    const ptsTag = entry ? ` · ${entry.points} pts` : '';
    const monExo = slug ? exos[word]?.[slug] : undefined;
    const reussiRecemment = monExo?.r === 1 && maintenant - (monExo.last || 0) < TROIS_JOURS;

    const moi = vide();
    if (slug) {
      ajouter(moi, tirages[word]?.[slug]);
      ajouter(moi, monExo);
    }

    const club = vide();
    let joueursRates = 0;
    for (const source of [tirages[word], exos[word]]) {
      if (!source) continue;
      for (const [s, st] of Object.entries(source)) {
        if (s === slug) continue;
        ajouter(club, st);
        if ((st.f || 0) > 0) joueursRates += 1;
      }
    }
    const autresCarnets = carnetsClub.get(word) || 0;
    const estBeteNoire = monCarnet.has(word);

    if (reussiRecemment) {
      reste.push({ word, source: 'cheres-lot', raison: `Lot ${lot} · Lettres Chères${ptsTag}` });
      continue;
    }

    if (estBeteNoire || moi.f > 0) {
      const score = (estBeteNoire ? 5 : 0) + moi.f * 3 + moi.w;
      const raison = estBeteNoire
        ? `Bête noire · Lot ${lot}${ptsTag}`
        : `Raté ${moi.f} fois · Lot ${lot}${ptsTag}`;
      groupes[0].push({ c: { word, source: 'cheres-perso', raison }, d: score });
    } else if (club.f > 0) {
      groupes[1].push({
        c: {
          word,
          source: 'cheres-club',
          raison: `Piège du club (${joueursRates} membre${joueursRates > 1 ? 's' : ''}) · Lot ${lot}${ptsTag}`,
        },
        d: club.f * 2 + joueursRates,
      });
    } else if (autresCarnets > 0) {
      groupes[2].push({
        c: {
          word,
          source: 'cheres-club',
          raison: `Bête noire du club · Lot ${lot}${ptsTag}`,
        },
        d: autresCarnets,
      });
    } else if (moi.a > 0 && moi.t / moi.a >= SEUIL_LENT) {
      groupes[3].push({
        c: {
          word,
          source: 'cheres-lent',
          raison: `Trouvé lentement · Lot ${lot}${ptsTag}`,
        },
        d: moi.t / moi.a,
      });
    } else {
      reste.push({ word, source: 'cheres-lot', raison: `Lot ${lot} · Lettres Chères${ptsTag}` });
    }
  }

  const out: ExpensiveCandidate[] = [];
  for (const g of groupes) {
    g.sort((a, b) => b.d - a.d);
    const haut = g.slice(0, combien * 2);
    melanger(haut);
    for (const item of haut) out.push(item.c);
    for (const item of g.slice(combien * 2)) out.push(item.c);
  }
  melanger(reste);
  out.push(...reste);

  return out.slice(0, Math.max(combien * 3, 15));
}
