/** Ce que disent les notifications, et quand. Aucune lecture ni envoi ici : tout se teste a part. */

export const PROGRAMMES = [
  { cle: 'verbes', nom: 'Verbes', page: 'verbs', activite: 'club_activity', joueurs: 'players' },
  { cle: 'cheres', nom: 'Lettres chères', page: 'cheres', activite: 'cheres_activity', joueurs: 'cheres_players' },
  { cle: 'courts', nom: '4 et 5 lettres', page: 'courts', activite: 'courts_activity', joueurs: 'courts_players' },
  { cle: 'sept', nom: 'Scrabbles 7 lettres', page: 'scrabbles', activite: 'sept_activity', joueurs: 'sept_players' },
  { cle: 'longs', nom: 'Scrabbles 8 lettres et +', page: 'scrabbles/8', activite: 'longs_activity', joueurs: 'longs_players' },
];

const JOUR = 86_400_000;
const FUSEAU = 'Africa/Porto-Novo';
/** Le jour (2026-12-27) et l'heure (0 a 23) au club. */
export const auClub = (t) => ({
  jour: new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit' }).format(t),
  heure: Number(new Intl.DateTimeFormat('en-GB', { timeZone: FUSEAU, hour: '2-digit', hourCycle: 'h23' }).format(t)),
});
export const ecartJours = (de, a) => Math.round((Date.parse(a) - Date.parse(de)) / JOUR);

/** La meme regle que le site (firebaseVerbsService.slugify). */
export function slugifier(nom) {
  const s = String(nom || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase().replace(/[^A-Z0-9]/g, '_').replace(/_+/g, '_').replace(/^_+|_+$/g, '');
  return (s || 'MEMBRE').slice(0, 60);
}

/** 5, 6, 7, 9 -> « 5 à 7 et 9 » */
export function plages(lots) {
  const suites = [];
  for (const n of [...new Set(lots)].sort((a, b) => a - b)) {
    const d = suites[suites.length - 1];
    if (d && d[1] === n - 1) d[1] = n; else suites.push([n, n]);
  }
  const t = suites.map(([a, b]) => (a === b ? `${a}` : b === a + 1 ? `${a} et ${b}` : `${a} à ${b}`));
  return t.length < 2 ? t.join('') : `${t.slice(0, -1).join(', ')} et ${t[t.length - 1]}`;
}
const s = (n) => (n > 1 ? 's' : '');

// ---------- la vie du club ----------

/** Heures ou l'on ecrit aux membres, et temps minimum entre deux nouvelles du club. */
export const HEURES = { debut: 8, fin: 21 };
export const PAUSE_CLUB = 3 * 3_600_000;
const TROP_VIEUX = JOUR;

/** Les validations lues en base (ouverte a tous : on ne garde que ce qui a la bonne forme). */
export const lots = (brut, programme, maintenant) => Object.values(brut ?? {}).filter((e) =>
  e && e.type === 'BATCH_VALIDATED' && typeof e.player === 'string' && e.player.trim() &&
  Number.isInteger(e.batchNumber) && e.batchNumber > 0 && e.batchNumber < 1000 &&
  maintenant - e.timestamp < TROP_VIEUX && e.timestamp <= maintenant + 600_000,
).map((e) => ({ nom: e.player.trim().slice(0, 28), slug: slugifier(e.player), lot: e.batchNumber, quand: e.timestamp, programme }));

/** La nouvelle pour un membre : ce que les autres ont valide. null = rien pour lui. */
export function nouvelleDuClub(valides, slug) {
  const membres = new Map();
  for (const v of valides) {
    if (v.slug === slug) continue;
    const m = membres.get(v.slug) ?? { nom: v.nom, dernier: 0, programmes: new Map() };
    m.dernier = Math.max(m.dernier, v.quand);
    m.programmes.set(v.programme, [...(m.programmes.get(v.programme) ?? []), v.lot]);
    membres.set(v.slug, m);
  }
  if (!membres.size) return null;
  const liste = [...membres.values()].sort((a, b) => b.dernier - a.dernier);
  const detail = (m) => [...m.programmes].map(([p, n]) => `lot${s(new Set(n).size)} ${plages(n)} (${p.nom})`).join(', ');
  const page = [...liste[0].programmes.keys()][0].page;
  if (liste.length === 1) {
    const total = [...liste[0].programmes.values()].reduce((n, l) => n + new Set(l).size, 0);
    const d = detail(liste[0]);
    return { titre: `${liste[0].nom} a validé ${total === 1 ? 'un lot' : `${total} lots`}`, texte: `${d[0].toUpperCase()}${d.slice(1)}. Et toi ?`, page, sujet: 'club' };
  }
  const reste = liste.length - 4;
  return {
    titre: `${liste.length} membres ont avancé`,
    texte: liste.slice(0, 4).map((m) => `${m.nom} : ${detail(m)}`).join('\n') + (reste > 0 ? `\net ${reste} autre${s(reste)}` : ''),
    page, sujet: 'club',
  };
}

// ---------- le rappel du soir ----------

export const RAPPEL = { debut: 18, fin: 21 };
/** Jours d'absence ou l'on rappelle. Ensuite, on laisse tranquille. */
const ABSENCES = [1, 2, 3, 7, 14, 30];

/**
 * @param aujourdhui le jour du club
 * @param joues les jours ou le membre a joue (tirages et grilles)
 * @param profils ses profils, un par programme : [{ programme, profil }]
 */
export function rappelDuSoir(aujourdhui, joues, profils) {
  const connus = profils.filter((p) => p.profil);
  const passages = connus.map((p) => Date.parse(p.profil.lastActive)).filter(Number.isFinite);
  const dernier = [...joues].sort().pop() ?? (passages.length ? auClub(Math.max(...passages)).jour : null);
  if (!dernier || !ABSENCES.includes(ecartJours(dernier, aujourdhui))) return null;

  const jours = new Set(joues);
  let serie = 0;
  for (let t = Date.parse(aujourdhui) - JOUR; jours.has(new Date(t).toISOString().slice(0, 10)); t -= JOUR) serie += 1;

  const commences = connus.filter(({ profil: { activeSession: a } }) => a && a.currentIndex > 0 && a.currentIndex < 30)
    .sort((a, b) => b.profil.activeSession.lastSaved - a.profil.activeSession.lastSaved);
  const recents = [...connus].sort((a, b) => (Date.parse(b.profil.lastActive) || 0) - (Date.parse(a.profil.lastActive) || 0));
  const { programme, profil } = commences[0] ?? recents[0] ?? {};
  if (!programme) return null;
  const a = commences.length ? profil.activeSession : null;
  return {
    titre: serie > 1 ? `Garde ta série de ${serie} jours` : 'Ton lot t’attend',
    texte: a
      ? `${programme.nom}, lot ${a.batchIndex + 1} : ${a.currentIndex} tirages passés sur 30. Tu reprends là où tu en étais.`
      : `${programme.nom}, lot ${(profil.currentBatch ?? 0) + 1} : quelques tirages suffisent pour aujourd’hui.`,
    page: programme.page, sujet: 'rappel',
  };
}
