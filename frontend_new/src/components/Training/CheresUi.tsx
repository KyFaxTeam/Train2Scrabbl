import React from 'react';
import { Link } from 'react-router-dom';
import { clsx } from 'clsx';
import { Check, Gem, RefreshCw, Share2, SkipForward, Sparkles, Target, X } from 'lucide-react';
import { LETTRES_CHERES, VALEUR_CHERE, lienCheres, type LigneBilan } from './cheres';

/** Première visite du mode : la règle du jeu en trois lignes, puis on joue. */
export const CheresIntro: React.FC<{ onStart: () => void; connecte: boolean }> = ({ onStart, connecte }) => (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-3"
        role="dialog" aria-modal="true" aria-labelledby="cheres-intro-titre" data-testid="cheres-intro">
        <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="relative bg-gradient-to-br from-purple-700 via-purple-600 to-fuchsia-600 px-5 pt-5 pb-6 text-white">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-100">
                    <Gem className="h-4 w-4" /> Training
                </div>
                <h2 id="cheres-intro-titre" className="mt-1 text-2xl font-black leading-tight">Les tops aux lettres chères</h2>
                <div className="mt-3 flex gap-1" aria-label="J, K, Q, W, X, Y, Z">
                    {['J', 'K', 'Q', 'W', 'X', 'Y', 'Z'].map(l => (
                        <span key={l} className="relative flex h-9 w-8 items-center justify-center rounded-md bg-amber-50 font-mono text-lg font-black text-purple-800 shadow-[0_2px_0_#c4a271]">
                            {l}
                            <span className="absolute bottom-[1px] right-[2px] text-[7px] font-bold text-purple-500">{VALEUR_CHERE[l]}</span>
                        </span>
                    ))}
                </div>
            </div>
            <ul className="space-y-3 px-5 py-4 text-sm text-slate-700">
                <li className="flex gap-3">
                    <Target className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
                    <span>Sur chaque grille, <strong>le top se joue avec ta lettre chère</strong>. Son score est annoncé : à toi de le trouver.</span>
                </li>
                <li className="flex gap-3">
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
                    <span>Pose-la sur une <strong>case bleue</strong> (lettre compte double ou triple), si possible à la croisée de <strong>deux mots</strong> : elle compte deux fois.</span>
                </li>
                <li className="flex gap-3">
                    <Gem className="mt-0.5 h-4 w-4 shrink-0 text-purple-600" />
                    <span>Les petits mots (KA, QI, ZOO, KAPOK…) rapportent souvent plus qu'un long mot sans elle.</span>
                </li>
            </ul>
            <div className="px-5 pb-5">
                <button onClick={onStart} autoFocus
                    className="w-full rounded-2xl bg-purple-600 py-3 text-base font-black text-white shadow-[0_3px_0_#581c87] active:translate-y-[2px] active:shadow-[0_1px_0_#581c87]">
                    Jouer · 5 grilles
                </button>
                {!connecte && (
                    <p className="mt-2.5 text-center text-xs text-slate-400">
                        Sans compte, tu joues les mots des premiers lots.{' '}
                        <Link to="/cheres" className="font-semibold text-purple-700 hover:underline">Rejoins Lettres Chères</Link>{' '}
                        pour viser tes propres ratés.
                    </p>
                )}
            </div>
        </div>
    </div>
);

/** Fin de lot : les cinq grilles, le total, et l'invitation au club. */
export const CheresBilan: React.FC<{
    lignes: LigneBilan[];
    onRejouer: () => void;
    connecte: boolean;
}> = ({ lignes, onRejouer, connecte }) => {
    const tops = lignes.filter(l => l.statut === 'top').length;
    const points = lignes.reduce((s, l) => s + l.score, 0);
    const possible = lignes.reduce((s, l) => s + l.top, 0);
    const [copie, setCopie] = React.useState(false);

    const partager = async () => {
        const texte = `J'ai trouvé ${tops} top${tops > 1 ? 's' : ''} sur ${lignes.length} aux lettres chères (${points} pts) sur Faizers. Tu fais mieux ?`;
        const url = lienCheres();
        const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
        if (nav.share) {
            try { await nav.share({ title: 'Faizers · Lettres chères', text: texte, url }); return; }
            catch { /* partage annulé : on n'insiste pas */ return; }
        }
        try {
            await navigator.clipboard.writeText(`${texte} ${url}`);
            setCopie(true);
        } catch {
            window.open(`https://wa.me/?text=${encodeURIComponent(`${texte} ${url}`)}`, '_blank', 'noopener');
        }
    };

    const message = tops === lignes.length ? 'Sans faute !'
        : tops >= Math.ceil(lignes.length * 0.6) ? 'Beau lot !'
        : tops > 0 ? 'Ça vient !' : 'On s’accroche !';

    return (
        <div className="h-full overflow-y-auto bg-slate-50" data-testid="cheres-bilan">
            <div className="mx-auto flex min-h-full max-w-md flex-col justify-center gap-4 px-4 py-6">
                <div className="rounded-3xl bg-gradient-to-br from-purple-700 to-fuchsia-600 p-5 text-white shadow-lg">
                    <p className="text-xs font-bold uppercase tracking-wider text-purple-100">Lot terminé</p>
                    <p className="mt-1 text-2xl font-black">{message}</p>
                    <div className="mt-4 flex items-end gap-6">
                        <div>
                            <p data-testid="cheres-bilan-tops" className="text-4xl font-black tabular-nums leading-none">{tops}<span className="text-xl text-purple-200">/{lignes.length}</span></p>
                            <p className="mt-1 text-xs text-purple-100">tops trouvés</p>
                        </div>
                        <div>
                            <p className="text-4xl font-black tabular-nums leading-none">{points}</p>
                            <p className="mt-1 text-xs text-purple-100">points sur {possible}</p>
                        </div>
                    </div>
                </div>

                <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    {lignes.map((l, i) => (
                        <li key={i} className="flex items-center gap-3 px-4 py-2.5">
                            <span className={clsx('flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                                l.statut === 'top' ? 'bg-emerald-100 text-emerald-700'
                                    : l.statut === 'passe' ? 'bg-slate-100 text-slate-500' : 'bg-red-100 text-red-600')}>
                                {l.statut === 'top' ? <Check className="h-3.5 w-3.5" strokeWidth={3} />
                                    : l.statut === 'passe' ? <SkipForward className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}
                            </span>
                            <span className="flex-1 font-mono font-bold tracking-wide text-slate-800">
                                {[...l.mot].map((c, j) => (
                                    <span key={j} className={LETTRES_CHERES.has(c) ? 'text-purple-700' : undefined}>{c}</span>
                                ))}
                            </span>
                            <span className="text-sm tabular-nums text-slate-500">{l.statut === 'top' ? `${l.score} pts` : `top ${l.top}`}</span>
                        </li>
                    ))}
                </ul>

                <div className="flex flex-col gap-2">
                    <button onClick={onRejouer} data-testid="cheres-bilan-rejouer"
                        className="flex items-center justify-center gap-2 rounded-2xl bg-purple-600 py-3 text-base font-black text-white shadow-[0_3px_0_#581c87] active:translate-y-[2px] active:shadow-[0_1px_0_#581c87]">
                        <RefreshCw className="h-4 w-4" /> 5 nouvelles grilles
                    </button>
                    <button onClick={partager}
                        className="flex items-center justify-center gap-2 rounded-2xl border border-purple-200 bg-white py-3 text-sm font-bold text-purple-700 hover:bg-purple-50">
                        <Share2 className="h-4 w-4" /> {copie ? 'Lien copié : colle-le dans le groupe du club' : 'Défier le club'}
                    </button>
                    {!connecte && (
                        <Link to="/cheres" className="text-center text-xs font-semibold text-slate-500 hover:text-purple-700">
                            Rejoins Lettres Chères pour suivre tes progrès et viser tes ratés
                        </Link>
                    )}
                </div>
            </div>
        </div>
    );
};
