import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, Hourglass, Swords } from 'lucide-react';
import { NOM_CATEGORIE, type CleRevue } from '../../services/trainingProgressService';
import {
    ajouterJours, CATEGORIES, dateDuJour, DEBUT_DU_COMPTE, jourLocal, lireMemoire, lundiDe, plateauParSemaine,
    type JourStats, type MemoireCategorie, type StatsJoueur,
} from '../../services/statsJoueur';

/** L'activite du joueur dans les categories du club, pour l'onglet Stats. */

const PAGE: Record<CleRevue, string> = { cheres: '/cheres', verbes: '/verbs', sept: '/scrabbles', longs: '/scrabbles/8', courts: '/courts' };
const COURT: Record<CleRevue, string> = { cheres: 'Chères', verbes: 'Verbes', sept: '7 L', longs: '8 L+', courts: '4-5 L' };
const TEXTE: Record<CleRevue, string> = { cheres: 'text-purple-700', verbes: 'text-emerald-700', sept: 'text-blue-700', longs: 'text-teal-700', courts: 'text-rose-700' };

const NIVEAUX = ['bg-slate-100', 'bg-emerald-200', 'bg-emerald-400', 'bg-emerald-600', 'bg-emerald-800'];
const niveau = (v: number) => (v === 0 ? 0 : v <= 10 ? 1 : v <= 30 ? 2 : v <= 90 ? 3 : 4);
const SEMAINES = 26;

const fmt = (jour: string, o: Intl.DateTimeFormatOptions) => dateDuJour(jour).toLocaleDateString('fr-FR', o);
const nomSemaine = (lundi: string) => {
    const dim = ajouterJours(lundi, 6);
    const memeMois = lundi.slice(0, 7) === dim.slice(0, 7);
    return `${fmt(lundi, memeMois ? { day: 'numeric' } : { day: 'numeric', month: 'short' })} – ${fmt(dim, { day: 'numeric', month: 'short' })}`;
};
const s = (n: number) => (n > 1 ? 's' : '');
/** 1, 2, 3, 7 -> « 1–3, 7 » */
const plages = (lots: number[]): string => {
    const out: [number, number][] = [];
    for (const n of [...lots].sort((a, b) => a - b)) {
        const d = out[out.length - 1];
        if (d && d[1] === n - 1) d[1] = n; else out.push([n, n]);
    }
    return out.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(', ');
};
const duree = (sec: number) => (sec < 60 ? `${sec} s` : `${Math.floor(sec / 60)} min ${String(sec % 60).padStart(2, '0')}`);

const Carte: React.FC<{ titre: string; icone: React.ReactNode; testid: string; children: React.ReactNode }> = ({ titre, icone, testid, children }) => (
    <section data-testid={testid} className="rounded-xl bg-white p-4 shadow-sm sm:p-5">
        <h2 className="mb-3 flex items-center gap-2 font-semibold text-slate-700">{icone}{titre}</h2>
        {children}
    </section>
);

const OuJenSuis: React.FC<{ stats: StatsJoueur }> = ({ stats }) => (
    <Carte titre="Où j’en suis" icone={<BookOpen className="h-5 w-5 text-blue-500" />} testid="stats-places">
        <ul className="divide-y divide-slate-100">
            {stats.places.map((p) => {
                const palier = p.valides.filter(l => l <= p.total).length;
                return (
                    <li key={p.cle} data-testid={`stats-place-${p.cle}`} className="py-2.5 first:pt-0 last:pb-0">
                        <div className="flex items-baseline justify-between gap-2">
                            <Link to={PAGE[p.cle]} className={clsx('text-sm font-bold hover:underline', TEXTE[p.cle])}>{NOM_CATEGORIE[p.cle]}</Link>
                            <span className="text-xs tabular-nums text-slate-500">
                                <strong className="text-sm text-slate-800">{palier}</strong>/{p.total} lots validés
                            </span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span>Lot {p.lot} · {p.tirage ? <span className="tabular-nums">{p.tirage}/30 tirages passés</span> : 'à commencer'}</span>
                            {p.plateau.slice(0, 2).map(l => (
                                <Link key={l.lot} to={`${PAGE[p.cle]}?vue=plateau&lot=${l.lot}`} className="inline-flex items-center gap-1 font-medium text-slate-700 underline decoration-slate-300 underline-offset-2">
                                    <Swords className="h-3 w-3" />Plateau lot {l.lot} · <span className="tabular-nums">{l.trouves}/{l.mots}</span>
                                </Link>
                            ))}
                            {p.plateau.length > 2 && <span>et {p.plateau.length - 2} autre{s(p.plateau.length - 2)}</span>}
                            {p.betes > 0 && <span>{p.betes} Bête{s(p.betes)} Noire{s(p.betes)}</span>}
                        </div>
                    </li>
                );
            })}
        </ul>
    </Carte>
);

const Cellule: React.FC<{ jour?: JourStats; cle: CleRevue }> = ({ jour, cle }) => {
    const lots = jour?.lots[cle] ?? [];
    const defi = cle === 'verbes' ? jour?.lotsDefi ?? [] : [];
    const t = jour?.tirages[cle];
    if (!lots.length && !defi.length && !t) return <span className="text-slate-300">–</span>;
    return (
        <span className="block leading-tight">
            {lots.length > 0 && (
                <span className={clsx('block font-bold', TEXTE[cle])}>
                    <Check aria-label="validé" className="mr-0.5 inline h-3 w-3" strokeWidth={3} />{plages(lots)}
                </span>
            )}
            {defi.length > 0 && <span className="block font-bold text-amber-700">Défi {plages(defi)}</span>}
            {t && <span className="block tabular-nums text-slate-600">{t.ok}/{t.n}</span>}
        </span>
    );
};

const JourParJour: React.FC<{ stats: StatsJoueur }> = ({ stats }) => {
    const aujourdhui = jourLocal();
    const semaineActuelle = lundiDe(aujourdhui);
    const [lundi, setLundi] = useState(semaineActuelle);
    const semaines = useMemo(
        () => Array.from({ length: SEMAINES }, (_, i) => ajouterJours(semaineActuelle, (i - SEMAINES + 1) * 7)),
        [semaineActuelle]
    );
    const jours = Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i));
    const actifs = jours.filter(j => (stats.jours[j]?.volume ?? 0) > 0);
    const lots = jours.reduce((n, j) => n + CATEGORIES.reduce((m, c) => m + (stats.jours[j]?.lots[c]?.length ?? 0), 0) + (stats.jours[j]?.lotsDefi.length ?? 0), 0);
    const grilles = jours.reduce((n, j) => n + (stats.jours[j]?.grilles.length ?? 0), 0);

    return (
        <Carte titre="Jour par jour" icone={<CalendarDays className="h-5 w-5 text-emerald-600" />} testid="stats-jours">
            <div className="flex justify-end overflow-hidden" role="group" aria-label="Choisir une semaine">
                {semaines.map((l, i) => {
                    const mois = i === 0 || l.slice(0, 7) !== semaines[i - 1].slice(0, 7);
                    return (
                        <button
                            key={l} type="button" onClick={() => setLundi(l)} aria-pressed={l === lundi}
                            aria-label={`Semaine du ${nomSemaine(l)}`}
                            className={clsx('flex w-5 shrink-0 flex-col items-center gap-[3px] rounded-md pb-1', l === lundi ? 'bg-slate-200' : 'hover:bg-slate-50')}
                        >
                            <span className="relative h-4 w-full">
                                {mois && <span className="absolute left-0.5 top-0 whitespace-nowrap text-[10px] text-slate-500">{fmt(l, { month: 'short' })}</span>}
                            </span>
                            {Array.from({ length: 7 }, (_, j) => {
                                const id = ajouterJours(l, j);
                                return <span key={id} className={clsx('h-3.5 w-3.5 rounded-sm', id > aujourdhui ? 'bg-transparent' : NIVEAUX[niveau(stats.jours[id]?.volume ?? 0)])} />;
                            })}
                        </button>
                    );
                })}
            </div>
            <div className="mt-1 flex items-center justify-end gap-1 text-[11px] text-slate-500">
                Moins {NIVEAUX.map(n => <span key={n} className={clsx('h-2.5 w-2.5 rounded-sm', n)} />)} Plus
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
                <button type="button" aria-label="Semaine précédente" onClick={() => setLundi(ajouterJours(lundi, -7))} className="flex h-11 w-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100">
                    <ChevronLeft className="h-5 w-5" />
                </button>
                <div className="text-center">
                    <p className="text-sm font-bold text-slate-800" data-testid="stats-semaine">{nomSemaine(lundi)}</p>
                    <p className="text-xs text-slate-500">
                        {actifs.length} jour{s(actifs.length)} actif{s(actifs.length)} · {lots} lot{s(lots)} · {grilles} grille{s(grilles)}
                    </p>
                </div>
                <button type="button" aria-label="Semaine suivante" disabled={lundi >= semaineActuelle} onClick={() => setLundi(ajouterJours(lundi, 7))} className="flex h-11 w-11 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100 disabled:opacity-30">
                    <ChevronRight className="h-5 w-5" />
                </button>
            </div>

            <table className="mt-2 w-full table-fixed text-left text-[11px] sm:text-xs">
                <thead>
                    <tr className="text-slate-500">
                        <th scope="col" className="w-12 py-1 font-medium sm:w-16">Jour</th>
                        {CATEGORIES.map(c => <th key={c} scope="col" className={clsx('py-1 font-bold', TEXTE[c])}>{COURT[c]}</th>)}
                        <th scope="col" className="py-1 font-bold text-slate-700">Plateau</th>
                    </tr>
                </thead>
                <tbody>
                    {jours.map((j) => {
                        const d = stats.jours[j];
                        const g = d?.grilles ?? [];
                        return (
                            <tr key={j} data-testid={`stats-jour-${j}`} className={clsx('border-t border-slate-100 align-top', j === aujourdhui && 'bg-emerald-50/70', j > aujourdhui && 'opacity-40')}>
                                <th scope="row" className="py-2 font-medium text-slate-700">{fmt(j, { weekday: 'short', day: 'numeric' })}</th>
                                {CATEGORIES.map(c => <td key={c} className="break-words py-2 pr-1"><Cellule jour={d} cle={c} /></td>)}
                                <td className="py-2 tabular-nums">
                                    {g.length ? <span className="text-slate-600">{g.filter(x => x.statut === 'trouve').length}/{g.length}</span> : <span className="text-slate-300">–</span>}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
            <p className="mt-2 text-[11px] leading-snug text-slate-500">
                <Check className="inline h-3 w-3" strokeWidth={3} /> lot validé · 9/11 : trouvés sur joués.
                {lundi < DEBUT_DU_COMPTE && ' Les tirages sont comptés un par un depuis le 16 décembre 2026 ; avant, seuls les lots validés ont une date.'}
            </p>
        </Carte>
    );
};

const SurPlateau: React.FC<{ stats: StatsJoueur }> = ({ stats }) => {
    const semaines = useMemo(() => plateauParSemaine(stats.journal).slice(0, 8), [stats.journal]);
    return (
        <Carte titre="Vitesse sur plateau" icone={<Swords className="h-5 w-5 text-slate-600" />} testid="stats-plateau">
            {semaines.length === 0 ? (
                <p className="text-sm text-slate-500">Joue une grille au Training : ta réussite et ton temps s’afficheront ici, semaine par semaine.</p>
            ) : (
                <>
                    <table className="w-full table-fixed text-right text-xs tabular-nums text-slate-700">
                        <thead className="text-slate-500">
                            <tr>
                                <th scope="col" className="w-[32%] py-1 text-left font-medium">Semaine</th>
                                <th scope="col" className="py-1 font-medium">Trouvées</th>
                                <th scope="col" className="py-1 font-medium">Points</th>
                                <th scope="col" className="py-1 font-medium">Temps</th>
                            </tr>
                        </thead>
                        <tbody>
                            {semaines.map(x => (
                                <tr key={x.lundi} className="border-t border-slate-100">
                                    <th scope="row" className="py-2 text-left font-medium">{nomSemaine(x.lundi)}</th>
                                    <td className="py-2"><strong>{x.trouvees}</strong>/{x.grilles}</td>
                                    <td className="py-2">{x.points} %</td>
                                    <td className="py-2">{x.secondes === null ? '–' : duree(x.secondes)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className="mt-2 text-[11px] leading-snug text-slate-500">
                        Points : tes points sur ceux du top. Temps : ton temps habituel quand tu trouves (médiane).
                    </p>
                </>
            )}
        </Carte>
    );
};

const Memoire: React.FC<{ stats: StatsJoueur; slug: string }> = ({ stats, slug }) => {
    const [memoire, setMemoire] = useState<MemoireCategorie[] | null>(null);
    useEffect(() => {
        let actif = true;
        lireMemoire(slug, stats).then(m => { if (actif) setMemoire(m); });
        return () => { actif = false; };
    }, [slug, stats]);
    if (!stats.places.some(p => p.valides.length > 0)) return null;

    return (
        <Carte titre="À revoir" icone={<Hourglass className="h-5 w-5 text-orange-500" />} testid="stats-memoire">
            {memoire === null ? <p className="text-sm text-slate-400">Chargement…</p> : (
                <ul className="space-y-4">
                    {memoire.map(m => (
                        <li key={m.cle} data-testid={`stats-memoire-${m.cle}`}>
                            <p className="text-sm text-slate-600">
                                <span className={clsx('font-bold', TEXTE[m.cle])}>{NOM_CATEGORIE[m.cle]}</span> :{' '}
                                {m.anciens > 0
                                    ? <><strong className="tabular-nums text-slate-800">{m.anciens}</strong> mot{s(m.anciens)} sur {m.mots} pas revu{s(m.anciens)} depuis plus de 30 jours</>
                                    : <>tes {m.mots} mots ont été vus ces 30 derniers jours</>}
                            </p>
                            <div className="mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                                {([['recents', 'bg-emerald-600'], ['moyens', 'bg-emerald-300'], ['anciens', 'bg-orange-400']] as const).map(([k, c]) =>
                                    m[k] > 0 && <span key={k} className={c} style={{ width: `${(m[k] / m.mots) * 100}%` }} />)}
                            </div>
                            {m.lots.length > 0 && (
                                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                                    {m.lots.slice(0, 3).map(l => (
                                        <Link key={l.lot} to={`${PAGE[m.cle]}?vue=plateau&lot=${l.lot}`} className="inline-flex min-h-9 items-center rounded-full bg-orange-50 px-3 font-bold text-orange-800 hover:bg-orange-100">
                                            Lot {l.lot} · {l.jours > 3650 ? 'sans date' : `${l.jours} j`}
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            {memoire !== null && (
                <p className="mt-3 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                    {[['bg-emerald-600', 'moins de 7 j'], ['bg-emerald-300', '7 à 30 j'], ['bg-orange-400', 'plus de 30 j']].map(([c, t]) => (
                        <span key={t} className="inline-flex items-center gap-1"><span className={clsx('h-2 w-2 rounded-full', c)} />{t}</span>
                    ))}
                </p>
            )}
        </Carte>
    );
};

export const SuiviClub: React.FC<{ stats: StatsJoueur; slug: string }> = ({ stats, slug }) => (
    <>
        <OuJenSuis stats={stats} />
        <Memoire stats={stats} slug={slug} />
        <JourParJour stats={stats} />
        <SurPlateau stats={stats} />
    </>
);
