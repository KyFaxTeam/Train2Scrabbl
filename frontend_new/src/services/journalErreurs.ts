import { get, push, ref, runTransaction, set } from './databaseTransport';
import { base, cleMot, statsDesMots, type CleRevue } from './trainingProgressService';

/**
 * La memoire des erreurs du joueur, qui ne s'efface pas :
 *
 * - `betes_journal/{slug}/{categorie}/{mot}` : chaque mot passe par le carnet des
 *   Betes noires. Le carnet se vide quand le mot est retrouve ; le journal garde
 *   quand il y est entre, combien de fois, et quand il en est sorti.
 * - `passages/{slug}/{categorie}/{mot}/{id}` : chaque tirage joue, du premier au
 *   n-ieme : trouve ou non, le temps mis, les mots faux tapes avant de se raviser,
 *   l'attente avant la premiere frappe, le lot et le genre de session.
 */

export interface BeteJournal {
    /** Premiere entree au carnet. */
    premiere: number;
    /** Derniere entree au carnet. */
    entree: number;
    /** Nombre d'entrees au carnet. */
    fois: number;
    /** Sortie du carnet (mot retrouve) ; absente tant qu'il y est. */
    sortie?: number;
}

export interface Passage {
    /** Date du tirage. */
    q: number;
    ok: boolean;
    /** Secondes passees sur le tirage. */
    s: number;
    /** Mots faux tapes, dans l'ordre. */
    faux?: string[];
    /** Secondes avant la premiere frappe. */
    attente?: number;
    lot?: number;
    /** lot, betes (session Express), tiebreak, defi... */
    session?: string;
}

const journal = (slug: string, cle: CleRevue) => `verb_mastery/betes_journal/${slug}/${cle}`;

/** Des mots entrent au carnet des Betes noires. Un mot deja dedans n'est pas recompte. */
export async function noterEntreeBetes(slug: string, cle: CleRevue, mots: string[]): Promise<void> {
    const d = base();
    if (!d || !slug) return;
    const maintenant = Date.now();
    await Promise.all(mots.map(mot => runTransaction(ref(d, `${journal(slug, cle)}/${cleMot(mot)}`), (cur: BeteJournal | null) => {
        if (cur && !cur.sortie) return cur;
        return { premiere: cur?.premiere ?? maintenant, entree: maintenant, fois: (cur?.fois ?? 0) + 1 };
    }).catch(() => { /* le carnet reste a jour, le journal rattrapera a la prochaine entree */ })));
}

/** Des mots sortent du carnet : retrouves, ou retires par le joueur. Ils restent au journal. */
export async function noterSortieBetes(slug: string, cle: CleRevue, mots: string[]): Promise<void> {
    const d = base();
    if (!d || !slug) return;
    const maintenant = Date.now();
    await Promise.all(mots.map(mot => runTransaction(ref(d, `${journal(slug, cle)}/${cleMot(mot)}`), (cur: BeteJournal | null) => (
        // Un mot sorti du carnet avant que le journal existe : on garde sa sortie
        { premiere: cur?.premiere ?? maintenant, entree: cur?.entree ?? maintenant, fois: cur?.fois ?? 1, sortie: maintenant }
    )).catch(() => { /* sans consequence pour le carnet */ })));
}

/** Le carnet change d'un coup (ajout ou retrait a la main) : on note la difference. */
export async function noterCarnet(slug: string, cle: CleRevue, avant: string[], apres: string[]): Promise<void> {
    const a = new Set(avant);
    const b = new Set(apres);
    await Promise.all([
        noterEntreeBetes(slug, cle, apres.filter(m => !a.has(m))),
        noterSortieBetes(slug, cle, avant.filter(m => !b.has(m))),
    ]);
}

export async function lireJournalBetes(slug: string, cle: CleRevue): Promise<Record<string, BeteJournal>> {
    const d = base();
    if (!d || !slug) return {};
    try {
        return ((await get(ref(d, journal(slug, cle)))).val() ?? {}) as Record<string, BeteJournal>;
    } catch {
        return {};
    }
}

/**
 * Les Betes a faire travailler en premier : celles du carnet, puis celles deja
 * resolues, les plus souvent revenues d'abord, puis les plus anciennement sorties.
 * `carnet` : le carnet actuel, dans l'ordre du profil.
 */
export function betesEnTete(carnet: string[], journalBetes: Record<string, BeteJournal>): { mot: string; resolue: boolean; fois: number }[] {
    const dansCarnet = new Set(carnet.map(cleMot));
    const resolues = Object.entries(journalBetes)
        .filter(([mot, b]) => b.sortie && !dansCarnet.has(mot))
        .sort(([, a], [, b]) => b.fois - a.fois || (a.sortie ?? 0) - (b.sortie ?? 0))
        .map(([mot, b]) => ({ mot, resolue: true, fois: b.fois }));
    return [
        ...carnet.map(mot => ({ mot, resolue: false, fois: journalBetes[cleMot(mot)]?.fois ?? 1 })),
        ...resolues,
    ];
}

/** Un tirage joue au club, garde avec ses hesitations. */
export async function noterPassage(slug: string, cle: CleRevue, mot: string, p: Omit<Passage, 'q'>): Promise<void> {
    const d = base();
    if (!d || !slug || !mot) return;
    const entree: Passage = { q: Date.now(), ok: p.ok, s: Math.round(Math.max(0, p.s) * 10) / 10 };
    if (p.faux?.length) entree.faux = p.faux.slice(0, 20);
    if (p.attente !== undefined) entree.attente = Math.round(Math.max(0, p.attente) * 10) / 10;
    if (p.lot) entree.lot = p.lot;
    if (p.session) entree.session = p.session;
    try {
        await set(push(ref(d, `verb_mastery/passages/${slug}/${cle}/${cleMot(mot)}`)), entree);
    } catch { /* le tirage compte quand meme pour le lot */ }
}

/** Tous les passages du joueur dans une categorie : mot -> passages, du premier au dernier. */
export async function lirePassages(slug: string, cle: CleRevue): Promise<Record<string, Passage[]>> {
    const d = base();
    if (!d || !slug) return {};
    try {
        const brut = ((await get(ref(d, `verb_mastery/passages/${slug}/${cle}`))).val() ?? {}) as Record<string, Record<string, Passage>>;
        return Object.fromEntries(Object.entries(brut).map(([mot, ps]) => [mot, Object.values(ps).sort((a, b) => a.q - b.q)]));
    } catch {
        return {};
    }
}

/** Les Betes du joueur pour le training d'une categorie : carnet actuel lu en base, puis les resolues. */
export async function betesAReviser(slug: string, cle: CleRevue): Promise<{ mot: string; resolue: boolean; fois: number }[]> {
    const d = base();
    if (!d || !slug) return [];
    try {
        const [carnet, journalBetes] = await Promise.all([
            get(ref(d, `verb_mastery/${cle === 'verbes' ? '' : `${cle}_`}players/${slug}/blacklistedVerbs`)).then(s => (Array.isArray(s.val()) ? s.val() : []) as string[]),
            lireJournalBetes(slug, cle),
        ]);
        return betesEnTete(carnet, journalBetes);
    } catch {
        return [];
    }
}

/** Moins de passages chronometres que cela : pas de quartile fiable, l'attente ne compte pas. */
const PASSAGES_MIN_QUARTILE = 8;

/** Le troisieme quartile d'une serie (au-dela : les 25 % les plus longues). */
export function troisiemeQuartile(valeurs: number[]): number | null {
    if (valeurs.length < PASSAGES_MIN_QUARTILE) return null;
    const v = [...valeurs].sort((a, b) => a - b);
    const pos = (v.length - 1) * 0.75;
    const bas = Math.floor(pos);
    return v[bas] + (v[Math.min(bas + 1, v.length - 1)] - v[bas]) * (pos - bas);
}

/**
 * Les mots obligatoires au training de la categorie, avec la date de leur derniere
 * erreur : tirage rate, Betes noires (au carnet ou deja resolues), mot faux tape, attente avant
 * la premiere frappe au-dela du 3e quartile de ses attentes habituelles. Un mot
 * obligatoire est fait quand il a ete retrouve sur plateau apres cette date.
 */
export async function lireObligatoires(slug: string, cle: CleRevue): Promise<Map<string, number>> {
    const oblig = new Map<string, number>();
    const d = base();
    if (!d || !slug) return oblig;
    const noter = (k: string, quand: number) => oblig.set(k, Math.max(oblig.get(k) ?? 0, quand));
    try {
        const [carnet, journalBetes, passages, stats] = await Promise.all([
            get(ref(d, `verb_mastery/${cle === 'verbes' ? '' : `${cle}_`}players/${slug}/blacklistedVerbs`))
                .then(s => ((Array.isArray(s.val()) ? s.val() : []) as string[]).map(cleMot))
                .catch(() => []),
            lireJournalBetes(slug, cle),
            lirePassages(slug, cle),
            statsDesMots(cle),
        ]);
        // Avant le journal, seul le compteur d'échecs subsiste. « last » peut
        // dater d'une réussite, donc toute réussite sur plateau suffit alors.
        for (const [mot, joueurs] of Object.entries(stats ?? {})) {
            if (joueurs?.[slug]?.f > 0) noter(cleMot(mot), 0);
        }
        for (const k of carnet) noter(k, journalBetes[k]?.entree ?? 0);
        for (const [k, b] of Object.entries(journalBetes)) noter(k, b.entree);
        const q3 = troisiemeQuartile(Object.values(passages).flat().map(p => p.attente).filter((a): a is number => typeof a === 'number'));
        for (const [k, ps] of Object.entries(passages)) {
            for (const p of ps) {
                if (p.ok === false || p.faux?.length || (q3 !== null && (p.attente ?? 0) > q3)) noter(k, p.q);
            }
        }
    } catch { /* sans journal, aucun mot n'est impose */ }
    return oblig;
}

/**
 * Les mots d'un lot a servir, les obligatoires encore a faire d'abord, les plus
 * lourds en tete (Bete au carnet, nombre de retours au carnet, grilles ratees au
 * training), puis le reste au hasard.
 */
export function ordreDuLot(mots: string[], aFaire: Set<string>, ratesAuTraining: Record<string, number> = {}, carnet: Set<string> = new Set()): string[] {
    const melange = [...mots];
    for (let i = melange.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [melange[i], melange[j]] = [melange[j], melange[i]];
    }
    const poids = (mot: string) => {
        const k = cleMot(mot);
        return (aFaire.has(k) ? 1000 : 0) + (carnet.has(k) ? 100 : 0) + (ratesAuTraining[k] ?? 0) * 5;
    };
    const p = new Map(melange.map(m => [m, poids(m)]));
    return melange.sort((a, b) => p.get(b)! - p.get(a)!);
}
