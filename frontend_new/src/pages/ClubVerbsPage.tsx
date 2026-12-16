import React, { useState, useEffect, useRef, useMemo, Suspense, lazy } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Trophy,
  Flame,
  CheckCircle2,
  Clock,
  Sparkles,
  BookOpen,
  Users,
  Search,
  RotateCcw,
  Play,
  Pause,
  Award,
  ShieldCheck,
  AlertCircle,
  Compass,
  Zap,
  Lock,
  LockOpen,
  Crown,
  Swords,
  Target,
  Trash2,
  Bookmark,
  BookmarkCheck,
  Dumbbell,
  ChevronRight,
} from 'lucide-react';
import {
  MASTER_VERBS_DB,
  WORD_MAP,
  ANAGRAM_MAP,
  TOTAL_BATCHES,
  MASTER_TIER_BATCHES,
  ELITE_TIER_BATCHES,
  MASTER_TIER_VERBS,
  ELITE_TIER_VERBS,
  isEliteBatch,
  getBatchWords,
  getAnagramRack,
  normalizeStr,
} from '../data/masterVerbsDb';
import {
  firebaseVerbsService,
  type PlayerVerbProfile,
  type ClubActivityEvent,
  type ActiveSessionData,
} from '../services/firebaseVerbsService';
import { addXP as addXPToDb, updateStreak } from '../services/learningStore';
import { WeeklyClubPanel } from '../components/Verbs/WeeklyClubPanel';
import { JaugeClub, useHautDePage } from '../components/Club/JaugeClub';
import { CodexVerbes } from '../components/Codex/CodexDense';
import { AvancementTraining } from '../components/Club/AvancementTraining';
import { VerbInfo, VerbLegend } from '../components/Verbs/VerbInfo';
import { VerbGuidePanel } from '../components/Verbs/VerbGuidePanel';
import { VerbRack } from '../components/Verbs/VerbRack';

// Le plateau du Training ne se telecharge qu'a l'ouverture de son onglet
const TrainingPage = lazy(() => import('./TrainingPage'));
import { VerbAnswerInput } from '../components/Verbs/VerbAnswerInput';
import { VERB_DEFINITIONS } from '../data/verbDefinitions';
import { isCapTrainingVerb } from '../data/capTrainingVerbs';
import { playCeremony } from '../utils/ceremonySound';
import { feedbackSoundEnabled, registerSoundContext } from '../utils/verbFeedbackSound';
import { challengeService, CHALLENGE_START_MS, CHALLENGE_END_MS, CHALLENGE_LEARNING_END_MS, CHALLENGE_LOTS, getMilestones, getQuota, formatFcfa } from '../services/challengeService';
import { ChallengeBoard, ChallengeStatusCard, ChallengeJoinBanner, ChallengeJoinModal } from '../components/Challenge/challengeUi';
import { useChallenge, useReached, useServerNow } from '../components/Challenge/useChallenge';
import { markPosterSeen } from '../components/Challenge/challengeFlags';
import { ChallengePreviewTools } from '../components/Challenge/ChallengePreviewTools';
import { Cap125Training, TrainingCoach } from '../components/Challenge/Cap125Training';
import { TrainingBubble } from '../components/Challenge/TrainingBubble';
import { summarizeTraining } from '../services/challengeService';

type TabMode = 'training' | 'team' | 'blacklisted' | 'codex' | 'guide' | 'cap-training' | 'plateau';
type ScreenMode = 'selector' | 'preview' | 'quiz' | 'validation' | 'summary';

// Synthétiseur audio Web Audio API pour les chimes de réussite (zéro fichier externe)
function playChime(type: 'correct' | 'wrong' | 'victory' | 'unlock' | 'fanfare') {
  try {
    if (!feedbackSoundEnabled()) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    registerSoundContext(ctx);
    if (type === 'unlock' || type === 'fanfare') {
      playCeremony(ctx, type);
      return;
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    const now = ctx.currentTime;
    if (type === 'correct') {
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.12); // E5
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
      osc.start(now);
      osc.stop(now + 0.25);
    } else if (type === 'wrong') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(180, now);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.01, now + 0.3);
      osc.start(now);
      osc.stop(now + 0.3);
    } else if (type === 'victory') {
      const notes = [523.25, 659.25, 783.99, 1046.5]; // C - E - G - C6
      notes.forEach((freq, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g);
        g.connect(ctx.destination);
        o.frequency.setValueAtTime(freq, now + idx * 0.1);
        g.gain.setValueAtTime(0.2, now + idx * 0.1);
        g.gain.exponentialRampToValueAtTime(0.01, now + idx * 0.1 + 0.3);
        o.start(now + idx * 0.1);
        o.stop(now + idx * 0.1 + 0.3);
      });
    }
    setTimeout(() => void ctx.close().catch(() => undefined), 1000);
  } catch {
    // Audio non critique
  }
}

// ============================================================
// Paliers : « Maître Club » (lots 1-125) puis « Panthéon ODS »
// ============================================================
/** Seuil de Certification d'un lot : 30/30 (100 %). Scores 28 et 29/30 ouvrent le Tie-Break de sauvetage. */
const CERT_PASS_SCORE = 30;
const CERT_PASS_PCT = 100;
/** Plancher qui ouvre le Tie-Break de sauvetage : 28/30 minimum (scores 28 et 29). */
const TIE_BREAK_MIN_SCORE = 28;
const VERB_DRAW_SECONDS = 18;

const HAS_ELITE_TIER = ELITE_TIER_BATCHES > 0 && ELITE_TIER_VERBS > 0;
const MASTER_WORD_SET = new Set(
  Array.from({ length: MASTER_TIER_BATCHES }).flatMap((_, i) => getBatchWords(i).map((v) => v.word))
);
const ELITE_TEASER_WORDS = HAS_ELITE_TIER ? getBatchWords(MASTER_TIER_BATCHES).slice(0, 5).map((v) => v.word) : [];

/** « Aujourd'hui 14:05 », « Hier 22:31 » ou « lun. 28 sept. 09:54 ». */
function formatActivityTime(timestamp: number): string {
  const d = new Date(timestamp);
  const time = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / 86_400_000);
  if (dayDiff === 0) return `Aujourd'hui ${time}`;
  if (dayDiff === 1) return `Hier ${time}`;
  return `${d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })} ${time}`;
}

/** Nombre de verbes distincts couverts par une liste de lots validés (numéros 1-based). */
function countVerbsInBatches(validated?: number[] | null): number {
  if (!Array.isArray(validated)) return 0;
  const words = new Set<string>();
  validated.forEach((b) => {
    if (b >= 1 && b <= TOTAL_BATCHES) getBatchWords(b - 1).forEach((v) => words.add(v.word));
  });
  return words.size;
}

// Overrides de test UNIQUEMENT en dev : ?unlock=1, ?celebrate=1, ?lots=N (faux nombre de lots validés)
const DEV_QUERY = import.meta.env.DEV && typeof window !== 'undefined' ? window.location.search : '';
const DEV_FORCE_UNLOCK = /[?&](unlock|celebrate)=1(&|$)/.test(DEV_QUERY);
const DEV_FORCE_CELEBRATE = /[?&]celebrate=1(&|$)/.test(DEV_QUERY);
const DEV_FAKE_MASTER_LOTS: number | null = (() => {
  const m = DEV_QUERY.match(/[?&]lots=(\d+)/);
  return m ? Math.min(MASTER_TIER_BATCHES, Number(m[1])) : null;
})();

function countMasterValidated(validated?: number[] | null): number {
  if (!Array.isArray(validated)) return 0;
  return new Set(validated.filter((b) => b >= 1 && b <= MASTER_TIER_BATCHES)).size;
}

/** Vrai si le joueur a réellement validé les 125 lots du palier 1. */
function isPantheonMember(validated?: number[] | null): boolean {
  return countMasterValidated(validated) >= MASTER_TIER_BATCHES;
}

/** Accès au palier 2 (inclut les overrides de dev). */
function computePantheonUnlocked(validated?: number[] | null): boolean {
  if (DEV_FORCE_UNLOCK) return true;
  const count = DEV_FAKE_MASTER_LOTS ?? countMasterValidated(validated);
  return count >= MASTER_TIER_BATCHES;
}

/** Ramène un index de lot dans la plage autorisée pour ce joueur. */
function clampBatchIndex(index: number, unlocked: boolean): number {
  const max = (unlocked ? TOTAL_BATCHES : Math.min(TOTAL_BATCHES, MASTER_TIER_BATCHES)) - 1;
  if (!Number.isFinite(index)) return 0;
  return Math.max(0, Math.min(max, Math.floor(index)));
}

const pantheonSeenKey = (slug: string) => `faizers_pantheon_celebrated_${slug}`;
function readPantheonSeen(slug: string): boolean {
  try {
    return localStorage.getItem(pantheonSeenKey(slug)) === '1';
  } catch {
    return false;
  }
}
function writePantheonSeen(slug: string) {
  try {
    localStorage.setItem(pantheonSeenKey(slug), '1');
  } catch {
    // stockage indisponible (navigation privée) : non bloquant
  }
}

// Overlay plein écran de déblocage du Panthéon
const PantheonCelebration: React.FC<{
  open: boolean;
  playerName: string;
  onEnter: () => void;
  onClose: () => void;
}> = ({ open, playerName, onEnter, onClose }) => {
  const [lockOpened, setLockOpened] = useState(false);

  useEffect(() => {
    if (!open) {
      setLockOpened(false);
      return;
    }
    const colors = ['#fbbf24', '#f59e0b', '#fde68a', '#fef3c7', '#10b981', '#34d399'];
    const fire = (opts: confetti.Options) =>
      confetti({ zIndex: 250, colors, disableForReducedMotion: true, ...opts });
    const timers: ReturnType<typeof setTimeout>[] = [];
    let raf = 0;

    // 1) le cadenas tremble puis cède
    timers.push(setTimeout(() => playChime('unlock'), 850));
    timers.push(
      setTimeout(() => {
        setLockOpened(true);
        playChime('fanfare');
        fire({ particleCount: 150, spread: 100, startVelocity: 48, origin: { y: 0.45 } });
      }, 1100)
    );
    // 2) canons latéraux
    timers.push(
      setTimeout(() => {
        fire({ particleCount: 90, angle: 60, spread: 65, startVelocity: 60, origin: { x: 0, y: 0.8 } });
        fire({ particleCount: 90, angle: 120, spread: 65, startVelocity: 60, origin: { x: 1, y: 0.8 } });
      }, 1650)
    );
    // 3) pluie d'étoiles sur l'accord final
    timers.push(
      setTimeout(() => {
        fire({ particleCount: 120, spread: 170, startVelocity: 32, scalar: 1.25, shapes: ['star'], origin: { y: 0.3 } });
      }, 2950)
    );
    // 4) flux continu doré pendant ~2,5 s
    timers.push(
      setTimeout(() => {
        const end = Date.now() + 2500;
        const frame = () => {
          fire({ particleCount: 3, angle: 60, spread: 55, origin: { x: 0, y: 0.65 } });
          fire({ particleCount: 3, angle: 120, spread: 55, origin: { x: 1, y: 0.65 } });
          if (Date.now() < end) raf = requestAnimationFrame(frame);
        };
        frame();
      }, 3300)
    );

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      timers.forEach(clearTimeout);
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (typeof document === 'undefined') return null;

  const reveal = (delay: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: lockOpened ? { opacity: 1, y: 0 } : { opacity: 0, y: 14 },
    transition: { duration: 0.5, delay: lockOpened ? delay : 0 },
  });

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="pantheon-celebration"
          role="dialog"
          aria-modal="true"
          aria-label="Maître des Verbes Faizers"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[120] overflow-y-auto bg-slate-950/95 backdrop-blur-md"
        >
          {/* Halo & rayons tournants */}
          <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden flex items-center justify-center">
            <div
              className="absolute inset-0"
              style={{ background: 'radial-gradient(circle at 50% 38%, rgba(251,191,36,0.28), rgba(16,185,129,0.08) 38%, transparent 65%)' }}
            />
            <motion.div
              className="w-[140vmax] h-[140vmax] shrink-0 rounded-full"
              style={{
                background:
                  'repeating-conic-gradient(from 0deg, rgba(251,191,36,0.13) 0deg 7deg, transparent 7deg 22deg)',
                maskImage: 'radial-gradient(circle, black 10%, transparent 55%)',
                WebkitMaskImage: 'radial-gradient(circle, black 10%, transparent 55%)',
              }}
              initial={{ opacity: 0, rotate: 0 }}
              animate={{ opacity: lockOpened ? 1 : 0.35, rotate: 360 }}
              transition={{ rotate: { duration: 60, repeat: Infinity, ease: 'linear' }, opacity: { duration: 0.8 } }}
            />
          </div>

          <div className="relative min-h-full flex items-center justify-center px-4 py-10">
            <motion.div
              initial={{ scale: 0.85, y: 30, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 170, damping: 18 }}
              className="w-full max-w-sm text-center"
            >
              {/* Médaillon : le cadenas qui s'ouvre */}
              <div className="relative mx-auto w-28 h-28 sm:w-32 sm:h-32 mb-7">
                <motion.div
                  aria-hidden
                  className="absolute inset-0 rounded-full bg-amber-400/40 blur-2xl"
                  animate={lockOpened ? { scale: [1, 1.8, 1.35], opacity: [0.4, 1, 0.7] } : { scale: 1, opacity: 0.4 }}
                  transition={{ duration: 1.1 }}
                />
                <motion.div
                  className="relative w-full h-full rounded-full bg-gradient-to-br from-amber-100 via-amber-400 to-amber-600 border-4 border-amber-200/80 shadow-[0_0_60px_rgba(251,191,36,0.55)] flex items-center justify-center"
                  animate={
                    lockOpened
                      ? { rotate: 0, scale: [1, 1.18, 1] }
                      : { rotate: [0, -14, 14, -10, 10, -5, 5, 0], scale: 1 }
                  }
                  transition={lockOpened ? { duration: 0.55 } : { duration: 0.75, delay: 0.25 }}
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {lockOpened ? (
                      <motion.span
                        key="open"
                        initial={{ scale: 0.3, rotate: -35, opacity: 0, y: 6 }}
                        animate={{ scale: 1, rotate: 0, opacity: 1, y: 0 }}
                        transition={{ type: 'spring', stiffness: 280, damping: 13 }}
                      >
                        <LockOpen className="w-12 h-12 sm:w-14 sm:h-14 text-amber-950" strokeWidth={2.4} />
                      </motion.span>
                    ) : (
                      <motion.span key="closed" exit={{ scale: 0.5, opacity: 0, y: -8 }} transition={{ duration: 0.15 }}>
                        <Lock className="w-12 h-12 sm:w-14 sm:h-14 text-amber-950" strokeWidth={2.4} />
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.div>
                <AnimatePresence>
                  {lockOpened && (
                    <motion.div
                      className="absolute -top-8 left-1/2 -ml-5"
                      initial={{ y: -40, opacity: 0, rotate: -25 }}
                      animate={{ y: 0, opacity: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 220, damping: 12, delay: 0.3 }}
                    >
                      <Crown className="w-10 h-10 text-amber-300 fill-amber-300 drop-shadow-[0_0_12px_rgba(251,191,36,0.8)]" />
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              <motion.p {...reveal(0.15)} className="text-[10px] sm:text-xs font-black uppercase tracking-[0.25em] text-amber-300">
                Palier 1 accompli · {MASTER_TIER_BATCHES} / {MASTER_TIER_BATCHES} lots
              </motion.p>
              <motion.h2
                {...reveal(0.3)}
                className="mt-2 text-3xl sm:text-4xl font-black leading-tight tracking-tight bg-gradient-to-r from-amber-200 via-yellow-50 to-amber-300 bg-clip-text text-transparent"
              >
                Maître des Verbes Faizers
              </motion.h2>
              <motion.p {...reveal(0.5)} className="mt-3 text-sm text-slate-300 leading-relaxed">
                Bravo{' '}
                <strong translate="no" className="notranslate text-white">
                  {playerName || 'champion'}
                </strong>{' '}
                ! Tu as certifié les {MASTER_TIER_VERBS.toLocaleString('fr-FR')} verbes du programme Maître Club.
              </motion.p>

              <motion.div {...reveal(0.65)} className="mt-4 grid grid-cols-3 gap-2">
                {[
                  { v: String(MASTER_TIER_BATCHES), l: 'lots' },
                  { v: MASTER_TIER_VERBS.toLocaleString('fr-FR'), l: 'verbes' },
                  { v: `≥ ${CERT_PASS_SCORE}/30`, l: 'par lot' },
                ].map((s) => (
                  <div key={s.l} className="rounded-xl bg-white/5 border border-amber-300/20 py-2">
                    <div className="text-base sm:text-lg font-black text-amber-200 leading-none">{s.v}</div>
                    <div className="text-[10px] uppercase tracking-wide text-slate-400 mt-1">{s.l}</div>
                  </div>
                ))}
              </motion.div>

              <motion.p {...reveal(0.8)} className="mt-4 text-xs sm:text-sm text-amber-100/80 leading-relaxed">
                {HAS_ELITE_TIER
                  ? `Le Panthéon ODS t'ouvre ses portes : ${ELITE_TIER_BATCHES} lots bonus, ${ELITE_TIER_VERBS.toLocaleString('fr-FR')} verbes rares du dictionnaire.`
                  : 'Le Panthéon ODS, palier bonus des verbes rares, ouvre bientôt ses portes. Ton accès est déjà réservé.'}
              </motion.p>

              <motion.div {...reveal(0.95)} className="mt-6 flex flex-col gap-2.5">
                <button
                  onClick={HAS_ELITE_TIER ? onEnter : onClose}
                  className="w-full flex items-center justify-center gap-2 px-6 py-3.5 rounded-2xl font-black text-sm sm:text-base text-amber-950 bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 hover:from-amber-400 hover:to-amber-500 shadow-[0_10px_40px_-8px_rgba(251,191,36,0.7)] border border-amber-100 transition"
                >
                  <Crown className="w-5 h-5 shrink-0" />
                  {HAS_ELITE_TIER ? 'Entrer dans le Panthéon' : 'Continuer'}
                </button>
                {HAS_ELITE_TIER && (
                  <button onClick={onClose} className="text-xs font-semibold text-slate-400 hover:text-slate-200 transition py-1">
                    Rester au palier 1 pour l'instant
                  </button>
                )}
              </motion.div>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export const ClubVerbsPage: React.FC = () => {
  // Navigation
  const [activeTab, setActiveTab] = useState<TabMode>(() =>
    new URLSearchParams(window.location.search).get('vue') === 'plateau' ? 'plateau' : 'training'
  );
  const racine = useHautDePage(activeTab);
  const [screenMode, setScreenMode] = useState<ScreenMode>('selector');

  // Identité joueur
  const [playerName, setPlayerName] = useState<string>(() => {
    const saved = localStorage.getItem('faizers_verb_user');
    if (saved && ['JOUEUR', 'ANTIGRAVITY', 'MEMBRE'].includes(saved.trim().toUpperCase())) {
      localStorage.removeItem('faizers_verb_user');
      return '';
    }
    return saved ? saved.trim() : '';
  });
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem('faizers_verb_user');
    // Arrivee sur l'onglet Training : il explique lui-meme pourquoi un pseudo est utile
    if (new URLSearchParams(window.location.search).get('vue') === 'plateau') return false;
    return !saved || ['JOUEUR', 'ANTIGRAVITY', 'MEMBRE'].includes(saved.trim().toUpperCase());
  });
  const [typedAuthName, setTypedAuthName] = useState('');

  // Profil & Progression
  const [profile, setProfile] = useState<PlayerVerbProfile | null>(null);
  const [selectedBatch, setSelectedBatch] = useState<number>(0); // 0-indexed (lot 1 = 0)

  // Données Club
  const [leaderboard, setLeaderboard] = useState<PlayerVerbProfile[]>([]);
  const [clubActivities, setClubActivities] = useState<ClubActivityEvent[]>([]);

  // Session de jeu (Entraînement ou Validation)
  const [isValidationSession, setIsValidationSession] = useState(false);
  const [isTieBreakSession, setIsTieBreakSession] = useState(false);
  const [isBlacklistSession, setIsBlacklistSession] = useState(false);
  /** Validation en cours d'écriture : le bouton « Lot suivant » attend que le lot soit bien enregistré. */
  const [isRecordingValidation, setIsRecordingValidation] = useState(false);
  const [badgeToast, setBadgeToast] = useState<{ title: string; icon: string; desc: string } | null>(null);
  const [blacklistSearchQuery, setBlacklistSearchQuery] = useState('');
  const wordStartTimeRef = useRef<number>(Date.now());
  const totalTimeSpentRef = useRef<number>(0);
  /** Saisies refusées sur le tirage en cours (suivi mot par mot). */
  const wrongInputsRef = useRef<number>(0);

  const [sessionWords, setSessionWords] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [userInput, setUserInput] = useState('');
  const [timeLeft, setTimeLeft] = useState(VERB_DRAW_SECONDS);
  const [isPaused, setIsPaused] = useState(false);
  /** Set when the page loses focus (WhatsApp, another tab): the clock and auto-advance stop until the player resumes. */
  const [awayPaused, setAwayPaused] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [sessionErrors, setSessionErrors] = useState<string[]>([]);
  const [validationScore, setValidationScore] = useState(0);
  const [foundSolutions, setFoundSolutions] = useState<string[]>([]);

  // Codex Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [lengthFilter, setLengthFilter] = useState<number | 'all'>('all');

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoAdvanceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const solutionPanelRef = useRef<HTMLDivElement | null>(null);

  // Challenge 125 : un inscrit joue sur son parcours de challenge (repart du lot 1) ; son compte habituel reste intact.
  const challenge = useChallenge();
  const challengeStarted = useReached(CHALLENGE_START_MS);
  const challengeNow = useServerNow(1000);
  const challengeClosed = challengeNow >= CHALLENGE_END_MS;
  const [challengePractice, setChallengePractice] = useState(false);
  const [challengeActionError, setChallengeActionError] = useState<string | null>(null);
  const [challengeActionBusy, setChallengeActionBusy] = useState(false);
  const myChallenge = profile ? challenge.rows.find((r) => r.slug === profile.slug) ?? null : null;
  /** Training CAP 125 : uniquement les verbes ratés dans les lots du défi. */
  const myTrainingCards = useMemo(() => (myChallenge ? challenge.training[myChallenge.slug] || {} : {}), [myChallenge, challenge.training]);
  const myTraining = useMemo(() => summarizeTraining(myTrainingCards), [myTrainingCards]);
  /** Verbes ratés pendant le lot en cours, pour la bulle « + training ». */
  const [lotTrainingAdds, setLotTrainingAdds] = useState(0);
  const drawResolvedRef = useRef(false);
  /** Le training du CAP se joue sur le plateau existant ; l'onglet garde les cartes et les stats. */
  const openCapTraining = (onBoard = false) => {
    if (onBoard) {
      navigate('/training?mode=cap');
      return;
    }
    setActiveTab('cap-training');
    setScreenMode('selector');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    if (challengeClosed && activeTab === 'cap-training') {
      setActiveTab('training');
    }
  }, [challengeClosed, activeTab]);
  /**
   * En course : départ donné, inscrit et pas encore arrivé. Avant le départ, un inscrit joue normalement sur son compte ;
   * une fois les 125 lots faits, retour au parcours habituel (et au Panthéon).
   */
  const inChallenge = challengeStarted && myChallenge !== null && myChallenge.lots < CHALLENGE_LOTS && !challengePractice && challengeNow < CHALLENGE_LEARNING_END_MS;
  /** Mode de la session en cours, figé au lancement : un minuteur ne doit jamais relire l'état React (voir handleNextTurn). */
  const challengeSessionRef = useRef(false);
  const [sessionIsChallenge, setSessionIsChallenge] = useState(false);
  /** Lot du challenge réussi mais pas enregistré (réseau) : on propose de réessayer. */
  const [challengeSaveFailed, setChallengeSaveFailed] = useState<number | null>(null);
  const [joinModalOpen, setJoinModalOpen] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  /** Inscription demandée sans pseudo : on la reprend dès que le joueur s'est identifié. */
  const pendingJoinRef = useRef(false);

  /** Partie en cours sur le parcours du challenge, écoutée pour soi seul. */
  const [challengeSessionState, setChallengeSessionState] = useState<{ slug: string; session: ActiveSessionData | null } | null>(null);
  const challengeSlug = inChallenge && profile ? profile.slug : '';
  useEffect(() => {
    if (!challengeSlug) return;
    return challengeService.subscribeSession(challengeSlug, (session) => setChallengeSessionState({ slug: challengeSlug, session }));
  }, [challengeSlug]);
  const challengeSessionLoaded = challengeSlug !== '' && challengeSessionState?.slug === challengeSlug;
  const challengeSession = challengeSessionLoaded ? challengeSessionState!.session : null;

  /** Progression qui commande les lots : celle du challenge pour un inscrit, sinon celle du compte. */
  const progressValidated: number[] = (inChallenge ? myChallenge.validatedBatches : profile?.validatedBatches) || [];
  const progressCurrentBatch = (inChallenge ? myChallenge.currentBatch : profile?.currentBatch) || 0;
  const progressSession = (inChallenge ? challengeSession : profile?.activeSession) || null;

  // Paliers : Maître Club (1-125) → Panthéon ODS (126+)
  const [codexTier, setCodexTier] = useState<'master' | 'elite'>('master');
  const [pantheonHint, setPantheonHint] = useState(0); // >0 : message de verrou visible (sert aussi de clé d'animation)
  const [celebrationOpen, setCelebrationOpen] = useState(false);
  const pantheonHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const masterValidatedCount = DEV_FAKE_MASTER_LOTS ?? countMasterValidated(progressValidated);
  const isPantheonUnlocked = computePantheonUnlocked(progressValidated);
  const isPantheonBadge = isPantheonMember(profile?.validatedBatches) || DEV_FORCE_UNLOCK;
  const inPantheon = isEliteBatch(selectedBatch);
  const masterProgressPct = Math.min(100, (masterValidatedCount / MASTER_TIER_BATCHES) * 100);
  const eliteValidatedCount = (profile?.validatedBatches || []).filter((b) => b > MASTER_TIER_BATCHES).length;

  const triggerPantheonHint = () => {
    setPantheonHint((n) => n + 1);
    if (pantheonHintTimer.current) clearTimeout(pantheonHintTimer.current);
    pantheonHintTimer.current = setTimeout(() => setPantheonHint(0), 4500);
  };

  /** Lot accessible : déjà validé, ou lot précédent validé, ou pas au-delà du lot courant (index 0-based). */
  const isBatchUnlocked = (target: number) => {
    if (!profile || target <= 0) return true;
    const validated = progressValidated;
    return target <= progressCurrentBatch || validated.includes(target) || validated.includes(target + 1);
  };

  /** Seul point d'entrée pour changer de lot : applique le verrou de progression séquentielle et du Panthéon. */
  const goToBatch = (target: number) => {
    if (isEliteBatch(target) && !isPantheonUnlocked) {
      triggerPantheonHint();
      setSelectedBatch(clampBatchIndex(target, false));
      return;
    }
    // Empêcher d'accéder à un lot supérieur à son palier débloqué sans l'avoir validé
    if (!isBatchUnlocked(target)) return;
    setSelectedBatch(clampBatchIndex(target, isPantheonUnlocked));
  };

  const enterPantheon = () => {
    setCelebrationOpen(false);
    if (!isPantheonUnlocked || !HAS_ELITE_TIER) {
      triggerPantheonHint();
      return;
    }
    // Premier lot Panthéon non encore validé (lot 126 par défaut)
    let target = MASTER_TIER_BATCHES;
    const validated = profile?.validatedBatches || [];
    while (target < TOTAL_BATCHES - 1 && validated.includes(target + 1)) target++;
    setActiveTab('training');
    setScreenMode('selector');
    setSelectedBatch(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openGuide = () => {
    setActiveTab('guide');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  /** Depuis le guide : ouvre le Codex filtré sur ce verbe, dans le bon palier. */
  const openVerbInCodex = (word: string) => {
    const index = MASTER_VERBS_DB.findIndex((v) => v.word === word);
    setCodexTier(index >= MASTER_TIER_VERBS ? 'elite' : 'master');
    setLengthFilter('all');
    setSearchQuery(word);
    setActiveTab('codex');
    window.scrollTo({ top: 0 });
  };

  // Garde-fou global : aucun lot du palier 2 sans avoir validé les 125 lots du palier 1
  useEffect(() => {
    const clamped = clampBatchIndex(selectedBatch, isPantheonUnlocked);
    if (clamped !== selectedBatch) setSelectedBatch(clamped);
  }, [selectedBatch, isPantheonUnlocked]);

  // Challenge : jamais un lot au-delà de sa progression de challenge (ex. après « Changer de joueur » sur le même pseudo)
  const selectedBatchLocked = inChallenge && screenMode === 'selector' && !isBatchUnlocked(selectedBatch);
  useEffect(() => {
    if (selectedBatchLocked) setSelectedBatch(clampBatchIndex(progressCurrentBatch, false));
  }, [selectedBatchLocked, progressCurrentBatch]);

  // Célébration de déblocage : une seule fois par joueur (profil Firebase + localStorage)
  useEffect(() => {
    if (!profile || celebrationOpen) return;
    if (!isPantheonMember(profile.validatedBatches)) return;
    if (profile.pantheonCelebrated || readPantheonSeen(profile.slug)) return;
    const slug = profile.slug;
    const t = setTimeout(() => {
      writePantheonSeen(slug);
      firebaseVerbsService.markPantheonCelebrated(slug);
      setProfile((prev) => (prev && prev.slug === slug ? { ...prev, pantheonCelebrated: true } : prev));
      setCelebrationOpen(true);
    }, 900);
    return () => clearTimeout(t);
  }, [profile, celebrationOpen]);

  // Dev uniquement : ?celebrate=1 rejoue la célébration sans rien mémoriser
  useEffect(() => {
    if (!DEV_FORCE_CELEBRATE) return;
    const t = setTimeout(() => setCelebrationOpen(true), 700);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => () => {
    if (pantheonHintTimer.current) clearTimeout(pantheonHintTimer.current);
  }, []);

  useEffect(() => {
    if (badgeToast) {
      const t = setTimeout(() => setBadgeToast(null), 6000);
      return () => clearTimeout(t);
    }
  }, [badgeToast]);

  // Charger le profil lors du changement de joueur
  useEffect(() => {
    if (!playerName || ['JOUEUR', 'ANTIGRAVITY', 'MEMBRE'].includes(playerName.toUpperCase())) {
      setProfile(null);
      if (new URLSearchParams(window.location.search).get('vue') !== 'plateau') setIsAuthModalOpen(true);
      return;
    }
    const slug = firebaseVerbsService.slugify(playerName);
    firebaseVerbsService.loadPlayerProfile(slug, playerName).then((p) => {
      if (p) {
        setProfile(p);
        const unlocked = computePantheonUnlocked(p.validatedBatches);
        if (p.activeSession && typeof p.activeSession.batchIndex === 'number' && p.activeSession.currentIndex < 30) {
          setSelectedBatch(clampBatchIndex(p.activeSession.batchIndex, unlocked));
        } else {
          setSelectedBatch(clampBatchIndex(p.currentBatch || 0, unlocked));
        }
      } else {
        // Le profil n'existe pas ou plus sur Firebase -> vider le cache et inviter à créer
        localStorage.removeItem('faizers_verb_user');
        setPlayerName('');
        setProfile(null);
        setIsAuthModalOpen(true);
      }
    });
  }, [playerName]);

  // Inscrit au challenge : on se place sur son lot du challenge (une fois par joueur, pas à chaque mise à jour)
  const challengeSyncedSlug = useRef('');
  useEffect(() => {
    if (!profile || !myChallenge || !inChallenge) {
      challengeSyncedSlug.current = '';
      return;
    }
    if (!challengeSessionLoaded || challengeSyncedSlug.current === profile.slug) return;
    // Départ donné en pleine partie : on ne touche pas au lot en cours (son numéro sert à l'enregistrer), on attend le retour aux lots
    if (screenMode !== 'selector') return;
    challengeSyncedSlug.current = profile.slug;
    const s = challengeSession;
    const target = s && typeof s.batchIndex === 'number' && s.currentIndex < 30 ? s.batchIndex : myChallenge.currentBatch;
    setSelectedBatch(clampBatchIndex(target, false));
  }, [profile, myChallenge, inChallenge, challengeSessionLoaded, challengeSession, screenMode]);

  // Arrivée depuis l'affiche du challenge (« Je relève le défi »)
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const state = location.state as { joinChallenge?: boolean } | null;
    if (!state?.joinChallenge) return;
    navigate(location.pathname, { replace: true, state: null });
    requestChallengeJoin();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  // Lien direct vers le training du défi : /verbs?vue=training
  const trainingLinkHandled = useRef(false);
  useEffect(() => {
    if (trainingLinkHandled.current || !myChallenge) return;
    if (new URLSearchParams(location.search).get('vue') !== 'training') return;
    trainingLinkHandled.current = true;
    setActiveTab('cap-training');
    setScreenMode('selector');
  }, [location.search, myChallenge]);

  // Lien vers l'onglet Training : /verbs?vue=plateau (ancienne page /training comprise)
  useEffect(() => {
    if (new URLSearchParams(location.search).get('vue') === 'plateau') setActiveTab('plateau');
  }, [location.search]);

  const requestChallengeJoin = () => {
    markPosterSeen();
    setJoinError(null);
    const saved = (localStorage.getItem('faizers_verb_user') || '').trim();
    if (!saved) {
      pendingJoinRef.current = true;
      setTypedAuthName('');
      setIsAuthModalOpen(true);
      return;
    }
    setJoinModalOpen(true);
  };

  const handleConfirmJoin = async () => {
    if (!profile) {
      setJoinError('Profil en cours de chargement, réessaie dans un instant.');
      return;
    }
    setJoinBusy(true);
    setJoinError(null);
    try {
      await challengeService.join(profile.slug, profile.displayName);
      setJoinModalOpen(false);
      setActiveTab('training');
      setScreenMode('selector');
      playChime('fanfare');
      confetti({ particleCount: 160, spread: 100, origin: { y: 0.5 }, colors: ['#fbbf24', '#f59e0b', '#fde68a', '#10b981'] });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      console.warn('Inscription au challenge impossible:', err);
      setJoinError(err instanceof Error ? err.message : 'Inscription impossible. Réessaie dans un instant.');
    } finally {
      setJoinBusy(false);
    }
  };

  // Écouteurs temps réel Firebase Club
  useEffect(() => {
    const unsubLeaderboard = firebaseVerbsService.subscribeToLeaderboard((rows) => {
      setLeaderboard(rows);
      if (playerName) {
        const slug = firebaseVerbsService.slugify(playerName);
        const myRow = rows.find((r) => r.slug === slug);
        if (myRow) {
          setProfile((prev) => {
            if (!prev) return myRow;
            if ((myRow.completedBatches || 0) >= (prev.completedBatches || 0)) {
              return { ...prev, ...myRow };
            }
            return prev;
          });
        }
      }
    });
    const unsubActivity = firebaseVerbsService.subscribeToClubActivity((acts) => {
      setClubActivities(acts);
    });

    return () => {
      unsubLeaderboard();
      unsubActivity();
    };
  }, [playerName]);

  // Décompte chronomètre en session
  useEffect(() => { drawResolvedRef.current = false; }, [screenMode, currentIndex, selectedBatch]);
  useEffect(() => {
    if (screenMode !== 'quiz') { setAwayPaused(false); return; }
    const pause = () => {
      if (autoAdvanceRef.current) { clearTimeout(autoAdvanceRef.current); autoAdvanceRef.current = null; }
      if (timerRef.current) clearInterval(timerRef.current);
      setAwayPaused(true);
    };
    const onVisibility = () => { if (document.hidden) pause(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', pause);
    window.addEventListener('pagehide', pause);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', pause);
      window.removeEventListener('pagehide', pause);
    };
  }, [screenMode]);
  useEffect(() => {
    if (screenMode !== 'quiz' || isPaused || awayPaused || showSolution) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [screenMode, isPaused, awayPaused, showSolution, currentIndex]);

  // Focus sur l'input au changement de mot
  useEffect(() => {
    if (screenMode === 'quiz' && !showSolution) {
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [screenMode, currentIndex, showSolution]);

  // Statistiques du club calculées
  // Jauge collective : objectif principal = verbes du palier 1, le Panthéon compte en bonus
  const { clubTotalConqueredVerbs, clubEliteConqueredVerbs } = useMemo(() => {
    const setOfConquered = new Set<string>();
    leaderboard.forEach((p) => {
      (p.validatedBatches || []).forEach((b) => {
        const words = getBatchWords(b - 1);
        words.forEach((w) => setOfConquered.add(w.word));
      });
    });
    let master = 0;
    setOfConquered.forEach((w) => {
      if (MASTER_WORD_SET.has(w)) master++;
    });
    return { clubTotalConqueredVerbs: master, clubEliteConqueredVerbs: setOfConquered.size - master };
  }, [leaderboard]);

  const currentBatchWords = useMemo(() => {
    return getBatchWords(selectedBatch);
  }, [selectedBatch]);

  const targetWord = sessionWords[currentIndex] || '';
  const targetInfo = WORD_MAP[targetWord] || { length: targetWord.length, details: '' };
  const currentRack = useMemo(() => {
    return targetWord ? getAnagramRack(targetWord) : '';
  }, [targetWord]);

  // Toutes les solutions verbales officielles pour ce tirage
  const allSolutions = useMemo(() => {
    if (!currentRack) return [];
    const matches = ANAGRAM_MAP[currentRack] || [];
    return Array.from(new Set(matches.map((v) => v.word)));
  }, [currentRack]);

  // Joueur correspondant à la saisie dans le modal d'authentification
  const matchedPlayer = useMemo(() => {
    const clean = typedAuthName.trim().toUpperCase();
    if (!clean || clean === 'JOUEUR') return null;
    const targetSlug = firebaseVerbsService.slugify(clean);
    return leaderboard.find((p) => p.slug === targetSlug) || null;
  }, [typedAuthName, leaderboard]);

  const handleSelectPlayer = async (name: string) => {
    const clean = name.trim().toUpperCase();
    if (clean && !['JOUEUR', 'ANTIGRAVITY', 'MEMBRE'].includes(clean)) {
      const slug = firebaseVerbsService.slugify(clean);
      let p = await firebaseVerbsService.loadPlayerProfile(slug, clean);
      if (!p) {
        p = await firebaseVerbsService.createPlayerProfile(clean);
      }
      localStorage.setItem('faizers_verb_user', clean);
      setPlayerName(clean);
      setProfile(p);
      const unlocked = computePantheonUnlocked(p.validatedBatches);
      if (p.activeSession && typeof p.activeSession.batchIndex === 'number' && p.activeSession.currentIndex < 30) {
        setSelectedBatch(clampBatchIndex(p.activeSession.batchIndex, unlocked));
      } else {
        setSelectedBatch(clampBatchIndex(p.currentBatch || 0, unlocked));
      }
      setIsAuthModalOpen(false);
      setTypedAuthName('');
      if (pendingJoinRef.current) {
        pendingJoinRef.current = false;
        setJoinModalOpen(true);
      }
    }
  };

  /** Partie en cours, rangée sur le parcours du challenge ou sur le compte selon la session. */
  const persistActiveSession = (slug: string, session: PlayerVerbProfile['activeSession'], challengeMode: boolean) => {
    if (challengeMode) {
      challengeService.saveActiveSession(slug, session ?? null).catch(() => setChallengeActionError('La sauvegarde de la séance n’a pas abouti. Garde cette page ouverte et réessaie.'));
      return;
    }
    if (session) firebaseVerbsService.saveActiveSession(slug, session);
    else firebaseVerbsService.clearActiveSession(slug);
    setProfile((prev) => (prev ? { ...prev, activeSession: session ?? null } : null));
  };

  const handleStartValidation = async (options?: { challenge?: boolean; batchIndex?: number }) => {
    const challengeMode = options?.challenge ?? inChallenge;
    const batchIndex = options?.batchIndex ?? selectedBatch;
    if (challengeActionBusy) return;
    if (isEliteBatch(batchIndex) && !isPantheonUnlocked) {
      triggerPantheonHint();
      return;
    }
    if (challengeMode && !isBatchUnlocked(batchIndex)) return;
    if (challengeMode && profile) {
      setChallengeActionBusy(true);
      setChallengeActionError(null);
      try { await challengeService.reserveValidation(profile.slug, batchIndex + 1); }
      catch (error) { setChallengeActionError(error instanceof Error ? error.message : 'Impossible de démarrer ce lot.'); return; }
      finally { setChallengeActionBusy(false); }
    }
    setSelectedBatch(batchIndex);
    setLotTrainingAdds(0);
    setChallengePractice(!challengeMode);
    challengeSessionRef.current = challengeMode;
    setSessionIsChallenge(challengeMode);
    setChallengeSaveFailed(null);
    const batchWords = getBatchWords(batchIndex).map((w) => w.word);
    const shuffled = [...batchWords].sort(() => Math.random() - 0.5);
    setSessionWords(shuffled);
    setCurrentIndex(0);
    setSessionErrors([]);
    setValidationScore(0);
    setFoundSolutions([]);
    setIsValidationSession(true);
    setIsTieBreakSession(false);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(VERB_DRAW_SECONDS);
    setIsPaused(false);
    setUserInput('');
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    totalTimeSpentRef.current = 0;
    setScreenMode('quiz');

    // Sauvegarde initiale de la session
    if (profile) {
      const sessionData = {
        batchIndex,
        currentIndex: 0,
        sessionWords: shuffled,
        validationScore: 0,
        sessionErrors: [],
        lastSaved: Date.now(),
      };
      persistActiveSession(profile.slug, sessionData, challengeMode);
    }
  };

  const handleResumeSession = async () => {
    if (!progressSession) return;
    const session = progressSession;
    if (inChallenge && profile) {
      try { await challengeService.reserveValidation(profile.slug, session.batchIndex + 1); }
      catch (error) { setChallengeActionError(error instanceof Error ? error.message : 'Impossible de reprendre ce lot.'); return; }
    }
    if (isEliteBatch(session.batchIndex) && !isPantheonUnlocked) {
      triggerPantheonHint();
      return;
    }
    challengeSessionRef.current = inChallenge;
    setSessionIsChallenge(inChallenge);
    setChallengeSaveFailed(null);
    setLotTrainingAdds(0);
    setSelectedBatch(session.batchIndex);
    setSessionWords(session.sessionWords);
    setCurrentIndex(session.currentIndex);
    setValidationScore(session.validationScore);
    setSessionErrors(session.sessionErrors || []);
    setFoundSolutions([]);
    setIsValidationSession(true);
    setIsTieBreakSession(false);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(VERB_DRAW_SECONDS);
    setIsPaused(false);
    setUserInput('');
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    totalTimeSpentRef.current = 0;
    setScreenMode('quiz');
  };

  const handleRestartSession = () => {
    if (profile) persistActiveSession(profile.slug, null, inChallenge);
    handleStartValidation();
  };

  const handleStartTieBreak = () => {
    const errorWords = [...sessionErrors];
    // Pas de Tie-Break dans le challenge : seul un 30/30 valide un lot
    if (errorWords.length === 0 || challengeSessionRef.current) return;
    setSessionWords(errorWords);
    setCurrentIndex(0);
    setValidationScore(0);
    setFoundSolutions([]);
    setIsValidationSession(false);
    setIsTieBreakSession(true);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(9); // 9s par mot en tie-break mort subite
    setIsPaused(false);
    setUserInput('');
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    totalTimeSpentRef.current = 0;
    setScreenMode('quiz');
  };

  const handleStartBlacklistSession = (words?: unknown) => {
    const list: string[] = Array.isArray(words) && words.every((word) => typeof word === 'string') ? words : profile?.blacklistedVerbs || [];
    if (list.length === 0) return;
    challengeSessionRef.current = false;
    setSessionIsChallenge(false);
    // Lancée depuis l'onglet Bêtes : la partie ne s'affiche que dans l'onglet Lots
    setActiveTab('training');
    window.scrollTo({ top: 0 });
    const shuffled = [...list].sort(() => Math.random() - 0.5).slice(0, 20);
    setSessionWords(shuffled);
    setCurrentIndex(0);
    setSessionErrors([]);
    setValidationScore(0);
    setFoundSolutions([]);
    setIsValidationSession(false);
    setIsTieBreakSession(false);
    setIsBlacklistSession(true);
    setShowSolution(false);
    setTimeLeft(VERB_DRAW_SECONDS);
    setIsPaused(false);
    setUserInput('');
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    totalTimeSpentRef.current = 0;
    setScreenMode('quiz');
  };

  /** Garde le tirage affiché dans le carnet des Bêtes Noires pour le retravailler plus tard. */
  const handleKeepDraw = () => {
    if (!profile || !targetWord || (profile.blacklistedVerbs || []).includes(targetWord)) return;
    firebaseVerbsService.addBlacklistedVerb(profile.slug, targetWord);
    setProfile((prev) => {
      if (!prev) return null;
      const currentList = prev.blacklistedVerbs || [];
      return currentList.includes(targetWord) ? prev : { ...prev, blacklistedVerbs: [targetWord, ...currentList] };
    });
  };

  const handleRemoveFromBlacklist = async (verb: string) => {
    if (!profile) return;
    await firebaseVerbsService.removeBlacklistedVerb(profile.slug, verb);
    setProfile((prev) =>
      prev ? { ...prev, blacklistedVerbs: (prev.blacklistedVerbs || []).filter((w) => w !== verb) } : null
    );
  };

  /** Inscrit le tirage qui se termine dans le suivi mot par mot du club. */
  const logDrawResult = (found: string[], elapsedSeconds: number) => {
    if (profile && allSolutions.length > 0) {
      firebaseVerbsService.recordWordAttempts(
        profile.slug,
        allSolutions.map((word) => ({ word, found: found.includes(word) })),
        elapsedSeconds,
        wrongInputsRef.current
      );
    }
    wrongInputsRef.current = 0;
  };

  const processWordSubmission = (inputWord: string) => {
    if (!targetWord || showSolution) return;

    const normalizedInput = normalizeStr(inputWord.trim());
    if (!normalizedInput) return;

    const isMatch = allSolutions.includes(normalizedInput);

    if (isMatch) {
      if (foundSolutions.includes(normalizedInput)) {
        return;
      }

      const updatedFound = [...foundSolutions, normalizedInput];
      setFoundSolutions(updatedFound);
      setUserInput('');

      // Si on est en session "Bêtes Noires", retirer le verbe maîtrisé
      if (isBlacklistSession && profile) {
        firebaseVerbsService.removeBlacklistedVerb(profile.slug, normalizedInput);
        setProfile((prev) =>
          prev ? { ...prev, blacklistedVerbs: (prev.blacklistedVerbs || []).filter((w) => w !== normalizedInput) } : null
        );
      }

      // Est-ce que toutes les solutions du tirage ont été trouvées ?
      if (updatedFound.length >= allSolutions.length) {
        const elapsedSeconds = Math.max(0.5, (Date.now() - wordStartTimeRef.current) / 1000);
        totalTimeSpentRef.current += elapsedSeconds;
        logDrawResult(updatedFound, elapsedSeconds);

        playChime('correct');
        if (isValidationSession || isTieBreakSession || isBlacklistSession) {
          setValidationScore((prev) => prev + 1);
        }
        addXPToDb(10 * allSolutions.length);
        displaySolutionAndAdvance(true);
      } else {
        // Solution partielle trouvée avec succès !
        playChime('correct');
        setTimeLeft((prev) => (isTieBreakSession ? Math.min(9, prev + 2) : Math.min(VERB_DRAW_SECONDS, prev + 5)));
        setTimeout(() => inputRef.current?.focus(), 10);
      }
    } else {
      wrongInputsRef.current += 1;
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  };

  const handleTimeExpired = () => {
    if (showSolution || drawResolvedRef.current) return;
    drawResolvedRef.current = true;
    const elapsedSeconds = Math.max(0.5, (Date.now() - wordStartTimeRef.current) / 1000);
    totalTimeSpentRef.current += elapsedSeconds;
    logDrawResult(foundSolutions, elapsedSeconds);

    playChime('wrong');
    if (!sessionErrors.includes(targetWord)) {
      setSessionErrors((prev) => [...prev, targetWord]);
    }

    // Lot du CAP 125 : le verbe raté part dans le training du défi, et seulement là
    if (challengeSessionRef.current && profile && targetWord) {
      const lot = selectedBatch + 1;
      const missed = allSolutions.filter((word) => !foundSolutions.includes(word) && isCapTrainingVerb(word));
      Promise.all(missed.map((word) => challengeService.recordTrainingMiss(profile.slug, word, lot)))
        .then(() => setLotTrainingAdds((n) => n + missed.length))
        .catch(() => setChallengeActionError('Un verbe raté n’a pas pu être ajouté à ton training. Vérifie ta connexion.'));
    } else if ((isValidationSession || isTieBreakSession) && profile && targetWord) {
      // En certification ou tie-break, compiler automatiquement dans le Carnet des Bêtes Noires
      firebaseVerbsService.addBlacklistedVerb(profile.slug, targetWord);
      setProfile((prev) => {
        if (!prev) return null;
        const currentList = prev.blacklistedVerbs || [];
        return currentList.includes(targetWord) ? prev : { ...prev, blacklistedVerbs: [targetWord, ...currentList] };
      });
    }

    displaySolutionAndAdvance(false);
  };

  const displaySolutionAndAdvance = (wasCorrect: boolean) => {
    drawResolvedRef.current = true;
    setShowSolution(true);
    setIsPaused(false);
    if (timerRef.current) clearInterval(timerRef.current);

    autoAdvanceRef.current = setTimeout(() => {
      handleNextTurn(wasCorrect);
    }, wasCorrect ? 4000 : 5000); // 4s si mot trouvé (+1s de plus), 5s si raté
  };

  // Resolve after the timer update, using the answers from the current render.
  // A state updater may run twice in StrictMode and must have no write effects.
  useEffect(() => {
    if (screenMode === 'quiz' && timeLeft === 0 && !isPaused && !awayPaused && !showSolution) handleTimeExpired();
  });

  const handleNextTurn = (lastWasCorrect?: boolean) => {
    if (autoAdvanceRef.current) clearTimeout(autoAdvanceRef.current);
    setShowSolution(false);
    setIsPaused(false);
    setUserInput('');
    setFoundSolutions([]);
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;

    // L'avance automatique part d'un minuteur posé AVANT la mise à jour du score :
    // son validationScore ne compte pas encore le dernier tirage. On le rajoute ici,
    // sinon un 30/30 qui finit en avance automatique était jugé 29/30 et jamais enregistré.
    const nextScore = lastWasCorrect !== undefined
      ? (lastWasCorrect ? validationScore + 1 : validationScore)
      : validationScore;

    if (currentIndex + 1 < sessionWords.length) {
      const nextIdx = currentIndex + 1;
      setCurrentIndex(nextIdx);
      setTimeLeft(isTieBreakSession ? 9 : VERB_DRAW_SECONDS);

      // Persistance en direct de la session
      if (profile && isValidationSession) {
        const nextErrors = lastWasCorrect === false && !sessionErrors.includes(targetWord)
          ? [...sessionErrors, targetWord]
          : sessionErrors;

        const sessionData = {
          batchIndex: selectedBatch,
          currentIndex: nextIdx,
          sessionWords,
          validationScore: nextScore,
          sessionErrors: nextErrors,
          lastSaved: Date.now(),
        };
        persistActiveSession(profile.slug, sessionData, challengeSessionRef.current);
      }
    } else {
      // Fin de session
      if (profile && isValidationSession) {
        persistActiveSession(profile.slug, null, challengeSessionRef.current);
      }
      finishSession(nextScore);
    }
  };

  // Sur mobile, le panneau de résultat tombait sous le pli (le clavier qui se ferme décale la page) : on le ramène à l'écran
  useEffect(() => {
    if (!showSolution) return;
    const t = setTimeout(() => {
      solutionPanelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 250);
    return () => clearTimeout(t);
  }, [showSolution]);

  // Sur ordi : Entrée passe au tirage suivant sans attendre l'auto-avance (même effet que « Suivant → »)
  useEffect(() => {
    if (!showSolution) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      setIsPaused(false);
      handleNextTurn();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Inscrit un lot réussi au challenge ; en cas d'échec réseau, l'écran de résultat propose de réessayer. */
  const saveChallengeLot = async (slug: string, name: string, batchNumber: number) => {
    setChallengeSaveFailed(null);
    try {
      const saved = await challengeService.recordValidation(slug, name, batchNumber);
      if (!saved || !saved.validatedBatches.includes(batchNumber)) throw new Error('transaction non validée');
    } catch (err) {
      console.warn('Enregistrement du lot de challenge impossible:', err);
      setChallengeActionError(err instanceof Error ? err.message : 'Le lot n’a pas pu être enregistré.');
      setChallengeSaveFailed(batchNumber);
    }
  };

  /** @param finalScore score de la session, dernier tirage compris (voir handleNextTurn). */
  const finishSession = async (finalScore: number) => {
    setScreenMode('summary');
    if (isValidationSession) {
      const isSuccess = finalScore >= CERT_PASS_SCORE;
      if (isSuccess && profile) {
        playChime('victory');
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 },
        });
        addXPToDb(150);
        updateStreak();

        // Badges de Prestige
        const currentBadges = { ...(profile.badges || {}) };
        let newBadgeUnlocked: { title: string; icon: string; desc: string } | null = null;

        // 1. Badge Éclair : Vitesse moyenne < 4s sur les 30 mots
        const avgTime = sessionWords.length > 0 ? totalTimeSpentRef.current / sessionWords.length : 999;
        if (avgTime < 4 && !currentBadges.lightning) {
          currentBadges.lightning = true;
          newBadgeUnlocked = {
            title: 'Badge Éclair Débloqué !',
            icon: '⚡',
            desc: `Vitesse moyenne exceptionnelle de ${avgTime.toFixed(1)}s par verbe sur un lot complet !`,
          };
        }

        // 2. Badge Sniper : 3 lots validés consécutivement du 1er coup en 30/30 (sans tie-break)
        let nextStreak30 = (profile.streak30Count || 0);
        if (finalScore === 30) {
          nextStreak30 += 1;
          if (nextStreak30 >= 3 && !currentBadges.sniper) {
            currentBadges.sniper = true;
            newBadgeUnlocked = {
              title: 'Badge Sniper Débloqué !',
              icon: '🎯',
              desc: '3 lots validés consécutivement du 1er coup en 30/30 !',
            };
          }
        } else {
          nextStreak30 = 0;
        }

        // Enregistrement atomique (mise à jour directe du profil et de l'activité sans écrasement)
        setIsRecordingValidation(true);
        const challengeMode = challengeSessionRef.current;
        const batchNumber = selectedBatch + 1;
        const updated = await (async () => {
          if (challengeMode) await saveChallengeLot(profile.slug, profile.displayName, batchNumber);
          return firebaseVerbsService.recordBatchValidation(profile.slug, profile.displayName, batchNumber, finalScore, {
            badges: currentBadges,
            streak30Count: nextStreak30,
            challenge: challengeMode,
          });
        })().finally(() => setIsRecordingValidation(false));

        setProfile(updated);
        setLeaderboard((prev) => {
          const next = prev.map((p) => (p.slug === updated.slug ? updated : p));
          if (!next.some((p) => p.slug === updated.slug)) next.push(updated);
          next.sort((a, b) => (b.completedBatches || 0) - (a.completedBatches || 0));
          return next;
        });

        if (newBadgeUnlocked) {
          setBadgeToast(newBadgeUnlocked);
        }
      } else if (profile) {
        // En cas d'échec sur le lot, remise à zéro de la série Sniper (sans réécrire le profil complet)
        await firebaseVerbsService.resetStreak30(profile.slug);
        setProfile((prev) => (prev ? { ...prev, streak30Count: 0 } : prev));
      }
    } else if (isTieBreakSession) {
      const needed = sessionWords.length; // Aucune erreur tolérée en tie-break : 100% requis
      const isSuccess = finalScore >= needed;
      if (isSuccess && profile) {
        playChime('victory');
        confetti({
          particleCount: 120,
          spread: 80,
          origin: { y: 0.6 },
        });
        addXPToDb(100);
        updateStreak();

        // Sauvetage réussi au Tie-Break !
        setIsRecordingValidation(true);
        const updated = await firebaseVerbsService
          .recordBatchValidation(
          profile.slug,
          profile.displayName,
          selectedBatch + 1,
          CERT_PASS_SCORE,
          {
            streak30Count: 0, // Sauvé au tie-break donc pas 30/30 du 1er coup
          }
        )
          .finally(() => setIsRecordingValidation(false));

        setProfile(updated);
        setLeaderboard((prev) => {
          const next = prev.map((p) => (p.slug === updated.slug ? updated : p));
          if (!next.some((p) => p.slug === updated.slug)) next.push(updated);
          next.sort((a, b) => (b.completedBatches || 0) - (a.completedBatches || 0));
          return next;
        });
      }
    } else if (isBlacklistSession) {
      if (finalScore > 0) {
        playChime('victory');
        confetti({
          particleCount: 90,
          spread: 70,
          origin: { y: 0.6 },
        });
        addXPToDb(finalScore * 10);
      }
    }
  };

  const filteredBlacklist = useMemo(() => {
    const list = profile?.blacklistedVerbs || [];
    if (!blacklistSearchQuery.trim()) return list;
    const q = blacklistSearchQuery.trim().toLowerCase();
    const qNorm = normalizeStr(q);
    return list.filter((w) => {
      return (
        w.toLowerCase().includes(q) ||
        normalizeStr(w).includes(qNorm) ||
        (VERB_DEFINITIONS[w] || '').toLowerCase().includes(q)
      );
    });
  }, [profile?.blacklistedVerbs, blacklistSearchQuery]);

  // Filtrage du Codex
  const filteredVerbs = useMemo(() => {
    return MASTER_VERBS_DB.filter((v, i) => {
      if ((codexTier === 'master') !== (i < MASTER_TIER_VERBS)) return false;
      const matchesSearch =
        !searchQuery ||
        v.word.includes(normalizeStr(searchQuery)) ||
        v.details.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (VERB_DEFINITIONS[v.word] || '').toLowerCase().includes(searchQuery.toLowerCase());
      const matchesLength = lengthFilter === 'all' || v.length === lengthFilter;
      return matchesSearch && matchesLength;
    });
  }, [searchQuery, lengthFilter, codexTier]);

  return (
    <div ref={racine} className={activeTab === 'plateau' ? 'h-full flex flex-col bg-slate-50 text-lexis-slate' : 'min-h-screen bg-slate-50 text-lexis-slate pb-20'}>
      {/* Toast Flottant de Déblocage de Badge */}
      <AnimatePresence>
        {badgeToast && (
          <motion.div
            initial={{ opacity: 0, y: -40, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -20, scale: 0.9 }}
            className="fixed top-4 left-1/2 -translate-x-1/2 z-[150] bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 px-5 py-3 rounded-2xl shadow-2xl border-2 border-yellow-200 flex items-center gap-3.5 max-w-md w-[92%]"
          >
            <span className="text-3xl animate-bounce shrink-0">{badgeToast.icon}</span>
            <div className="flex-1 min-w-0">
              <h4 className="font-black text-xs sm:text-sm uppercase tracking-wide text-slate-950">{badgeToast.title}</h4>
              <p className="text-[11px] sm:text-xs font-semibold text-slate-900/90 leading-tight mt-0.5">{badgeToast.desc}</p>
            </div>
            <button
              onClick={() => setBadgeToast(null)}
              className="text-slate-950/60 hover:text-slate-950 font-black p-1 text-sm shrink-0"
              title="Fermer"
            >
              ✕
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header FAIZERS Club */}
      <div className="shrink-0 bg-white/95 border-b border-slate-200 sticky top-0 z-20 shadow-sm backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2 sm:py-3.5 flex items-center justify-between gap-2">
          {/* Logo & Title */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-11 sm:h-11 bg-gradient-to-br from-blue-700 to-indigo-900 rounded-xl sm:rounded-2xl flex items-center justify-center text-white shadow-md font-black tracking-wider text-xs sm:text-base shrink-0">
              FZ
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <h1 className="font-extrabold text-sm sm:text-xl tracking-tight text-lexis-slate truncate">
                  FAIZERS <span className="text-emerald-600 font-semibold text-xs sm:text-sm">VERBES</span>
                </h1>
              </div>
              <p className="text-[11px] text-slate-500 hidden sm:block">
                {/* Panthéon débloqué : on affiche le total, palier bonus compris */}
                {(isPantheonUnlocked ? MASTER_TIER_VERBS + ELITE_TIER_VERBS : MASTER_TIER_VERBS).toLocaleString('fr-FR')} verbes •{' '}
                {isPantheonUnlocked ? TOTAL_BATCHES : MASTER_TIER_BATCHES} lots
              </p>
            </div>
          </div>

          {/* Profil Joueur & Stats Rapides */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            <button
              onClick={() => {
                setTypedAuthName(playerName);
                setIsAuthModalOpen(true);
              }}
              className="cursor-pointer bg-slate-100 hover:bg-slate-200 px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl flex items-center gap-1.5 transition text-left"
              title="Cliquer pour changer de joueur ou créer un profil"
            >
              <div
                className={`relative w-6 h-6 sm:w-7 sm:h-7 rounded-full text-white flex items-center justify-center text-[10px] sm:text-xs font-bold shadow-sm notranslate shrink-0 ${
                  isPantheonBadge && profile
                    ? 'bg-gradient-to-br from-amber-300 via-amber-500 to-amber-700 text-amber-950 ring-2 ring-amber-300 ring-offset-1'
                    : 'bg-indigo-600'
                }`}
                translate="no"
              >
                {playerName ? playerName.slice(0, 1) : '?'}
                {isPantheonBadge && profile && (
                  <Crown className="absolute -top-2.5 -right-1.5 w-3.5 h-3.5 text-amber-500 fill-amber-400 drop-shadow" aria-hidden />
                )}
              </div>
              <div className="notranslate" translate="no">
                <div className="text-[11px] sm:text-xs font-extrabold text-slate-800 flex items-center gap-1 leading-tight">
                  <span className="max-w-[65px] sm:max-w-[120px] truncate">{playerName || 'Pseudo'}</span>
                  {profile?.badges && (
                    <span className="inline-flex items-center gap-0.5 ml-0.5">
                      {profile.badges.sniper && <span title="Sniper (3 lots 30/30 d'affilée)" className="cursor-help text-[11px]">🎯</span>}
                      {profile.badges.lightning && <span title="Éclair (< 4s/verbe)" className="cursor-help text-[11px]">⚡</span>}
                    </span>
                  )}
                  {isPantheonBadge && profile && (
                    <span
                      className="text-[9px] bg-gradient-to-r from-amber-300 to-amber-500 text-amber-950 font-black px-1 sm:px-1.5 py-0.2 rounded hidden sm:inline-flex items-center gap-0.5 shrink-0"
                      title="Maître des Verbes Faizers : 125 lots validés, membre du Panthéon ODS"
                    >
                      <Crown className="w-2.5 h-2.5" aria-hidden />
                      <span>Panthéon</span>
                    </span>
                  )}
                  <span className="text-[9px] bg-slate-200 text-slate-600 font-semibold px-1 py-0.2 rounded hidden sm:inline">
                    {playerName ? 'Changer' : 'Connexion'}
                  </span>
                </div>
                <div className="text-[9px] sm:text-[10px] text-slate-500 leading-tight">
                  {playerName && profile
                    ? inChallenge
                      ? `🏆 ${myChallenge.lots}/${CHALLENGE_LOTS} challenge`
                      : `${profile.completedBatches || 0} lot${(profile.completedBatches || 0) > 1 ? 's' : ''}`
                    : 'Non connecté'}
                </div>
              </div>
            </button>

            <div
              className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-xl flex items-center gap-1 text-[11px] sm:text-xs font-bold border ${
                inPantheon ? 'bg-slate-900 border-amber-400 text-amber-200' : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {inPantheon ? (
                <Crown className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
              ) : inChallenge ? (
                <Trophy className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              ) : (
                <Flame className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
              )}
              <span>
                Lot {selectedBatch + 1}
                <span className="hidden sm:inline"> / {inPantheon ? TOTAL_BATCHES : MASTER_TIER_BATCHES}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Barre d'onglets de navigation */}
        <div className={`max-w-6xl mx-auto px-2 xl:px-4 grid ${myChallenge && !challengeClosed ? 'grid-cols-6' : 'grid-cols-5'} xl:flex gap-1 xl:gap-2 border-t border-slate-100 pt-1.5 xl:pt-2`}>
          <button
            onClick={() => {
              setActiveTab('training');
              setScreenMode('selector');
            }}
            className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
              activeTab === 'training'
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Compass className="w-4 h-4 shrink-0" />
            <span className="hidden xl:inline">Entraînement & Lots</span>
            <span className="xl:hidden">Lots</span>
            <span className="hidden xl:inline text-xs text-slate-400 font-normal">#{selectedBatch + 1}</span>
            {activeTab === 'training' && (
              <motion.div
                layoutId="activeTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-600 rounded-full"
              />
            )}
          </button>

          {myChallenge && !challengeClosed && (
            <button
              data-testid="cap125-training-tab"
              onClick={() => openCapTraining()}
              className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
                activeTab === 'cap-training'
                  ? 'text-cyan-800 bg-cyan-50'
                  : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
              }`}
            >
              <span className="relative">
                <Dumbbell className="w-4 h-4 shrink-0 text-cyan-600" />
                <TrainingBubble count={myTraining.pending} className="xl:hidden absolute -top-1.5 -right-3" />
              </span>
              <span className="hidden xl:inline">Training CAP</span>
              <span className="xl:hidden">Training</span>
              <TrainingBubble count={myTraining.pending} className="hidden xl:inline-flex" />
              {activeTab === 'cap-training' && (
                <motion.div
                  layoutId="activeTabUnderline"
                  className="absolute bottom-0 left-0 right-0 h-0.5 bg-cyan-600 rounded-full"
                />
              )}
            </button>
          )}

          <button
            onClick={() => setActiveTab('team')}
            className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
              activeTab === 'team'
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
            }`}
          >
            <span className="relative">
              <Users className="w-4 h-4 shrink-0" />
              <span className="xl:hidden absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 ring-2 ring-white" aria-label="En direct" />
            </span>
            <span className="hidden xl:inline">Évolution des membres</span>
            <span className="xl:hidden">Membres</span>
            <span className="hidden xl:inline bg-emerald-500 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
              Live
            </span>
            {activeTab === 'team' && (
              <motion.div
                layoutId="activeTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-600 rounded-full"
              />
            )}
          </button>

          <button
            onClick={() => setActiveTab('blacklisted')}
            className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
              activeTab === 'blacklisted'
                ? 'text-rose-700 bg-rose-50'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
            }`}
          >
            <span className="relative">
              <Target className="w-4 h-4 shrink-0 text-rose-500" />
              {(profile?.blacklistedVerbs?.length || 0) > 0 && (
                <span className="absolute -top-1 -right-2 xl:hidden px-1 min-w-[14px] h-3.5 bg-rose-600 text-[9px] text-white font-black rounded-full flex items-center justify-center">
                  {profile?.blacklistedVerbs?.length}
                </span>
              )}
            </span>
            <span className="hidden xl:inline">Bêtes Noires</span>
            <span className="xl:hidden">Bêtes</span>
            {(profile?.blacklistedVerbs?.length || 0) > 0 && (
              <span className="hidden xl:inline bg-rose-600 text-white text-[10px] px-1.5 py-0.2 rounded-full font-black">
                {profile?.blacklistedVerbs?.length}
              </span>
            )}
            {activeTab === 'blacklisted' && (
              <motion.div
                layoutId="activeTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-rose-600 rounded-full"
              />
            )}
          </button>

          <button
            data-testid="club-tab-plateau"
            onClick={() => setActiveTab('plateau')}
            className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
              activeTab === 'plateau'
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
            }`}
          >
            <Swords className="w-4 h-4 shrink-0" />
            <span>Training</span>
            {activeTab === 'plateau' && (
              <motion.div
                layoutId="activeTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-600 rounded-full"
              />
            )}
          </button>

          <button
            onClick={() => setActiveTab('codex')}
            className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
              activeTab === 'codex'
                ? 'text-emerald-700 bg-emerald-50'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
            }`}
          >
            <BookOpen className="w-4 h-4 shrink-0" />
            <span>Codex</span>
            <span className="hidden xl:inline text-xs text-slate-400 font-normal">({MASTER_TIER_VERBS})</span>
            {activeTab === 'codex' && (
              <motion.div
                layoutId="activeTabUnderline"
                className="absolute bottom-0 left-0 right-0 h-0.5 bg-emerald-600 rounded-full"
              />
            )}
          </button>

        </div>
      </div>

      {/* Modal de Connexion / Création de Profil (attaché au body via Portal) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isAuthModalOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-slate-900/75 backdrop-blur-sm overflow-y-auto">
                <motion.div
                  initial={{ opacity: 0, scale: 0.95, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 10 }}
                  className="bg-white rounded-2xl sm:rounded-3xl p-5 sm:p-7 max-w-sm sm:max-w-md w-full shadow-2xl border border-slate-200 my-auto"
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center font-black text-sm sm:text-base">
                        FZ
                      </div>
                      <div>
                        <h3 className="font-extrabold text-slate-900 text-base sm:text-lg leading-tight">Espace Joueur Club</h3>
                        <p className="text-[11px] sm:text-xs text-slate-500">Choisis ou crée ton prénom</p>
                      </div>
                    </div>
                    <button
                      onClick={() => setIsAuthModalOpen(false)}
                      className="text-slate-400 hover:text-slate-600 p-1 font-bold text-base sm:text-lg rounded-lg hover:bg-slate-100 transition"
                      title="Fermer"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="space-y-3.5 sm:space-y-4">
                    <div>
                      <label className="text-[11px] sm:text-xs font-bold text-slate-600 mb-1 block uppercase tracking-wide">
                        Ton prénom ou pseudo :
                      </label>
                      <input
                        type="text"
                        value={typedAuthName}
                        onChange={(e) => setTypedAuthName(e.target.value.toUpperCase())}
                        placeholder="Ex: MARIE, ALEX, FARES..."
                        translate="no"
                        className="notranslate w-full px-3.5 py-2.5 sm:px-4 sm:py-3 text-base sm:text-lg font-bold sm:font-black uppercase tracking-normal sm:tracking-wider bg-slate-50 border-2 border-slate-200 rounded-xl sm:rounded-2xl focus:outline-none focus:border-indigo-600 focus:bg-white transition"
                        autoFocus
                        autoComplete="off"
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck="false"
                      />
                    </div>

                    {/* Détection en direct */}
                    {matchedPlayer ? (
                      <div className="p-3 sm:p-4 bg-emerald-50 border border-emerald-200 rounded-xl sm:rounded-2xl">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] sm:text-xs font-black text-emerald-800 uppercase flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            Joueur reconnu !
                          </span>
                          <span className="text-[11px] sm:text-xs font-bold text-emerald-700">
                            {matchedPlayer.completedBatches} lot(s) validé(s)
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Bon retour, <strong translate="no" className="notranslate">{matchedPlayer.displayName}</strong> ! Ton entraînement reprend au Lot {(matchedPlayer.currentBatch || 0) + 1}.
                        </p>
                        <button
                          onClick={() => handleSelectPlayer(matchedPlayer.displayName)}
                          className="w-full mt-2.5 sm:mt-3 py-2.5 sm:py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition"
                        >
                          Reprendre en tant que {matchedPlayer.displayName} ➔
                        </button>
                      </div>
                    ) : typedAuthName.trim().length > 0 && typedAuthName.trim().toUpperCase() !== 'JOUEUR' ? (
                      <div className="p-3 sm:p-4 bg-blue-50 border border-blue-200 rounded-xl sm:rounded-2xl">
                        <div className="text-[11px] sm:text-xs font-black text-blue-800 uppercase flex items-center gap-1.5">
                          <Sparkles className="w-4 h-4 text-blue-600 shrink-0" />
                          Nouveau membre au Club !
                        </div>
                        <p className="text-xs text-slate-600 mt-1">
                          Le prénom <strong translate="no" className="notranslate">{typedAuthName.trim()}</strong> n'est pas encore enregistré. Tu débuteras au Lot n°1.
                        </p>
                        <button
                          onClick={() => handleSelectPlayer(typedAuthName.trim())}
                          className="w-full mt-2.5 sm:mt-3 py-2.5 sm:py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-md transition"
                        >
                          Créer le profil et commencer ➔
                        </button>
                      </div>
                    ) : null}

                    {/* Liste rapide des membres déjà enregistrés au club */}
                    {leaderboard.length > 0 && (
                      <div className="pt-1">
                        <span className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wide block mb-1.5">
                          Ou clique sur ton prénom dans le club :
                        </span>
                        <div className="flex flex-wrap gap-1.5 max-h-32 sm:max-h-40 overflow-y-auto pr-1">
                          {leaderboard.map((p) => (
                            <button
                              key={p.slug}
                              onClick={() => handleSelectPlayer(p.displayName)}
                              translate="no"
                              className="notranslate px-2.5 py-1 sm:px-3 sm:py-1.5 bg-slate-100 hover:bg-indigo-50 hover:border-indigo-200 border border-slate-200 rounded-lg sm:rounded-xl text-xs font-bold text-slate-700 hover:text-indigo-700 transition flex items-center gap-1.5"
                            >
                              <span translate="no" className="notranslate">{p.displayName}</span>
                              <span className="text-[10px] bg-white text-slate-500 px-1.5 py-0.2 rounded-full border border-slate-200 font-semibold">
                                {p.completedBatches || 0}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>,
          document.body
        )}

      {/* Inscription au Challenge 125 (portal) */}
      <ChallengeJoinModal
        open={joinModalOpen}
        playerName={profile?.displayName || playerName}
        mainLots={profile?.completedBatches || 0}
        alreadyMember={myChallenge !== null}
        participantCount={challenge.rows.filter((row) => row.prizeEligible).length}
        busy={joinBusy}
        error={joinError}
        onConfirm={handleConfirmJoin}
        onChangePlayer={() => {
          setJoinModalOpen(false);
          pendingJoinRef.current = true;
          setTypedAuthName('');
          setIsAuthModalOpen(true);
        }}
        onClose={() => {
          setJoinModalOpen(false);
          if (myChallenge) {
            setActiveTab('training');
            setScreenMode('selector');
          }
        }}
      />

      {/* Célébration : déblocage du Panthéon ODS (portal) */}
      <PantheonCelebration
        open={celebrationOpen}
        playerName={profile?.displayName || playerName}
        onEnter={enterPantheon}
        onClose={() => setCelebrationOpen(false)}
      />

      {/* Onglet Training : le plateau prend toute la hauteur sous l'en-tete */}
      {activeTab === 'plateau' && (
        <div className="flex-1 min-h-0" data-testid="club-training">
          <Suspense fallback={null}>
            <TrainingPage
              key={profile?.slug || 'invite'}
              modeFixe="verbes"
              versLeClub={() => {
                if (!profile) {
                  setIsAuthModalOpen(true);
                  return;
                }
                setActiveTab('training');
                setScreenMode('selector');
              }}
            />
          </Suspense>
        </div>
      )}

      {/* Contenu Principal */}
      <div className={activeTab === 'plateau' ? 'hidden' : 'max-w-5xl mx-auto px-4 py-6'}>
        <ChallengePreviewTools
          slug={profile?.slug || ''}
          displayName={profile?.displayName || ''}
          onScenario={() => {
            challengeSyncedSlug.current = '';
            setChallengePractice(false);
            setChallengeActionError(null);
            setChallengeSaveFailed(null);
            setActiveTab('training');
            setScreenMode('selector');
          }}
        />
        {challengeActionError && <div role="alert" className="my-4 flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><span>{challengeActionError}</span><button aria-label="Fermer le message" onClick={() => setChallengeActionError(null)} className="shrink-0 font-bold">Fermer</button></div>}
        {/* ============================================================ */}
        {/* ONGLET 1 : ENTRAÎNEMENT & SAS DE VALIDATION                  */}
        {/* ============================================================ */}
        {activeTab === 'training' && (
          <div>
            {/* Mode Sélecteur de lot & Aperçu */}
            {screenMode === 'selector' && (
              <div className="space-y-6">
                {/* Challenge 125 : progression, primes et inscription (uniquement pendant le challenge actif) */}
                {!challengeClosed && (myChallenge ? (
                  <ChallengeStatusCard
                    me={myChallenge}
                    rows={challenge.rows}
                    winner={challenge.winner}
                    followerDeadline={challenge.followerDeadline}
                    started={challengeStarted}
                    onContinue={() => void handleStartValidation({ challenge: true, batchIndex: myChallenge.currentBatch })}
                    onPractice={() => {
                      setChallengePractice(true);
                      setSelectedBatch(Math.min(124, Math.max(0, myChallenge.currentBatch)));
                      setActiveTab('training');
                      setScreenMode('selector');
                    }}
                    onShowBoard={() => {
                      setActiveTab('team');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    trainingPending={myTraining.pending}
                    trainingTotal={myTraining.total}
                    onTraining={openCapTraining}
                  />
                ) : (
                  challenge.loaded && (
                    <ChallengeJoinBanner count={challenge.rows.length} started={challengeStarted} onJoin={requestChallengeJoin} />
                  )
                ))}

                {myChallenge && challengePractice && !challengeClosed && <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950"><p>Entraînement libre : les validations de cette séance ne comptent pas dans CAP 125.</p><button onClick={() => { challengeSyncedSlug.current = ''; setChallengePractice(false); }} className="font-bold underline">Revenir à CAP 125</button></div>}

                {/* Bannière d'accès direct au Carnet des Bêtes Noires */}
                {(profile?.blacklistedVerbs?.length || 0) > 0 && (
                  <div className="bg-gradient-to-r from-rose-950 via-slate-900 to-rose-950 text-white rounded-3xl p-5 sm:p-6 border border-rose-800/40 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center text-rose-300 shrink-0">
                        <Target className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] uppercase font-black tracking-widest text-rose-300 bg-rose-400/20 px-2.5 py-0.5 rounded-full border border-rose-400/30">
                            Carnet des Bêtes Noires
                          </span>
                          <span className="text-xs font-bold text-rose-200">
                            {profile?.blacklistedVerbs?.length} verbe{(profile?.blacklistedVerbs?.length || 0) > 1 ? 's' : ''} à dompter
                          </span>
                        </div>
                        <h3 className="font-extrabold text-base sm:text-lg text-white mt-1">
                          Réviser vos verbes ratés en certification
                        </h3>
                        <p className="text-xs text-rose-200/80 mt-0.5 max-w-lg">
                          Chaque verbe réussi lors de la session express est immédiatement purgé de votre carnet !
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                      <button
                        onClick={handleStartBlacklistSession}
                        className="flex-1 sm:flex-none px-5 py-3 bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white font-black text-xs sm:text-sm rounded-xl shadow-lg transition whitespace-nowrap flex items-center justify-center gap-2 transform hover:-translate-y-0.5"
                      >
                        <Play className="w-4 h-4 fill-white" />
                        <span>Session Express ({Math.min(20, profile?.blacklistedVerbs?.length || 0)} verbes)</span>
                      </button>
                      <button
                        onClick={() => setActiveTab('blacklisted')}
                        className="px-4 py-3 bg-white/10 hover:bg-white/20 text-rose-100 font-bold text-xs rounded-xl transition whitespace-nowrap"
                      >
                        Consulter
                      </button>
                    </div>
                  </div>
                )}

                {/* Carte de Statut du Lot Actuel */}
                <div
                  className={`rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden ${
                    inPantheon || inChallenge
                      ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-amber-900 ring-1 ring-amber-400/40'
                      : 'bg-gradient-to-r from-emerald-800 to-teal-900'
                  }`}
                >
                  <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none"></div>

                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative z-10">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        {inPantheon ? (
                          <span className="bg-amber-400/15 text-amber-200 border border-amber-300/40 text-xs uppercase tracking-widest font-black px-3 py-1 rounded-full flex items-center gap-1.5">
                            <Crown className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                            Panthéon · Lot n°{selectedBatch + 1}
                          </span>
                        ) : inChallenge ? (
                          <span className="bg-amber-400/15 text-amber-200 border border-amber-300/40 text-xs uppercase tracking-widest font-black px-3 py-1 rounded-full flex items-center gap-1.5">
                            <Trophy className="w-3.5 h-3.5 shrink-0" />
                            Challenge · Lot n°{selectedBatch + 1} sur {CHALLENGE_LOTS}
                          </span>
                        ) : (
                          <span className="bg-emerald-500/30 text-emerald-200 border border-emerald-400/30 text-xs uppercase tracking-widest font-black px-3 py-1 rounded-full">
                            Lot n°{selectedBatch + 1} sur {MASTER_TIER_BATCHES}
                          </span>
                        )}
                        {progressValidated.includes(selectedBatch + 1) && (
                          <span className="bg-amber-400 text-amber-950 text-xs font-black px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow">
                            <ShieldCheck className="w-3.5 h-3.5" /> Validé
                          </span>
                        )}
                      </div>
                      <h2 className="text-2xl sm:text-3xl font-black tracking-tight">
                        {inPantheon ? 'Lot bonus : 30 verbes rares' : 'Programme de 30 verbes ODS'}
                      </h2>
                      <p className={`${inPantheon || inChallenge ? 'text-amber-100/80' : 'text-emerald-100/80'} text-sm mt-1 max-w-xl`}>
                        {currentBatchWords[0]?.length} à {currentBatchWords[currentBatchWords.length - 1]?.length} lettres •{' '}
                        {inChallenge
                          ? 'Révise le lot, puis passe la Certification : 30/30 obligatoire, pas de Tie-Break.'
                          : "Révisez le lot, consolidez vos réflexes d'anagramme, puis passez la Certification officielle du lot."}
                      </p>
                    </div>

                    <div className="w-full sm:w-auto">
                      {progressSession && progressSession.batchIndex === selectedBatch && progressSession.currentIndex < 30 ? (
                        <div className="flex flex-col gap-2 w-full sm:w-auto">
                          <button
                            onClick={() => void handleResumeSession()}
                            className="w-full sm:w-auto flex items-center justify-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-amber-950 rounded-2xl font-black text-sm sm:text-base shadow-xl transition transform hover:-translate-y-0.5 border border-amber-200"
                          >
                            <Play className="w-5 h-5 text-amber-950 fill-amber-950 shrink-0" />
                            <span>Reprendre le Lot (Tirage {progressSession.currentIndex + 1}/30)</span>
                          </button>
                          <div className="flex items-center justify-between px-1 text-xs text-amber-200">
                            <span>Score en cours : {progressSession.validationScore} / {progressSession.currentIndex}</span>
                            <button
                              onClick={handleRestartSession}
                              className="underline hover:text-white transition font-medium"
                            >
                              Recommencer le lot
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          onClick={() => void handleStartValidation()}
                          className="w-full sm:w-auto flex items-center justify-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-amber-950 rounded-2xl font-black text-sm sm:text-base shadow-xl transition transform hover:-translate-y-0.5 border border-amber-200"
                        >
                          <Award className="w-5 h-5 text-amber-950 shrink-0" />
                          <span>Lancer la Certification (30 mots)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Sélecteur rapide de lots */}
                  <div className="mt-6 pt-6 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className={`text-xs ${inPantheon || inChallenge ? 'text-amber-200' : 'text-emerald-200'}`}>Naviguer dans les lots :</span>
                    <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                      <button
                        disabled={selectedBatch <= 0}
                        onClick={() => goToBatch(selectedBatch - 1)}
                        aria-label="Lot précédent"
                        className="shrink-0 px-3 py-1.5 bg-white/10 hover:bg-white/20 disabled:opacity-30 rounded-lg text-xs font-bold transition whitespace-nowrap"
                      >
                        ←<span className="hidden sm:inline"> Lot précédent</span>
                      </button>
                      <select
                        value={selectedBatch}
                        onChange={(e) => goToBatch(Number(e.target.value))}
                        className="flex-1 sm:flex-none min-w-0 bg-white/10 text-white border border-white/20 rounded-lg text-xs font-bold px-2 py-1.5 focus:outline-none"
                      >
                        <optgroup
                          label={inChallenge ? `Challenge ${CHALLENGE_LOTS} (${CHALLENGE_LOTS} lots)` : `Palier 1 · Maître Club (${MASTER_TIER_BATCHES} lots)`}
                          className="text-slate-900"
                        >
                          {Array.from({ length: Math.min(TOTAL_BATCHES, MASTER_TIER_BATCHES) }).map((_, i) => {
                            const isUnlocked = isBatchUnlocked(i);
                            return (
                              <option key={i} value={i} disabled={!isUnlocked} className="text-slate-900 font-medium">
                                {!isUnlocked ? '🔒 ' : ''}Lot n°{i + 1}{' '}
                                {progressValidated.includes(i + 1) ? '✓ (Validé)' : ''}
                              </option>
                            );
                          })}
                        </optgroup>
                        {HAS_ELITE_TIER && !inChallenge && (
                          <optgroup
                            label={`Palier 2 · Panthéon ODS ${isPantheonUnlocked ? '👑' : `🔒 (${masterValidatedCount}/${MASTER_TIER_BATCHES})`}`}
                            className="text-slate-900"
                          >
                            {Array.from({ length: ELITE_TIER_BATCHES }).map((_, k) => {
                              const i = MASTER_TIER_BATCHES + k;
                              return (
                                <option key={i} value={i} disabled={!isPantheonUnlocked} className="text-slate-900 font-medium">
                                  {isPantheonUnlocked ? '👑' : '🔒'} Lot n°{i + 1}{' '}
                                  {progressValidated.includes(i + 1) ? '✓ (Validé)' : ''}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                      </select>
                      {(() => {
                        const isBeyondMax = !isBatchUnlocked(selectedBatch + 1);
                        const isPantheonLocked = HAS_ELITE_TIER && isEliteBatch(selectedBatch + 1) && !isPantheonUnlocked;
                        const nextLocked = isPantheonLocked || isBeyondMax;
                        return (
                          <button
                            disabled={selectedBatch >= TOTAL_BATCHES - 1 || nextLocked}
                            onClick={() => goToBatch(selectedBatch + 1)}
                            aria-label={nextLocked ? 'Lot suivant verrouillé' : 'Lot suivant'}
                            className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap disabled:opacity-30 ${
                              nextLocked ? 'bg-amber-400/20 text-amber-200 hover:bg-amber-400/30' : 'bg-white/10 hover:bg-white/20'
                            }`}
                          >
                            <span className="hidden sm:inline">Lot suivant </span>
                            {nextLocked ? <Lock className="w-3.5 h-3.5 inline -mt-0.5" /> : '→'}
                          </button>
                        );
                      })()}
                    </div>
                  </div>
                </div>

                {/* Entrée du Panthéon ODS (palier 2) — pas pendant le challenge, qui s'arrête au lot 125 */}
                <div className={inChallenge ? 'hidden' : undefined}>
                  <motion.button
                    type="button"
                    onClick={() => {
                      if (isPantheonUnlocked && HAS_ELITE_TIER) {
                        if (inPantheon) goToBatch(MASTER_TIER_BATCHES - 1);
                        else enterPantheon();
                      } else {
                        triggerPantheonHint();
                      }
                    }}
                    aria-disabled={!(isPantheonUnlocked && HAS_ELITE_TIER)}
                    aria-describedby="pantheon-hint"
                    whileTap={{ scale: 0.985 }}
                    className={`group w-full text-left rounded-3xl p-4 sm:p-5 relative overflow-hidden border transition ${
                      isPantheonUnlocked
                        ? 'bg-gradient-to-br from-amber-50 via-white to-amber-100 border-amber-300 shadow-[0_8px_30px_-12px_rgba(245,158,11,0.6)] hover:border-amber-400'
                        : 'bg-gradient-to-br from-slate-900 via-slate-900 to-slate-800 border-amber-400/30 shadow-lg cursor-not-allowed'
                    }`}
                  >
                    {!isPantheonUnlocked && (
                      <div
                        aria-hidden
                        className="absolute right-0 top-0 w-32 h-32 rounded-full bg-amber-400/15 blur-2xl pointer-events-none"
                      />
                    )}
                    <div className="relative flex items-center gap-3 sm:gap-4">
                      <motion.div
                        key={pantheonHint}
                        animate={pantheonHint ? { rotate: [0, -16, 16, -10, 10, -4, 0] } : { rotate: 0 }}
                        transition={{ duration: 0.55 }}
                        className={`w-12 h-12 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center shrink-0 ${
                          isPantheonUnlocked
                            ? 'bg-gradient-to-br from-amber-300 to-amber-500 text-amber-950 shadow-md'
                            : 'bg-amber-400/10 border border-amber-300/40 text-amber-300'
                        }`}
                      >
                        {isPantheonUnlocked ? (
                          <Crown className="w-6 h-6 sm:w-7 sm:h-7 fill-amber-950/20" />
                        ) : (
                          <Lock className="w-6 h-6 sm:w-7 sm:h-7" />
                        )}
                      </motion.div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={`text-[10px] font-black uppercase tracking-widest ${
                              isPantheonUnlocked ? 'text-amber-700' : 'text-amber-300/90'
                            }`}
                          >
                            Palier 2 · Bonus
                          </span>
                          {!HAS_ELITE_TIER && (
                            <span className="text-[9px] font-black uppercase bg-amber-400 text-amber-950 px-1.5 rounded">Bientôt</span>
                          )}
                        </div>
                        <h3
                          className={`font-black text-lg sm:text-xl leading-tight tracking-tight ${
                            isPantheonUnlocked ? 'text-slate-900' : 'text-white'
                          }`}
                        >
                          Panthéon ODS
                        </h3>
                        <p className={`text-[11px] sm:text-xs leading-snug ${isPantheonUnlocked ? 'text-slate-600' : 'text-slate-400'}`}>
                          {HAS_ELITE_TIER
                            ? `${ELITE_TIER_BATCHES} lots bonus · ${ELITE_TIER_VERBS.toLocaleString('fr-FR')} verbes rares du dictionnaire`
                            : 'Les verbes rares du dictionnaire, réservés aux Maîtres Club'}
                        </p>
                      </div>
                      {isPantheonUnlocked && HAS_ELITE_TIER && (
                        <span className="shrink-0 text-xs font-black text-amber-800 bg-amber-200/70 group-hover:bg-amber-300 px-2.5 py-1.5 rounded-xl transition whitespace-nowrap">
                          {inPantheon ? '← Palier 1' : 'Entrer →'}
                        </span>
                      )}
                    </div>

                    {isPantheonUnlocked ? (
                      <div className="relative mt-3 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] sm:text-xs">
                        <span className="font-bold text-amber-800 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> Maître des Verbes Faizers
                        </span>
                        {HAS_ELITE_TIER && (
                          <span className="text-slate-500 font-semibold">
                            {eliteValidatedCount} / {ELITE_TIER_BATCHES} lots Panthéon
                          </span>
                        )}
                      </div>
                    ) : (
                      <div className="relative mt-3.5">
                        {HAS_ELITE_TIER && ELITE_TEASER_WORDS.length > 0 && (
                          <div aria-hidden className="flex flex-wrap gap-1.5 mb-3 overflow-hidden max-h-6">
                            {ELITE_TEASER_WORDS.map((w) => (
                              <span
                                key={w}
                                className="notranslate text-[10px] font-black tracking-wider text-amber-100/80 bg-white/5 border border-white/10 px-2 py-0.5 rounded-md blur-[3px] select-none"
                                translate="no"
                              >
                                {w}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs mb-1.5">
                          <span className="font-bold text-amber-200">
                            {masterValidatedCount} / {MASTER_TIER_BATCHES} lots validés
                          </span>
                          <span className="text-slate-400 font-semibold">
                            {Math.max(0, MASTER_TIER_BATCHES - masterValidatedCount)} restant
                            {MASTER_TIER_BATCHES - masterValidatedCount > 1 ? 's' : ''}
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                          <motion.div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-300 to-amber-500"
                            initial={{ width: 0 }}
                            animate={{ width: `${Math.max(2, masterProgressPct)}%` }}
                            transition={{ duration: 0.9, ease: 'easeOut' }}
                          />
                        </div>
                      </div>
                    )}
                  </motion.button>

                  <AnimatePresence>
                    {pantheonHint > 0 && !isPantheonUnlocked && (
                      <motion.div
                        id="pantheon-hint"
                        role="status"
                        initial={{ opacity: 0, y: -6, height: 0 }}
                        animate={{ opacity: 1, y: 0, height: 'auto' }}
                        exit={{ opacity: 0, y: -6, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="mt-2 flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                          <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            Le Panthéon s'ouvre quand tu as validé les <strong>{MASTER_TIER_BATCHES} lots</strong> du palier Maître
                            Club (≥ {CERT_PASS_SCORE}/30 à chaque Certification). Il t'en reste{' '}
                            <strong>{Math.max(0, MASTER_TIER_BATCHES - masterValidatedCount)}</strong>.
                          </span>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Liste des 30 verbes du lot avec définitions */}
                <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-extrabold text-slate-800 text-lg flex items-center gap-2">
                      <BookOpen className="w-5 h-5 text-emerald-600" />
                      Composition du Lot n°{selectedBatch + 1} ({currentBatchWords.length} verbes)
                    </h3>
                    <span className="hidden sm:inline text-xs text-slate-400">Cliquez pour voir les détails ODS</span>
                  </div>

                  <VerbLegend className="mb-4" onOpenGuide={openGuide} />

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5">
                    {currentBatchWords.map((v) => (
                      <div
                        key={v.word}
                        className="p-2.5 sm:p-3 bg-slate-50 hover:bg-emerald-50/60 border border-slate-200/80 hover:border-emerald-200 rounded-xl transition flex flex-col justify-start"
                      >
                        <div className="flex items-center justify-between mb-1">
                          <span
                            translate="no"
                            className="notranslate font-black text-slate-800 tracking-wide text-sm sm:text-base"
                          >
                            {v.word}
                          </span>
                          <span className="bg-slate-200/70 text-slate-700 text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded">
                            {v.length}L
                          </span>
                        </div>
                        <VerbInfo word={v.word} details={v.details} />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Encadré Pédagogique : La Règle de Certification */}
                <div className="bg-amber-50 border border-amber-200 rounded-3xl p-6 flex items-start gap-4">
                  <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-700 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-amber-950 text-base">
                      La Philosophie du Club Faizers : L'Exigence et la Solidarité
                    </h4>
                    <p className="text-amber-900/80 text-sm mt-1 leading-relaxed">
                      Comme le théorisait le professeur <strong>K. Anders Ericsson</strong> et l'illustre champion de Scrabble <strong>Nigel Richards</strong>, une liste de mots n'est assimilée que si elle est rappelée sous pression temporelle.
                      La <strong>Certification du Lot</strong> exige <strong>au moins {CERT_PASS_SCORE} bonnes réponses sur 30</strong> ({CERT_PASS_PCT} %). Une fois franchie, le lot est gravé pour toujours dans la base de données du club, et votre contribution augmente la jauge collective de l'équipe !
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Mode Quiz (Échauffement ou Certification) */}
            {screenMode === 'quiz' && awayPaused && (
              <div data-testid="verb-away-pause" role="dialog" aria-modal="true" aria-labelledby="verb-away-title" className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/85 px-4 backdrop-blur-sm">
                <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
                  <Pause className="mx-auto h-10 w-10 text-indigo-600" />
                  <h2 id="verb-away-title" className="mt-3 text-xl font-black text-slate-900">Partie en pause</h2>
                  <p className="mt-2 text-sm text-slate-600">Tu as quitté la page : le chrono s’est arrêté{showSolution ? '' : ` à ${timeLeft} s`}. Rien n’est compté pendant ton absence.</p>
                  <button
                    data-testid="verb-away-resume"
                    autoFocus
                    onClick={() => {
                      setAwayPaused(false);
                      if (showSolution && !isPaused) {
                        autoAdvanceRef.current = setTimeout(() => { handleNextTurn(); }, 2500);
                      } else {
                        setTimeout(() => inputRef.current?.focus(), 50);
                      }
                    }}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-3 text-base font-black text-white transition hover:bg-indigo-700"
                  >
                    <Play className="h-5 w-5" /> Reprendre
                  </button>
                </div>
              </div>
            )}
            {screenMode === 'quiz' && (
              <div className="max-w-2xl mx-auto space-y-6">
                {/* Barre de progression & Header du tirage */}
                <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      {isValidationSession ? (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5" /> Certification Officielle du Lot
                        </span>
                      ) : isTieBreakSession ? (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-orange-100 text-orange-800 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-orange-600 fill-orange-500 animate-pulse" /> Tie-Break de Sauvetage (9s/mot)
                        </span>
                      ) : isBlacklistSession ? (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-rose-600" /> Révision des Bêtes Noires
                        </span>
                      ) : (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5" /> Entraînement
                        </span>
                      )}
                      <span className="hidden sm:inline text-xs text-slate-400 font-semibold">
                        Verbe de {targetInfo.length} lettres
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {sessionIsChallenge && myChallenge && (
                        <motion.span
                          key={lotTrainingAdds}
                          initial={lotTrainingAdds > 0 ? { scale: 1.35 } : false}
                          animate={{ scale: 1 }}
                          data-testid="cap125-quiz-training"
                          title="Verbes en attente dans ton training CAP 125"
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black ${lotTrainingAdds > 0 ? 'bg-cyan-600 text-white' : 'bg-cyan-50 text-cyan-800'}`}
                        >
                          <Dumbbell className="w-3 h-3" />
                          {lotTrainingAdds > 0 ? `+${lotTrainingAdds} · ` : ''}{myTraining.pending}
                        </motion.span>
                      )}
                      <div className="text-sm font-black text-slate-700">
                        Tirage {currentIndex + 1} / {sessionWords.length}
                      </div>
                    </div>
                  </div>

                  {/* Jauge animée */}
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <motion.div
                      className="h-full bg-amber-500"
                      initial={false}
                      animate={{
                        width: `${((currentIndex + 1) / sessionWords.length) * 100}%`,
                      }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>

                {/* Arène du Tirage */}
                <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-8 border border-slate-200 shadow-lg text-center relative">
                  {/* Chrono */}
                  <div className="flex items-center justify-center gap-1.5 mb-4 sm:mb-6">
                    <Clock className={`w-5 h-5 ${timeLeft <= 5 ? 'text-red-500 animate-bounce' : 'text-slate-400'}`} />
                    <span data-testid="verb-timer" className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${
                      timeLeft <= 5 ? 'text-red-500' : 'text-slate-700'
                    }`}>
                      {timeLeft}s
                    </span>
                  </div>

                  {/* Tuiles de Scrabble (Rack Anagrammé) */}
                  <VerbRack rack={currentRack} />

                  {/* Indicateur Multi-Solutions (masqué au résultat : les cartes de solution le remplacent) */}
                  {allSolutions.length > 1 && !showSolution && (
                    <div className="mb-5 max-w-md mx-auto">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-black uppercase tracking-wider mb-2.5">
                        <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                        <span>{allSolutions.length} verbes à trouver</span>
                      </div>
                      <div className="flex items-center justify-center flex-wrap gap-2">
                        {allSolutions.map((sol, idx) => {
                          const isFound = foundSolutions.includes(sol);
                          return (
                            <div
                              key={sol}
                              className={`px-3 py-1.5 rounded-xl text-xs font-black transition flex items-center gap-1.5 ${
                                isFound
                                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-sm'
                                  : 'bg-slate-100 text-slate-400 border border-dashed border-slate-300'
                              }`}
                            >
                              {isFound ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                                  <span translate="no" className="notranslate">{sol}</span>
                                </>
                              ) : (
                                <span>Verbe #{idx + 1}</span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Formulaire de Saisie */}
                  {!showSolution ? (
                    <VerbAnswerInput
                      key={`${selectedBatch}-${currentIndex}-${targetWord}`}
                      rack={currentRack} value={userInput} solutions={allSolutions} found={foundSolutions}
                      inputRef={inputRef} onChange={setUserInput} onAnswer={processWordSubmission}
                    />
                  ) : (
                    /* Révélation de la Solution */
                    <motion.div
                      ref={solutionPanelRef}
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="scroll-mb-24 scroll-mt-4 max-w-md mx-auto"
                    >
                      {/* Solutions : le badge Trouvé / Non trouvé suffit, pas de titre ni de cadre autour */}
                      <div className="space-y-2 mb-3">
                        {allSolutions.map((sol) => {
                          const info = WORD_MAP[sol] || { details: '' };
                          const wasFound = foundSolutions.includes(sol);
                          return (
                            <div
                              key={sol}
                              className={`p-2.5 sm:p-3 rounded-xl border text-left transition ${
                                wasFound
                                  ? 'bg-emerald-100/70 border-emerald-300'
                                  : 'bg-red-50/60 border-red-200'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span
                                  translate="no"
                                  className={`notranslate font-black text-lg sm:text-xl tracking-wider ${
                                    wasFound ? 'text-emerald-900' : 'text-slate-800'
                                  }`}
                                >
                                  {wasFound ? '✓ ' : '• '}{sol}
                                </span>
                                <span
                                  className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                                    wasFound
                                      ? 'bg-emerald-200 text-emerald-900'
                                      : 'bg-red-100 text-red-700'
                                  }`}
                                >
                                  {wasFound ? 'Trouvé' : 'Non trouvé'}
                                </span>
                              </div>
                              <div className="mt-1.5">
                                <VerbInfo word={sol} details={info.details} clampDefinition={false} />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-center flex-wrap gap-2 sm:gap-3">
                        <button
                          onClick={() => {
                            if (!isPaused) {
                              if (autoAdvanceRef.current) {
                                clearTimeout(autoAdvanceRef.current);
                                autoAdvanceRef.current = null;
                              }
                              setIsPaused(true);
                            } else {
                              setIsPaused(false);
                              autoAdvanceRef.current = setTimeout(() => {
                                handleNextTurn();
                              }, 2500);
                            }
                          }}
                          className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                        >
                          {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          {isPaused ? 'Reprendre' : 'Pause'}
                        </button>

                        {profile && (
                          (profile.blacklistedVerbs || []).includes(targetWord) ? (
                            <span className="px-3 py-2 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5">
                              <BookmarkCheck className="w-3.5 h-3.5" /> Gardé
                            </span>
                          ) : (
                            <button
                              onClick={handleKeepDraw}
                              title="Ajouter ce tirage au carnet des Bêtes Noires"
                              className="px-3 py-2 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                            >
                              <Bookmark className="w-3.5 h-3.5" /> Garder
                            </button>
                          )
                        )}

                        <button
                          onClick={() => {
                            setIsPaused(false);
                            handleNextTurn();
                          }}
                          className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow"
                        >
                          Suivant →
                          <kbd className="hidden sm:inline ml-1 px-1 rounded bg-emerald-700/60 text-[10px] font-semibold">Entrée</kbd>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Bouton pour quitter la session */}
                <div className="text-center">
                  <button
                    onClick={() => setScreenMode('selector')}
                    className="text-xs text-slate-400 hover:text-slate-600 font-semibold underline"
                  >
                    Quitter le lot (progression sauvegardée)
                  </button>
                </div>
              </div>
            )}

            {/* Mode Bilan / Résumé de Session */}
            {screenMode === 'summary' && (
              <div className="max-w-xl mx-auto bg-white rounded-3xl p-8 border border-slate-200 shadow-xl text-center space-y-6">
                {isValidationSession ? (
                  validationScore >= CERT_PASS_SCORE ? (
                    <div>
                      <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Trophy className="w-10 h-10 animate-bounce" />
                      </div>
                      <h2 className="text-3xl font-black text-slate-800">
                        🎉 FÉLICITATIONS {playerName} !
                      </h2>
                      <p className="text-emerald-700 font-extrabold text-lg mt-1">
                        {sessionIsChallenge && isRecordingValidation ? '30/30 obtenu — enregistrement en cours…' : sessionIsChallenge && challengeSaveFailed !== null ? '30/30 obtenu — enregistrement à réessayer' : `Lot n°${selectedBatch + 1} validé !`}
                      </p>
                      <p className="text-slate-500 text-sm mt-2">
                        Score parfait : <strong className="text-slate-800">{validationScore} / 30</strong> (≥ {CERT_PASS_SCORE}/30).
                        {sessionIsChallenge ? ' Chaque nouveau lot te rapproche de ton prochain palier.' : ' Ta progression est sauvegardée dans ton parcours personnel.'}
                      </p>
                      {sessionIsChallenge && challengeSaveFailed !== null && profile && (
                        <div className="mt-4 rounded-2xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
                          <p className="font-bold">Le lot n'a pas pu être enregistré dans le challenge (connexion ?).</p>
                          <button
                            onClick={() => saveChallengeLot(profile.slug, profile.displayName, challengeSaveFailed)}
                            className="mt-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition"
                          >
                            Réessayer l'enregistrement
                          </button>
                        </div>
                      )}
                      {sessionIsChallenge && challengeSaveFailed === null && myChallenge && (
                        <div
                          className={`mt-4 rounded-2xl p-3.5 text-left flex items-center gap-3 ${
                            myChallenge.finishedAt
                              ? 'bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-400 text-amber-950'
                              : 'bg-slate-900 text-white'
                          }`}
                        >
                          <Trophy className={`w-7 h-7 shrink-0 ${myChallenge.finishedAt ? 'text-amber-900' : 'text-amber-300'}`} />
                          <div className="min-w-0 text-sm leading-snug">
                            {myChallenge.finishedAt ? (
                              <>
                                <strong className="font-black">Défi bouclé · 125 lots validés !</strong>{' '}
                                {challenge.winner?.slug === myChallenge.slug ? `Tu remportes ${formatFcfa(myChallenge.prize)} au total.` : `${formatFcfa(myChallenge.prize)} de paliers acquis.`}
                              </>
                            ) : (
                              <>
                                <strong className="font-black text-amber-200">CAP 125</strong> · {myChallenge.lots}/{CHALLENGE_LOTS} lots.
                                <p className="mt-1">Encore {(getMilestones().find((m) => m.toBatch > myChallenge.lots)?.toBatch || 125) - myChallenge.lots} lots pour le prochain palier de 150 F.</p>
                                <p className="mt-1 text-xs text-slate-300">{formatFcfa(myChallenge.prize)} acquis. Chaque palier terminé ajoute automatiquement 150 F.</p>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                      {sessionIsChallenge && challengeSaveFailed === null && !isRecordingValidation && myChallenge && !myChallenge.complete && (
                        <TrainingCoach
                          pending={myTraining.pending}
                          lots={myChallenge.lots}
                          addedThisLot={lotTrainingAdds}
                          quotaReached={myChallenge.lots < CHALLENGE_LOTS && !getQuota(myChallenge, challengeNow).canValidate}
                          onTrain={() => openCapTraining(true)}
                        />
                      )}
                    </div>
                  ) : (
                    <div>
                      <div className="w-20 h-20 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-10 h-10" />
                      </div>
                      <h2 className="text-2xl font-black text-slate-800">
                        {validationScore >= TIE_BREAK_MIN_SCORE ? 'Quelques verbes à consolider.' : 'Reprenons les verbes qui te résistent.'} {validationScore} / 30 retrouvés
                      </h2>
                      <p className="text-slate-600 text-sm mt-2">
                        La Certification du Lot requiert un sans-faute de <strong>{CERT_PASS_SCORE} / 30</strong>.
                      </p>

                      {sessionIsChallenge && (
                        <p className="text-amber-800 text-sm font-bold mt-2">
                          Revois les verbes manqués, puis retente les trente tirages. Tes lots déjà validés restent acquis.
                        </p>
                      )}
                      {sessionIsChallenge && myChallenge && (
                        <TrainingCoach
                          failed
                          pending={myTraining.pending}
                          lots={myChallenge.lots}
                          addedThisLot={lotTrainingAdds}
                          quotaReached={false}
                          onTrain={() => openCapTraining(true)}
                        />
                      )}

                      {/* Carte Spéciale Tie-Break de Sauvetage (hors challenge) */}
                      {!sessionIsChallenge && validationScore >= TIE_BREAK_MIN_SCORE && validationScore < CERT_PASS_SCORE && (
                        <div className="bg-amber-100 border-2 border-amber-300 rounded-2xl p-4 text-center my-4">
                          <div className="flex items-center justify-center gap-1.5 text-amber-900 font-black text-sm uppercase">
                            <Zap className="w-4 h-4 text-amber-600 fill-amber-500 animate-bounce" />
                            Tie-Break de Sauvetage Disponible !
                          </div>
                          <p className="text-xs text-amber-800 mt-1 max-w-md mx-auto">
                            Tu es à un cheveu de certifier ton lot ! Affronte tes <strong>{sessionErrors.length} verbe{sessionErrors.length > 1 ? 's' : ''} manqué{sessionErrors.length > 1 ? 's' : ''}</strong> en mort subite (9s/mot). Réussis la totalité sans faute ({sessionErrors.length}/{sessionErrors.length}) pour valider ton lot immédiatement !
                          </p>
                          <button
                            onClick={handleStartTieBreak}
                            className="mt-3 px-6 py-2.5 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-extrabold text-xs rounded-xl shadow-md transition transform hover:-translate-y-0.5"
                          >
                            ⚡ Lancer le Tie-Break de Sauvetage ➔
                          </button>
                        </div>
                      )}
                    </div>
                  )
                ) : isTieBreakSession ? (
                  validationScore >= sessionWords.length ? (
                    <div>
                      <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Trophy className="w-10 h-10 animate-bounce" />
                      </div>
                      <h2 className="text-3xl font-black text-slate-800">
                        🎉 TIE-BREAK REMPORTÉ !
                      </h2>
                      <p className="text-emerald-700 font-extrabold text-lg mt-1">
                        Lot n°{selectedBatch + 1} Officiellement Sauvé & Validé !
                      </p>
                      <p className="text-slate-500 text-sm mt-2">
                        Tu as relevé le défi sous haute pression ({validationScore}/{sessionWords.length} sans faute). Le lot est certifié et ton exploit est enregistré !
                      </p>
                    </div>
                  ) : (
                    <div>
                      <div className="w-20 h-20 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-10 h-10" />
                      </div>
                      <h2 className="text-2xl font-black text-slate-800">
                        Tie-Break Non Franchi ({validationScore}/{sessionWords.length})
                      </h2>
                      <p className="text-slate-600 text-sm mt-2">
                        Prends un court instant pour revoir les verbes ci-dessous, puis retente l'épreuve complète.
                      </p>
                    </div>
                  )
                ) : isBlacklistSession ? (
                  <div>
                    <div className="w-20 h-20 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Target className="w-10 h-10 animate-bounce" />
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-black text-slate-800">
                      🎉 SESSION BÊTES NOIRES TERMINÉE !
                    </h2>
                    <p className="text-rose-600 font-extrabold text-base sm:text-lg mt-1">
                      {validationScore} verbe{validationScore > 1 ? 's' : ''} maîtrisé{validationScore > 1 ? 's' : ''} et retiré{validationScore > 1 ? 's' : ''} de votre carnet !
                    </p>
                    <p className="text-slate-500 text-sm mt-2">
                      Il vous reste actuellement <strong className="text-slate-800">{profile?.blacklistedVerbs?.length || 0} verbe{profile?.blacklistedVerbs?.length !== 1 ? 's' : ''}</strong> dans votre carnet de bêtes noires.
                    </p>
                  </div>
                ) : (
                  <div>
                    <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Sparkles className="w-8 h-8" />
                    </div>
                    <h2 className="text-2xl font-black text-slate-800">
                      Échauffement Terminé !
                    </h2>
                    <p className="text-slate-600 text-sm mt-2">
                      Vous avez parcouru les 30 tirages d'échauffement. Vous êtes prêt pour la Certification Officielle du Lot !
                    </p>
                  </div>
                )}

                {/* Verbes manqués */}
                {sessionErrors.length > 0 && (
                  <div className="text-left bg-slate-50 p-4 rounded-2xl border border-slate-200">
                    <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase">
                      Verbes à retravailler ({sessionErrors.length}) :
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {sessionErrors.map((w) => (
                        <span
                          key={w}
                          className="bg-red-50 text-red-700 border border-red-200 text-xs font-black px-2.5 py-1 rounded-lg"
                        >
                          {w}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-3 justify-center pt-4">
                  {isBlacklistSession ? (
                    (profile?.blacklistedVerbs?.length || 0) > 0 ? (
                      <button
                        onClick={handleStartBlacklistSession}
                        className="px-6 py-3 bg-gradient-to-r from-rose-600 to-red-600 hover:from-rose-700 hover:to-red-700 text-white rounded-2xl font-bold text-sm shadow transition flex items-center justify-center gap-2"
                      >
                        <RotateCcw className="w-4 h-4" />
                        Purger la suite ({profile?.blacklistedVerbs?.length} restants)
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setActiveTab('training');
                          setScreenMode('selector');
                        }}
                        className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-bold text-sm shadow transition"
                      >
                        Toutes les bêtes noires sont vaincues ! ➔
                      </button>
                    )
                  ) : (isValidationSession && validationScore < CERT_PASS_SCORE) || (isTieBreakSession && validationScore < sessionWords.length) ? (
                    <div className="flex flex-wrap justify-center gap-2">
                      <button onClick={() => void handleStartValidation()} className="rounded-2xl bg-amber-500 px-6 py-3 text-sm font-bold text-white hover:bg-amber-600"><RotateCcw className="mr-1.5 inline h-4 w-4" />Retenter les 30 tirages</button>
                    </div>
                  ) : (
                    <button
                      disabled={isRecordingValidation || (sessionIsChallenge && challengeSaveFailed !== null)}
                      onClick={() => {
                        goToBatch(selectedBatch + 1);
                        setScreenMode('selector');
                      }}
                      className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 disabled:cursor-wait text-white rounded-2xl font-bold text-sm shadow transition"
                    >
                      {isRecordingValidation ? 'Enregistrement du lot…' : 'Passer au Lot suivant →'}
                    </button>
                  )}

                  <button
                    onClick={() => {
                      if (isBlacklistSession) setActiveTab('blacklisted');
                      setScreenMode('selector');
                    }}
                    className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-sm transition"
                  >
                    {isBlacklistSession ? 'Retour au Carnet' : 'Retour aux lots'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Training CAP 125 : les verbes ratés dans les lots du défi */}
        {activeTab === 'cap-training' && (
          myChallenge && profile ? (
            <Cap125Training
              slug={myChallenge.slug}
              cards={myTrainingCards}
              me={myChallenge}
              onBack={() => {
                challengeSyncedSlug.current = '';
                setChallengePractice(false);
                setActiveTab('training');
                setScreenMode('selector');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />
          ) : (
            <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600">Le training est réservé aux inscrits du CAP 125.</p>
          )
        )}

        {/* ============================================================ */}
        {/* ONGLET 2 : ÉVOLUTION DES MEMBRES                             */}
        {/* ============================================================ */}
        {activeTab === 'team' && (
          <div className="space-y-4">
            {/* Les membres d'abord. Grille : Classement & Fil d'Activité en Direct */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Tableau d'Honneur des Membres */}
              <div data-testid="classement" className="lg:col-span-2 self-start bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200 shadow-sm">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="font-extrabold text-slate-900 text-base sm:text-lg flex items-center gap-2">
                      <Award className="w-5 h-5 text-indigo-600" />
                      Tableau d’honneur
                    </h3>
                  </div>
                  <span className="text-xs font-bold text-slate-400">
                    {leaderboard.length} joueur{leaderboard.length > 1 ? 's' : ''}
                  </span>
                </div>

                <div className="overflow-x-auto -mx-1 sm:mx-0">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-slate-100 text-slate-400 text-[10px] sm:text-xs font-bold uppercase">
                        <th className="pb-2.5 sm:pb-3 pl-1 sm:pl-2">Rang</th>
                        <th className="pb-2.5 sm:pb-3">Joueur</th>
                        <th className="pb-2.5 sm:pb-3 text-center" title="Nombre de lots officiellement validés (≥ 30/30 ou tie-break)">Lots</th>
                        <th className="pb-2.5 sm:pb-3 text-center">Verbes</th>
                        <th className="pb-2.5 sm:pb-3 text-right pr-1 sm:pr-2">En cours</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {leaderboard.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-400 text-xs">
                            Aucun joueur enregistré pour le moment. Connectez-vous et validez votre premier lot !
                          </td>
                        </tr>
                      ) : (
                        leaderboard.map((player, idx) => (
                          <tr
                            key={player.slug}
                            className={`hover:bg-slate-50 transition ${
                              player.slug === profile?.slug ? 'bg-emerald-50/50 font-bold' : ''
                            }`}
                          >
                            <td className="py-2 pl-1 sm:pl-2 font-black text-slate-500">
                              {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                            </td>
                            <td className="py-2 font-bold text-slate-800 notranslate" translate="no">
                              {player.displayName}
                              {isPantheonMember(player.validatedBatches) && (
                                <Crown
                                  className="inline w-3.5 h-3.5 ml-1 -mt-0.5 text-amber-500 fill-amber-400"
                                  aria-label="Maître des Verbes (Panthéon)"
                                />
                              )}
                              {player.badges && (
                                <span className="inline-flex items-center gap-0.5 ml-1.5 align-middle">
                                  {player.badges.sniper && (
                                    <span title="Sniper : 3 lots consécutifs 30/30 du 1er coup" className="cursor-help text-xs">🎯</span>
                                  )}
                                  {player.badges.lightning && (
                                    <span title="Éclair : Temps moyen < 4s par verbe" className="cursor-help text-xs">⚡</span>
                                  )}
                                </span>
                              )}
                              {player.slug === profile?.slug && (
                                <span className="ml-1 text-[9px] bg-emerald-100 text-emerald-800 px-1.5 py-0.2 rounded-full font-bold">
                                  Moi
                                </span>
                              )}
                            </td>
                            <td className="py-2 text-center font-black text-indigo-600">
                              {player.completedBatches || 0}
                            </td>
                            <td className="py-2 text-center font-black text-emerald-600">
                              {countVerbsInBatches(player.validatedBatches)}
                            </td>
                            <td className="py-2 text-right pr-1 sm:pr-2 text-[11px] sm:text-xs font-semibold text-slate-500">
                              Lot {(player.currentBatch || 0) + 1}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {/* Légende des Badges de Prestige */}
                <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-slate-500">
                  <span className="font-extrabold uppercase text-slate-700 tracking-wide">Badges de Prestige :</span>
                  <span className="inline-flex items-center gap-1">
                    <span className="text-sm">🎯</span> <strong>Sniper</strong> (3 lots 30/30 d'affilée)
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="text-sm">⚡</span> <strong>Éclair</strong> (&lt; 4s/mot en moyenne)
                  </span>
                </div>
              </div>

              {/* Fil d'Activité en Direct */}
              <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-6 border border-slate-200 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-4">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                      Activité du Club en Direct
                    </h3>
                  </div>

                  <div className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1">
                    {clubActivities.length === 0 ? (
                      <div className="text-center py-12 text-slate-400 text-xs">
                        Le flux d'activité s'animera dès les premières validations de lots.
                      </div>
                    ) : (
                      clubActivities.slice(0, 20).map((act, i) => (
                        <div
                          key={act.id || i}
                          className="p-2.5 sm:p-3 bg-slate-50 rounded-xl sm:rounded-2xl border border-slate-100 flex items-start gap-2.5 text-xs"
                        >
                          <div className="w-6 h-6 sm:w-7 sm:h-7 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0 font-bold text-xs">
                            ✓
                          </div>
                          <div>
                            <p className="text-slate-800 leading-snug">
                              <strong translate="no" className="notranslate">{act.player}</strong> a validé le{' '}
                              <strong className="text-emerald-700">
                                {act.challenge ? 'Lot challenge #' : 'Lot #'}
                                {act.batchNumber}
                              </strong>
                              {act.score && ` (${act.score})`} !
                              {act.challenge && <span className="ml-1" title="Challenge 125">🏆</span>}
                            </p>
                            <span className="text-[10px] text-slate-400 mt-0.5 block">
                              {formatActivityTime(act.timestamp)}
                            </span>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Citation Motivante */}
                <div className="mt-4 pt-4 border-t border-slate-100 text-xs text-slate-500 italic">
                  « Le secret de la victoire réside dans le travail quotidien d'équipe. » — Club Faizers
                </div>
              </div>
            </div>

            <AvancementTraining
              cle="verbes"
              noms={Object.fromEntries(leaderboard.map((p) => [p.slug, p.displayName]))}
              moi={profile?.slug}
              ton="emerald"
              onOuvrir={() => setActiveTab('plateau')}
            />

            {/* Cette semaine au club (calculé depuis le fil d'activité) */}
            <WeeklyClubPanel
              events={clubActivities}
              membersCount={leaderboard.length}
              myName={profile?.displayName}
              onStartTraining={() => {
                setActiveTab('training');
                setScreenMode('selector');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            />

            {challenge.loaded && !challengeClosed && (challenge.rows.length > 0 || !challenge.winner) && (
              <ChallengeBoard
                rows={challenge.rows}
                winner={challenge.winner}
                followerDeadline={challenge.followerDeadline}
                mySlug={profile?.slug}
                onJoin={requestChallengeJoin}
              />
            )}

            <JaugeClub
              conquis={clubTotalConqueredVerbs}
              total={MASTER_TIER_VERBS}
              unite="verbes"
              detail="Verbes du programme Maître Club validés par au moins un joueur."
              bonus={clubEliteConqueredVerbs > 0 ? `+ ${clubEliteConqueredVerbs} verbes du Panthéon.` : undefined}
              couleur="bg-emerald-600"
            />

            <Link
              to="/challenges"
              className="flex min-h-11 items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-800 hover:border-emerald-300"
            >
              Palmarès des défis du club
              <ChevronRight className="w-4 h-4 text-slate-500" />
            </Link>
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET : LE CARNET DES BÊTES NOIRES (VERBES MAUDITS)         */}
        {/* ============================================================ */}
        {activeTab === 'blacklisted' && (
          <div className="space-y-6">
            {/* Bannière Header Bêtes Noires */}
            <div className="bg-gradient-to-br from-slate-900 via-rose-950 to-slate-900 text-white rounded-3xl p-6 sm:p-8 shadow-xl border border-rose-800/40 relative overflow-hidden">
              <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />

              <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <span className="text-[10px] font-black uppercase tracking-widest bg-rose-500/20 text-rose-300 border border-rose-500/30 px-2.5 py-0.5 rounded-full flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5" /> Entraînement Ciblé
                    </span>
                    <span className="text-xs font-bold text-rose-200">
                      {profile?.blacklistedVerbs?.length || 0} bête{(profile?.blacklistedVerbs?.length || 0) > 1 ? 's' : ''} noire{(profile?.blacklistedVerbs?.length || 0) > 1 ? 's' : ''}
                    </span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    Le Carnet des Bêtes Noires
                  </h2>
                  <p className="text-rose-100/80 text-xs sm:text-sm mt-1 max-w-xl leading-relaxed">
                    Les verbes ratés lors de vos certifications et tie-breaks sont compilés ici. Lancez des sessions express de révision : chaque mot trouvé est immédiatement purgé de votre carnet !
                  </p>
                </div>

                {(profile?.blacklistedVerbs?.length || 0) > 0 && (
                  <button
                    onClick={handleStartBlacklistSession}
                    className="w-full sm:w-auto px-6 py-3.5 bg-gradient-to-r from-rose-500 to-red-600 hover:from-rose-600 hover:to-red-700 text-white font-black text-xs sm:text-sm rounded-2xl shadow-xl transition flex items-center justify-center gap-2 transform hover:-translate-y-0.5 shrink-0"
                  >
                    <Play className="w-4 h-4 fill-white shrink-0" />
                    <span>Lancer la Session Express ({Math.min(20, profile?.blacklistedVerbs?.length || 0)} verbes)</span>
                  </button>
                )}
              </div>
            </div>

            {/* Barre de Recherche dans les Bêtes Noires */}
            <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={blacklistSearchQuery}
                  onChange={(e) => setBlacklistSearchQuery(e.target.value)}
                  placeholder="Rechercher parmi vos bêtes noires (verbe, définition...)"
                  className="w-full pl-9 pr-4 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-rose-500 focus:bg-white transition"
                />
              </div>
              <div className="text-xs text-slate-500 font-semibold text-right shrink-0">
                {filteredBlacklist.length} affiché{filteredBlacklist.length > 1 ? 's' : ''} sur {profile?.blacklistedVerbs?.length || 0}
              </div>
            </div>

            {/* Liste des verbes maudits */}
            {filteredBlacklist.length === 0 ? (
              <div className="bg-white rounded-3xl p-10 sm:p-14 text-center border border-slate-200 shadow-sm">
                <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-3.5">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <h3 className="font-black text-slate-800 text-lg sm:text-xl">
                  {(profile?.blacklistedVerbs?.length || 0) === 0 ? 'Aucune bête noire au carnet !' : 'Aucun résultat trouvé'}
                </h3>
                <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-md mx-auto">
                  {(profile?.blacklistedVerbs?.length || 0) === 0
                    ? 'Impressionnant ! Tous les verbes affrontés ont été validés. Si vous manquez un mot lors d\'un prochain lot, il sera consigné ici automatiquement.'
                    : 'Aucune bête noire ne correspond à votre recherche.'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-3.5">
                {filteredBlacklist.map((verb) => {
                  const info = WORD_MAP[verb] || { details: '' };
                  const rack = getAnagramRack(verb);
                  return (
                    <div
                      key={verb}
                      className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm hover:border-rose-300 transition flex items-start justify-between gap-3 group"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
                          <span translate="no" className="notranslate font-black text-base sm:text-lg text-slate-900 tracking-wide">
                            {verb}
                          </span>
                          <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                            {verb.length}L
                          </span>
                          <span translate="no" className="notranslate text-[10px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded">
                            {rack}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600">
                          <VerbInfo word={verb} details={info.details} clampDefinition={true} />
                        </div>
                      </div>
                      <button
                        onClick={() => handleRemoveFromBlacklist(verb)}
                        title="Retirer ce verbe du carnet"
                        className="p-2 text-slate-300 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition shrink-0 group-hover:text-slate-400"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 4 : GUIDE DES MARQUES                                 */}
        {/* ============================================================ */}
        {activeTab === 'guide' && <VerbGuidePanel onOpenVerb={openVerbInCodex} />}

        {/* ============================================================ */}
        {/* ONGLET 3 : CODEX (palier Maître Club + Panthéon bonus)      */}
        {/* ============================================================ */}
        {activeTab === 'codex' && (
          <div className="space-y-3">
            {/* Choix du palier */}
            {HAS_ELITE_TIER && (
              <div className="grid grid-cols-2 gap-2 p-1 bg-white border border-slate-200 rounded-2xl shadow-sm">
                <button
                  onClick={() => setCodexTier('master')}
                  className={`min-w-0 px-2 sm:px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                    codexTier === 'master' ? 'bg-emerald-600 text-white shadow' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <BookOpen className="w-4 h-4 shrink-0" />
                  <span className="truncate">Maître Club</span>
                  <span className={`text-[10px] font-semibold ${codexTier === 'master' ? 'text-emerald-100' : 'text-slate-400'}`}>
                    {MASTER_TIER_VERBS.toLocaleString('fr-FR')}
                  </span>
                </button>
                <button
                  onClick={() => setCodexTier('elite')}
                  className={`min-w-0 px-2 sm:px-3 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition flex items-center justify-center gap-1.5 ${
                    codexTier === 'elite' ? 'bg-slate-900 text-amber-200 shadow' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Crown className={`w-4 h-4 shrink-0 ${codexTier === 'elite' ? 'fill-amber-300 text-amber-300' : 'text-amber-500'}`} />
                  <span className="truncate">Panthéon</span>
                  <span className={`text-[10px] font-semibold ${codexTier === 'elite' ? 'text-amber-300/80' : 'text-slate-400'}`}>
                    +{ELITE_TIER_VERBS.toLocaleString('fr-FR')}
                  </span>
                </button>
              </div>
            )}

            {/* Moteur de Recherche & Filtres */}
            <div className="bg-white rounded-2xl p-3 sm:p-4 border border-slate-200 grid grid-cols-[1fr_auto] gap-2">
              <div className="relative min-w-0">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Un verbe ou un sens"
                  aria-label="Rechercher un verbe ou un sens"
                  className="w-full pl-10 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold focus:outline-none focus:border-emerald-500 focus:bg-white transition"
                />
              </div>
              <select
                aria-label="Longueur des verbes"
                value={String(lengthFilter)}
                onChange={(e) => setLengthFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 focus:border-emerald-500 focus:outline-none"
              >
                <option value="all">Longueur</option>
                {[4, 5, 6, 7, 8, 9].map((len) => <option key={len} value={len}>{len} lettres</option>)}
              </select>
            </div>

            <p className="px-1 text-xs text-slate-600">
              <strong>{filteredVerbs.length.toLocaleString('fr-FR')}</strong> verbe{filteredVerbs.length > 1 ? 's' : ''}.{' '}
              ←D : une lettre devant. →S : une lettre derrière. <span className="text-rose-700">✗A</span> : futur refusé.{' '}
              <button type="button" onClick={openGuide} className="font-bold text-emerald-700 underline">Toutes les marques</button>
            </p>

            {filteredVerbs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">Aucun verbe ne correspond.</div>
            ) : (
              <div className="club-longs">
                <CodexVerbes key={`${codexTier}|${searchQuery}|${lengthFilter}`} verbes={filteredVerbs} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default ClubVerbsPage;
