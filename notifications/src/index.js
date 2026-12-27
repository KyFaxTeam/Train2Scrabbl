/**
 * Notifications de Faizers.
 *
 * Le site confie ici l'adresse de notification d'un appareil (POST /abonner). Toutes
 * les dix minutes, le service lit la base du club, ouverte en lecture, et envoie :
 *  - la vie du club : les lots valides par les autres, regroupes ;
 *  - le rappel du soir : seulement a qui n'a pas joue de la journee.
 *
 * Plan gratuit de Cloudflare : 50 requetes sortantes par passage, d'ou les limites
 * plus bas. Au-dela de 40 appareils abonnes au club, il faudra envoyer en plusieurs fois.
 */
import { creerCles, pousser } from './webpush.js';
import { auClub, HEURES, lots, nouvelleDuClub, PAUSE_CLUB, PROGRAMMES, RAPPEL, rappelDuSoir, slugifier } from './messages.js';

const ABONNES_MAX = 500;
const ENVOIS_CLUB = 40;
const RAPPELS_PAR_PASSAGE = 4;
/** Les seuls services ou un navigateur recoit ses notifications : on n'ecrit nulle part ailleurs. */
const HOTES = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)$/;

const lireEtat = async (env, cle) => (await env.DB.prepare('SELECT valeur FROM etat WHERE cle = ?').bind(cle).first())?.valeur ?? null;
const ecrireEtat = (env, cle, valeur) => env.DB.prepare('INSERT INTO etat (cle, valeur) VALUES (?1, ?2) ON CONFLICT (cle) DO UPDATE SET valeur = ?2').bind(cle, String(valeur));

/** La cle d'envoi, creee a la premiere demande. INSERT OR IGNORE : deux demandes en meme temps gardent la meme. */
async function clesDuService(env) {
  const deja = await lireEtat(env, 'cles');
  if (deja) return JSON.parse(deja);
  await env.DB.prepare("INSERT OR IGNORE INTO etat (cle, valeur) VALUES ('cles', ?)").bind(JSON.stringify(await creerCles())).run();
  return JSON.parse(await lireEtat(env, 'cles'));
}

const adresseValable = (endpoint, env) => {
  try {
    const u = new URL(endpoint);
    if (env.HOTE_TEST && u.host === env.HOTE_TEST) return true;
    return u.protocol === 'https:' && !u.port && HOTES.test(u.hostname) && endpoint.length < 1000;
  } catch { return false; }
};
const base64 = (v, longueur) => typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v) && v.length === longueur;

async function envoyer(env, cles, abonne, message, duree) {
  let code = 0;
  try { code = await pousser(abonne, message, cles, env.SITE, { duree }); }
  catch (e) { console.warn('envoi impossible', String(e)); }
  if (code === 404 || code === 410) await env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(abonne.endpoint).run();
  else if (code < 200 || code >= 300) console.warn('envoi refuse', code, new URL(abonne.endpoint).host);
  return code >= 200 && code < 300;
}

// ---------- ce que le site demande ----------

async function repondre(requete, env) {
  const { pathname } = new URL(requete.url);
  if (requete.method === 'GET' && pathname === '/cle') return new Response((await clesDuService(env)).publique);
  if (requete.method !== 'POST') return new Response('Introuvable', { status: 404 });

  const texte = await requete.text();
  let d = null;
  try { d = texte.length < 4000 ? JSON.parse(texte) : null; } catch { /* refuse juste apres */ }
  if (!d || typeof d !== 'object') return new Response('Demande illisible', { status: 400 });

  if (pathname === '/abonner') {
    const { endpoint, keys } = d.abonnement ?? {};
    if (!adresseValable(endpoint, env) || !base64(keys?.p256dh, 87) || !base64(keys?.auth, 22) || typeof d.pseudo !== 'string' || !d.pseudo.trim()) {
      return new Response('Abonnement incomplet', { status: 400 });
    }
    const connu = await env.DB.prepare('SELECT 1 FROM abonnes WHERE endpoint = ?').bind(endpoint).first();
    if (!connu && (await env.DB.prepare('SELECT COUNT(*) AS n FROM abonnes').first()).n >= ABONNES_MAX) return new Response('Complet', { status: 503 });
    await env.DB.prepare(
      `INSERT INTO abonnes (endpoint, p256dh, auth, slug, club, rappel, vu) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (endpoint) DO UPDATE SET p256dh = ?2, auth = ?3, slug = ?4, club = ?5, rappel = ?6, vu = ?7`,
    ).bind(endpoint, keys.p256dh, keys.auth, slugifier(d.pseudo), d.club ? 1 : 0, d.rappel ? 1 : 0, Date.now()).run();
    return new Response(null, { status: 204 });
  }

  if (pathname === '/desabonner') {
    await env.DB.prepare('DELETE FROM abonnes WHERE endpoint = ?').bind(String(d.endpoint)).run();
    return new Response(null, { status: 204 });
  }

  if (pathname === '/essai') {
    // Marque et verifie d'un coup : une minute entre deux essais
    const abonne = await env.DB.prepare('UPDATE abonnes SET essai = ?1 WHERE endpoint = ?2 AND essai < ?3 RETURNING *')
      .bind(Date.now(), String(d.endpoint), Date.now() - 60_000).first();
    if (!abonne) return new Response('Un essai par minute', { status: 429 });
    const parti = await envoyer(env, await clesDuService(env), abonne, { titre: 'Faizers', texte: 'Les notifications marchent sur cet appareil.', page: 'stats', sujet: 'essai' }, 600);
    return new Response(null, { status: parti ? 204 : 502 });
  }
  return new Response('Introuvable', { status: 404 });
}

// ---------- toutes les dix minutes ----------

const lireBase = async (env, chemin) => {
  const r = await fetch(`${env.BASE}/${chemin}`);
  if (!r.ok) throw new Error(`base ${r.status} ${chemin.split('?')[0]}`);
  return r.json();
};

/** Rend le nombre d'envois. */
async function vieDuClub(env, maintenant) {
  const { heure } = auClub(maintenant);
  if (heure < HEURES.debut || heure >= HEURES.fin) return 0; // les lots de la nuit attendent le matin
  if (maintenant - Number(await lireEtat(env, 'club_dernier') ?? 0) < PAUSE_CLUB) return 0;
  const { results: abonnes } = await env.DB.prepare('SELECT * FROM abonnes WHERE club = 1 ORDER BY vu DESC LIMIT ?').bind(ENVOIS_CLUB).all();
  if (!abonnes.length) return 0;

  const reperes = [];
  const valides = (await Promise.all(PROGRAMMES.map(async (p) => {
    const repere = await lireEtat(env, `lu:${p.cle}`);
    if (repere === null) {
      // Premier passage : on part de maintenant, sans annoncer le passe
      const dernier = Object.keys(await lireBase(env, `${p.activite}.json?orderBy=%22%24key%22&limitToLast=1`) ?? {})[0];
      reperes.push(ecrireEtat(env, `lu:${p.cle}`, dernier ?? '-'));
      return [];
    }
    const neufs = await lireBase(env, `${p.activite}.json?orderBy=%22%24key%22&startAfter=${encodeURIComponent(JSON.stringify(repere))}&limitToLast=300`) ?? {};
    const derniere = Object.keys(neufs).sort().pop();
    if (derniere) reperes.push(ecrireEtat(env, `lu:${p.cle}`, derniere));
    return lots(neufs, p, maintenant);
  }))).flat();

  const envois = abonnes.map((a) => ({ a, m: nouvelleDuClub(valides, a.slug) })).filter((x) => x.m);
  if (envois.length) reperes.push(ecrireEtat(env, 'club_dernier', maintenant));
  // Le repere avance avant l'envoi : une panne fait perdre une nouvelle, jamais la repeter
  if (reperes.length) await env.DB.batch(reperes);
  const cles = envois.length ? await clesDuService(env) : null;
  await Promise.all(envois.map(({ a, m }) => envoyer(env, cles, a, m, 12 * 3600)));
  return envois.length;
}

async function rappels(env, maintenant) {
  const { jour, heure } = auClub(maintenant);
  if (heure < RAPPEL.debut || heure >= RAPPEL.fin) return 0;
  const { results } = await env.DB.prepare('SELECT DISTINCT slug FROM abonnes WHERE rappel = 1 AND (rappele IS NULL OR rappele <> ?) LIMIT ?').bind(jour, RAPPELS_PAR_PASSAGE).all();
  let envoyes = 0;
  await Promise.all(results.map(async ({ slug }) => {
    const [activite, grilles, ...profils] = await Promise.all([
      lireBase(env, `activite/${slug}.json?shallow=true`),
      lireBase(env, `training_log/${slug}.json?orderBy=%22%24key%22&limitToLast=100`),
      ...PROGRAMMES.map(async (p) => ({ programme: p, profil: await lireBase(env, `${p.joueurs}/${slug}.json`) })),
    ]);
    const { results: appareils } = await env.DB.prepare('UPDATE abonnes SET rappele = ?1 WHERE slug = ?2 AND rappel = 1 RETURNING *').bind(jour, slug).all();
    const joues = new Set([...Object.keys(activite ?? {}), ...Object.values(grilles ?? {}).filter((g) => Number.isFinite(g?.date)).map((g) => auClub(g.date).jour)]);
    const message = rappelDuSoir(jour, joues, profils);
    if (!message) return;
    const cles = await clesDuService(env);
    // Trois appareils au plus : un membre a son telephone, son ordinateur, une tablette
    await Promise.all(appareils.slice(0, 3).map((a) => envoyer(env, cles, a, message, 4 * 3600)));
    envoyes += 1;
  }));
  return envoyes;
}

export async function passage(env, maintenant) {
  // L'un ou l'autre, pour rester sous 50 requetes : les rappels ont trois heures pour partir
  const club = await vieDuClub(env, maintenant).catch((e) => { console.error('club', String(e)); return 0; });
  const rappel = club ? 0 : await rappels(env, maintenant);
  if (club || rappel) console.log(JSON.stringify({ club, rappel }));
}

export default {
  async fetch(requete, env) {
    const origine = requete.headers.get('Origin');
    const permise = origine && env.ORIGINES.split(',').includes(origine);
    const entetes = { Vary: 'Origin', 'Cache-Control': 'no-store', ...(permise && { 'Access-Control-Allow-Origin': origine, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' }) };
    if (requete.method === 'OPTIONS') return new Response(null, { status: 204, headers: entetes });
    let r;
    try { r = await repondre(requete, env); }
    catch (e) { console.error(String(e)); r = new Response('Erreur', { status: 500 }); }
    for (const [k, v] of Object.entries(entetes)) r.headers.set(k, v);
    return r;
  },
  async scheduled(evenement, env) {
    await passage(env, evenement.scheduledTime);
  },
};
