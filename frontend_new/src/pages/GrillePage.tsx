import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Unlink } from 'lucide-react';
import TrainingPage from './TrainingPage';
import { chargerGrille } from '../services/grillePartagee';
import type { Puzzle } from '../services/trainingService';

/** Une grille recue par un lien : la meme pour tout le monde, sans compte. */
const GrillePage: React.FC<{ code: string }> = ({ code }) => {
    const [etat, setEtat] = useState<Puzzle | 'charge' | 'abime' | 'panne'>('charge');
    const [essai, setEssai] = useState(0);

    useEffect(() => {
        let vivant = true;
        chargerGrille(code)
            .then(p => { if (vivant) setEtat(p ?? 'abime'); })
            .catch(() => { if (vivant) setEtat('panne'); });
        return () => { vivant = false; };
    }, [code, essai]);

    if (typeof etat === 'object') return <TrainingPage modeFixe="libre" partagee={etat} />;
    return (
        <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center bg-slate-50">
            {etat === 'charge' ? (
                <>
                    <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                    <p className="text-sm font-medium text-slate-500">Ouverture de la grille…</p>
                </>
            ) : (
                <div data-testid="grille-illisible" className="flex flex-col items-center gap-4">
                    <Unlink className="w-10 h-10 text-slate-400" />
                    <p className="max-w-sm text-sm text-slate-600">
                        {etat === 'abime'
                            ? 'Ce lien est incomplet : la grille ne peut pas s’ouvrir. Demande qu’on te le renvoie en entier.'
                            : 'La grille n’a pas pu se charger. Vérifie ta connexion.'}
                    </p>
                    {etat === 'panne' && (
                        <button onClick={() => { setEtat('charge'); setEssai(n => n + 1); }} className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700">Réessayer</button>
                    )}
                    <Link to="/training" className="text-sm font-bold text-emerald-700 hover:underline">Jouer d’autres grilles</Link>
                </div>
            )}
        </div>
    );
};

export default GrillePage;
