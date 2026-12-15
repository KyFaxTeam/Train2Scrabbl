import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Dumbbell, Eye, EyeOff, Flame, Layers, Sparkles, Target } from 'lucide-react';
import { WORD_MAP, getAnagramRack } from '../../data/masterVerbsDb';
import { VerbInfo } from '../Verbs/VerbInfo';
import {
  challengeService, isTrainingCardPending, summarizeTraining, CHALLENGE_LOTS, CHALLENGE_START_MS,
  type ChallengeRankRow, type ChallengeTrainingCard, type ChallengeTrainingCards,
} from '../../services/challengeService';

const plural = (count: number, word: string, plural = `${word}s`) => `${count} ${count > 1 ? plural : word}`;

/** Most missed first, then the oldest: the verbs that resist the most are worked first. */
function trainingQueue(cards: ChallengeTrainingCards): string[] {
  return Object.entries(cards).filter(([, card]) => isTrainingCardPending(card))
    .sort(([wa, a], [wb, b]) => (b.misses - b.hits) - (a.misses - a.hits) || a.addedAt - b.addedAt || (wa < wb ? -1 : 1))
    .map(([word]) => word);
}

const darkCard = 'relative overflow-hidden rounded-3xl border border-cyan-300/20 bg-slate-950 text-white shadow-xl';
const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-cyan-300 px-5 py-3 text-sm font-extrabold text-cyan-950 transition hover:bg-cyan-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan-200 disabled:cursor-not-allowed disabled:opacity-50';
const quiet = 'inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-200';

const MiniRack: React.FC<{ word: string }> = ({ word }) => (
  <div className="notranslate flex flex-wrap gap-1" translate="no" aria-label={`Tirage ${getAnagramRack(word).split('').join(' ')}`}>
    {getAnagramRack(word).split('').map((letter, index) => <span key={index} aria-hidden className="flex h-7 w-6 items-center justify-center rounded-md border border-[#d2b887] bg-[#f7e6c4] text-sm font-black text-[#4a3520]">{letter}</span>)}
  </div>
);

const TrainingCardView: React.FC<{ word: string; card: ChallengeTrainingCard }> = ({ word, card }) => {
  const [open, setOpen] = useState(false);
  const pending = isTrainingCardPending(card);
  const tries = card.reviews;
  return <li data-testid="cap125-training-card" data-word={word} className={`rounded-2xl border p-3 ${pending ? 'border-slate-200 bg-white' : 'border-emerald-200 bg-emerald-50/60'}`}>
    <div className="flex items-start justify-between gap-2">
      {pending && !open ? <MiniRack word={word} /> : <span translate="no" className="notranslate text-base font-black tracking-wider text-slate-800">{pending ? '' : '✓ '}{word}</span>}
      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">Lot {card.lot}</span>
    </div>
    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
      <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-cyan-800">{pending ? 'À revoir · une réussite suffit' : 'Validé'}</span>
      {tries > 0 && <span className="rounded-full bg-cyan-50 px-2 py-0.5 text-cyan-800">{card.hits}/{tries} en training</span>}
      {card.passes > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">À reprendre à ton rythme</span>}
    </div>
    {pending && <button onClick={() => setOpen((value) => !value)} className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-cyan-700 hover:text-cyan-900">{open ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{open ? 'Cacher le verbe' : 'Voir le verbe'}</button>}
    {(open || !pending) && <div className="mt-2"><VerbInfo word={word} details={WORD_MAP[word]?.details || ''} /></div>}
  </li>;
};

interface Props {
  slug: string;
  cards: ChallengeTrainingCards;
  me: ChallengeRankRow | null;
  onBack: () => void;
}

export const Cap125Training: React.FC<Props> = ({ cards, me, onBack }) => {
  const summary = useMemo(() => summarizeTraining(cards), [cards]);
  const [filter, setFilter] = useState<'pending' | 'cleared'>('pending');
  const queue = useMemo(() => trainingQueue(cards), [cards]);
  const open = challengeService.trainingOpen(me);
  const beforeStart = challengeService.now() < CHALLENGE_START_MS;
  const lotsDone = (me?.lots || 0) >= CHALLENGE_LOTS;
  const listed = Object.entries(cards).filter(([, card]) => isTrainingCardPending(card) === (filter === 'pending'));
  const toughest = queue.slice(0, 3).map(word => [word, cards[word]] as const);
  const successRate = summary.reviews ? Math.round(summary.hits / summary.reviews * 100) : null;
  const clearedPct = summary.total ? summary.cleared / summary.total * 100 : 0;

  let title = `${plural(summary.pending, 'verbe')} à retrouver.`;
  let message = 'Révise à ton rythme les verbes ratés lors du CAP. Le Training CAP est facultatif.';
  if (summary.total === 0) {
    title = 'Aucun verbe raté pour l’instant.';
    message = 'Les verbes ratés au CAP qui ont une conjugaison de sept lettres arrivent ici. Tu le retravailles sur le plateau de l’entraînement (ses conjugaisons) jusqu’à le retrouver.';
  } else if (summary.pending === 0) {
    title = me?.complete ? 'Défi bouclé. Bravo !' : 'Training à jour. Bravo !';
    message = me?.complete ? 'Tes 125 lots et ton training sont terminés.' : 'Aucun verbe en attente. Les prochains ratés de tes lots arriveront ici.';
  } else if (lotsDone) {
    title = `${plural(summary.pending, 'verbe')} à réviser.`;
    message = 'Tu as bouclé le défi avec tes 125 lots. Ces révisions restent accessibles après la fin des lots.';
  }
  if (!open && !beforeStart && !lotsDone) {
    title = 'Tes cartes restent conservées.';
    message = 'Les validations de lots sont closes. Il fallait valider les 125 lots dans le délai pour poursuivre le training CAP. Les gains de tes paliers restent acquis.';
  }

  return <div className="space-y-5" data-testid="cap125-training-hub">
    <section className={`${darkCard} p-5 sm:p-7`}>
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-cyan-400/[0.08] blur-3xl" />
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.24em] text-cyan-300"><Dumbbell className="h-3.5 w-3.5" />CAP 125 · Training</p>
          <button onClick={onBack} className={quiet}><ArrowLeft className="h-3.5 w-3.5" />Le défi</button>
        </div>
        <h2 className="mt-4 max-w-lg text-2xl font-black leading-tight tracking-tight sm:text-3xl" data-testid="cap125-training-title">{title}</h2>
        <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-300">{message}</p>
        <p className="mt-2 text-[11px] text-slate-400">Chaque verbe apparaît une seule fois. Une conjugaison de sept lettres trouvée et placée sans afficher la solution suffit à le valider, quel que soit le nombre d’erreurs.</p>
        {summary.pending > 0 && open && <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Link data-testid="cap125-training-board" to="/training?mode=cap" className={`${primary} w-full sm:w-auto`}><Flame className="h-4 w-4" />S’entraîner sur le plateau<ArrowRight className="h-4 w-4" /></Link>

        </div>}
        {summary.pending > 0 && open && <p className="mt-2 text-[11px] text-slate-400">Une conjugaison de sept lettres trouvée et placée sans afficher la solution valide le verbe. Passer ou regarder la solution le garde à travailler. Tes gains des paliers restent acquis.</p>}
        {!open && !me?.complete && <p className="mt-3 text-xs text-amber-200">{beforeStart ? 'Le training s’ouvre au départ du défi.' : 'Les validations de lots sont closes. Le training reste ouvert après cette date aux joueurs ayant validé leurs 125 lots à temps.'}</p>}
        <div className="mt-6 grid grid-cols-2 gap-2 border-t border-white/10 pt-5 sm:grid-cols-4" data-testid="cap125-training-stats">
          <div><p className="text-[10px] font-semibold text-slate-400">À retrouver</p><p className="mt-1 text-2xl font-black tabular-nums text-cyan-200" data-testid="cap125-training-pending">{summary.pending}</p></div>
          <div><p className="text-[10px] font-semibold text-slate-400">Retrouvés</p><p className="mt-1 text-2xl font-black tabular-nums">{summary.cleared}<span className="text-xs font-semibold text-slate-400">/{summary.total}</span></p></div>
          <div><p className="text-[10px] font-semibold text-slate-400">Réussite en training</p><p className="mt-1 text-2xl font-black tabular-nums">{successRate === null ? '—' : `${successRate} %`}</p></div>
          <div><p className="text-[10px] font-semibold text-slate-400">Pour valider un verbe</p><p className="mt-1 text-2xl font-black tabular-nums">1<span className="text-xs font-semibold text-slate-400"> réussite</span></p></div>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-cyan-300 transition-all" style={{ width: `${clearedPct}%` }} /></div>
      </div>
    </section>

    {toughest.length > 0 && <section className="rounded-3xl border border-rose-200 bg-rose-50/60 p-4">
      <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-rose-800"><Target className="h-4 w-4" />Prochains verbes à revoir</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-3">{toughest.map(([word]) => <li key={word} className="rounded-2xl bg-white p-3"><MiniRack word={word} /></li>)}</ul>
    </section>}

    <section className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-black text-slate-800"><Layers className="h-4 w-4 text-cyan-600" />Mes cartes</p>
        <div role="tablist" aria-label="Cartes du training" className="flex rounded-xl bg-slate-100 p-1 text-xs font-bold">
          <button role="tab" aria-selected={filter === 'pending'} onClick={() => setFilter('pending')} className={`rounded-lg px-3 py-1.5 ${filter === 'pending' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>À revoir ({summary.pending})</button>
          <button role="tab" aria-selected={filter === 'cleared'} onClick={() => setFilter('cleared')} className={`rounded-lg px-3 py-1.5 ${filter === 'cleared' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}>Retrouvés ({summary.cleared})</button>
        </div>
      </div>
      {listed.length === 0
        ? <p className="mt-4 rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">{filter === 'pending' ? <><CheckCircle2 className="mx-auto mb-2 h-6 w-6 text-emerald-500" />Rien à revoir.</> : <><Sparkles className="mx-auto mb-2 h-6 w-6 text-cyan-500" />Les verbes retrouvés en training apparaîtront ici.</>}</p>
        : <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">{listed.map(([word, card]) => <TrainingCardView key={word} word={word} card={card} />)}</ul>}
    </section>
  </div>;
};

/** Coach bubble shown after a challenge lot: when to empty the training. */
export const TrainingCoach: React.FC<{
  pending: number; lots: number; addedThisLot: number; quotaReached: boolean; failed?: boolean;
  onTrain: () => void;
}> = ({ pending, lots, addedThisLot, quotaReached, failed = false, onTrain }) => {
  let message: string;
  let action = 'Vider mon training';
  if (pending === 0) {
    return null;
  } else if (failed) {
    message = `${addedThisLot > 0 ? `${plural(addedThisLot, 'verbe raté rejoint', 'verbes ratés rejoignent')} ton training. ` : ''}Retrouve-les en training avant de retenter le lot : ils seront frais dans ta tête.`;
    action = 'Les retravailler maintenant';
  } else if (lots >= CHALLENGE_LOTS) {
    message = `Défi bouclé avec 125 lots validés. Tu peux encore réviser ${plural(pending, 'verbe')}.`;
    action = 'Finir mon training';
  } else if (quotaReached) {
    message = `Quota atteint : profite de la pause pour vider ton training (${plural(pending, 'verbe')}). Rien à rattraper à la fin.`;
  } else if (lots > 0 && lots % 16 === 0) {
    message = `Deux paliers de plus ! Ton training s’accumule : travaille-le maintenant (${plural(pending, 'verbe')}) pour ne pas devoir le faire après.`;
  } else {
    return null;
  }
  return <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} data-testid="cap125-training-coach"
    className={`mt-4 flex items-start gap-3 rounded-2xl border p-3.5 text-left ${pending === 0 ? 'border-emerald-200 bg-emerald-50' : 'border-cyan-200 bg-cyan-50'}`}>
    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${pending === 0 ? 'bg-emerald-100 text-emerald-700' : 'bg-cyan-600 text-white'}`}>{pending === 0 ? <CheckCircle2 className="h-5 w-5" /> : <Dumbbell className="h-5 w-5" />}</div>
    <div className="min-w-0 flex-1">
      <p className={`text-[10px] font-black uppercase tracking-wider ${pending === 0 ? 'text-emerald-700' : 'text-cyan-800'}`}>Le coach · training {pending > 0 ? `(${pending})` : ''}</p>
      <p className="mt-0.5 text-sm leading-snug text-slate-800">{message}</p>
      {pending > 0 && <button data-testid="cap125-training-coach-action" onClick={onTrain} className="mt-2.5 inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-4 py-2 text-xs font-black text-white shadow-sm transition hover:bg-cyan-700">{action}<ArrowRight className="h-3.5 w-3.5" /></button>}
    </div>
  </motion.div>;
};
