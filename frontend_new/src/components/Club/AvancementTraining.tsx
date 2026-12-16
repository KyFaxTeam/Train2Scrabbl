import React, { useEffect, useState } from 'react';
import { Swords } from 'lucide-react';
import { lireTotaux, NOM_CATEGORIE, type CleRevue, type TotauxTraining } from '../../services/trainingProgressService';

/**
 * Onglet Membres : ou en est chacun au Training de la categorie. Les grilles
 * jouees sur plateau, la part trouvee, et les lots revises en entier (chaque
 * mot du lot retrouve sur une grille).
 */

const TONS = {
    emerald: { moi: 'bg-emerald-50', texte: 'text-emerald-700', barre: 'bg-emerald-600' },
    club: { moi: 'bg-club-50', texte: 'text-club-700', barre: 'bg-club-600' },
} as const;

interface Ligne {
    slug: string;
    nom: string;
    grilles: number;
    reussite: number;
    revises: number;
    enCours: number;
    dernier: number;
}

const ilYa = (t: number): string => {
    const j = Math.floor((Date.now() - t) / 86_400_000);
    if (j <= 0) return 'aujourd’hui';
    if (j === 1) return 'hier';
    if (j < 30) return `il y a ${j} j`;
    return `il y a ${Math.floor(j / 30)} mois`;
};

export const AvancementTraining: React.FC<{
    cle: CleRevue;
    /** slug -> nom affiche, tire du classement du club. */
    noms: Record<string, string>;
    moi?: string;
    ton?: keyof typeof TONS;
    onOuvrir?: () => void;
}> = ({ cle, noms, moi, ton = 'club', onOuvrir }) => {
    const [totaux, setTotaux] = useState<Record<string, TotauxTraining> | null>(null);
    const c = TONS[ton];

    useEffect(() => {
        let vivant = true;
        lireTotaux(cle).then((t) => { if (vivant) setTotaux(t); });
        return () => { vivant = false; };
    }, [cle]);

    const lignes: Ligne[] = Object.entries(totaux ?? {})
        .map(([slug, t]) => {
            const lots = Object.values(t.lots ?? {});
            const grilles = t.grilles ?? 0;
            return {
                slug,
                nom: noms[slug] ?? slug.toUpperCase(),
                grilles,
                reussite: grilles ? Math.round(((t.trouves ?? 0) / grilles) * 100) : 0,
                revises: lots.filter((l) => l.fin).length,
                enCours: lots.filter((l) => !l.fin).length,
                dernier: t.dernier ?? 0,
            };
        })
        .filter((l) => l.grilles > 0)
        .sort((a, b) => b.revises - a.revises || b.grilles - a.grilles);

    return (
        <section data-testid="avancement-training" className="bg-white rounded-2xl border border-slate-200 px-3 py-3 sm:px-5">
            <div className="flex items-baseline justify-between gap-2 px-1 pb-1.5">
                <h3 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                    <Swords className={`w-4 h-4 ${c.texte}`} />
                    Avancement du training
                </h3>
                <span className="hidden sm:inline text-xs text-slate-600">{NOM_CATEGORIE[cle]} · sur plateau</span>
            </div>

            {totaux === null ? (
                <p className="py-6 text-center text-sm text-slate-400">Chargement…</p>
            ) : lignes.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                    Personne n’a encore joué de grille ici.{' '}
                    {onOuvrir && (
                        <button type="button" onClick={onOuvrir} className={`font-bold underline ${c.texte}`}>
                            Ouvrir le Training
                        </button>
                    )}
                </p>
            ) : (
                <>
                    <div className="flex items-center gap-2 px-1 pb-1 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                        <span className="flex-1">Joueur</span>
                        <span className="w-12 text-right" title="Grilles jouées sur plateau">Grilles</span>
                        <span className="w-12 text-right" title="Part des grilles trouvées">Trouvé</span>
                        <span className="w-16 text-right" title="Lots dont chaque mot a été retrouvé sur une grille">Lots révisés</span>
                    </div>
                    <ol>
                        {lignes.map((l, i) => (
                            <li
                                key={l.slug}
                                data-testid={`avancement-${l.slug}`}
                                className={`flex min-h-10 items-center gap-2 rounded-lg px-1 text-sm ${
                                    l.slug === moi ? c.moi : i > 0 ? 'border-t border-slate-100' : ''
                                }`}
                            >
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-bold text-slate-900 notranslate" translate="no">{l.nom}</span>
                                    {l.dernier > 0 && <span className="block text-[11px] text-slate-400">{ilYa(l.dernier)}</span>}
                                </span>
                                <span className="w-12 shrink-0 text-right tabular-nums font-bold text-slate-800">{l.grilles}</span>
                                <span className="w-12 shrink-0 text-right tabular-nums text-slate-600">{l.reussite} %</span>
                                <span className="w-16 shrink-0 text-right tabular-nums">
                                    <strong className={c.texte}>{l.revises}</strong>
                                    {l.enCours > 0 && <span className="block text-[11px] text-slate-400">+{l.enCours} en cours</span>}
                                </span>
                            </li>
                        ))}
                    </ol>
                </>
            )}
        </section>
    );
};
