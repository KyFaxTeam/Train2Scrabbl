/** Web Push : signature VAPID (RFC 8292) et chiffrement aes128gcm (RFC 8291), avec WebCrypto seul. */

const utf8 = new TextEncoder();
export const b64 = (o) => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const octets = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const coller = (...parties) => {
  const o = new Uint8Array(parties.reduce((n, p) => n + p.byteLength, 0));
  let i = 0;
  for (const p of parties) { o.set(new Uint8Array(p), i); i += p.byteLength; }
  return o;
};

export async function creerCles() {
  const p = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { publique: b64(await crypto.subtle.exportKey('raw', p.publicKey)), privee: await crypto.subtle.exportKey('jwk', p.privateKey) };
}

export async function jeton(endpoint, cles, sujet, maintenant = Date.now()) {
  const partie = (x) => b64(utf8.encode(JSON.stringify(x)));
  const corps = `${partie({ typ: 'JWT', alg: 'ES256' })}.${partie({ aud: new URL(endpoint).origin, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: sujet })}`;
  const cle = await crypto.subtle.importKey('jwk', cles.privee, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `${corps}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cle, utf8.encode(corps)))}`;
}

async function hkdf(sel, secret, info, longueur) {
  const k = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: sel, info }, k, longueur * 8);
}

export async function chiffrer(texte, { p256dh, auth }) {
  const cleAppareil = octets(p256dh);
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const moi = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const maPublique = await crypto.subtle.exportKey('raw', moi.publicKey);
  const lui = await crypto.subtle.importKey('raw', cleAppareil, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const partage = await crypto.subtle.deriveBits({ name: 'ECDH', public: lui }, moi.privateKey, 256);
  const ikm = await hkdf(octets(auth), partage, coller(utf8.encode('WebPush: info\0'), cleAppareil, maPublique), 32);
  const cek = await hkdf(sel, ikm, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(sel, ikm, utf8.encode('Content-Encoding: nonce\0'), 12);
  const cle = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const chiffre = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, cle, coller(utf8.encode(texte), Uint8Array.of(2)));
  const taille = new Uint8Array(4);
  new DataView(taille.buffer).setUint32(0, 4096);
  return coller(sel, taille, Uint8Array.of(maPublique.byteLength), maPublique, chiffre);
}

/** Rend le code HTTP du service de notification : 201 envoye, 404 ou 410 appareil disparu. */
export async function pousser(abonne, message, cles, sujet, { duree = 12 * 3600, envoi = fetch } = {}) {
  const r = await envoi(abonne.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(duree),
      Urgency: 'normal',
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      Authorization: `vapid t=${await jeton(abonne.endpoint, cles, sujet)}, k=${cles.publique}`,
    },
    body: await chiffrer(JSON.stringify(message), abonne),
  });
  return r.status;
}
