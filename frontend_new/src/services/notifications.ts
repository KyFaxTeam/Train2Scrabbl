import { useSyncExternalStore } from 'react';

/**
 * Notifications du club. Le service qui les envoie est dans `notifications/`
 * (Cloudflare Worker) ; ici, l'appareil demande l'accord du joueur et confie son
 * adresse de notification a ce service.
 */

/** Adresse du service. Vide = pas encore en ligne : rien n'est propose. */
const SERVICE_EN_LIGNE = 'https://faizers-notifs.faizers-notifs.workers.dev';
const LOCAL = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const SERVICE: string = import.meta.env.VITE_NOTIFS_URL || (LOCAL ? '' : SERVICE_EN_LIGNE);

export interface Reglages {
    /** Les autres valident un lot. */
    club: boolean;
    /** Je n'ai pas encore joue aujourd'hui. */
    rappel: boolean;
}
export const TOUT: Reglages = { club: true, rappel: true };

const CLE = 'faizers_notifs';
interface Garde { reglages: Reglages; pseudo: string; envoye: number }
const garde = (): Garde | null => { try { return JSON.parse(localStorage.getItem(CLE) || 'null') as Garde | null; } catch { return null; } };
const pseudo = () => { try { return (localStorage.getItem('faizers_verb_user') || '').trim(); } catch { return ''; } };

const abonnes = new Set<() => void>();
let version = 0;
const prevenir = () => { version += 1; abonnes.forEach(f => f()); };

/** `ailleurs` : l'appareil ne sait pas faire ici (iPhone hors de l'icone, vieux navigateur). */
export type EtatNotifs = 'hors-service' | 'ailleurs' | 'bloquees' | 'eteintes' | 'actives';

export function etatNotifs(): EtatNotifs {
    if (!SERVICE) return 'hors-service';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'ailleurs';
    if (Notification.permission === 'denied') return 'bloquees';
    return Notification.permission === 'granted' && garde() ? 'actives' : 'eteintes';
}
export const reglagesActuels = (): Reglages => garde()?.reglages ?? TOUT;

export function useNotifs(): { etat: EtatNotifs; reglages: Reglages } {
    useSyncExternalStore((f) => { abonnes.add(f); return () => { abonnes.delete(f); }; }, () => version);
    return { etat: etatNotifs(), reglages: reglagesActuels() };
}

async function appeler(chemin: string, corps?: unknown): Promise<Response> {
    const r = await fetch(`${SERVICE}${chemin}`, corps === undefined ? undefined : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
    });
    if (!r.ok) throw new Error(`service ${r.status}`);
    return r;
}

const octets = (b64: string): Uint8Array<ArrayBuffer> => {
    const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/'));
    const o = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) o[i] = s.charCodeAt(i);
    return o;
};
const memeCle = (a: ArrayBuffer | null, b: Uint8Array) => {
    if (!a) return false;
    const x = new Uint8Array(a);
    return x.length === b.length && x.every((v, i) => v === b[i]);
};

async function abonnement(): Promise<PushSubscription> {
    await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
    const reg = await navigator.serviceWorker.ready;
    const cle = octets(await (await appeler('/cle')).text());
    const deja = await reg.pushManager.getSubscription();
    if (deja) {
        if (memeCle(deja.options.applicationServerKey, cle)) return deja;
        await deja.unsubscribe();
    }
    return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle });
}

async function envoyer(reglages: Reglages): Promise<void> {
    const nom = pseudo();
    const abo = await abonnement();
    await appeler('/abonner', { abonnement: abo.toJSON(), pseudo: nom, ...reglages });
    localStorage.setItem(CLE, JSON.stringify({ reglages, pseudo: nom, envoye: Date.now() } satisfies Garde));
    prevenir();
}

/** A appeler depuis un clic : le navigateur n'ouvre sa demande d'accord qu'a ce moment. */
export async function activerNotifs(reglages: Reglages = TOUT): Promise<EtatNotifs> {
    const accord = await Notification.requestPermission();
    if (accord === 'granted') await envoyer(reglages);
    else prevenir();
    return etatNotifs();
}

export async function reglerNotifs(reglages: Reglages): Promise<void> {
    if (reglages.club || reglages.rappel) await envoyer(reglages);
    else await couperNotifs();
}

export async function couperNotifs(): Promise<void> {
    const reg = await navigator.serviceWorker.getRegistration(import.meta.env.BASE_URL);
    const abo = await reg?.pushManager.getSubscription();
    if (abo) {
        await appeler('/desabonner', { endpoint: abo.endpoint });
        await abo.unsubscribe();
    }
    localStorage.removeItem(CLE);
    prevenir();
}

export async function essayerNotifs(): Promise<void> {
    const abo = await abonnement();
    await appeler('/essai', { endpoint: abo.endpoint });
}

/** L'adresse de notification change parfois toute seule, et le pseudo aussi : on la redonne une fois par jour. */
export async function entretenirNotifs(): Promise<void> {
    const g = garde();
    if (!g || etatNotifs() !== 'actives') return;
    if (g.pseudo === pseudo() && Date.now() - g.envoye < 86_400_000) return;
    await envoyer(g.reglages).catch(() => { /* hors connexion : au prochain passage */ });
}
