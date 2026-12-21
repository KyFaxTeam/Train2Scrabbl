import React, { useEffect, useMemo, useState } from 'react';
import { clsx } from 'clsx';
import { BookOpenCheck, Check, Loader2, Search, SkipForward, X } from 'lucide-react';
import { motsRevises, type MotRevise, type StatutExercice } from '../../services/trainingHistory';
import type { TrainingMode } from '../../services/trainingService';

const MODE_COURT: Record<TrainingMode, string> = { cap: 'CAP', verbes: 'Verbes', cheres: 'Chères', libre: '7 L', longs: '8 L+', courts: '4-5 L' };

type Filtre = 'tous' | StatutExercice;

const FILTRES: { id: Filtre; label: string }[] = [
    { id: 'tous', label: 'Tous' },
    { id: 'trouve', label: 'Trouvés' },
    { id: 'rate', label: 'Ratés' },
    { id: 'passe', label: 'Passés' },
];

const AFFICHES = 400;

function quand(date: number): string {
    if (!date) return '';
    const jour = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const ecart = Math.round((jour(new Date()) - jour(new Date(date))) / 86_400_000);
    if (ecart <= 0) return 'aujourd’hui';
    if (ecart === 1) return 'hier';
    if (ecart < 7) return `il y a ${ecart} j`;
    return new Date(date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

const IconeStatut: React.FC<{ statut: StatutExercice }> = ({ statut }) => (
    <span
        className={clsx(
            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
            statut === 'trouve' ? 'bg-emerald-100 text-emerald-700' : statut === 'rate' ? 'bg-red-100 text-red-600' : 'bg-slate-100 text-slate-500'
        )}
        title={statut === 'trouve' ? 'Trouvé au dernier essai' : statut === 'rate' ? 'Raté au dernier essai' : 'Passé au dernier essai'}
    >
        {statut === 'trouve' ? <Check className="h-4 w-4" strokeWidth={3} /> : statut === 'rate' ? <X className="h-4 w-4" strokeWidth={3} /> : <SkipForward className="h-3.5 w-3.5" />}
    </span>
);

/** Les mots deja travailles a l'entrainement : combien, lesquels, trouves ou rates. */
export const MotsRevises: React.FC<{ onClose: () => void }> = ({ onClose }) => {
    const [mots, setMots] = useState<MotRevise[] | null>(null);
    const [filtre, setFiltre] = useState<Filtre>('tous');
    const [recherche, setRecherche] = useState('');

    useEffect(() => {
        let actif = true;
        motsRevises().then(m => { if (actif) setMots(m); });
        return () => { actif = false; };
    }, []);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const kpi = useMemo(() => {
        const liste = mots ?? [];
        const essais = liste.reduce((s, m) => s + m.essais, 0);
        const trouves = liste.reduce((s, m) => s + m.trouves, 0);
        const parDernier = (s: StatutExercice) => liste.filter(m => m.dernier === s).length;
        return {
            mots: liste.length,
            essais,
            reussite: essais ? Math.round((trouves / essais) * 100) : 0,
            trouve: parDernier('trouve'),
            rate: parDernier('rate'),
            passe: parDernier('passe'),
        };
    }, [mots]);

    const visibles = useMemo(() => {
        const q = recherche.trim().toUpperCase();
        return (mots ?? []).filter(m =>
            (filtre === 'tous' || m.dernier === filtre)
            && (!q || m.mot.includes(q) || (m.origine ?? '').toUpperCase().includes(q))
        );
    }, [mots, filtre, recherche]);

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-3"
            role="dialog" aria-modal="true" aria-labelledby="mots-revises-titre" data-testid="training-mots-revises"
            onClick={onClose}
        >
            <div
                className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <h2 id="mots-revises-titre" className="flex items-center gap-2 text-base font-black text-slate-800">
                        <BookOpenCheck className="h-5 w-5 text-emerald-600" /> Mes mots révisés
                    </h2>
                    <button onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                {mots === null ? (
                    <div className="flex items-center justify-center py-16 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : (
                    <>
                        <div className="grid grid-cols-4 gap-2 px-4 pt-3">
                            {[
                                { v: kpi.mots, l: 'mots', c: 'text-slate-900', t: 'kpi-mots' },
                                { v: kpi.essais, l: 'exercices', c: 'text-slate-900', t: 'kpi-essais' },
                                { v: `${kpi.reussite} %`, l: 'réussite', c: 'text-emerald-700', t: 'kpi-reussite' },
                                { v: kpi.rate + kpi.passe, l: 'à revoir', c: 'text-red-600', t: 'kpi-a-revoir' },
                            ].map(k => (
                                <div key={k.l} className="rounded-2xl bg-slate-50 px-2 py-2 text-center">
                                    <div data-testid={k.t} className={clsx('text-lg font-black tabular-nums leading-tight', k.c)}>{k.v}</div>
                                    <div className="text-[11px] font-medium text-slate-500">{k.l}</div>
                                </div>
                            ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 px-4 pt-3">
                            <div role="tablist" aria-label="Filtrer par dernier résultat" className="flex rounded-full bg-slate-100 p-0.5 text-xs font-bold">
                                {FILTRES.map(f => {
                                    const n = f.id === 'tous' ? kpi.mots : kpi[f.id];
                                    return (
                                        <button
                                            key={f.id}
                                            role="tab"
                                            aria-selected={filtre === f.id}
                                            onClick={() => setFiltre(f.id)}
                                            className={clsx('rounded-full px-2.5 py-1 whitespace-nowrap',
                                                filtre === f.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700')}
                                        >
                                            {f.label} <span className="tabular-nums font-semibold text-slate-400">{n}</span>
                                        </button>
                                    );
                                })}
                            </div>
                            <label className="flex min-w-[8rem] flex-1 items-center gap-1.5 rounded-full border border-slate-200 px-2.5 py-1">
                                <Search className="h-3.5 w-3.5 text-slate-400" />
                                <input
                                    value={recherche}
                                    onChange={e => setRecherche(e.target.value)}
                                    placeholder="Chercher un mot"
                                    aria-label="Chercher un mot"
                                    className="w-full bg-transparent text-xs outline-none placeholder:text-slate-400"
                                />
                            </label>
                        </div>

                        <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                            {kpi.mots === 0 ? (
                                <p className="px-4 py-12 text-center text-sm text-slate-500">
                                    Aucun mot révisé pour l’instant. Chaque grille jouée, trouvée, ratée ou passée, s’inscrit ici.
                                </p>
                            ) : visibles.length === 0 ? (
                                <p className="px-4 py-10 text-center text-sm text-slate-500">Aucun mot ne correspond.</p>
                            ) : (
                                <ul className="divide-y divide-slate-100">
                                    {visibles.slice(0, AFFICHES).map(m => (
                                        <li key={m.mot} data-testid="mot-revise" className="flex items-center gap-3 px-2 py-2">
                                            <IconeStatut statut={m.dernier} />
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5">
                                                    <span className="truncate font-mono text-sm font-bold tracking-wide text-slate-900">{m.mot}</span>
                                                    {m.modes.map(md => (
                                                        <span key={md} className={clsx('shrink-0 rounded-full px-1.5 py-px text-[10px] font-bold',
                                                            md === 'cheres' ? 'bg-purple-100 text-purple-700' : md === 'cap' ? 'bg-cyan-100 text-cyan-700' : 'bg-slate-100 text-slate-600')}>
                                                            {MODE_COURT[md]}
                                                        </span>
                                                    ))}
                                                </div>
                                                <p className="truncate text-[11px] text-slate-500 tabular-nums">
                                                    {m.essais} essai{m.essais > 1 ? 's' : ''}
                                                    {m.trouves > 0 && <> · <span className="text-emerald-700">{m.trouves} trouvé{m.trouves > 1 ? 's' : ''}</span></>}
                                                    {m.rates > 0 && <> · <span className="text-red-600">{m.rates} raté{m.rates > 1 ? 's' : ''}</span></>}
                                                    {m.passes > 0 && <> · {m.passes} passé{m.passes > 1 ? 's' : ''}</>}
                                                    {m.origine && m.origine.toUpperCase() !== m.mot && <> · de {m.origine}</>}
                                                </p>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                {m.top > 0 && (m.meilleurScore > 0 ? (
                                                    <div className="text-xs font-bold tabular-nums text-slate-700" title="Ton meilleur score / le top de la grille">
                                                        {m.meilleurScore}<span className="font-medium text-slate-400">/{m.top} pts</span>
                                                    </div>
                                                ) : (
                                                    <div className="text-xs font-medium tabular-nums text-slate-400" title="Le top de la grille">top {m.top} pts</div>
                                                ))}
                                                <div className="text-[11px] text-slate-400">{quand(m.derniereDate)}</div>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {visibles.length > AFFICHES && (
                                <p className="px-4 pt-2 text-center text-[11px] text-slate-400">{AFFICHES} plus récents affichés sur {visibles.length} : cherche un mot pour retrouver les autres.</p>
                            )}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};
