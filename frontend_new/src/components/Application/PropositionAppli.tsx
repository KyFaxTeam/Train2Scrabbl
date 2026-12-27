import React, { useEffect, useRef, useState } from 'react';
import { Bell, Smartphone, X } from 'lucide-react';
import { installer, noterProposition, peutProposer, useInstallation } from '../../services/installation';
import { activerNotifs, useNotifs } from '../../services/notifications';
import { Gestes } from './Gestes';

/**
 * En ouvrant le site : proposer l'application, puis les notifications.
 * Une carte, pas une fenetre : le reste de la page reste utilisable, et le
 * premier geste ailleurs la referme (un lot chronometre peut demarrer dessous).
 */
export const PropositionAppli: React.FC<{ visites: number }> = ({ visites }) => {
    const installation = useInstallation();
    const { etat } = useNotifs();
    const [fermee, setFermee] = useState(false);
    const [gestes, setGestes] = useState(false);
    const [message, setMessage] = useState('');
    const [occupe, setOccupe] = useState(false);
    const carte = useRef<HTMLDivElement>(null);
    const note = useRef<string | null>(null);

    // Choisi une fois a l'ouverture : accepter l'un n'enchaine pas aussitot sur l'autre
    const [sujet] = useState<'installer' | 'notifier' | null>(() => {
        if (installation !== 'installee' && installation !== 'impossible' && peutProposer('installer', visites)) return 'installer';
        if (etat === 'eteintes' && peutProposer('notifier', visites)) return 'notifier';
        return null;
    });
    const visible = sujet !== null && !fermee;

    useEffect(() => {
        if (!visible || !sujet) return;
        if (note.current !== sujet) { note.current = sujet; noterProposition(sujet); }
        const ailleurs = (e: PointerEvent) => {
            if (e.target instanceof Node && !carte.current?.contains(e.target)) setFermee(true);
        };
        document.addEventListener('pointerdown', ailleurs);
        return () => document.removeEventListener('pointerdown', ailleurs);
    }, [visible, sujet]);

    if (!visible) return null;

    const accepter = async () => {
        setMessage('');
        setOccupe(true);
        try {
            if (sujet === 'installer') {
                if (installation === 'bouton') { await installer(); setFermee(true); }
                else setGestes(true);
            } else {
                const e = await activerNotifs();
                if (e === 'actives') setFermee(true);
                else setMessage(e === 'bloquees' ? 'Ton navigateur les bloque. Tu peux les autoriser dans ses réglages.' : 'Pas d’accord donné. Tu pourras le faire dans Stats.');
            }
        } catch {
            setMessage('Ça n’a pas marché. Vérifie ta connexion, puis réessaie dans Stats.');
        } finally {
            setOccupe(false);
        }
    };

    const Icone = sujet === 'installer' ? Smartphone : Bell;
    return (
        <div
            ref={carte} role="region" aria-label={sujet === 'installer' ? 'Installer l’application' : 'Recevoir les notifications'}
            data-testid="proposition-appli"
            className="fixed inset-x-3 bottom-24 z-40 mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl md:bottom-6 md:left-auto md:right-6 md:mx-0"
        >
            <button type="button" onClick={() => setFermee(true)} aria-label="Fermer" className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100">
                <X className="h-5 w-5" />
            </button>
            <div className="flex gap-3 pr-9">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700"><Icone className="h-5 w-5" /></span>
                <div>
                    <p className="font-bold text-slate-800">{sujet === 'installer' ? 'Mets Faizers sur ton écran' : 'Suis la vie du club'}</p>
                    <p className="text-sm text-slate-600">
                        {sujet === 'installer'
                            ? 'Une icône, tout l’écran pour le plateau, et rien à télécharger sur un store.'
                            : 'Sache quand un membre valide un lot, et retrouve ton lot en cours le soir.'}
                    </p>
                </div>
            </div>
            {gestes && <div className="mt-3"><Gestes installation={installation} /></div>}
            {message && <p role="status" className="mt-3 text-sm text-amber-700">{message}</p>}
            {!gestes && (
                <div className="mt-3 flex gap-2">
                    <button type="button" onClick={() => setFermee(true)} className="min-h-11 flex-1 rounded-xl font-medium text-slate-500 hover:bg-slate-100">Plus tard</button>
                    <button type="button" onClick={accepter} disabled={occupe} className="min-h-11 flex-1 rounded-xl bg-lexis-emerald font-bold text-white disabled:opacity-60">
                        {sujet === 'notifier' ? 'Activer' : installation === 'bouton' ? 'Installer' : 'Voir comment'}
                    </button>
                </div>
            )}
        </div>
    );
};

export default PropositionAppli;
