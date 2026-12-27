import { useSyncExternalStore } from 'react';

/**
 * Installer le site comme une application, selon l'appareil.
 *
 * - Chrome, Edge, Samsung Internet (Android, ordinateur) : le navigateur donne un
 *   evenement, notre bouton ouvre sa fenetre d'installation.
 * - iPhone, iPad, Firefox Android, Safari Mac : aucun site ne peut ouvrir cette
 *   fenetre ; on montre les gestes a faire.
 * - Navigateur integre (Facebook, Instagram...) : il faut d'abord en sortir.
 *
 * Ce module n'importe pas Firebase : il est charge avec le premier ecran.
 */

export type Installation =
    | 'installee'
    | 'bouton'
    | 'ios'
    | 'android'
    | 'firefox-android'
    | 'safari-mac'
    | 'integre'
    | 'impossible';

interface EvenementInstallation extends Event {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const CLE_INSTALLEE = 'faizers_app_installee';
const lire = (cle: string) => { try { return localStorage.getItem(cle); } catch { return null; } };
const ecrire = (cle: string, v: string | null) => {
    try { if (v === null) localStorage.removeItem(cle); else localStorage.setItem(cle, v); } catch { /* navigation privee */ }
};

let evenement: EvenementInstallation | null = null;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach(f => f());

if (typeof window !== 'undefined') {
    window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault(); // sinon Chrome affiche sa propre barre, au hasard
        evenement = e as EvenementInstallation;
        ecrire(CLE_INSTALLEE, null); // proposee par le navigateur : elle n'est pas (ou plus) installee
        prevenir();
    });
    window.addEventListener('appinstalled', () => {
        evenement = null;
        ecrire(CLE_INSTALLEE, '1');
        prevenir();
    });
}

/** Le site est ouvert depuis son icone, sans barre d'adresse. */
export const ouverteDepuisIcone = (): boolean =>
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;

export const estIOS = (): boolean =>
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    // L'iPad se presente comme un Mac, mais un Mac n'a pas d'ecran tactile
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export function etatInstallation(): Installation {
    const ua = navigator.userAgent;
    if (ouverteDepuisIcone()) return 'installee';
    if (evenement) return 'bouton';
    if (lire(CLE_INSTALLEE)) return 'installee';
    if (/FBAN|FBAV|FB_IAB|Instagram|Line\/|TikTok|musical_ly|; wv\)/.test(ua)) return 'integre';
    if (estIOS()) return 'ios';
    if (/Android/.test(ua)) return /Firefox/.test(ua) ? 'firefox-android' : 'android';
    if (/Macintosh/.test(ua) && /Version\/(1[7-9]|[2-9]\d).*Safari/.test(ua)) return 'safari-mac';
    return 'impossible';
}

export const useInstallation = (): Installation => useSyncExternalStore(
    (f) => { abonnes.add(f); return () => { abonnes.delete(f); }; },
    etatInstallation,
);

/** Ouvre la fenetre d'installation du navigateur. L'evenement ne sert qu'une fois. */
export async function installer(): Promise<boolean> {
    const e = evenement;
    if (!e) return false;
    await e.prompt();
    const { outcome } = await e.userChoice;
    evenement = null;
    prevenir();
    return outcome === 'accepted';
}

export const GESTES: Partial<Record<Installation, string[]>> = {
    ios: [
        'Touche Partager, le carré avec une flèche vers le haut. Sur un iPhone récent, il est derrière le bouton « … ».',
        'Fais défiler et choisis « Sur l’écran d’accueil ».',
        'Touche « Ajouter », puis ouvre Faizers depuis sa nouvelle icône et remets ton pseudo.',
    ],
    android: [
        'Ouvre le menu du navigateur (⋮ ou ≡).',
        'Choisis « Installer l’application » ou « Ajouter à l’écran d’accueil ».',
        'Confirme, puis ouvre Faizers depuis sa nouvelle icône.',
    ],
    'firefox-android': [
        'Ouvre le menu ⋮ de Firefox.',
        'Choisis « Installer » ou « Ajouter à l’écran d’accueil ».',
        'Confirme, puis ouvre Faizers depuis sa nouvelle icône.',
    ],
    'safari-mac': [
        'Dans la barre de menus, ouvre « Fichier ».',
        'Choisis « Ajouter au Dock », puis « Ajouter ».',
    ],
    integre: [
        'Tu es dans le navigateur d’une autre application : l’installation n’y marche pas.',
        'Ouvre son menu (⋮ ou …) et choisis « Ouvrir dans le navigateur ».',
        'Reviens ensuite sur cette page.',
    ],
};

// ---------- quand proposer ----------

const CLE_VISITES = 'faizers_jours_visite';
const CLE_PROPOSITION = 'faizers_proposition_appli';
const JOUR = 86_400_000;
const PAUSE = 14 * JOUR;
/** Entre l'application et les notifications : jamais deux cartes coup sur coup. */
const REPIT = 2 * JOUR;
const FOIS_MAX = 3;

/** Compte les jours differents ou l'appareil a ouvert le site. */
export function noterVisite(maintenant = new Date()): number {
    const jour = maintenant.toDateString();
    let v = { jour: '', n: 0 };
    try { v = { ...v, ...JSON.parse(lire(CLE_VISITES) || '{}') }; } catch { /* valeur abimee : on repart */ }
    if (v.jour !== jour) {
        v = { jour, n: v.n + 1 };
        ecrire(CLE_VISITES, JSON.stringify(v));
    }
    return v.n;
}

type Sujet = 'installer' | 'notifier';
type Refus = Partial<Record<Sujet, { quand: number; fois: number }>>;
const refus = (): Refus => { try { return JSON.parse(lire(CLE_PROPOSITION) || '{}') as Refus; } catch { return {}; } };

/**
 * Jamais a la premiere visite, puis trois fois au plus, a deux semaines d'ecart.
 * Ouverte depuis l'icone, l'application vient d'etre voulue : on n'attend pas un deuxieme jour
 * (sur iPhone, elle a sa propre memoire et ses visites repartent de zero).
 */
export function peutProposer(sujet: Sujet, visites: number, maintenant = Date.now()): boolean {
    if ((visites < 2 && !ouverteDepuisIcone()) || !lire('faizers_verb_user')) return false;
    const tout = refus();
    if (Object.values(tout).some(x => maintenant - x.quand < REPIT)) return false;
    const r = tout[sujet];
    return !r || (r.fois < FOIS_MAX && maintenant - r.quand > PAUSE);
}
export function noterProposition(sujet: Sujet): void {
    const tout = refus();
    ecrire(CLE_PROPOSITION, JSON.stringify({ ...tout, [sujet]: { quand: Date.now(), fois: (tout[sujet]?.fois ?? 0) + 1 } }));
}
