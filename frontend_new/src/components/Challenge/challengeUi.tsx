import React, { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, CalendarDays, Check, CheckCircle2, ChevronRight, Dumbbell, Leaf, Loader2, LockKeyhole, RotateCcw, ShieldCheck, Trophy, Users, Wallet, X } from 'lucide-react';
import {
  CHALLENGE_NAME, CHALLENGE_START_MS, CHALLENGE_END_MS, CHALLENGE_LOTS,
  CHALLENGE_FIRST_PRIZE, CHALLENGE_FOLLOWER_PRIZE, CHALLENGE_MAX_PARTICIPANTS,
  CHALLENGE_DAILY_LIMIT, CHALLENGE_HOURLY_LIMIT,
  getMilestoneStatus, getQuota, formatFcfa, isExcludedSlug, type ChallengeRankRow,
} from '../../services/challengeService';
import { useServerNow, START_LABEL, CHALLENGE_END_LABEL } from './useChallenge';
import { useChallengeDialog } from './challengeFlags';

const primaryButton = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-emerald-300 px-5 py-3 text-sm font-extrabold text-emerald-950 transition hover:bg-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-200 disabled:cursor-not-allowed disabled:opacity-50';
const quietButton = 'rounded-xl px-3 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200';
const plural = (count: number, word: string) => `${count} ${word}${count > 1 ? 's' : ''}`;
const clubDate = (time: number) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Porto-Novo', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(time);

function calmCountdown(target: number, now: number): string {
  const minutes = Math.max(0, Math.ceil((target - now) / 60_000));
  if (minutes === 0) return 'maintenant';
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${minutes % 60} min`;
  return `${minutes} min`;
}

export const InlineCountdown: React.FC<{ target: number }> = ({ target }) => {
  const now = useServerNow(15_000);
  return <span className="tabular-nums">{calmCountdown(target, now)}</span>;
};

export const CountdownBlocks: React.FC<{ target: number }> = ({ target }) => {
  const now = useServerNow(15_000);
  const minutes = Math.max(0, Math.ceil((target - now) / 60_000));
  const parts: [number, string][] = [[Math.floor(minutes / 1440), 'jours'], [Math.floor((minutes % 1440) / 60), 'heures'], [minutes % 60, 'minutes']];
  return <div className="grid grid-cols-3 gap-2" aria-label={`Départ dans ${calmCountdown(target, now)}`}>
    {parts.map(([value, label]) => <div key={label} className="rounded-2xl border border-white/10 bg-white/[0.04] py-3 text-center"><div className="text-2xl font-black tabular-nums text-white">{String(value).padStart(2, '0')}</div><div className="mt-0.5 text-[10px] font-semibold text-slate-400">{label}</div></div>)}
  </div>;
};

export const ChallengeRules: React.FC<{ className?: string }> = ({ className = '' }) => (
  <ul className={`space-y-3 text-left text-xs leading-relaxed text-slate-300 ${className}`}>
    <li className="flex gap-2.5"><RotateCcw className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><span><strong className="text-white">On repart à 0 pour cette édition.</strong> Ton entraînement personnel et l'ancien challenge restent conservés.</span></li>
    <li className="rounded-xl bg-emerald-300/10 px-3 py-2 font-bold text-emerald-200">Bonus de 50 % pour tous, anciens et nouveaux inscrits : 150 F par palier et 3 000 F de bonus de victoire. Les paliers déjà atteints sont aussi revalorisés.</li>
    <li className="flex gap-2.5"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><span><strong className="text-white">Valide tes lots à 30/30.</strong> Chaque palier atteint te rapporte automatiquement 150 F : 14 paliers de 8 lots, puis 13 lots pour le dernier. Jusqu'à {formatFcfa(CHALLENGE_FOLLOWER_PRIZE)} de paliers.</span></li>
    <li className="flex gap-2.5"><Dumbbell className="mt-0.5 h-4 w-4 shrink-0 text-cyan-300" /><span><strong className="text-white">Le premier à valider les 125 lots dans le délai gagne {formatFcfa(CHALLENGE_FIRST_PRIZE)} au total.</strong> Le training est facultatif. Il te permet de retravailler les verbes ratés qui ont une conjugaison de sept lettres jouable. Avec 125 lots validés à temps, tu peux continuer à les réviser après la fin des lots.</span></li>
    <li className="flex gap-2.5"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><span><strong className="text-white">Jusqu'à {CHALLENGE_DAILY_LIMIT} nouveaux lots par jour, {CHALLENGE_HOURLY_LIMIT} sur 60 minutes glissantes.</strong> Le quota quotidien revient à zéro à minuit au Bénin. Tes lots et tes gains restent acquis ; l'entraînement reste libre.</span></li>
    <li className="flex gap-2.5"><Users className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><span><strong className="text-white">Inscription gratuite, un pseudo par personne.</strong> {CHALLENGE_MAX_PARTICIPANTS} places rémunérées dans l'ordre des inscriptions, ouvertes jusqu'à la fin des lots. Bado est hors concours et hors dotation.</span></li>
  </ul>
);

export const PrizeCards: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div>
    <div className={`grid gap-2.5 ${compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'}`}>
      <div className="rounded-2xl border border-emerald-300/25 bg-emerald-300/[0.07] p-3.5"><div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200"><Leaf className="h-3.5 w-3.5" /> Chaque palier</div><div className="text-2xl font-black tracking-tight text-white">150 <span className="text-sm font-bold text-emerald-200">F</span></div><p className="mt-1 text-[11px] leading-relaxed text-slate-300">bonus de 50 % inclus pour tous<br /><strong className="text-emerald-200">jusqu'à {formatFcfa(CHALLENGE_FOLLOWER_PRIZE)}</strong></p></div>
      <div className="rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] p-3.5"><div className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-200"><Trophy className="h-3.5 w-3.5" /> Le premier défi bouclé</div><div className="text-2xl font-black tracking-tight text-white">{CHALLENGE_FIRST_PRIZE.toLocaleString('fr-FR')} <span className="text-sm font-bold text-amber-200">F</span></div><p className="mt-1 text-[11px] leading-relaxed text-slate-300">125 lots validés dans le délai<br /><strong className="text-amber-200">paliers compris</strong></p></div>
    </div>
    {!compact && <p className="mt-2.5 text-[11px] leading-relaxed text-slate-400">Chaque palier atteint rapporte 150 F, même sans finir les 125 lots. Le bonus de 50 % inclut les anciens et nouveaux inscrits. Les autres participants peuvent gagner jusqu'à {formatFcfa(CHALLENGE_FOLLOWER_PRIZE)} chacun.</p>}
  </div>
);

const Schedule: React.FC = () => <div className="space-y-2 text-xs leading-relaxed text-slate-300"><p><strong className="text-white">Départ :</strong> {START_LABEL}.</p><p><strong className="text-white">Fin des lots :</strong> {CHALLENGE_END_LABEL}.</p><p>Le premier à valider les 125 lots dans le délai gagne {formatFcfa(CHALLENGE_FIRST_PRIZE)} au total, paliers compris. Les paliers des autres continuent à rapporter jusqu’à la fin des lots. Les joueurs ayant validé les 125 lots à temps peuvent ensuite continuer leurs révisions facultatives.</p><p className="text-[11px] text-slate-400">Heures du Bénin · gains acquis versés après vérification du club.</p></div>;

export const ChallengeBoard: React.FC<{
  rows: ChallengeRankRow[]; winner: ChallengeRankRow | null; followerDeadline: number | null;
  mySlug?: string; onJoin?: () => void;
}> = ({ rows, winner, mySlug, onJoin }) => {
  const now = useServerNow(15_000);
  const eligibleRows = rows.filter((row) => row.prizeEligible !== false);
  const isMember = rows.some((row) => row.slug === mySlug);
  const isFull = eligibleRows.length >= CHALLENGE_MAX_PARTICIPANTS;
  const closed = now >= CHALLENGE_END_MS;
  return <section data-testid="cap125-board" className="overflow-hidden rounded-3xl border border-emerald-300/15 bg-slate-950 p-4 text-white shadow-lg sm:p-6">
    <div className="mb-4 flex items-start justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300">{CHALLENGE_NAME} · Le groupe</p><h2 className="mt-1 text-xl font-black">Chaque lot compte.</h2><p className="mt-1 text-xs leading-relaxed text-slate-400">{closed ? 'Les validations de lots sont closes. Avec 125 lots validés à temps, tu peux encore terminer ton training.' : 'Valide tes lots à 30/30. Chaque palier atteint te rapporte 150 F.'}</p></div><Users className="mt-1 h-5 w-5 shrink-0 text-emerald-300" /></div>
    {winner && <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] p-3.5"><Trophy className="mt-0.5 h-5 w-5 shrink-0 text-amber-200" /><div><p className="text-sm font-bold text-amber-100"><span translate="no" className="notranslate">{winner.displayName}</span> boucle le défi en premier et remporte {formatFcfa(CHALLENGE_FIRST_PRIZE)} au total.</p><p className="mt-1 text-xs leading-relaxed text-slate-300">{closed ? 'Les primes de chacun restent acquises.' : `Le grand prix est remporté. Tes paliers continuent à rapporter jusqu'au ${CHALLENGE_END_LABEL}.`}</p></div></div>}
    <div className="mb-3 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400"><span>{eligibleRows.length}/{CHALLENGE_MAX_PARTICIPANTS} places rémunérées</span><span>Lots validés</span></div>
    <ol className="space-y-2">
      {eligibleRows.length === 0 && <li className="rounded-2xl border border-dashed border-white/10 px-4 py-7 text-center text-sm text-slate-400">Le groupe se prépare. Le parcours commence à zéro pour tous.</li>}
      {eligibleRows.map((row) => <li key={row.slug} className={`flex items-center gap-3 rounded-2xl p-3 ${row.slug === mySlug ? 'border border-emerald-300/30 bg-emerald-300/10' : 'border border-white/5 bg-white/[0.03]'}`}>
        <div aria-hidden className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/5 text-xs font-black text-slate-300">{winner?.slug === row.slug ? <Trophy className="h-4 w-4 text-amber-300" /> : row.displayName.slice(0, 2).toLocaleUpperCase('fr-FR')}</div>
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold"><span translate="no" className="notranslate">{row.displayName}</span>{row.slug === mySlug && <span className="ml-1.5 text-[10px] font-semibold text-emerald-300">toi</span>}</p><p className="mt-0.5 text-[11px] text-slate-400">{formatFcfa(row.prize ?? row.earnedPrize ?? 0)} acquis{row.complete ? ' · défi bouclé' : ''}</p>
</div>
        <div className="shrink-0 text-right"><span className="text-sm font-black tabular-nums text-white">{row.lots}<span className="text-[11px] font-semibold text-slate-400">/{CHALLENGE_LOTS}</span></span>
          {row.complete ? <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] font-bold text-emerald-300"><CheckCircle2 className="h-3 w-3" />bouclé</p>
            : <p data-testid="cap125-board-training" className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] font-bold ${row.trainingPending > 0 ? 'text-cyan-200' : 'text-slate-500'}`} title="Verbes à retrouver dans le training"><Dumbbell className="h-3 w-3" />{row.trainingPending}</p>}</div>
      </li>)}
    </ol>
    <p className="mt-3 text-[11px] leading-relaxed text-slate-400"><Dumbbell className="mr-1 inline h-3 w-3 text-cyan-300" />Le défi est bouclé dès le 125ᵉ lot validé. Les verbes du training sont à réviser à ton rythme.</p>
    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">Bado, champion de l'édition précédente, est hors concours et hors dotation.</p>
    {!isMember && onJoin && !closed && <button onClick={onJoin} disabled={isFull} className={`${primaryButton} mt-4 w-full`}>{isFull ? 'Les 9 places sont réservées' : "Je m'inscris gratuitement"}{!isFull && <ArrowRight className="h-4 w-4" />}</button>}
    {!isMember && closed && <p className="mt-4 rounded-xl bg-white/5 p-3 text-xs text-slate-300">Les inscriptions de cette édition sont closes. L'entraînement personnel reste ouvert.</p>}
  </section>;
};

export const ChallengeStatusCard: React.FC<{
  me: ChallengeRankRow; rows: ChallengeRankRow[]; winner: ChallengeRankRow | null;
  followerDeadline: number | null; started: boolean; onShowBoard: () => void;
  onContinue?: () => void; onPractice?: () => void;
  /** Verbs still to find in the CAP 125 training. */
  trainingPending?: number; trainingTotal?: number;
  onTraining?: (startSession: boolean) => void;
}> = ({ me, winner, started, onShowBoard, onContinue, onPractice, trainingPending = 0, trainingTotal = 0, onTraining }) => {
  const now = useServerNow(10_000);
  const quota = getQuota(me, now);
  const milestones = getMilestoneStatus(me, now);
  const next = milestones.find((milestone) => !milestone.complete);
  const beforeStart = !started || now < CHALLENGE_START_MS;
  const closed = now >= CHALLENGE_END_MS;
  const eligible = me.prizeEligible !== false;
  const finished = me.lots >= CHALLENGE_LOTS;
  const complete = me.complete;
  const isWinner = winner?.slug === me.slug;
  const acquired = me.prize ?? me.earnedPrize ?? 0;
  const canContinue = !beforeStart && !closed && eligible && !finished && quota.canValidate;
  const trainingOpen = !beforeStart && eligible && (!closed || finished);
  /** Le training devient l'action principale quand aucun lot ne peut avancer. */
  const trainingFirst = trainingOpen && trainingPending > 0 && !canContinue;
  let title = `On reprend au lot ${me.lots + 1}.`;
  let message = next ? `Encore ${plural(next.lotCount - next.validatedLots, 'lot')} à 30/30 et tu gagnes 150 F de plus.` : 'Chaque étape franchie compte.';
  let eyebrow = 'Ton prochain pas';

  if (beforeStart) {
    eyebrow = 'Tu es inscrit'; title = 'On commence ensemble.';
    message = `Rendez-vous ${START_LABEL}. Tout le monde commence à 0/125. Tu peux t'entraîner en attendant.`;
  } else if (!eligible) {
    eyebrow = 'Hors concours'; title = 'Le plaisir de progresser.';
    message = 'Ton entraînement reste ouvert, hors classement et hors dotation pour cette édition.';
  } else if (complete) {
    eyebrow = 'Défi bouclé'; title = isWinner ? 'Premier à boucler le défi. Bravo !' : 'Défi bouclé. Bravo !';
    message = isWinner ? `Avec tes 125 lots validés, tu remportes ${formatFcfa(CHALLENGE_FIRST_PRIZE)} au total, paliers compris. ${closed ? 'Les gains de chacun restent acquis.' : 'Le groupe continue son parcours jusqu’à la fin des lots.'}` : `Tes 125 lots sont validés. Tu as acquis ${formatFcfa(acquired)}.`;
  } else if (closed) {
    eyebrow = 'Validation des lots terminée'; title = isWinner ? 'Bravo, tu as remporté le défi !' : 'Chaque étape a compté.';
    message = `${plural(me.lots, 'lot')} validé${me.lots > 1 ? 's' : ''}, ${formatFcfa(acquired)} acquis. Les 125 lots devaient être validés dans le délai pour poursuivre le training CAP après cette date.`;
  } else if (!quota.canValidate) {
    eyebrow = 'Une pause pour consolider'; title = quota.dailyRemaining === 0 ? 'Tes lots du jour sont faits.' : 'Ton prochain créneau arrive.';
    message = quota.nextAvailableAt ? `Prochaine validation possible le ${clubDate(quota.nextAvailableAt)}.` : 'Les nouvelles validations sont fermées. Tes lots et tes gains restent acquis.';
    if (quota.nextAvailableAt && trainingPending > 0) message += ` Profite de la pause pour vider ton training : ${plural(trainingPending, 'verbe')} à retrouver.`;
    else if (quota.nextAvailableAt) message += ' Ton training est à jour ; l’entraînement libre reste ouvert.';
  }

  const completedMilestones = milestones.filter((milestone) => milestone.complete).length;
  const trainingReminder = canContinue && trainingPending > 0 && completedMilestones >= 2 && completedMilestones % 2 === 0;

  return <section data-testid="cap125-coach" className="relative overflow-hidden rounded-3xl border border-emerald-300/20 bg-slate-950 p-5 text-white shadow-xl sm:p-7">
    <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-emerald-400/[0.07] blur-3xl" />
    <div className="relative">
      <div className="flex items-center justify-between gap-3"><p className="text-[10px] font-extrabold uppercase tracking-[0.24em] text-emerald-300">{CHALLENGE_NAME}</p><span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] font-semibold text-slate-300">Chaque lot compte</span></div>
      <p className="mt-5 text-xs font-semibold text-emerald-200">{eyebrow}</p><h2 className="mt-1.5 max-w-lg text-2xl font-black leading-tight tracking-tight sm:text-3xl">{title}</h2><p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">{message}</p>
      {beforeStart && eligible && <div data-testid="cap125-training-objective" className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-300/[0.07] p-3.5 text-xs leading-relaxed text-slate-300">
        <p className="font-extrabold text-cyan-200">Objectif · 125 lots validés</p>
        <p className="mt-1">Le premier à valider les 125 lots dans le délai gagne <strong className="text-white">{formatFcfa(CHALLENGE_FIRST_PRIZE)} au total</strong>, paliers compris.</p>
        <p className="mt-1.5">Le Training CAP est facultatif. Il te permet de retravailler les verbes ratés.</p>
      </div>}
      {beforeStart && <div className="mt-4 max-w-sm"><CountdownBlocks target={CHALLENGE_START_MS} /></div>}
      {canContinue && onContinue && <button data-testid="cap125-mission-action" onClick={onContinue} className={`${primaryButton} mt-5 w-full sm:w-auto`}>Continuer mon prochain lot<ArrowRight className="h-4 w-4" /></button>}
      {trainingFirst && onTraining && <button data-testid="cap125-training-primary" onClick={() => onTraining(true)} className={`${primaryButton} mt-5 w-full !bg-cyan-300 !text-cyan-950 hover:!bg-cyan-200 sm:w-auto`}><Dumbbell className="h-4 w-4" />Réviser mes verbes · {trainingPending}<ArrowRight className="h-4 w-4" /></button>}
      {onPractice && <button data-testid="cap125-practice-action" onClick={onPractice} className={canContinue || trainingFirst ? `${quietButton} mt-3 flex min-h-10 items-center justify-center gap-1.5` : `${primaryButton} mt-5 w-full sm:w-auto`}>{beforeStart ? "M'entraîner en attendant" : 'Entraînement libre'}<ArrowRight className="h-3.5 w-3.5" /></button>}
      {winner && !isWinner && !closed && <p className="mt-4 rounded-xl border border-amber-300/15 bg-amber-300/[0.05] p-3 text-xs leading-relaxed text-amber-100">Le grand prix est remporté. Tes paliers continuent à rapporter jusqu'au {CHALLENGE_END_LABEL}.</p>}
      {trainingReminder && onTraining && <div data-testid="cap125-training-reminder" className="mt-4 rounded-2xl border border-cyan-300/20 bg-cyan-300/10 p-3.5 text-sm text-cyan-100">
        <p><strong>{completedMilestones} paliers franchis !</strong> Ton training compte {plural(trainingPending, 'verbe')}. Travaille-les au fil du défi pour ne pas tout retrouver à la fin. Tes gains restent acquis.</p>
        <button onClick={() => onTraining(true)} className="mt-2 font-bold underline underline-offset-4">Travailler mes conjugaisons</button>
      </div>}
      {onTraining && eligible && <div data-testid="cap125-training-strip" className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-cyan-300/20 bg-cyan-300/[0.06] px-3.5 py-3">
        <div className="flex min-w-0 items-center gap-2.5"><div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-300/15 text-cyan-200"><Dumbbell className="h-4 w-4" />{trainingPending > 0 && <span aria-hidden className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-cyan-300" />}</div>
          <div className="min-w-0"><p className="text-sm font-extrabold text-white">Mon training <span data-testid="cap125-training-count" className="tabular-nums text-cyan-200">{trainingPending}</span></p><p className="truncate text-[11px] text-slate-400">{beforeStart ? 'Les verbes ratés dans tes lots arriveront ici.' : trainingPending > 0 ? `${plural(trainingPending, 'verbe')} à retrouver en révision facultative` : trainingTotal > 0 ? 'À jour. Bravo !' : 'Aucun verbe raté pour l’instant.'}</p></div></div>
        <button data-testid="cap125-training-open" onClick={() => onTraining(false)} className={`${quietButton} flex shrink-0 items-center gap-1 border border-cyan-300/20`}>Ouvrir<ChevronRight className="h-3.5 w-3.5" /></button>
      </div>}
      <div className="mt-6 grid grid-cols-3 gap-2 border-t border-white/10 pt-5" data-testid="cap125-progress">
        <div className="min-w-0"><p className="text-[10px] font-semibold text-slate-400">Mon parcours</p><p className="mt-1 text-xl font-black tabular-nums">{me.lots}<span className="text-xs font-semibold text-slate-400">/{CHALLENGE_LOTS}</span></p><div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-emerald-300" style={{ width: `${Math.min(100, me.lots / CHALLENGE_LOTS * 100)}%` }} /></div></div>
        <div className="min-w-0 border-x border-white/10 px-2 sm:px-4"><p className="text-[10px] font-semibold text-slate-400">{next ? 'Prochain palier' : 'Paliers atteints'}</p><p className="mt-1 text-xl font-black tabular-nums">{next ? next.validatedLots : milestones.length}<span className="text-xs font-semibold text-slate-400">/{next ? next.lotCount : milestones.length}</span></p><p className="mt-1 text-[10px] text-emerald-200">{next ? 'pour 150 F de plus' : 'Tous franchis'}</p></div>
        <div className="min-w-0 pl-1 sm:pl-2"><p className="text-[10px] font-semibold text-slate-400">Aujourd'hui</p><p className="mt-1 text-xl font-black tabular-nums">{quota.dailyUsed}<span className="text-xs font-semibold text-slate-400">/{CHALLENGE_DAILY_LIMIT}</span></p><p className="mt-1 text-[10px] text-slate-400">nouveaux lots max.</p></div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-300/15 bg-emerald-300/[0.05] px-3.5 py-3" data-testid="cap125-wallet"><div className="flex items-center gap-2"><Wallet className="h-4 w-4 text-emerald-300" /><span className="text-lg font-extrabold text-emerald-200">{formatFcfa(acquired)} <span className="text-xs font-semibold">acquis</span></span></div><span className="text-[10px] text-slate-400">Versement après vérification</span></div>
      <div className="mt-3 flex items-center justify-between gap-2"><p className="text-[10px] text-slate-400">Tes lots et tes gains restent acquis.</p><button onClick={onShowBoard} className={`${quietButton} flex shrink-0 items-center gap-1`}>Le groupe<ChevronRight className="h-3.5 w-3.5" /></button></div>
    </div>
  </section>;
};

export const ChallengeJoinBanner: React.FC<{ count: number; started: boolean; onJoin: () => void }> = ({ count, onJoin }) => {
  const now = useServerNow(15_000);
  const closed = now >= CHALLENGE_END_MS;
  const full = count >= CHALLENGE_MAX_PARTICIPANTS;
  return <section className="rounded-3xl border border-emerald-300/20 bg-slate-950 p-5 text-white shadow-lg sm:p-6"><div className="flex items-start gap-3"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-300/10 text-emerald-300"><Leaf className="h-6 w-6" /></div><div><p className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-emerald-300">{CHALLENGE_NAME}</p><h2 className="mt-0.5 text-xl font-black tracking-tight">Chaque lot compte.</h2><p className="mt-1 text-xs leading-relaxed text-slate-300">Valide tes lots à 30/30. Chaque palier atteint te rapporte 150 F. Le premier à valider les 125 lots dans le délai gagne {formatFcfa(CHALLENGE_FIRST_PRIZE)} au total.</p></div></div>{closed ? <p className="mt-4 rounded-xl bg-white/5 p-3 text-xs text-slate-300">Les inscriptions sont closes. L'entraînement personnel reste ouvert.</p> : <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-[11px] text-slate-400">{Math.max(0, CHALLENGE_MAX_PARTICIPANTS - count)} places disponibles · gratuit<br />Inscriptions ouvertes jusqu’au {CHALLENGE_END_LABEL}.</p><button onClick={onJoin} disabled={full} className={primaryButton}>{full ? 'Groupe complet' : "Je m'inscris"}{!full && <ArrowRight className="h-4 w-4" />}</button></div>}</section>;
};

export const ChallengeJoinModal: React.FC<{
  open: boolean; playerName: string; mainLots: number; alreadyMember: boolean;
  busy: boolean; error: string | null; participantCount?: number;
  onConfirm: () => void; onChangePlayer: () => void; onClose: () => void;
}> = ({ open, playerName, mainLots, alreadyMember, busy, error, participantCount = 0, onConfirm, onChangePlayer, onClose }) => {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const now = useServerNow(10_000);
  useChallengeDialog(open, panel, onClose);
  const closed = now >= CHALLENGE_END_MS;
  const full = participantCount >= CHALLENGE_MAX_PARTICIPANTS;
  const excluded = isExcludedSlug(playerName);
  const unavailable = !alreadyMember && (closed || full || excluded);
  const unavailableMessage = excluded ? 'Bado est hors concours et hors dotation pour cette édition. Ton entraînement personnel reste ouvert.' : closed ? 'Les inscriptions ont fermé à la fin des lots. Tu peux continuer ton entraînement personnel.' : 'Les neuf places rémunérées sont réservées. Ton entraînement personnel reste ouvert.';
  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{open && <motion.div key="cap125-join" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[140] overflow-y-auto bg-slate-950/85 backdrop-blur-sm"><div className="flex min-h-full items-center justify-center p-3 sm:p-5"><motion.div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="cap125-join-modal" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="relative w-full max-w-md rounded-3xl border border-emerald-300/20 bg-slate-950 p-5 text-white shadow-2xl sm:p-6">
    <button onClick={onClose} aria-label="Fermer l'inscription à CAP 125" className={`${quietButton} absolute right-3 top-3 p-2.5`}><X className="h-5 w-5" /></button>
    <div className="mb-5 flex items-center gap-3 pr-7"><div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-300/10 text-emerald-300">{alreadyMember ? <CheckCircle2 className="h-6 w-6" /> : <Leaf className="h-6 w-6" />}</div><div><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-300">{CHALLENGE_NAME}</p><h2 id={titleId} className="mt-0.5 text-xl font-black tracking-tight">{alreadyMember ? 'Ta place est réservée.' : 'On avance ensemble ?'}</h2></div></div>
    <p className="text-sm leading-relaxed text-slate-300"><strong translate="no" className="notranslate text-white">{playerName}</strong>{alreadyMember ? ', retrouve ton parcours et ton prochain lot.' : ', cette édition commence à 0 lot et 0 F pour tout le monde.'}</p>
    {!alreadyMember && <><p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-slate-400"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" />{mainLots > 0 ? `Tes ${plural(mainLots, 'lot')} personnels restent conservés.` : 'Ton entraînement personnel et ton ancien historique restent conservés.'}</p><div className="mt-4"><PrizeCards compact /></div><div className="mt-4 flex items-start gap-2 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-slate-300"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><span>Du <strong className="text-white">{START_LABEL}</strong><br />au <strong className="text-white">{CHALLENGE_END_LABEL}</strong>, heure du Bénin.<br />{CHALLENGE_DAILY_LIMIT} nouveaux lots/jour · {CHALLENGE_HOURLY_LIMIT}/60 min.</span></div><details className="mt-3 rounded-xl border border-white/10 p-3"><summary className="cursor-pointer text-xs font-bold text-emerald-200">Les règles du défi</summary><div className="mt-4 space-y-4"><ChallengeRules /><div className="border-t border-white/10 pt-3"><Schedule /></div></div></details><p className="mt-3 text-[11px] leading-relaxed text-slate-400">Gratuit · {Math.max(0, CHALLENGE_MAX_PARTICIPANTS - participantCount)} places rémunérées disponibles sur {CHALLENGE_MAX_PARTICIPANTS} · Bado hors dotation.</p></>}
    {unavailable && <p role="status" className="mt-4 flex items-start gap-2 rounded-xl border border-amber-300/20 bg-amber-300/5 p-3 text-xs leading-relaxed text-amber-100"><LockKeyhole className="mt-0.5 h-4 w-4 shrink-0" />{unavailableMessage}</p>}{error && <p role="alert" className="mt-3 rounded-xl border border-rose-300/20 bg-rose-400/10 p-3 text-xs leading-relaxed text-rose-200">{error}</p>}
    <div className="mt-5 flex flex-col gap-2"><button onClick={alreadyMember ? onClose : onConfirm} disabled={busy || unavailable} className={`${primaryButton} w-full`}>{busy ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : alreadyMember ? <CheckCircle2 className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}{alreadyMember ? 'Voir mon prochain lot' : busy ? 'Inscription en cours…' : unavailable ? 'Inscription indisponible' : "Je m'inscris gratuitement"}</button>{!alreadyMember && <div className="flex items-center justify-between gap-2"><button onClick={onChangePlayer} disabled={busy} className={quietButton}>Changer de joueur</button><button onClick={onClose} className={quietButton}>Plus tard</button></div>}</div>
  </motion.div></div></motion.div>}</AnimatePresence>, document.body);
};
