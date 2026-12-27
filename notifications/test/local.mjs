/**
 * Tout le chemin, sans rien toucher en ligne : fausse base du club et faux service
 * de notification ici, le vrai service dans wrangler dev.
 *   node test/local.mjs        (lance wrangler dev lui-meme, ~40 s)
 */
import { spawn, execSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createECDH, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const PORT = 8791, FAUX = 8792;
const maintenant = Date.now();
const jourDuClub = (t) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Porto-Novo' }).format(t);
const recus = [];
let codeAppareil = 201;
const base = {
  cheres_activity: { '-A': { type: 'BATCH_VALIDATED', player: 'TIBO', batchNumber: 1, timestamp: maintenant - 5000 } },
  players: { KLENZ: { currentBatch: 26, lastActive: new Date(maintenant - 86400000).toISOString() } },
  activite: { KLENZ: { [jourDuClub(maintenant - 86400000)]: true, [jourDuClub(maintenant - 2 * 86400000)]: true }, TIBO: { [jourDuClub(maintenant)]: true } },
};
createServer((q, r) => {
  const u = new URL(q.url, 'http://x');
  if (q.method === 'POST') { recus.push({ qui: u.pathname, auth: q.headers.authorization, enc: q.headers['content-encoding'] }); q.resume(); r.writeHead(codeAppareil).end(); return; }
  let v = base;
  for (const s of u.pathname.replace(/\.json$/, '').split('/').filter(Boolean)) v = v?.[s];
  if (v && u.searchParams.has('startAfter')) v = Object.fromEntries(Object.entries(v).filter(([k]) => k > JSON.parse(u.searchParams.get('startAfter'))));
  if (v && u.searchParams.get('limitToLast') === '1') v = Object.fromEntries(Object.entries(v).sort().slice(-1));
  r.setHeader('Content-Type', 'application/json'); r.end(JSON.stringify(v ?? null));
}).listen(FAUX);

const etat = mkdtempSync(path.join(tmpdir(), 'notifs-'));
execSync(`npx wrangler@4 d1 migrations apply faizers-notifs --local --persist-to "${etat}"`, { stdio: 'pipe', env: { ...process.env, CI: '1' } });
const w = spawn(`npx wrangler@4 dev --port ${PORT} --test-scheduled --persist-to "${etat}" --var BASE:http://127.0.0.1:${FAUX} --var HOTE_TEST:127.0.0.1:${FAUX} --var ORIGINES:http://localhost:5190`, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
let journal = '';
w.stdout.on('data', (d) => { journal += d; }); w.stderr.on('data', (d) => { journal += d; });
const S = `http://127.0.0.1:${PORT}`;
const poster = (chemin, corps, origine = 'http://localhost:5190') => fetch(S + chemin, { method: 'POST', headers: { Origin: origine }, body: JSON.stringify(corps) });
const abonnement = (nom) => { const e = createECDH('prime256v1'); e.generateKeys(); return { endpoint: `http://127.0.0.1:${FAUX}/${nom}`, keys: { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } }; };
/** Un passage a l'heure voulue. */
const passage = async (t) => { recus.length = 0; const r = await fetch(`${S}/cdn-cgi/handler/scheduled?time=${t}`); assert.equal(r.status, 200, await r.text()); return recus.map((x) => x.qui).sort(); };
const a = (h) => Date.parse(`${jourDuClub(maintenant)}T${String(h).padStart(2, '0')}:00:00+01:00`);

let echec = null;
try {
  for (let i = 0; ; i++) { try { await fetch(`${S}/cle`); break; } catch { if (i > 60) throw new Error('wrangler ne demarre pas'); await new Promise((r) => setTimeout(r, 500)); } }
  const [c1, c2] = await Promise.all([0, 1].map(async () => (await fetch(`${S}/cle`)).text()));
  assert.equal(c1, c2); assert.equal(Buffer.from(c1, 'base64url').length, 65);

  const ok = await poster('/abonner', { abonnement: abonnement('KLENZ'), pseudo: 'Klenz', club: true, rappel: true });
  assert.equal(ok.status, 204); assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5190');
  assert.equal((await poster('/abonner', { abonnement: abonnement('TIBO'), pseudo: 'TIBO', club: true, rappel: true })).status, 204);
  assert.equal((await poster('/abonner', { abonnement: { ...abonnement('x'), endpoint: 'https://ailleurs.example/x' }, pseudo: 'X' })).status, 400);
  assert.equal((await poster('/abonner', { abonnement: { endpoint: abonnement('x').endpoint }, pseudo: 'X' })).status, 400);
  assert.equal((await poster('/abonner', 'pas un objet', 'https://ailleurs.example')).headers.get('access-control-allow-origin'), null);

  recus.length = 0;
  assert.equal((await poster('/essai', { endpoint: abonnement('KLENZ').endpoint })).status, 204);
  assert.equal(recus.length, 1); assert.match(recus[0].auth, /^vapid t=.+, k=/); assert.equal(recus[0].enc, 'aes128gcm');
  assert.equal((await poster('/essai', { endpoint: abonnement('KLENZ').endpoint })).status, 429);

  assert.deepEqual(await passage(a(12)), [], 'premier passage : le passe n’est pas annonce');
  base.cheres_activity['-B'] = { type: 'BATCH_VALIDATED', player: 'TIBO', batchNumber: 2, timestamp: maintenant };
  assert.deepEqual(await passage(a(3)), [], 'la nuit');
  assert.deepEqual(await passage(a(13)), ['/KLENZ'], 'TIBO ne recoit pas son propre lot');
  base.cheres_activity['-C'] = { type: 'BATCH_VALIDATED', player: 'TIBO', batchNumber: 3, timestamp: maintenant };
  assert.deepEqual(await passage(a(14)), [], 'moins de trois heures apres');
  assert.deepEqual(await passage(a(17)), ['/KLENZ'], 'regroupe ensuite');
  assert.deepEqual(await passage(a(18)), ['/KLENZ'], 'rappel : TIBO a joue aujourd’hui');
  assert.deepEqual(await passage(a(19)), [], 'un seul rappel par jour');

  codeAppareil = 410;
  base.cheres_activity['-D'] = { type: 'BATCH_VALIDATED', player: 'BILBON', batchNumber: 3, timestamp: maintenant };
  assert.equal((await passage(a(20) + 1800000)).length, 2);
  base.cheres_activity['-E'] = { ...base.cheres_activity['-D'], batchNumber: 4 };
  assert.deepEqual(await passage(a(20) + 86400000), [], 'appareils disparus : retires');
  console.log('Tout le chemin est bon.');
} catch (e) { echec = e; console.error(e, '\n---\n', journal.slice(-3000)); }
if (process.platform === 'win32') { try { execSync(`taskkill /pid ${w.pid} /T /F`, { stdio: 'pipe' }); } catch { /* deja arrete */ } } else w.kill();
process.exit(echec ? 1 : 0);
