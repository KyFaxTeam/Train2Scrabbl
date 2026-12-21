/**
 * Genere frontend_new/src/data/motsCourtsDb.ts : le programme « 4 et 5 lettres ».
 *
 * Trois etapes, a lancer dans l'ordre depuis la racine du depot :
 *
 *   node scripts/build_mots_courts.mjs liste CHEMIN/Lexique383.tsv
 *       Les mots de 4 et 5 lettres a apprendre : sans lettre chere (parcours a part), sans
 *       verbe ni forme conjuguee, sans pluriel ni feminin simple. Un mot est « courant »
 *       quand il revient au moins SEUIL fois par million de mots dans les livres ou les
 *       films. -> data/mots_courts.json
 *       Lexique 3.83 (B. New, C. Pallier, CC BY-SA 4.0) : http://www.lexique.org
 *
 *   SERIE=1 PARTIES=80 node scripts/build_mots_courts.mjs mesure DOSSIER
 *       Des parties jouees au meilleur coup. A chaque tirage, les points qu'un mot rapporte
 *       de plus que le meilleur coup jouable sans lui. Lancer plusieurs SERIE en parallele.
 *
 *   node scripts/build_mots_courts.mjs base DOSSIER
 *       L'ordre : les points mesures, completes par ce que valent les lettres (V, H, F...)
 *       et la longueur, puis les lots. Les tirages dont TOUS les mots sont courants vont a la fin.
 *
 * ATTENTION : une fois des lots valides par des joueurs, ne pas regenerer. L'ordre des
 * lots est la progression du club.
 */
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(RACINE, 'frontend_new', 'src');
const LISTE = path.join(RACINE, 'data', 'mots_courts.json');
const SORTIE = path.join(SRC, 'data', 'motsCourtsDb.ts');
const SEUIL = 3;

const require = createRequire(path.join(RACINE, 'frontend_new', 'package.json'));
const jiti = require('jiti')(path.join(RACINE, 'frontend_new', 'x.js'));
const { Lexicon } = jiti(path.join(SRC, 'engine/models/Lexicon.ts'));
const lexique = Lexicon.fromFrontCoded(readFileSync(path.join(RACINE, 'frontend_new/public/data/lexicon.txt'), 'utf8'));
const tous = Array.from({ length: lexique.count }, (_, i) => lexique.wordAt(i));
const admis = new Set(tous);
const tirage = (mot) => [...mot].sort().join('');

/** Formes irregulieres que les modeles de conjugaison ne proposent pas. */
const IRREGULIERES = `
AMUI BATI BENI BOIT BRUI CEINS COUD COUT CRUT DORS DORT DUIT EBAT ELUT EMET EMIS EMIT EMUT FEND FINI FOND FOUI FOUT
GEMI HAVI LOTI LUIT MATI MEGI MENT MORD MUGI MUNI NAIS NAIT OBEI OINS OINT OMET OMIS OMIT PAIS PAIT PARU PEND PERD PLUT
POND PRIS PRIT PUIS PUNI RAIT RAVI REND REPU ROSI ROTI ROUI RUGI SALI SENT SERA SERS SERT SEVI SOIT SONT SORS SORT SUBI
SUIS SUIT TAIT TARI TEND TOND TORD TORS VAGI VEND VECU VETU VOMI HAIT MOUD FERU SURI ALLA ECHU SIERA
ABETI ABOLI ACCRU ADMET ADMIS ADMIT AGONI AIENT AIGRI ALLAI ALLAT ALUNI ASSIS ASSIT AVILI BANNI BLEMI BLEUI BOIVE BRAIT
BRUNI CALMI CEINT CONNU COUSE COUSU CROIT DECHU DECUT DEMET DEMIT DEPLU DEVET DEVRA DISSE DOIVE DORME DORMI DOUCI DUMES
DURCI DUSSE DUTES EBAHI ECHET ECHUT ECLOT ELEGI ELIRA ELISE EMISE EMOUD EMPLI ENFUI EPAND EPRIS EPRIT ETEND EUMES EUSSE
EUTES FARCI FASSE FEINS FEINT FERAI FERMI FIMES FISSE FITES FORCI FREMI FRIRA FUSSE GARNI GEINS GEINT GLAPI GLATI GRAVI
GUERI HENNI HONNI IRAIT LIRAI LUISE LUMES LUSSE MAINT MENTE MENTI MEURE MEURS MEURT MEUVE MINCI MISSE MOISI MOITI MOLLI
MOULU MUMES NANTI NORDI NUISE OIENT OIGNE OINTE OURDI PARTE PARTI PARUE PARUT PEINS PEINT PERDU PETRI PLAIT POINS POINT
PREND PROMU PUMES PUSSE RAIDI RANCI REAGI REBAT RECRU RECUT REDIT REDUT REFIS REFIT RELUI RELUT REMET REMIS REMIT REPLU
REPUE REPUT REUNI REVET REVIS REVIT RISSE ROIDI ROMPT RONDI ROSTI ROUGI SAISI SENTE SENTI SERAI SERTI SERVE SERVI SORTE
SORTI SUFFI SUIVI SUMES SURGI SUSSE SUTES TAISE TARTI TEINS TEINT TERNI TIEDI TRAHI TUMES TUSSE TUTES VAINC VALUT VECUE
VECUT VERDI VERNI VERRA VETUE VIMES VOISE MORTE ISSUE ISSU SURGE COURU`.split(/\s+/).filter(Boolean);

// ---------------------------------------------------------------- liste

function etapeListe(cheminLexique) {
  const sansAccent = (s) => s.replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  const lignes = readFileSync(cheminLexique, 'utf8').split('\n');
  const col = Object.fromEntries(lignes[0].trim().split('\t').map((n, i) => [n, i]));
  const freq = new Map();
  const emplois = new Map();
  for (const ligne of lignes.slice(1)) {
    const c = ligne.split('\t');
    const mot = sansAccent(c[0] || '');
    if (mot.length < 3 || mot.length > 6) continue;
    freq.set(mot, (freq.get(mot) || 0) + Math.max(Number(c[col.freqfilms2]), Number(c[col.freqlivres])));
    emplois.set(mot, [...(emplois.get(mot) || []), { nature: c[col.cgram], lemme: sansAccent(c[col.lemme]) }]);
  }
  /** Le mot a sa propre entree : LAPS n'est pas le pluriel de LAP, BULLE pas le feminin de BULL. */
  const motAPart = (m) => (emplois.get(m) || []).some((e) => e.lemme === m && !/^(VER|AUX)/.test(e.nature));

  const { formesConjuguees } = jiti(path.join(SRC, 'engine/modules/Conjugaisons.ts'));
  const verbes = [...readFileSync(path.join(SRC, 'data/masterVerbsDb.ts'), 'utf8').matchAll(/word: "([A-Z]+)"/g)].map((m) => m[1]);
  const conjugues = new Set([...verbes, ...IRREGULIERES]);
  for (const v of verbes) for (const L of [4, 5]) for (const f of formesConjuguees(v, (m) => admis.has(m), L)) conjugues.add(f);
  const py = spawnSync('python', ['-B', '-c', 'import formes_verbales as f; c=f.conjuguees; c=c() if callable(c) else c; print(" ".join(w for w in c if len(w) in (4,5)))'],
    { cwd: path.join(RACINE, 'scripts'), encoding: 'utf8', maxBuffer: 1 << 26 });
  if (py.status !== 0) throw new Error(py.stderr);
  for (const f of py.stdout.trim().split(' ')) conjugues.add(f);

  const pluriel = (m) => !motAPart(m) && (
    (/[SX]$/.test(m) && admis.has(m.slice(0, -1))) || (/AUX$/.test(m) && admis.has(`${m.slice(0, -2)}L`)));
  /** Confirme par Lexique : ERSE ou HANSE, qu'il ne connait pas, sont des noms a apprendre. */
  const feminin = (m) => !motAPart(m) && m.endsWith('E') && (emplois.get(m) || []).some((e) => e.lemme === m.slice(0, -1));

  const compte = { cheres: 0, verbes: 0, pluriels: 0, feminins: 0 };
  const mots = {};
  const ecartes = { feminins: [] };
  for (const m of tous) {
    if (m.length !== 4 && m.length !== 5) continue;
    if (/[JKQWXYZ]/.test(m)) compte.cheres++;
    else if (conjugues.has(m)) compte.verbes++;
    else if (pluriel(m)) compte.pluriels++;
    else if (feminin(m)) { compte.feminins++; ecartes.feminins.push(m); }
    else mots[m] = (freq.get(m) || 0) >= SEUIL ? 1 : 0;
  }
  writeFileSync(LISTE, `{\n${Object.entries(mots).map(([m, c]) => `"${m}":${c}`).join(',\n')}\n}\n`);
  console.log(compte, 'gardes', Object.keys(mots).length, 'dont courants', Object.values(mots).filter(Boolean).length);
  console.log('feminins ecartes :', ecartes.feminins.join(' '));
}

// ---------------------------------------------------------------- mesure

const SAC = { A: 9, B: 2, C: 2, D: 3, E: 15, F: 2, G: 2, H: 2, I: 8, J: 1, K: 1, L: 5, M: 3, N: 6, O: 6, P: 2, Q: 1, R: 6, S: 6, T: 6, U: 6, V: 2, W: 1, X: 1, Y: 1, Z: 1 };

/** Le moteur du jeu, avec une ligne de plus : le meilleur score de CHAQUE mot jouable. */
function moteurQuiNoteTout(dossier, serie) {
  const service = path.join(SRC, 'engine/services/MoveChecker.ts');
  const repere = 'if (!best || score > best.score) {';
  let code = readFileSync(service, 'utf8');
  if (code.split(repere).length !== 2) throw new Error('MoveChecker.findBestMove a change : adapter ce script.');
  code = code.replace(repere, `const vus = (globalThis as any).VUS as Map<number, number>; if (score > (vus.get(range[0]) ?? 0)) vus.set(range[0], score);\n${repere}`)
    .replace(/from '(\.\.?\/[^']+)'/g, (_, p) => `from '${path.resolve(path.dirname(service), p).replace(/\\/g, '/')}'`);
  const copie = path.join(path.resolve(dossier), `MoveChecker-${serie}.ts`);
  writeFileSync(copie, code);
  return jiti(copie).MoveChecker;
}

function etapeMesure(dossier) {
  const serie = Number(process.env.SERIE || 1);
  const parties = Number(process.env.PARTIES || 80);
  const MoveChecker = moteurQuiNoteTout(dossier, serie);
  const liste = JSON.parse(readFileSync(LISTE, 'utf8'));
  // LEHM connu, LEHMS l'est aussi : pluriels et feminins rapportent a leur mot
  const mere = tous.map((m) => {
    for (const b of [m, m.slice(0, -1), /ES$/.test(m) ? m.slice(0, -2) : '', /AUX$/.test(m) ? `${m.slice(0, -2)}L` : '']) {
      if (b in liste && (b === m || (/[SX]$/.test(m) || (m.endsWith('E') && /[EIUNTDRLS]$/.test(b))))) return b;
    }
    return null;
  });
  let graine = serie * 104729;
  const hasard = () => (graine = (graine * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  const gain = {};
  let perte = 0, coups = 0, points = 0;
  for (let p = 0; p < parties; p++) {
    const sac = Object.entries(SAC).flatMap(([l, n]) => Array(n).fill(l));
    for (let i = sac.length - 1; i > 0; i--) { const j = Math.floor(hasard() * (i + 1)); [sac[i], sac[j]] = [sac[j], sac[i]]; }
    const grille = Array.from({ length: 15 }, () => Array(15).fill(null));
    const chevalet = [];
    for (;;) {
      while (chevalet.length < 7 && sac.length) chevalet.push(sac.pop());
      const vus = (globalThis.VUS = new Map());
      const coup = chevalet.length ? MoveChecker.fromGrid(lexique, grille).findBestMove(chevalet) : null;
      if (!coup) break;
      // Le meilleur coup sans aucun mot du programme, puis sans ses mots rares seulement
      let sansTous = 0, sansRares = 0;
      const meilleurs = {};
      for (const [i, s] of vus) {
        const b = mere[i];
        if (b) meilleurs[b] = Math.max(meilleurs[b] || 0, s);
        else sansTous = Math.max(sansTous, s);
        if (!b || liste[b]) sansRares = Math.max(sansRares, s);
      }
      for (const [m, s] of Object.entries(meilleurs)) {
        const sans = liste[m] ? sansTous : sansRares;
        if (s > sans) gain[m] = (gain[m] || 0) + s - sans;
      }
      perte += Math.max(0, coup.score - sansRares);
      points += coup.score;
      coups++;
      for (let i = 0; i < coup.word.length; i++) {
        const r = coup.row + (coup.direction === 'V' ? i : 0), c = coup.col + (coup.direction === 'H' ? i : 0);
        if (!grille[r][c]) { grille[r][c] = coup.word[i]; chevalet.splice(chevalet.indexOf(coup.word[i]), 1); }
      }
    }
  }
  writeFileSync(path.join(dossier, `mesure-${serie}.json`), JSON.stringify({ parties, coups, points, perte, gain }));
  console.log(`serie ${serie} : ${(points / parties).toFixed(0)} points par partie, ${(perte / parties).toFixed(1)} perdus sans les mots rares`);
}

// ---------------------------------------------------------------- base

const LETTRES = [...'ABCDEFGHILMNOPRSTUV'];

function classer(mots, series, poidsModele = 240) {
  const parties = series.reduce((s, x) => s + x.parties, 0);
  const y = mots.map((m) => series.reduce((s, x) => s + (x.gain[m] || 0), 0) / parties);
  const traits = mots.map((m) => [m.length, ...new Set(m)]);
  const facteur = Object.fromEntries([4, 5, ...LETTRES].map((q) => [q, 1]));
  const membres = Object.fromEntries(Object.keys(facteur).map((q) => [q, traits.flatMap((t, i) => (t.map(String).includes(q) ? [i] : []))]));
  const attendu = mots.map(() => 1);
  for (let tour = 0; tour < 40; tour++) for (const q of Object.keys(facteur)) {
    let a = 0, b = 0;
    for (const i of membres[q]) { a += y[i]; b += attendu[i]; }
    if (!b) continue;
    facteur[q] *= a / b;
    for (const i of membres[q]) attendu[i] *= a / b;
  }
  // Peu de parties : la mesure d'un mot seul est fragile, on la ramene vers ce que disent ses lettres
  return { facteur, valeur: new Map(mots.map((m, i) => [m, (y[i] * parties + attendu[i] * poidsModele) / (parties + poidsModele)])) };
}

function etapeBase(dossier) {
  const liste = JSON.parse(readFileSync(LISTE, 'utf8'));
  const mots = Object.keys(liste);
  const series = readdirSync(dossier).filter((f) => /^mesure-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(path.join(dossier, f), 'utf8')));
  const rares = mots.filter((m) => !liste[m]), courants = mots.filter((m) => liste[m]);
  const ordonner = (jeu) => {
    const a = classer(rares, jeu), b = classer(courants, jeu);
    const groupes = new Map();
    for (const m of mots) groupes.set(tirage(m), [...(groupes.get(tirage(m)) || []), m]);
    const val = (m) => (liste[m] ? b : a).valeur.get(m);
    const fiches = [...groupes.values()].map((g) => {
      const r = g.filter((m) => !liste[m]);
      return { mots: g.sort((x, y) => liste[x] - liste[y] || val(y) - val(x)), courant: !r.length, v: (r.length ? r : g).reduce((s, m) => s + val(m), 0) };
    }).sort((x, y) => y.v - x.v);
    return { fiches: [...fiches.filter((f) => !f.courant), ...fiches.filter((f) => f.courant)], facteur: a.facteur };
  };
  const { fiches, facteur } = ordonner(series);
  const nbRares = fiches.filter((f) => !f.courant).length;
  const maitre = Math.round(nbRares / 60);
  const lots = Math.ceil(fiches.length / 30);
  const lotCourant = Math.floor(nbRares / 30) + 1;

  // Ce que valent les premiers lots, sur la serie qui n'a pas servi a classer
  const parts = [10, 20, 30, maitre, Math.ceil(nbRares / 30)];
  const vu = parts.map(() => 0); let total = 0;
  series.forEach((test, t) => {
    const { fiches: f } = ordonner(series.filter((_, i) => i !== t));
    const g = f.map((x) => x.mots.reduce((s, m) => s + (liste[m] ? 0 : test.gain[m] || 0), 0));
    total += g.reduce((s, x) => s + x, 0);
    parts.forEach((n, i) => { vu[i] += g.slice(0, n * 30).reduce((s, x) => s + x, 0); });
  });
  const somme = (k) => series.reduce((s, x) => s + x[k], 0);
  console.log(`${mots.length} mots, ${fiches.length} tirages (${nbRares} a apprendre), ${lots} lots ; palier 1 : ${maitre} lots ; mots courants des le lot ${lotCourant}`);
  console.log(`${somme('parties')} parties ; mots rares ignores : ${(somme('perte') / somme('parties')).toFixed(1)} points perdus sur ${(somme('points') / somme('parties')).toFixed(0)}`);
  console.log('lots -> part des points', parts.map((n, i) => `${n}: ${((100 * vu[i]) / total).toFixed(0)} %`).join('  '));
  console.log('lettres', LETTRES.map((l) => [l, facteur[l]]).sort((x, y) => y[1] - x[1]).map(([l, f]) => l + f.toFixed(2)).join(' '), '4/5', (facteur[4] / facteur[5]).toFixed(2));

  const crochets = (m) => {
    const alpha = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    return `${m}|${alpha.filter((l) => admis.has(l + m)).join('')}|${alpha.filter((l) => admis.has(m + l)).join('')}`;
  };
  const enLot = (l) => fiches.slice(l * 30, l * 30 + 30).sort((x, y) => x.mots[0].length - y.mots[0].length);
  const sortie = Array.from({ length: lots }, (_, l) => enLot(l)).flat().map((f) => f.mots.map(crochets).join(' ')).join('\n');
  writeFileSync(SORTIE, `// Programme « 4 et 5 lettres » — genere par scripts/build_mots_courts.mjs. Ne pas regenerer une fois
// des lots valides : l'ordre des lots est la progression des joueurs.
// Mots courants reperes avec Lexique 3.83 (New, Pallier ; http://www.lexique.org ; CC BY-SA 4.0).
// Une ligne = un tirage, 30 par lot, du plus utile au moins utile : MOT|rallonges avant|rallonges arriere.

export const LOTS_COURTS_MAITRE = ${maitre};
/** Les tirages d'ici a la fin n'ont que des mots courants. */
export const FICHES_COURTES_A_APPRENDRE = ${nbRares};

export const COURTS_BRUT = \`${sortie}\`;
`);
  for (const l of [0, 1, maitre - 1, maitre, lotCourant, lots - 1]) console.log(`LOT ${l + 1} :`, enLot(l).map((f) => f.mots.join('/')).join(' '));
}

const [etape, arg] = process.argv.slice(2);
const etapes = { liste: etapeListe, mesure: etapeMesure, base: etapeBase };
if (!etapes[etape] || !arg) { console.error('Usage : node scripts/build_mots_courts.mjs liste|mesure|base CHEMIN'); process.exit(1); }
etapes[etape](arg);
