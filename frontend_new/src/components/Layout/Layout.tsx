import React, { Suspense, lazy, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { MobileNav } from './MobileNav';
import { SmartPopup } from '../Learning';
import { useLearningStore } from '../../store/useLearningStore';
import { isPosterSeen } from '../Challenge/challengeFlags';
import { CHALLENGE_END_MS } from '../../services/challengeService';
import { noterVisite, peutProposer } from '../../services/installation';
import { entretenirNotifs } from '../../services/notifications';

// L'affiche du Challenge 125 tire Firebase : chargee a part, un peu apres le premier ecran,
// et seulement sur un appareil qui ne l'a pas encore vue (pendant le challenge actif).
const ChallengeAnnouncement = lazy(() => import('../Challenge/ChallengeAnnouncement'));

const PropositionAppli = lazy(() => import('../Application/PropositionAppli'));

/** Peu apres l'ouverture, jamais en meme temps que l'affiche d'un challenge. */
function usePropositionAppli(): number | null {
    const [visites, setVisites] = useState<number | null>(null);
    useEffect(() => {
        const n = noterVisite();
        if (Date.now() < CHALLENGE_END_MS && !isPosterSeen()) return;
        if (!peutProposer('installer', n) && !peutProposer('notifier', n)) return;
        const t = setTimeout(() => setVisites(n), 1200);
        return () => clearTimeout(t);
    }, []);
    return visites;
}

/** Entretient l'abonnement, et ouvre la page d'une notification touchee quand le site est deja ouvert. */
function useNotifications() {
    const navigate = useNavigate();
    useEffect(() => { void entretenirNotifs(); }, []);
    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        const recu = (e: MessageEvent) => {
            if (e.data?.type === 'faizers-ouvrir' && typeof e.data.page === 'string') navigate(`/${e.data.page}`);
        };
        navigator.serviceWorker.addEventListener('message', recu);
        return () => navigator.serviceWorker.removeEventListener('message', recu);
    }, [navigate]);
}

function useAfficheChallenge(): boolean {
    const [show, setShow] = useState(false);
    useEffect(() => {
        if (Date.now() >= CHALLENGE_END_MS || isPosterSeen()) return;
        const t = setTimeout(() => setShow(true), 1200);
        return () => clearTimeout(t);
    }, []);
    return show;
}

interface LayoutProps {
    children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
    const initialize = useLearningStore(state => state.initialize);
    const afficheChallenge = useAfficheChallenge();
    const visites = usePropositionAppli();
    useNotifications();

    // Initialize learning store on mount
    useEffect(() => {
        initialize();
    }, [initialize]);

    return (
        // `h-dvh` : la hauteur reellement visible. Sur Chrome Android, `100vh`
        // compte aussi la barre d'adresse : la page depassait de ~56 px et le
        // bas (le chevalet de l'entrainement) passait sous la barre de navigation.
        <div className="flex h-screen h-dvh w-screen overflow-hidden bg-lexis-bg">
            <Sidebar />

            <main className="flex-1 h-full relative overflow-hidden flex flex-col">
                <div className="flex-1 overflow-y-auto relative scroll-smooth">
                    {children}
                </div>

                {/* Barre de navigation telephone : dans le flux, sous le contenu,
                    et non plus posee par-dessus avec un espaceur a la bonne hauteur
                    devinee (80 px pour une barre qui en mesure 84). */}
                <MobileNav />
            </main>

            {/* Global Smart Popup for Learning Triggers */}
            <SmartPopup />

            {afficheChallenge && (
                <Suspense fallback={null}>
                    <ChallengeAnnouncement />
                </Suspense>
            )}

            {visites !== null && (
                <Suspense fallback={null}>
                    <PropositionAppli visites={visites} />
                </Suspense>
            )}
        </div>
    );
};
