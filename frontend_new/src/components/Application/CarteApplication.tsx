import React, { useState } from 'react';
import { Bell, Check, Smartphone } from 'lucide-react';
import { clsx } from 'clsx';
import { installer, useInstallation } from '../../services/installation';
import { activerNotifs, essayerNotifs, reglerNotifs, TOUT, useNotifs, type Reglages } from '../../services/notifications';
import { Gestes } from './Gestes';

const Interrupteur: React.FC<{ nom: string; aide: string; actif: boolean; bloque: boolean; onChange: (v: boolean) => void }> = ({ nom, aide, actif, bloque, onChange }) => (
    <button type="button" role="switch" aria-checked={actif} disabled={bloque} onClick={() => onChange(!actif)} className="flex min-h-11 w-full items-center justify-between gap-3 py-2 text-left disabled:opacity-60">
        <span>
            <span className="block text-sm font-medium text-slate-800">{nom}</span>
            <span className="block text-xs text-slate-500">{aide}</span>
        </span>
        <span aria-hidden className={clsx('flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors', actif ? 'justify-end bg-emerald-600' : 'justify-start bg-slate-300')}>
            <span className="h-5 w-5 rounded-full bg-white shadow" />
        </span>
    </button>
);

/** Dans Stats, en permanence : installer l'application et regler ses notifications. */
export const CarteApplication: React.FC<{ avecPseudo: boolean }> = ({ avecPseudo }) => {
    const installation = useInstallation();
    const { etat, reglages } = useNotifs();
    const [gestes, setGestes] = useState(false);
    const [occupe, setOccupe] = useState(false);
    const [message, setMessage] = useState('');

    const faire = async (action: () => Promise<unknown>, reussi = '') => {
        setOccupe(true);
        setMessage('');
        try { await action(); setMessage(reussi); }
        catch { setMessage('Ça n’a pas marché. Vérifie ta connexion, puis réessaie.'); }
        finally { setOccupe(false); }
    };
    const regler = (r: Reglages) => faire(() => (etat === 'actives' ? reglerNotifs(r) : activerNotifs(r)));

    const montrerInstallation = installation !== 'impossible';
    const montrerNotifs = etat !== 'hors-service' && avecPseudo;
    if (!montrerInstallation && !montrerNotifs) return null;

    return (
        <section data-testid="stats-application" className="divide-y divide-slate-100 rounded-xl bg-white px-4 shadow-sm sm:px-5">
            {montrerInstallation && (
                <div className="py-4">
                    <div className="flex items-center justify-between gap-3">
                        <h2 className="flex items-center gap-2 font-semibold text-slate-700"><Smartphone className="h-5 w-5 text-emerald-600" />L’application</h2>
                        {installation === 'installee' ? (
                            <span className="inline-flex items-center gap-1 text-sm text-emerald-700"><Check className="h-4 w-4" />Installée</span>
                        ) : (
                            <button
                                type="button" disabled={occupe} aria-expanded={installation === 'bouton' ? undefined : gestes}
                                onClick={() => (installation === 'bouton' ? faire(installer) : setGestes(!gestes))}
                                className="min-h-11 rounded-lg bg-lexis-emerald px-4 text-sm font-medium text-white disabled:opacity-60"
                            >
                                {installation === 'bouton' ? 'Installer' : gestes ? 'Masquer' : 'Voir comment'}
                            </button>
                        )}
                    </div>
                    {installation !== 'installee' && !gestes && <p className="mt-1 text-sm text-slate-500">Une icône sur ton écran, et tout l’écran pour le plateau.</p>}
                    {gestes && installation !== 'installee' && <div className="mt-3"><Gestes installation={installation} /></div>}
                </div>
            )}
            {montrerNotifs && (
                <div className="py-4" data-testid="stats-notifs">
                    <h2 className="flex items-center gap-2 font-semibold text-slate-700"><Bell className="h-5 w-5 text-amber-500" />Notifications</h2>
                    {etat === 'ailleurs' ? (
                        <p className="mt-1 text-sm text-slate-500">
                            {installation === 'ios' ? 'Sur iPhone et iPad, elles marchent une fois l’application installée et ouverte depuis son icône.' : 'Ce navigateur ne sait pas les recevoir.'}
                        </p>
                    ) : etat === 'bloquees' ? (
                        <p className="mt-1 text-sm text-slate-500">Elles sont bloquées pour ce site. Autorise-les dans les réglages du navigateur ou du téléphone, puis reviens ici.</p>
                    ) : (
                        <>
                            <Interrupteur
                                nom="La vie du club" aide="Un membre valide un lot. Regroupé, jamais la nuit."
                                actif={etat === 'actives' && reglages.club} bloque={occupe}
                                onChange={(v) => regler(etat === 'actives' ? { ...reglages, club: v } : { ...TOUT, rappel: false })}
                            />
                            <Interrupteur
                                nom="Mon rappel du soir" aide="Vers 18 h, seulement si tu n’as pas joué de la journée."
                                actif={etat === 'actives' && reglages.rappel} bloque={occupe}
                                onChange={(v) => regler(etat === 'actives' ? { ...reglages, rappel: v } : { ...TOUT, club: false })}
                            />
                            {etat === 'actives' && (
                                <button type="button" disabled={occupe} onClick={() => faire(essayerNotifs, 'Envoyée : elle arrive dans quelques secondes.')} className="mt-1 min-h-11 text-sm font-medium text-emerald-700 underline underline-offset-2 disabled:opacity-60">
                                    M’envoyer un essai
                                </button>
                            )}
                        </>
                    )}
                </div>
            )}
            {message && <p role="status" className="py-3 text-sm text-slate-600">{message}</p>}
        </section>
    );
};
