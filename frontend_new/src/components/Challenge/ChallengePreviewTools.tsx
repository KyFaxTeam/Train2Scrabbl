import { useState } from 'react';
import { IS_LOCAL_PREVIEW } from '../../services/databaseTransport';
import { challengeService } from '../../services/challengeService';
import { useServerNow } from './useChallenge';

interface ChallengePreviewToolsProps {
  slug: string;
  displayName: string;
  onScenario: () => void;
}

const scenarios = [
  ['registration', 'Inscription et 0'],
  ['active', 'Défi à 0'],
  ['milestone', 'Palier gagné · 150 F'],
  ['quota', 'Limite du jour'],
  ['training', 'Training accumulé'],
  ['lotsDone', '125 lots · training restant'],
  ['overtime', 'Après les dix jours · 125 lots'],
  ['expired', 'Délai dépassé · lots incomplets'],
  ['winner', 'Premier finisseur'],
  ['results', 'Clôture'],
] as const;

const timeFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: 'Africa/Porto-Novo', dateStyle: 'medium', timeStyle: 'medium',
});
const buttonClass = 'min-h-10 rounded-lg border border-amber-200/20 bg-amber-100/5 px-3 py-2 text-left text-xs font-semibold text-amber-100 transition hover:bg-amber-100/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 disabled:cursor-not-allowed disabled:opacity-40';

function LocalPreviewTools({ slug, displayName, onScenario }: ChallengePreviewToolsProps) {
  const now = useServerNow(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
      onScenario();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Ce scénario n’a pas pu être chargé. Réessaie.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside data-testid="cap125-previewtools" aria-label="Outils de l’aperçu local" aria-busy={busy} className="relative z-10 mb-4 rounded-2xl border border-amber-200/20 bg-slate-950/95 px-3 py-3 text-amber-100 shadow-sm sm:px-4">
      <p className="text-xs font-semibold leading-relaxed">Aperçu local · gains fictifs · aucune donnée du club modifiée</p>
      <details className="mt-2">
        <summary className="w-fit cursor-pointer rounded text-xs font-bold text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-200">Essayer les étapes</summary>
        <p className="mt-3 text-[11px] leading-relaxed text-slate-300">Horloge de l’aperçu · Bénin (UTC+1) : <time dateTime={new Date(now).toISOString()} data-testid="cap125-preview-time">{timeFormat.format(now)}</time></p>
        {!slug && <p className="mt-2 text-xs text-amber-200">Choisis d’abord ton pseudo pour essayer les étapes du défi.</p>}
        <fieldset disabled={busy} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Scénarios de démonstration">
          {scenarios.map(([scenario, label]) => <button key={scenario} type="button" data-testid={`cap125-preview-${scenario}`} disabled={!slug && scenario !== 'registration'} className={buttonClass} onClick={() => void run(() => challengeService.previewScenario(slug, displayName, scenario))}>{label}</button>)}
        </fieldset>
        <fieldset disabled={busy} className="mt-2 flex flex-wrap gap-2" aria-label="Horloge de démonstration">
          <button type="button" data-testid="cap125-preview-realtime" className={buttonClass} onClick={() => void run(() => challengeService.setPreviewTime(null))}>Heure réelle</button>
          <button type="button" data-testid="cap125-preview-forward24h" className={buttonClass} onClick={() => void run(() => challengeService.setPreviewTime(challengeService.now() + 86_400_000))}>Passer au lendemain</button>
        </fieldset>
        {busy && <p role="status" className="mt-2 text-xs text-slate-300">Chargement de l’étape…</p>}
      </details>
      {error && <p role="alert" className="mt-2 text-xs leading-relaxed text-rose-200">{error}</p>}
    </aside>
  );
}

export function ChallengePreviewTools(props: ChallengePreviewToolsProps) {
  return IS_LOCAL_PREVIEW ? <LocalPreviewTools {...props} /> : null;
}

export default ChallengePreviewTools;
