import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Layout } from './components/Layout/Layout';
import { CHALLENGE_END_MS } from './services/challengeService';
import ArenaPage from './pages/ArenaPage';

/**
 * Decoupage par route.
 *
 * Mesure avant : 788 Ko decodes / 244 Ko gzip charges au premier ecran, dont
 * `recharts` et ses dependances `d3-*` (~75 Ko gzip) qui ne servent qu'aux deux
 * pages de statistiques. L'Arene, ecran d'accueil, les telechargeait pour rien.
 *
 * `ArenaPage` reste chargee d'emblee : c'est la destination de « / », la rendre
 * paresseuse ajouterait un aller-retour au demarrage sans rien economiser.
 */
const TrainingPage = lazy(() => import('./pages/TrainingPage'));
const GrillePage = lazy(() => import('./pages/GrillePage'));
const StatsPage = lazy(() => import('./pages/StatsPage'));
const ArenaStatsPage = lazy(() => import('./pages/ArenaStatsPage'));
const StudySession = lazy(() =>
  import('./components/Arena/StudySession').then(m => ({ default: m.StudySession }))
);
const ReflexChallenge = lazy(() =>
  import('./components/Arena/ReflexChallenge').then(m => ({ default: m.ReflexChallenge }))
);
const ClubVerbsPage = lazy(() => import('./pages/ClubVerbsPage'));
const ClubExpensivePage = lazy(() => import('./pages/ClubExpensivePage'));
const ChallengeHistoryPage = lazy(() => import('./pages/ChallengeHistoryPage'));

const RouteFallback: React.FC = () => (
  <div className="h-full flex items-center justify-center text-slate-400">
    <Loader2 className="w-6 h-6 animate-spin" />
  </div>
);

/**
 * Prechauffage du moteur d'entrainement : le lexique (236 Ko, puis lu depuis le
 * cache de l'appareil) est charge dans le worker des que le site est au repos,
 * sur n'importe quelle page. Ouvrir Training ne fait alors plus attendre ce
 * chargement - c'etait l'essentiel du temps avant le premier plateau.
 */
function usePrechauffageMoteur() {
  React.useEffect(() => {
    const lancer = () => {
      import('./engine/WorkerClient')
        .then((m) => m.EngineWorkerClient.getInstance().initialize())
        .catch(() => { /* Training retentera a l'ouverture */ });
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) {
      w.requestIdleCallback(lancer, { timeout: 4000 });
    } else {
      const t = setTimeout(lancer, 2000);
      return () => clearTimeout(t);
    }
  }, []);
}

/**
 * L'ancienne page Training : chaque categorie a maintenant son onglet Training
 * dans son club. Les liens /training?mode=... y menent ; seul le training du
 * CAP 125, pendant le defi, garde sa page.
 */
const DESTINATION_TRAINING: Record<string, string> = {
  verbes: '/verbs', cap: '/verbs', cheres: '/cheres', libre: '/scrabbles', longs: '/scrabbles/8', courts: '/courts',
};
/** Le club ou mene l'adresse, ou null pour le training du CAP pendant le defi. */
function destinationTraining(search: string): string | null {
  const demande = new URLSearchParams(search).get('mode');
  if (demande === 'cap' && Date.now() < CHALLENGE_END_MS) return null;
  let mode = demande;
  let connecte = false;
  try {
    mode = mode || localStorage.getItem('faizers_training_mode');
    connecte = !!localStorage.getItem('faizers_verb_user');
  } catch { /* stockage interdit : choix par defaut */ }
  const club = DESTINATION_TRAINING[mode || ''] ?? (connecte ? '/verbs' : '/cheres');
  return `${club}?vue=plateau`;
}

const TrainingRoute: React.FC = () => {
  const { search } = useLocation();
  // Une grille partagee : elle s'ouvre telle quelle, sans compte
  const grille = new URLSearchParams(search).get('grille');
  if (grille !== null) return <GrillePage key={grille} code={grille} />;
  const cible = destinationTraining(search);
  return cible ? <Navigate to={cible} replace /> : <TrainingPage />;
};

const App: React.FC = () => {
  usePrechauffageMoteur();
  return (
    <Router basename={import.meta.env.BASE_URL}>
      <Layout>
        <Suspense fallback={<RouteFallback />}>
          <Routes>
            <Route path="/" element={<Navigate to="/arena" replace />} />
            {/* Codex a fusionne avec l'Arena : memes tirages, memes extensions. */}
            <Route path="/codex" element={<Navigate to="/arena?world=explorer" replace />} />
            <Route path="/arena" element={<ArenaPage />} />
            <Route path="/arena/stats" element={<ArenaStatsPage />} />
            <Route path="/arena/study/:world" element={<StudySession />} />
            <Route path="/arena/reflex" element={<ReflexChallenge />} />
            <Route path="/arena/entry/:entryId" element={<StudySession singleEntry />} />
            <Route path="/training" element={<TrainingRoute />} />
            <Route path="/verbs" element={<ClubVerbsPage />} />
            <Route path="/cheres" element={<ClubExpensivePage key="cheres" />} />
            <Route path="/courts" element={<ClubExpensivePage key="courts" cle="courts" />} />
            <Route path="/scrabbles" element={<ClubExpensivePage key="sept" cle="sept" />} />
            <Route path="/scrabbles/8" element={<ClubExpensivePage key="longs" cle="longs" />} />
            <Route path="/challenges" element={<ChallengeHistoryPage />} />
            <Route path="/history" element={<Navigate to="/challenges" replace />} />
            <Route path="/stats" element={<StatsPage />} />
          </Routes>
        </Suspense>
      </Layout>
    </Router>
  );
};

export default App;
