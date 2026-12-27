import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck, ChevronRight, Compass, Flame, Trophy } from 'lucide-react';
import { SuiviClub } from '../components/Stats/SuiviClub';
import { CarteApplication } from '../components/Application/CarteApplication';
import { lireStatsJoueur, semaineEnCours, type StatsJoueur } from '../services/statsJoueur';
import { pseudoCourant } from '../services/verbTargetsService';
import { firebaseVerbsService } from '../services/firebaseVerbsService';

/**
 * Stats du joueur dans le club : ma serie et ma semaine, ou j'en suis, quoi
 * revoir, puis le detail par date. Tout vient de la base, sous le pseudo.
 * L'Arena garde ses propres chiffres (/arena/stats), comptes sur l'appareil.
 */
const StatsPage: React.FC = () => {
    const navigate = useNavigate();
    const pseudo = pseudoCourant();
    const slug = pseudo ? firebaseVerbsService.slugify(pseudo) : '';
    const [club, setClub] = useState<StatsJoueur | 'erreur' | null>(null);

    useEffect(() => {
        if (!slug) return;
        let actif = true;
        lireStatsJoueur(slug)
            .then(x => { if (actif) setClub(x); })
            .catch(() => { if (actif) setClub('erreur'); });
        return () => { actif = false; };
    }, [slug]);

    return (
        <div className="h-full overflow-y-auto bg-lexis-bg">
            <div className="mx-auto max-w-2xl space-y-4 p-4 sm:space-y-6 sm:p-6">
                <div className="text-center">
                    <h1 className="text-2xl font-bold text-lexis-slate">Statistiques</h1>
                    {pseudo && <p className="notranslate text-sm font-bold text-slate-500" translate="no">{pseudo.toUpperCase()}</p>}
                </div>

                {!slug ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white p-5 shadow-sm" data-testid="stats-sans-pseudo">
                        <p className="text-sm text-slate-600">Avec ton pseudo, tu retrouves ici tes lots et tes grilles, jour par jour.</p>
                        <button type="button" onClick={() => navigate('/verbs')} className="min-h-11 rounded-lg bg-lexis-emerald px-4 font-medium text-white">Choisir mon pseudo</button>
                    </div>
                ) : club === null ? (
                    <div className="rounded-xl bg-white p-8 text-center text-sm text-slate-400 shadow-sm">Chargement de tes lots…</div>
                ) : club === 'erreur' ? (
                    <div className="rounded-xl bg-white p-5 text-sm text-slate-600 shadow-sm">Tes lots ne se chargent pas. Vérifie ta connexion, puis rouvre Stats.</div>
                ) : (
                    <>
                        <EnBref stats={club} />
                        <SuiviClub stats={club} slug={slug} />
                    </>
                )}

                <CarteApplication avecPseudo={!!slug} />

                <nav className="divide-y divide-slate-100 rounded-xl bg-white shadow-sm" aria-label="Autres pages">
                    <Lien icone={<Trophy className="h-5 w-5 text-amber-600" />} titre="Palmarès du club" aide="Les grands défis et leurs champions" onClick={() => navigate('/challenges')} />
                    <Lien icone={<Compass className="h-5 w-5 text-blue-600" />} titre="Stats de l’Arena" aide="Tes révisions du dictionnaire, sur cet appareil" onClick={() => navigate('/arena/stats')} />
                </nav>
            </div>
        </div>
    );
};

const s = (n: number) => (n > 1 ? 's' : '');

/** Deux chiffres, chacun avec sa regle : on sait ce qui les fait monter. */
const EnBref: React.FC<{ stats: StatsJoueur }> = ({ stats }) => {
    const { serie, record, jours } = stats;
    const semaine = semaineEnCours(jours);
    return (
        <div className="grid grid-cols-2 gap-3 sm:gap-4" data-testid="stats-en-bref">
            <div className="rounded-xl bg-white p-4 shadow-sm">
                <p className="flex items-baseline gap-2">
                    <Flame aria-hidden className="h-5 w-5 self-center text-amber-600" />
                    <span className="text-3xl font-bold tabular-nums text-slate-800">{serie}</span>
                    <span className="text-sm text-slate-600">jour{s(serie)} d’affilée</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">
                    {serie === 0 ? 'Joue un tirage aujourd’hui pour lancer ta série.' : 'Un tirage ou une grille par jour suffit.'}
                    {record > serie && ` Record : ${record}.`}
                </p>
            </div>
            <div className="rounded-xl bg-white p-4 shadow-sm">
                <p className="flex items-baseline gap-2">
                    <CalendarCheck aria-hidden className="h-5 w-5 self-center text-emerald-600" />
                    <span className="text-3xl font-bold tabular-nums text-slate-800">{semaine.lots}</span>
                    <span className="text-sm text-slate-600">lot{s(semaine.lots)} validé{s(semaine.lots)}</span>
                </p>
                <p className="mt-1 text-xs text-slate-500">Cette semaine, en {semaine.actifs} jour{s(semaine.actifs)} de jeu.</p>
            </div>
        </div>
    );
};

const Lien: React.FC<{ icone: React.ReactNode; titre: string; aide: string; onClick: () => void }> = ({ icone, titre, aide, onClick }) => (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 p-4 text-left hover:bg-slate-50">
        {icone}
        <span className="flex-1">
            <span className="block text-sm font-bold text-slate-800">{titre}</span>
            <span className="block text-xs text-slate-500">{aide}</span>
        </span>
        <ChevronRight className="h-5 w-5 text-slate-400" />
    </button>
);

export default StatsPage;
