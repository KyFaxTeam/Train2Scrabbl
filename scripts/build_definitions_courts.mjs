/**
 * Genere frontend_new/src/data/definitionsCourtes.ts (programme « 4 et 5 lettres ») ou
 * definitionsCheres.ts (Lettres cheres) : une definition courte par mot, tiree du Wiktionnaire
 * (CC BY-SA 4.0). Le programme est le premier mot apres l'etape : courts ou cheres.
 *
 *   node scripts/build_definitions_courts.mjs pages courts|cheres DOSSIER CHEMIN/Lexique383.tsv
 *       Les pages du Wiktionnaire (ACME -> acme, acmé), gardees dans DOSSIER. Coupe ? Relancer : ca reprend.
 *       Lexique donne l'ecriture accentuee des mots connus : quelques requetes au lieu de milliers.
 *   node scripts/build_definitions_courts.mjs base courts|cheres DOSSIER
 *       Le choix du sens et le fichier du site.
 *
 * L'ordre des lots n'est pas touche : ce script ne lit que la liste des mots, on peut le relancer.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [etape, programme, dossier, lexique] = process.argv.slice(2);
const lireBase = (f) => readFileSync(path.join(RACINE, 'frontend_new/src/data', f), 'utf8');
const PROGRAMMES = {
  courts: { fichier: 'definitionsCourtes.ts', constante: 'DEFINITIONS_COURTES', nom: '4 et 5 lettres', mots: () => lireBase('motsCourtsDb.ts').match(/COURTS_BRUT = `([^`]+)`/)[1].split(/\s+/) },
  cheres: { fichier: 'definitionsCheres.ts', constante: 'DEFINITIONS_CHERES', nom: 'Lettres cheres', mots: () => JSON.parse(lireBase('expensiveWordsDb.ts').match(/RAW_ENTRIES: readonly string\[\] = (\[[\s\S]*?\]);/)[1].replace(/,\s*\]$/, ']')) },
};
const P = PROGRAMMES[programme];
if (!['pages', 'base'].includes(etape) || !P || !dossier || !existsSync(dossier) || (etape === 'pages' && !lexique)) {
  console.error('Usage : node scripts/build_definitions_courts.mjs pages courts|cheres DOSSIER LEXIQUE | base courts|cheres DOSSIER');
  process.exit(1);
}
const SORTIE = path.join(RACINE, 'frontend_new/src/data', P.fichier);
const MOTS = [...new Set(P.mots().map((m) => m.split('|')[0]))];

const sansAccent = (s) => s.replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

async function api(params, essai = 0) {
  const r = await fetch('https://fr.wiktionary.org/w/api.php', {
    method: 'POST',
    headers: { 'User-Agent': 'mots-courts-build/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '5', ...params }),
  }).catch((e) => ({ ok: false, status: e.message, headers: new Headers() }));
  const j = r.ok ? await r.json() : null;
  if (j && !j.error) return j;
  if (essai >= 6) throw new Error(`API : ${r.status} ${JSON.stringify(j?.error ?? '')}`);
  await new Promise((f) => setTimeout(f, 1000 * (Number(r.headers.get('retry-after')) || 2 ** essai)));
  return api(params, essai + 1);
}

/** Une demande a la fois : le Wiktionnaire est un service partage, il refuse au-dela (429). */
async function parPaquets(liste, taille, faire) {
  for (let i = 0; i < liste.length; i += taille) await faire(liste.slice(i, i + taille));
}

const ACCENTS = { A: 'âà', C: 'ç', E: 'éèê', I: 'îï', N: 'ñ', O: 'ôö', U: 'ûü' };

/** Les ecritures possibles d'un mot inconnu de Lexique : un accent, ou deux si le premier est un é. */
function ecritures(mot) {
  const nu = mot.toLowerCase();
  const poser = (f, i, l) => f.slice(0, i) + l + f.slice(i + 1);
  const un = [...mot].flatMap((c, i) => [...(ACCENTS[c] ?? '')].map((l) => poser(nu, i, l)));
  const deux = [...mot].flatMap((c, i) => (c !== 'E' ? [] : [...mot].flatMap((d, j) => (j > i && d === 'E' ? [...'éèê'].map((l) => poser(poser(nu, i, 'é'), j, l)) : []))));
  return [nu, ...un, ...deux, ...(nu.includes('oe') ? [nu.replace('oe', 'œ')] : []), ...(nu.includes('ae') ? [nu.replace('ae', 'æ')] : [])];
}

/** `pages[titre]` : la partie francaise de la page, vide si la page ou la partie n'existe pas. */
async function chargerPages(titres, pages, garder) {
  await parPaquets(titres.filter((t) => !(t in pages)), 50, async (titles) => {
    const j = await api({ action: 'query', titles: titles.join('|'), prop: 'revisions', rvprop: 'content', rvslots: 'main' });
    for (const p of j.query.pages) {
      const texte = p.revisions?.[0].slots.main.content ?? '';
      pages[p.title] = texte.split(/^==\s*(?=\{\{langue\|)/m).find((s) => s.startsWith('{{langue|fr}}')) ?? '';
    }
    garder();
  });
}

async function etapePages(dossier, cheminLexique) {
  const fichier = path.join(dossier, 'pages.json');
  const pages = existsSync(fichier) ? JSON.parse(readFileSync(fichier, 'utf8')) : {};
  const graphies = new Map();
  for (const ligne of readFileSync(cheminLexique, 'utf8').split('\n')) {
    const mot = ligne.split('\t')[0];
    graphies.set(sansAccent(mot), new Set([...(graphies.get(sansAccent(mot)) ?? []), mot]));
  }
  const titres = [...new Set(MOTS.flatMap((m) => (graphies.has(m) ? [m.toLowerCase(), m.toLowerCase().replace('oe', 'œ'), ...graphies.get(m)] : ecritures(m))))];
  await chargerPages(titres, pages, () => writeFileSync(fichier, JSON.stringify(pages)));
  const vus = new Set(Object.keys(pages).filter((t) => pages[t]).map(sansAccent));
  const sans = MOTS.filter((m) => !vus.has(m));
  console.log(`${sans.length} mots sans page en francais sur ${MOTS.length} : ${sans.join(' ')}`);
}

/**
 * Redigees pour le club : les mots que le Wiktionnaire n'a pas, ou dont il donne un sens trop maigre.
 * Les mots incertains sont volontairement laisses sans definition.
 */
const REDIGEES = {
  INCH: 'Pouce, unité de longueur anglo-saxonne (2,54 cm)', ANEE: 'ânée : Charge que porte un âne', ACAI: 'açaï : Baie violette d’un palmier d’Amazonie',
  MOOC: 'Cours en ligne ouvert à tous', BETI: 'béti : Relatif à un peuple du Cameroun', BETIE: 'bétie : Relative à un peuple du Cameroun',
  FIRTH: 'Estuaire profond, en Écosse', ADAV: 'Avion à décollage et atterrissage verticaux', BURG: 'Château fort, dans les pays germaniques',
  GIFT: '(Médecine) Méthode de procréation assistée', POCO: '(Musique) Un peu', LISP: 'Langage de programmation', COBOL: 'Langage de programmation',
  NAHUA: 'Relatif à un peuple indien du Mexique', MONEP: 'Marché des options négociables de Paris', MATIF: 'Marché à terme international de France',
  REDON: '(Médecine) Drain posé après une opération', SLUM: 'Bidonville, quartier misérable', COEF: 'Coefficient', EFRIT: 'éfrit : Génie malfaisant de la mythologie arabe',
  MAERL: 'maërl : Sable marin formé de débris d’algues calcaires', MOHO: '(Géologie) Limite entre la croûte et le manteau terrestres',
  DOSHA: 'Énergie vitale, en médecine indienne', BOMEE: 'bômée : Munie d’une bôme, en parlant d’une voile', AFAT: 'Auxiliaire féminine de l’armée de terre',
  TEFAL: 'téfal : Revêtement antiadhésif', MACH: 'Rapport d’une vitesse à celle du son', SONG: 'Relatif à une dynastie chinoise',
  VALGA: '(Médecine) Déviée vers l’extérieur du corps', BEHAI: 'béhaï : Adepte du béhaïsme, religion née en Iran', FRAPE: 'Voyou',
  MULUD: 'Fête musulmane de la naissance du Prophète', NOBEL: 'Lauréat d’un prix Nobel', TENNO: 'Empereur du Japon', TAAL: 'Autre nom de l’afrikaans',
  EPROM: 'Mémoire informatique effaçable et reprogrammable', SRAS: 'Maladie respiratoire grave due à un coronavirus', NICAM: 'Procédé de diffusion du son numérique à la télévision',
  BOIDE: 'boïdé : Serpent de la famille du boa', POPUP: 'Fenêtre qui surgit à l’écran', LOBIE: 'Relative à un peuple du Burkina Faso',
  DECCA: 'Ancien système de radionavigation', ASDIC: 'Appareil de détection des sous-marins, ancêtre du sonar', SOUNA: 'Tradition du Prophète, dans l’islam',
  ALLOC: 'Allocation', AIRCO: 'Climatisation, en Belgique', VOEU: 'vœu : Souhait ; promesse solennelle',
  TRIGO: 'Trigonométrie', CETTE: 'Féminin de « ce »', LEDIT: 'Celui dont on vient de parler', DUDIT: 'De celui dont on vient de parler',
  ECHUE: 'échue : Arrivée à son terme', SODEE: 'sodée : Qui contient du sodium', RHEME: 'rhème : (Linguistique) Ce que la phrase dit de son thème',
  // Le premier sens du Wiktionnaire n'est pas celui qu'on connait
  SERF: 'Paysan attaché à la terre d’un seigneur', ESPAR: '(Marine) Longue pièce de bois : mât, vergue, bôme', TARIN: 'Petit oiseau jaune et vert ; nez, en argot',
  SPIC: 'Lavande aspic', PERCO: 'Percolateur, machine à café', SOURD: 'Qui n’entend pas ou entend mal', MILLE: 'Dix fois cent', MISO: 'Pâte de soja fermenté',
  GRAAL: 'Vase sacré des légendes médiévales', FULL: '(Poker) Un brelan et une paire', SUDRA: 'Membre de la caste des serviteurs, en Inde',
  // Lettres cheres : absents du Wiktionnaire
  DEJ: 'déj : Déjeuner', MOX: 'Combustible nucléaire à base d’uranium et de plutonium', QIS: 'forme de « qi » : Énergie vitale', WAP: 'Ancienne norme d’accès à Internet par téléphone',
  WUS: 'forme de « wu » : Langue chinoise', FIZZ: 'Cocktail à base de citron et d’eau gazeuse', QING: 'Relatif à une dynastie chinoise', WASP: 'Américain blanc, anglo-saxon et protestant',
  AIEUX: 'aïeux : Ancêtres', AWACS: 'Avion radar de surveillance', DOLBY: 'Procédé de réduction du bruit de fond, au son', FIXIN: 'Vin rouge de Bourgogne', RULLY: 'Vin de Bourgogne', BOUZY: 'Vin rouge de Champagne',
  GNAWA: 'Relatif à une confrérie musulmane et musicale du Maroc', HADJI: 'Musulman qui a fait le pèlerinage à La Mecque', ICEUX: 'Ceux-ci, ceux dont on parle', JOMON: 'Relatif à une période de la préhistoire du Japon',
  LONZU: 'Charcuterie corse, filet de porc séché', MEIJI: 'Relatif à une époque de l’histoire du Japon (1868-1912)', PLOUK: 'Rustre, paysan', QUILT: 'Couverture matelassée en patchwork', SELTZ: 'Eau de Seltz : eau gazeuse',
  SEZIG: 'sézig : (Argot) Lui, soi', TEZIG: 'tézig : (Argot) Toi', TAIJI: 'Tai-chi, gymnastique chinoise', TAXUS: 'If', WIMAX: 'Norme de transmission sans fil à haut débit',
  BHAKTI: '(Hindouisme) Dévotion envers un dieu', BOUREK: 'Feuilleté farci, en cuisine turque et maghrébine', BYEBYE: 'Au revoir', BYPASS: '(Médecine) Pontage ; dérivation', GEWURZ: 'Gewurztraminer, vin blanc d’Alsace',
  JIVARO: 'Relatif à un peuple indien d’Amazonie', KALMIA: 'Arbuste ornemental à fleurs roses', KIMBAP: 'Rouleau coréen de riz et d’algue', KODKOD: 'Petit félin d’Amérique du Sud', KOTEBA: 'Théâtre traditionnel du Mali',
  KUNGFU: 'Art martial chinois', LAYOUT: 'Mise en page, disposition', NASDAQ: 'Indice boursier américain', NIKKEI: 'Indice boursier japonais', OXTAIL: 'Potage à la queue de bœuf', PASHKA: 'Gâteau russe de Pâques au fromage blanc',
  PIAZZA: 'Place publique piétonne', RAJPUT: 'Membre d’une caste guerrière de l’Inde', RHOVYL: 'Fibre textile synthétique', SMILAX: 'Salsepareille', TEXMEX: 'Cuisine mêlant Texas et Mexique',
  VAICYA: 'Membre de la caste des marchands et paysans, en Inde', VAISYA: 'Membre de la caste des marchands et paysans, en Inde', WEBLOG: 'Blog', ZAZOUE: 'Jeune excentrique des années 1940, amatrice de jazz', HAKARL: 'Requin fermenté, plat islandais',
  // Lettres cheres : le premier sens n'est pas celui qu'on connait
  YAK: 'Ruminant à longs poils du Tibet', FAIX: 'Lourde charge, fardeau', POUX: 'forme de « pou » : Insecte parasite des cheveux', AZUR: 'Bleu clair du ciel', EPOUX: 'époux : Mari',
  JE: 'Pronom de la première personne ; le sujet pensant', AUX: 'À les : contraction de « à » et « les »', AXE: 'axe : Droite autour de laquelle un corps tourne / axé : Centré sur', KA: 'Particule élémentaire, autre nom du kaon',
  WEB: 'Réseau Internet, la Toile', FAQ: 'Foire aux questions, sur un site', GAZON: 'Herbe courte et serrée', JUIF: 'Relatif au judaïsme', JAIS: 'Pierre d’un noir brillant', FEUX: 'forme de « feu » : Flammes, lumières',
  JESUS: 'jésus : Représentation de l’enfant Jésus ; gros saucisson', QUASI: 'Presque ; morceau du haut de la cuisse du veau', ROYALE: 'Digne d’un roi', NEVEUX: 'forme de « neveu » : Fils du frère ou de la sœur',
  GAMAY: 'Cépage rouge du Beaujolais, et son vin', KINA: 'Monnaie de la Papouasie-Nouvelle-Guinée', PRIX: 'Ce que coûte une chose ; récompense', QUAD: 'Moto tout-terrain à quatre roues', TWILL: 'Étoffe souple de soie ou de laine',
  ONQUES: 'Jamais', REDOX: 'rédox : (Chimie) Relatif à l’oxydoréduction', SKUNKS: 'Fourrure de moufette', DEWAR: 'Récipient isolant pour gaz liquéfiés',
  HURE: 'Tête de sanglier, de porc', HIFI: 'Haute fidélité, en matière de son',
};

// ---------------------------------------------------------------- base

const NATURES = /^(nom|nom commun|adjectif|adj|adverbe|adv|interjection|interj|onomatopée|préposition|pronom|conjonction|article|déterminant|adjectif [a-zé]+|pronom [a-zé]+|article [a-zé]+|préfixe|particule|numéral)$/;
const FORME = /(pluriel|féminin|masculin|participe|singulier|personne)\b[^.]{0,40}\bd(e|u|’|')/i;
const VIEUX = /^\(?[^)]*(vieilli|désuet|archaïsme|vieux|rare|par analogie|par extension|sens figuré|figuré|par métonymie|argot|vulgaire|péjoratif|injurieux)/i;

/** « Variante de veld » n'apprend rien : on va lire le sens a la page veld. */
const RENVOI = /(?:\{\{\s*(?:variante|synonyme)[^|}]*\|\s*([^|}]+)|\b(?:variante|synonyme|autre (?:nom|graphie|orthographe))\b[^[]{0,40}\[\[([^\]|#]+))/i;
const cible = (s) => { const m = s.wiki.match(RENVOI); return m && (m[1] ?? m[2]).trim(); };
/** Etiquettes d'usage, sans interet ici. Celles de domaine (Botanique, Marine) restent. */
const USAGES = /\((?:Familier|Populaire|Rare|Vieilli|Désuet|Littéraire|Anglicisme|Néologisme|Latinisme|Par extension|Par analogie|Sens figuré|Figuré|Courant|Très courant|Moins courant|Extrêmement rare|Très rare|Plus rare|Au pluriel|Au singulier|Absolument|Spécialement|En particulier|Substantivement|France|Archaïsme|Vieux|Soutenu|Par ellipse|Par métonymie|Beaucoup moins courant|Plus courant|Peu usité|Indénombrable|Collectivement|Histoire|Didactique|Italianisme|Hispanisme|Germanisme|Hellénisme|Par plaisanterie|Injurieux|Ellipse|Absol)\)\s*/gi;

/** Les sens d'une page, dans l'ordre : nature du mot et texte wiki de chaque definition. */
function sens(texte, natures = NATURES) {
  const liste = [];
  let nature = '', flexion = false, chapeau = '';
  for (const ligne of texte.split('\n')) {
    const titre = ligne.match(/^={3,}\s*\{\{S\|([^|}]+)([^}]*)\}\}/);
    if (titre) { nature = titre[1].trim(); flexion = /\|\s*(flexion|num=\d+\|flexion)/.test(titre[2]); chapeau = ''; continue; }
    const def = ligne.match(/^(#{1,2})\s*([^#*:\s].*)$/);
    if (!def || !natures.test(nature)) continue;
    // « # {{botanique}} » seul puis « ## la definition » : la premiere ligne n'est qu'un titre
    if (def[1] === '#') chapeau = '';
    if (!def[2].replace(/\{\{[^{}]*\}\}|[\s.]/g, '') && !RENVOI.test(def[2])) { chapeau = def[2]; continue; }
    liste.push({ nature, flexion, wiki: `${chapeau} ${def[2]}`.trim() });
  }
  return liste;
}

const ENTITES = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', '#39': "'" };
const enTexte = (html) => html
  .replace(/<!--[\s\S]*?-->/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<sup[\s\S]*?<\/sup>/g, '')
  .replace(/<[^>]+>/g, '')
  .replace(/&(\w+|#39);/g, (m, e) => ENTITES[e] ?? m).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/\s+/g, ' ').replace(/\s+([,.)])/g, '$1').trim();

/** Le Wiktionnaire developpe lui-meme ses modeles : {{plantes|fr}} -> (Botanique). */
async function lireLesWikis(wikis, connus, garder) {
  await parPaquets(wikis.filter((w) => !(w in connus)), 150, async (lot) => {
    const text = lot.map((w, i) => `<div class="def-${i}-">${w.replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>/g, '')}</div><hr class="fin">`).join('\n');
    const j = await api({ action: 'parse', text, contentmodel: 'wikitext', prop: 'text', disablelimitreport: '1' });
    lot.forEach((w, i) => {
      const m = j.parse.text.match(new RegExp(`<div class="def-${i}-">([\\s\\S]*?)</div>\\s*<hr class="fin"`));
      connus[w] = m ? enTexte(m[1]) : '';
    });
    garder();
  });
}

/** Une ligne a l'ecran : on coupe a la fin d'une idee, jamais au milieu d'un mot. */
function raccourcir(texte, max) {
  let t = texte.replace(USAGES, '').replace(/\s*→.*$/, '').replace(/\s*(?:—\s*)?Note(?: d’usage)? :.*$/, '').replace(/\s*\([^)]*Unicode[^)]*\)/g, '')
    .replace(/^(\([^)]*\))(?:\s*\([^)]*\))+/, '$1')
    .replace(/^((?:\([^)]*\)\s*)*)(?:Un des )?noms? vernaculaires? d(?:e |[’'])[A-Z][^,]{3,40}, (.)/i, (_, e, c) => e + c.toUpperCase())
    .replace(/\s*\((?:sens \d+|Sens \d+|[A-Z][a-z]+ [a-z]+(?: [A-Z]?[a-zé.]+)*)\)/g, '').replace(/\s*[.:;,]+$/, '').trim();
  if (t.length <= max) return t;
  const phrase = t.slice(0, max + 1).match(/^(.{25,})(?:\.\s|\s?;\s)/);
  if (phrase) return phrase[1].trim();
  const virgule = t.slice(0, max + 1).match(/^(.{35,}),\s/);
  if (virgule && (virgule[1].match(/\(/g) || []).length === (virgule[1].match(/\)/g) || []).length) return `${virgule[1].trim()}…`;
  t = t.slice(0, max);
  return `${t.slice(0, t.lastIndexOf(' ')).replace(/[\s,;:(]+(?:de|du|des|d’un|d’une|la|le|les|l’|et|ou|en|à|au|aux|un|une|par|pour|dans|sur|qui|que|dont|avec)?$/i, '')}…`;
}

async function etapeBase(dossier) {
  const lire = (f, defaut) => (existsSync(path.join(dossier, f)) ? JSON.parse(readFileSync(path.join(dossier, f), 'utf8')) : defaut);
  const pages = lire('pages.json');
  const connus = lire('wikis.json', {});
  const parMot = new Map(MOTS.map((m) => [m, []]));
  for (const t of Object.keys(pages)) parMot.get(sansAccent(t))?.push(t);

  // ADNEE n'est que « Féminin de adné » : la definition est a la page adné
  const mere = (s) => (s.flexion || FORME.test(s.wiki)) && s.wiki.match(/\[\[([^\]|#]+)[^\]]*\]\][^\]]*$/)?.[1];
  const meres = [...parMot.values()].flat().flatMap((t) => sens(pages[t]).slice(0, 3).map((x) => mere(x) || cible(x))).filter((t) => t && !/[:/{}|<>]/.test(t));
  await chargerPages([...new Set(meres)], pages, () => writeFileSync(path.join(dossier, 'pages.json'), JSON.stringify(pages)));

  const candidats = new Map();
  for (const m of MOTS) {
    const choix = [];
    for (const titre of parMot.get(m)) {
      const s = sens(pages[titre]);
      const propres = s.filter((x) => !mere(x));
      if (propres.length) choix.push({ titre, propre: true, sens: propres.slice(0, 3) });
      else for (const f of s.slice(0, 1)) choix.push({ titre, propre: false, de: mere(f), sens: sens(pages[mere(f)] ?? '').filter((x) => !mere(x)).slice(0, 3) });
    }
    // NUISEZ : rien d'autre qu'une forme conjuguee, on dit de quel verbe
    if (!choix.some((c) => c.sens.length)) for (const titre of parMot.get(m)) {
      const v = sens(pages[titre], /^(verbe|verb)$/).slice(0, 1);
      if (v.length) choix.push({ titre, propre: true, sens: v });
    }
    candidats.set(m, choix.filter((c) => c.sens.length));
  }
  const vraiSens = (s) => sens(pages[cible(s)] ?? '').find((x) => !mere(x) && !cible(x));
  await lireLesWikis([...new Set([...candidats.values()].flat().flatMap((c) => c.sens.flatMap((x) => [x.wiki, ...(cible(x) && vraiSens(x) ? [vraiSens(x).wiki] : [])])))], connus,
    () => writeFileSync(path.join(dossier, 'wikis.json'), JSON.stringify(connus)));

  const sortie = {};
  for (const m of MOTS) {
    if (REDIGEES[m]) { sortie[m] = REDIGEES[m]; continue; }
    let choix = candidats.get(m);
    if (choix.some((c) => c.propre)) choix = choix.filter((c) => c.propre);
    const lignes = choix.map((c) => {
      const bon = (t) => t && t.replace(/\([^)]*\)\s*/g, '').length > 2 && !/manquante|à préciser|compléter/i.test(t);
      const lisibles = c.sens.map((x) => ({ x, t: connus[x.wiki] })).filter(({ t }) => bon(t));
      const choisi = lisibles.find(({ x, t }) => !VIEUX.test(t) && !cible(x)) ?? lisibles.find(({ x }) => !cible(x)) ?? lisibles[0];
      if (!choisi) return null;
      let { t: texte } = choisi;
      const vrai = cible(choisi.x) && vraiSens(choisi.x);
      if (vrai && bon(connus[vrai.wiki])) texte = `Variante de « ${cible(choisi.x)} » : ${connus[vrai.wiki]}`;
      // « Tête » tout seul est maigre : on ajoute le sens suivant
      const suivant = lisibles[lisibles.indexOf(choisi) + 1];
      if (texte.length < 14 && suivant && !cible(suivant.x)) texte = `${texte.replace(/[.\s]+$/, '')} ; ${suivant.t.replace(USAGES, '')}`;
      return { ...c, texte, variante: Boolean(cible(choisi.x)) };
    }).filter(Boolean).filter((c, _, l) => !c.variante || l.every((x) => x.variante))
      .filter((c, i, l) => l.findIndex((x) => x.texte === c.texte) === i).slice(0, 2);
    if (!lignes.length) continue;
    // L'accent aide a reconnaitre le mot : on ne l'ecrit que s'il y en a un, ou s'il y a deux mots
    sortie[m] = lignes.map((c) => {
      const accent = c.titre.toUpperCase() !== m || lignes.length > 1 ? `${c.titre} : ` : '';
      return accent + (c.propre ? '' : `forme de « ${c.de} » : `) + raccourcir(c.texte, lignes.length > 1 ? 75 : 120);
    }).join(' / ');
  }
  const sans = MOTS.filter((m) => !sortie[m]);
  writeFileSync(path.join(dossier, 'definitions.json'), JSON.stringify(sortie, null, 1));
  writeFileSync(SORTIE, `// Definitions courtes du programme « ${P.nom} » : generees par scripts/build_definitions_courts.mjs.
// Source : Wiktionnaire (https://fr.wiktionary.org), CC BY-SA 4.0, textes raccourcis ; quelques-unes redigees pour le club.
// Fichier charge a part, seulement dans ce programme.
export const ${P.constante}: Record<string, string> = {
${Object.entries(sortie).map(([m, d]) => `  ${m}: ${JSON.stringify(d)},`).join('\n')}
};
`);
  console.log(`${Object.keys(sortie).length} definitions sur ${MOTS.length} ; ${sans.length} sans : ${sans.join(' ')}`);
}

await { pages: etapePages, base: etapeBase }[etape](dossier, lexique);
