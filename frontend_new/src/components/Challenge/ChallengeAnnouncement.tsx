import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowRight, CalendarDays, Leaf, X } from 'lucide-react';
import { firebaseVerbsService } from '../../services/firebaseVerbsService';
import { CHALLENGE_NAME, CHALLENGE_START_MS, CHALLENGE_END_MS, CHALLENGE_FIRST_PRIZE, CHALLENGE_MAX_PARTICIPANTS, CHALLENGE_DAILY_LIMIT, CHALLENGE_HOURLY_LIMIT } from '../../services/challengeService';
import { markPosterSeen, storedPlayerName, useChallengeDialog } from './challengeFlags';
import { CountdownBlocks, PrizeCards, ChallengeRules } from './challengeUi';
import { useChallenge, useServerNow, START_LABEL, CHALLENGE_END_LABEL } from './useChallenge';

/** Invitation propre à cette édition ; l'arrivée d'un joueur ne la ferme jamais. */
const ChallengeAnnouncement: React.FC = () => {
  const navigate = useNavigate();
  const { loaded, rows } = useChallenge();
  const now = useServerNow(15_000);
  const [dismissed, setDismissed] = useState(false);
  const [mySlug] = useState(() => {
    const name = storedPlayerName();
    return name ? firebaseVerbsService.slugify(name) : '';
  });
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const isMember = mySlug !== '' && rows.some((row) => row.slug === mySlug);
  const count = rows.filter((row) => row.prizeEligible !== false).length;
  const places = Math.max(0, CHALLENGE_MAX_PARTICIPANTS - count);
  const open = loaded && !isMember && !dismissed && now < CHALLENGE_END_MS;
  const close = () => {
    markPosterSeen();
    setDismissed(true);
  };
  useChallengeDialog(open, panel, close);

  useEffect(() => {
    if (isMember) markPosterSeen();
  }, [isMember]);

  const accept = () => {
    close();
    navigate('/verbs', { state: { joinChallenge: true } });
  };

  if (typeof document === 'undefined') return null;
  return createPortal(<AnimatePresence>{open && (
    <motion.div key="cap125-invitation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[130] overflow-y-auto bg-slate-950/90 backdrop-blur-md">
      <div className="flex min-h-full items-center justify-center p-3 sm:p-6">
        <motion.div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} data-testid="cap125-announcement" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="relative w-full max-w-md overflow-hidden rounded-[2rem] border border-emerald-300/20 bg-slate-950 p-5 text-white shadow-2xl sm:p-7">
          <div aria-hidden className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-emerald-400/10 blur-3xl" />
          <button onClick={close} aria-label="Fermer la présentation de CAP 125" className="absolute right-3 top-3 z-10 rounded-xl p-2.5 text-slate-300 transition hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200"><X className="h-5 w-5" /></button>
          <div className="relative">
            <p className="pr-8 text-[10px] font-extrabold uppercase tracking-[0.2em] text-emerald-300">Le club Faizers · inscriptions ouvertes</p>
            <div className="mt-6 flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-emerald-300/20 bg-emerald-300/10"><Leaf className="h-8 w-8 text-emerald-300" strokeWidth={1.7} /></div>
              <div><h1 id={titleId} className="text-4xl font-black tracking-tight sm:text-5xl">{CHALLENGE_NAME}</h1><p className="mt-0.5 text-base font-semibold text-emerald-200">Chaque lot compte.</p></div>
            </div>
            <p className="mt-4 rounded-xl bg-emerald-300/10 px-3 py-2 text-xs font-bold text-emerald-200">Bonus de 50 % pour tous, anciens et nouveaux inscrits.</p>
            <p className="mt-4 text-sm leading-relaxed text-slate-300">Valide tes lots à 30/30. Chaque palier atteint te rapporte 150 F. Le premier à valider les 125 lots dans le délai gagne {CHALLENGE_FIRST_PRIZE.toLocaleString('fr-FR')} F au total.</p>
            <ol className="my-5 grid grid-cols-3 gap-2 text-[11px] font-bold text-slate-300" aria-label="Les trois étapes du parcours">
              {['Apprendre', 'Valider à 30/30', 'Gagner 150 F'].map((label, index) => <li key={label} className="rounded-xl border border-white/5 bg-white/[0.03] p-2.5"><span className="mb-1 block text-[10px] font-semibold text-emerald-300/80">0{index + 1}</span>{label}</li>)}
            </ol>
            <PrizeCards compact />
            <div className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-slate-300"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" /><p>Du <strong className="text-white">{START_LABEL}</strong><br />au <strong className="text-white">{CHALLENGE_END_LABEL}</strong> pour valider les 125 lots, heure du Bénin.<br />{CHALLENGE_DAILY_LIMIT} nouveaux lots/jour · {CHALLENGE_HOURLY_LIMIT}/60 min.</p></div>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-400">Le Training CAP est facultatif et sert à revoir les verbes ratés.</p>{now < CHALLENGE_START_MS && <div className="mt-3"><CountdownBlocks target={CHALLENGE_START_MS} /></div>}
            <details className="mt-4 rounded-2xl border border-white/10 px-3.5 py-3"><summary className="cursor-pointer text-xs font-bold text-slate-200">Les règles du défi</summary><ChallengeRules className="mt-4" /><p className="mt-3 border-t border-white/10 pt-3 text-[11px] leading-relaxed text-slate-400">Tout le monde repart à zéro. Même après le premier défi bouclé, tes paliers continuent à rapporter jusqu'à la fin.</p></details>
            <p className="mt-4 text-[11px] leading-relaxed text-slate-400">Inscription gratuite · <strong className="font-semibold text-slate-200">{places} place{places > 1 ? 's' : ''} rémunérée{places > 1 ? 's' : ''} disponible{places > 1 ? 's' : ''}</strong> sur {CHALLENGE_MAX_PARTICIPANTS}.<br />Bado, champion de la première édition, est hors concours.</p>
            <div className="mt-4 flex flex-col gap-2">
              <button onClick={accept} disabled={places === 0} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-300 px-5 py-3.5 text-sm font-extrabold text-emerald-950 transition hover:bg-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-200 disabled:cursor-not-allowed disabled:opacity-50">{places === 0 ? 'Les 9 places sont réservées' : "Je m'inscris"}{places > 0 && <ArrowRight className="h-4 w-4" />}</button>
              <button onClick={close} className="min-h-10 rounded-xl text-xs font-semibold text-slate-400 transition hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-200">Plus tard</button>
            </div>
          </div>
        </motion.div>
      </div>
    </motion.div>
  )}</AnimatePresence>, document.body);
};

export default ChallengeAnnouncement;
