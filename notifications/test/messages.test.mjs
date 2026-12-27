import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { auClub, lots, nouvelleDuClub, plages, PROGRAMMES, rappelDuSoir, slugifier } from '../src/messages.js';
import { chiffrer, creerCles, jeton, octets } from '../src/webpush.js';

const [verbes, cheres, courts] = PROGRAMMES;
const t = Date.parse('2026-12-27T17:00:00Z'); // 18 h au club

test('heure et jour du club', () => {
  assert.deepEqual(auClub(t), { jour: '2026-12-27', heure: 18 });
  assert.deepEqual(auClub(Date.parse('2026-12-27T23:30:00Z')), { jour: '2026-12-28', heure: 0 });
});
test('plages et pseudos', () => {
  assert.equal(plages([7, 5, 6, 9, 9]), '5 à 7 et 9');
  assert.equal(plages([1, 2]), '1 et 2');
  assert.equal(slugifier('Klenz2.0'), 'KLENZ2_0');
});
test('on ne garde que de vraies validations recentes', () => {
  const bon = { type: 'BATCH_VALIDATED', player: 'TIBO', batchNumber: 5, timestamp: t - 1000 };
  assert.equal(lots({ a: bon, b: { ...bon, timestamp: t - 2 * 86400000 }, c: { ...bon, batchNumber: 'x' }, d: null, e: { ...bon, player: 3 } }, cheres, t).length, 1);
  assert.deepEqual(lots(null, cheres, t), []);
});
test('la vie du club, sans mes propres lots', () => {
  const v = (nom, lot, programme = cheres, quand = t) => ({ nom, slug: slugifier(nom), lot, programme, quand });
  assert.equal(nouvelleDuClub([v('TIBO', 5)], 'TIBO'), null);
  assert.deepEqual(nouvelleDuClub([v('TIBO', 5)], 'KLENZ'), { titre: 'TIBO a validé un lot', texte: 'Lot 5 (Lettres chères). Et toi ?', page: 'cheres', sujet: 'club' });
  assert.equal(nouvelleDuClub([v('TIBO', 5), v('TIBO', 6), v('TIBO', 6)], 'X').titre, 'TIBO a validé 2 lots');
  const m = nouvelleDuClub([v('TIBO', 5, cheres, t - 9), v('KLENZ', 1, courts)], 'X');
  assert.equal(m.titre, '2 membres ont avancé');
  assert.equal(m.texte, 'KLENZ : lot 1 (4 et 5 lettres)\nTIBO : lot 5 (Lettres chères)');
});
test('le rappel du soir', () => {
  const j = '2026-12-27';
  const profils = [
    { programme: verbes, profil: { currentBatch: 47, lastActive: '2026-12-26T10:00:00Z' } },
    { programme: courts, profil: { currentBatch: 0, lastActive: '2026-12-25T20:10:00Z', activeSession: { batchIndex: 0, currentIndex: 10, lastSaved: 1 } } },
    { programme: cheres, profil: null },
  ];
  assert.equal(rappelDuSoir(j, new Set([j, '2026-12-26']), profils), null, 'a deja joue');
  const r = rappelDuSoir(j, new Set(['2026-12-26', '2026-12-25', '2026-12-23']), profils);
  assert.equal(r.titre, 'Garde ta série de 2 jours');
  assert.match(r.texte, /^4 et 5 lettres, lot 1 : 10 tirages passés sur 30/);
  assert.equal(rappelDuSoir(j, new Set(['2026-12-22']), profils), null, 'cinq jours : on laisse tranquille');
  assert.equal(rappelDuSoir(j, new Set(['2026-12-20']), profils).titre, 'Ton lot t’attend');
  assert.match(rappelDuSoir(j, new Set(), [profils[0]]).texte, /^Verbes, lot 48/);
  assert.equal(rappelDuSoir(j, new Set(), []), null);
});

// Dechiffre comme un navigateur, avec node:crypto et non notre code
test('le message se dechiffre avec la cle de l’appareil', async () => {
  const appareil = createECDH('prime256v1'); appareil.generateKeys();
  const auth = randomBytes(16);
  const texte = JSON.stringify({ titre: 'Été', texte: 'Lot 5' });
  const recu = Buffer.from(await chiffrer(texte, { p256dh: appareil.getPublicKey('base64url'), auth: auth.toString('base64url') }));
  const sel = recu.subarray(0, 16); const n = recu[20]; const pub = recu.subarray(21, 21 + n); const corps = recu.subarray(21 + n);
  const h = (k, d) => createHmac('sha256', k).update(d).digest();
  const derive = (salt, ikm, info, l) => h(h(salt, ikm), Buffer.concat([info, Buffer.of(1)])).subarray(0, l);
  const ikm = derive(auth, appareil.computeSecret(pub), Buffer.concat([Buffer.from('WebPush: info\0'), appareil.getPublicKey(), pub]), 32);
  const d = createDecipheriv('aes-128-gcm', derive(sel, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), derive(sel, ikm, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(corps.subarray(-16));
  const clair = Buffer.concat([d.update(corps.subarray(0, -16)), d.final()]);
  assert.equal(clair.at(-1), 2);
  assert.equal(clair.subarray(0, -1).toString(), texte);
});
test('la signature est valable', async () => {
  const cles = await creerCles();
  const [a, b, c] = (await jeton('https://fcm.googleapis.com/fcm/send/x', cles, 'https://wwl-faizers.web.app')).split('.');
  assert.equal(JSON.parse(Buffer.from(b, 'base64url')).aud, 'https://fcm.googleapis.com');
  const pub = Buffer.from(octets(cles.publique));
  const cle = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${a}.${b}`), { key: cle, dsaEncoding: 'ieee-p1363' }, Buffer.from(c, 'base64url')));
});
