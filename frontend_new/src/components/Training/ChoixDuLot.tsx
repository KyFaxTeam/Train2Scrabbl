import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { BookOpenCheck, CheckCircle2, ChevronDown, Layers, Loader2, Lock, Shuffle, Sparkles, X } from 'lucide-react';
import {
    etatDesLots, premierCoup, restants, NOM_CATEGORIE, type CleRevue, type EtatLot,
} from '../../services/trainingProgressService';

const APPRENTISSAGE: Record<EtatLot['apprentissage'], string> = {
    valide: 'Validé à l’apprentissage',
    'en-cours': 'En cours d’apprentissage',
    'pas-appris': 'Pas encore appris',
};

/** Tous les mots retrouves ou sans grille possible. */
const estFinie = (e: EtatLot) => !!e.revue?.fin || restants(e.mots, e.revue).length === 0;
/** Une grille au moins jouee, trouvee ou non. */
const estEntamee = (e: EtatLot) => !estFinie(e) && !!e.revue?.debut;
/** Ses obligatoires (Betes, mots faux, longues attentes) sont retrouves : le reste est facultatif. */
const estValide = (e: EtatLot) => e.obligatoires.length > 0 && e.aFaire.length === 0;

const Ligne: React.FC<{ e: EtatLot; onChoisir: (e: EtatLot) => void }> = ({ e, onChoisir }) => {
    const { du1er, jouables } = premierCoup(e.revue);
    const finie = estFinie(e);
    const entamee = estEntamee(e);
    return (
        <li>
            <button
                onClick={() => onChoisir(e)}
                data-testid={`lot-${e.lot}`}
                className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-slate-50"
            >
                <span className={clsx(
                    'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-black tabular-nums',
                    e.aFaire.length > 0 ? (entamee ? 'bg-amber-100 text-amber-800' : 'bg-red-50 text-red-700')
                        : finie || estValide(e) ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-700'
                )}>{e.lot}</span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-bold text-slate-800">Lot {e.lot}</span>
                    <span className="block truncate text-[11px] text-slate-500">{APPRENTISSAGE[e.apprentissage]}</span>
                </span>
                <span className="shrink-0 text-right text-[11px] font-bold tabular-nums">
                    {e.aFaire.length > 0 ? (
                        <span className={clsx('inline-flex items-center gap-1', entamee ? 'text-amber-700' : 'text-red-600')} data-testid={`lot-${e.lot}-obligatoires`}>
                            <Lock className="h-3.5 w-3.5" />{e.obligatoires.length - e.aFaire.length}/{e.obligatoires.length} obligatoire{e.obligatoires.length > 1 ? 's' : ''}
                        </span>
                    ) : finie ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />{du1er}/{jouables} du 1er coup</span>
                    ) : estValide(e) ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="h-3.5 w-3.5" />Validé · reste facultatif</span>
                    ) : entamee ? (
                        <span className="text-slate-500">{Object.keys(e.revue?.trouves ?? {}).length}/{e.mots.length} · facultatif</span>
                    ) : e.apprentissage === 'valide' ? (
                        <span className="inline-flex items-center gap-1 text-slate-500"><Sparkles className="h-3.5 w-3.5" />Parfait · facultatif</span>
                    ) : null}
                </span>
            </button>
        </li>
    );
};

const Section: React.FC<{ titre: string; note?: string; lots: EtatLot[]; onChoisir: (e: EtatLot) => void; testid: string }> = ({ titre, note, lots, onChoisir, testid }) =>
    lots.length === 0 ? null : (
        <section className="pt-3" data-testid={testid}>
            <h3 className="px-2 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                {titre} <span className="tabular-nums text-slate-400">{lots.length}</span>
            </h3>
            {note && <p className="px-2 text-[11px] text-slate-400">{note}</p>}
            <ul className="mt-1">{lots.map(e => <Ligne key={e.lot} e={e} onChoisir={onChoisir} />)}</ul>
        </section>
    );

/**
 * Choisir le lot a reviser sur plateau. Les lots rates en partie a
 * l'apprentissage sont cadenasses (a reviser) ; les lots appris sans faute sont
 * facultatifs. Un lot pas encore appris peut aussi se reviser.
 */
export const ChoixDuLot: React.FC<{
    cle: CleRevue;
    slug: string;
    onChoisir: (e: EtatLot) => void;
    onClose: () => void;
    onVoirMots: () => void;
    /** Un lot est en revision : revenir aux grilles melangees. */
    onLibre?: () => void;
}> = ({ cle, slug, onChoisir, onClose, onVoirMots, onLibre }) => {
    const [etats, setEtats] = useState<EtatLot[] | null>(null);
    const [voirTous, setVoirTous] = useState(false);

    useEffect(() => {
        if (!slug) return;
        let actif = true;
        etatDesLots(slug, cle).then(e => { if (actif) setEtats(e); });
        return () => { actif = false; };
    }, [slug, cle]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    const groupes = useMemo(() => {
        const liste = etats ?? [];
        const finie = estFinie;
        const entamee = estEntamee;
        const cadenasse = (e: EtatLot) => e.aFaire.length > 0;
        const fait = (e: EtatLot) => !cadenasse(e) && (finie(e) || estValide(e));
        const libre = (e: EtatLot) => !cadenasse(e) && !fait(e);
        return {
            enCours: liste.filter(e => cadenasse(e) && entamee(e)),
            cadenasses: liste.filter(e => cadenasse(e) && !entamee(e))
                .sort((a, b) => b.aFaire.length - a.aFaire.length || a.lot - b.lot),
            parfaits: liste.filter(e => libre(e) && e.apprentissage === 'valide'),
            revises: liste.filter(fait),
            autres: liste.filter(e => libre(e) && e.apprentissage !== 'valide')
                .sort((a, b) => Number(b.apprentissage === 'en-cours') - Number(a.apprentissage === 'en-cours') || a.lot - b.lot),
            appris: liste.filter(e => e.apprentissage === 'valide').length,
        };
    }, [etats]);

    const autresVisibles = voirTous ? groupes.autres : groupes.autres.slice(0, 5);

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] sm:p-3"
            role="dialog" aria-modal="true" aria-labelledby="choix-lot-titre" data-testid="training-choix-lot"
            onClick={onClose}
        >
            <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl" onClick={e => e.stopPropagation()}>
                <div className="flex items-start justify-between gap-2 border-b border-slate-100 px-4 py-3">
                    <div>
                        <h2 id="choix-lot-titre" className="flex items-center gap-2 text-base font-black text-slate-800">
                            <Layers className="h-5 w-5 text-emerald-600" /> Réviser un lot · {NOM_CATEGORIE[cle]}
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">Chaque mot raté reste obligatoire jusqu’à ce que tu le retrouves sur le plateau, même si tu as ensuite réussi le lot. Tes Bêtes, les saisies fausses et les longues hésitations comptent aussi.</p>
                        <button onClick={onVoirMots} data-testid="choix-lot-mes-mots" className="mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline">
                            <BookOpenCheck className="h-3.5 w-3.5" /> Mes mots révisés
                        </button>
                        {onLibre && (
                            <button onClick={onLibre} data-testid="choix-lot-libre" className="ml-4 mt-1.5 inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline">
                                <Shuffle className="h-3.5 w-3.5" /> Quitter le lot, tout mélanger
                            </button>
                        )}
                    </div>
                    <button onClick={onClose} aria-label="Fermer" className="rounded-full p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
                        <X className="h-5 w-5" />
                    </button>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
                    {!slug ? (
                        <div className="px-4 py-10 text-center text-sm text-slate-600">
                            <p>La révision par lot suit tes lots d’apprentissage : il faut ton pseudo.</p>
                            <Link to="/verbs" className="mt-3 inline-block rounded-xl bg-emerald-600 px-4 py-2 text-sm font-bold text-white">Choisir mon pseudo</Link>
                        </div>
                    ) : etats === null ? (
                        <div className="flex items-center justify-center py-16 text-slate-400"><Loader2 className="h-6 w-6 animate-spin" /></div>
                    ) : (
                        <>
                            <p className="px-2 pt-3 text-xs text-slate-600" data-testid="choix-lot-bilan">
                                <strong className="tabular-nums">{groupes.revises.length}</strong> lot{groupes.revises.length > 1 ? 's' : ''} validé{groupes.revises.length > 1 ? 's' : ''} sur plateau
                                {' '}· <strong className="tabular-nums">{groupes.appris}</strong> appris
                                {groupes.cadenasses.length + groupes.enCours.length > 0 && <> · <strong className="tabular-nums text-red-600">{groupes.cadenasses.length + groupes.enCours.length}</strong> à réviser</>}
                            </p>
                            <Section testid="lots-en-cours" titre="Révision en cours" lots={groupes.enCours} onChoisir={onChoisir} />
                            <Section testid="lots-cadenasses" titre="À réviser" note="Des mots obligatoires à retrouver : ces lots restent cadenassés jusque-là." lots={groupes.cadenasses} onChoisir={onChoisir} />
                            <Section testid="lots-parfaits" titre="Facultatifs" note="Rien d’obligatoire : tu peux les sauter." lots={groupes.parfaits} onChoisir={onChoisir} />
                            <Section testid="lots-revises" titre="Validés" lots={groupes.revises} onChoisir={onChoisir} />
                            <Section testid="lots-autres" titre="Pas encore appris" lots={autresVisibles} onChoisir={onChoisir} />
                            {groupes.autres.length > autresVisibles.length && (
                                <button onClick={() => setVoirTous(true)} className="mx-2 mt-1 inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                                    <ChevronDown className="h-3.5 w-3.5" /> Voir les {groupes.autres.length} lots
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};
