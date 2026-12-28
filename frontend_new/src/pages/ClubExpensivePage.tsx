import React, { useState, useEffect, useRef, useMemo, Suspense, lazy } from 'react';
import { Link } from 'react-router-dom';
import { MOT_TROUVE_MS } from '../services/tempsDeLecture';
import { motion, AnimatePresence } from 'framer-motion';
import confetti from 'canvas-confetti';
import {
  Diamond,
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
  Crown,
  Target,
  Trash2,
  Bookmark,
  BookmarkCheck,
  Swords,
  ChevronRight,
} from 'lucide-react';
import {
  EXPENSIVE_WORDS_DB,
  EXPENSIVE_LETTERS,
  LETTER_POINTS,
  getAnagramRack,
  normalizeStr,
  type ExpensiveLetter,
} from '../data/expensiveWordsDb';
import { LOT_DES_COURANTS, PROGRAMMES, lettresPosees, resteAuChevalet, type CleProgramme, type FicheClub } from '../data/programmesClub';
import { ClassementCourts, GuideScrabbles, LettresPosees, MotScrabble, TirageCard } from '../components/Scrabbles/ScrabblesUi';
import {
  type PlayerExpensiveProfile,
  type ExpensiveActivityEvent,
  type ActiveSessionData,
} from '../services/firebaseExpensiveService';
import { noterTirage } from '../services/statsJoueur';
import { noterCarnet, noterEntreeBetes, noterPassage, noterSortieBetes } from '../services/journalErreurs';
import { addXP as addXPToDb, updateStreak } from '../services/learningStore';
import { JaugeClub, useHautDePage } from '../components/Club/JaugeClub';
import { DefinitionCourte } from '../components/Scrabbles/DefinitionCourte';
import { CodexFiches } from '../components/Codex/CodexDense';
import { ActionsDuLot, EnteteCodexLot } from '../components/Club/PageLot';
import { useLotDuClub } from '../hooks/useLotDuClub';
import { AvancementTraining } from '../components/Club/AvancementTraining';
import { retenirOnglet, surLeTraining } from '../services/trainingSession';
import { VerbRack } from '../components/Verbs/VerbRack';
import { VerbAnswerInput } from '../components/Verbs/VerbAnswerInput';
import { playCeremony } from '../utils/ceremonySound';
import { feedbackSoundEnabled, registerSoundContext } from '../utils/verbFeedbackSound';

type TabMode = 'training' | 'team' | 'blacklisted' | 'codex' | 'guide' | 'plateau';

// Le plateau du Training ne se telecharge qu'a l'ouverture de son onglet
const TrainingPage = lazy(() => import('./TrainingPage'));
const MODE_DU_PROGRAMME = { cheres: 'cheres', sept: 'libre', longs: 'longs', courts: 'courts' } as const;
type ScreenMode = 'selector' | 'quiz' | 'summary';

const CERT_PASS_SCORE = 30;
const TIE_BREAK_MIN_SCORE = 27;
const TIE_BREAK_SECONDS = 9;

function playChime(type: 'correct' | 'wrong' | 'victory' | 'unlock' | 'fanfare') {
  try {
    if (!feedbackSoundEnabled()) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    registerSoundContext(ctx);
    if (type === 'unlock' || type === 'fanfare') {
      playCeremony(ctx, type);
      return;
    }
    const now = ctx.currentTime;
    if (type === 'correct') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(587.33, now);
      o.frequency.exponentialRampToValueAtTime(880, now + 0.12);
      g.gain.setValueAtTime(0.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now);
      o.stop(now + 0.19);
    } else if (type === 'wrong') {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(220, now);
      o.frequency.linearRampToValueAtTime(160, now + 0.16);
      g.gain.setValueAtTime(0.1, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      o.connect(g);
      g.connect(ctx.destination);
      o.start(now);
      o.stop(now + 0.19);
    } else if (type === 'victory') {
      [523.25, 659.25, 783.99, 1046.5].forEach((freq, idx) => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(freq, now + idx * 0.1);
        g.gain.setValueAtTime(0.11, now + idx * 0.1);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.3);
        o.connect(g);
        g.connect(ctx.destination);
        o.start(now + idx * 0.1);
        o.stop(now + idx * 0.1 + 0.31);
      });
    }
    setTimeout(() => void ctx.close().catch(() => undefined), 1000);
  } catch {
    // Audio non critique
  }
}

/** Fiche mot réutilisable, au même format compact et propre que Verbes Club */
const WordRowCard: React.FC<{
  entry: FicheClub;
  isBookmarked: boolean;
  onToggleBookmark: (word: string) => void;
  validated?: boolean;
}> = (props) => (props.entry.mots ? <TirageCard {...props} /> : <MotCard {...props} />);

const MotCard: React.FC<React.ComponentProps<typeof WordRowCard>> = ({
  entry,
  isBookmarked,
  onToggleBookmark,
  validated,
}) => {
  const pluralTag = entry.backHooks.includes('S')
    ? '+S'
    : entry.backHooks.includes('X')
    ? '+X'
    : entry.invariable
    ? 'inv.'
    : null;

  return (
    <div
      className={`p-2.5 sm:p-3 rounded-xl border transition flex flex-col justify-start ${
        validated
          ? 'bg-emerald-50/50 border-emerald-200'
          : 'bg-slate-50 hover:bg-club-50/60 border-slate-200/80 hover:border-club-200'
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <span
            translate="no"
            className="notranslate font-black text-slate-800 tracking-wide text-sm sm:text-base"
          >
            {entry.word}
          </span>
          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-club-100 text-club-800">
            {entry.points} pts
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {pluralTag && (
            <span
              className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                pluralTag === 'inv.'
                  ? 'bg-slate-200/80 text-slate-600'
                  : 'bg-emerald-100 text-emerald-800'
              }`}
            >
              {pluralTag}
            </span>
          )}
          <span className="bg-slate-200/70 text-slate-700 text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded">
            {entry.length}L
          </span>
          <button
            type="button"
            onClick={() => onToggleBookmark(entry.word)}
            title={isBookmarked ? 'Retirer des Bêtes Noires' : 'Garder en Bête Noire'}
            aria-label={isBookmarked ? `Retirer ${entry.word}` : `Garder ${entry.word}`}
            className={`p-1 rounded-md transition ${
              isBookmarked ? 'text-rose-600' : 'text-slate-300 hover:text-rose-500'
            }`}
          >
            {isBookmarked ? (
              <BookmarkCheck className="w-3.5 h-3.5 fill-rose-500" />
            ) : (
              <Bookmark className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
        {entry.frontHooks && (
          <span>
            ← <strong className="font-mono text-indigo-700 font-bold">{entry.frontHooks}</strong>
          </span>
        )}
        {entry.backHooks && (
          <span>
            → <strong className="font-mono text-emerald-700 font-bold">{entry.backHooks}</strong>
          </span>
        )}
        {!entry.frontHooks && !entry.backHooks && (
          <span className="text-slate-400 italic">sans rallonge 1L</span>
        )}
      </div>
      <DefinitionCourte mot={entry.word} className="mt-1 text-xs text-slate-600" />
    </div>
  );
};

/**
 * La page d'un programme du club : Lettres Chères, 4 et 5 lettres, scrabbles de 7, scrabbles de 8 et +.
 * `cle` fixe le programme pour toute la vie du composant (App le remonte via `key`).
 */
export const ClubExpensivePage: React.FC<{ cle?: CleProgramme }> = ({ cle = 'cheres' }) => {
  const programme = PROGRAMMES[cle];
  const T = programme.textes;
  const service = programme.service;
  const cheres = cle === 'cheres';
  const courts = cle === 'courts';
  const scrabbles = !cheres && !courts;
  const DRAW_SECONDS = programme.secondes;
  const secondesPour = (word?: string) =>
    DRAW_SECONDS + (programme.secondesParMot ?? 0) * Math.max(0, (word ? programme.solutions(word).length : 1) - 1);
  const MASTER_TIER_WORDS = programme.fichesMaitre;
  const MASTER_TIER_BATCHES = programme.lotsMaitre;
  const ELITE_TIER_WORDS = programme.fichesElite;
  const ELITE_TIER_BATCHES = programme.lotsElite;
  const TOTAL_BATCHES = MASTER_TIER_BATCHES + ELITE_TIER_BATCHES;
  const HAS_ELITE_TIER = ELITE_TIER_BATCHES > 0;
  const getExpensiveBatchWords = programme.lot;
  const isEliteBatch = (i: number) => i >= MASTER_TIER_BATCHES;
  const countMasterValidated = (lots?: number[]) =>
    (lots || []).filter((b) => b >= 1 && b <= MASTER_TIER_BATCHES).length;
  const computePantheonUnlocked = (lots?: number[]) => countMasterValidated(lots) >= MASTER_TIER_BATCHES;
  const clampBatchIndex = (target: number, unlocked: boolean) =>
    Math.max(0, Math.min((unlocked ? TOTAL_BATCHES : MASTER_TIER_BATCHES) - 1, target));
  const unites = (n: number) => `${T.unite}${n > 1 ? 's' : ''}`;

  // Identité partagée avec Verbes Club
  const [playerName, setPlayerName] = useState<string>(
    () => localStorage.getItem('faizers_verb_user') || ''
  );
  const [tempNameInput, setTempNameInput] = useState<string>('');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [profile, setProfile] = useState<PlayerExpensiveProfile | null>(null);

  // Navigation
  const [activeTab, setActiveTab] = useState<TabMode>(() => (surLeTraining(cle) ? 'plateau' : 'training'));
  useEffect(() => retenirOnglet(cle, activeTab), [cle, activeTab]);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  // ?vue=plateau (onglet Training), ?vue=codex&lot=4 (les mots d'un lot)
  const { codexLot, ouvrirCodexDuLot, ouvrirPlateauDuLot, choisirOnglet, retourAuLot } = useLotDuClub<TabMode>(setActiveTab);
  const [lotDeplie, setLotDeplie] = useState(false);
  const racine = useHautDePage(activeTab);
  const [screenMode, setScreenMode] = useState<ScreenMode>('selector');
  const [selectedBatch, setSelectedBatch] = useState<number>(0);

  // Quiz & Certification
  const [sessionWords, setSessionWords] = useState<string[]>([]);
  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [userInput, setUserInput] = useState<string>('');
  const [timeLeft, setTimeLeft] = useState<number>(DRAW_SECONDS);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [awayPaused, setAwayPaused] = useState<boolean>(false);
  const [showSolution, setShowSolution] = useState<boolean>(false);
  const [sessionErrors, setSessionErrors] = useState<string[]>([]);
  const [validationScore, setValidationScore] = useState<number>(0);
  const [foundSolutions, setFoundSolutions] = useState<string[]>([]);
  const [isTieBreakSession, setIsTieBreakSession] = useState<boolean>(false);
  const [isBlacklistSession, setIsBlacklistSession] = useState<boolean>(false);
  const [isRecordingValidation, setIsRecordingValidation] = useState<boolean>(false);
  const [badgeToast, setBadgeToast] = useState<{ title: string; icon: string; desc: string } | null>(
    null
  );
  const [pantheonHint, setPantheonHint] = useState<number>(0);

  // Données club temps réel
  const [leaderboard, setLeaderboard] = useState<PlayerExpensiveProfile[]>([]);
  const [activities, setActivities] = useState<ExpensiveActivityEvent[]>([]);

  // Filtres Codex
  const [codexSearch, setCodexSearch] = useState<string>('');
  const [codexLetter, setCodexLetter] = useState<'ALL' | ExpensiveLetter>('ALL');
  const [codexLength, setCodexLength] = useState<number | 'ALL'>('ALL');
  const [codexStatus, setCodexStatus] = useState<'ALL' | 'VALIDATED' | 'TODO' | 'BLACKLIST'>('ALL');

  // Refs
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoAdvanceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const solutionPanelRef = useRef<HTMLDivElement | null>(null);
  const wordStartTimeRef = useRef<number>(Date.now());
  const wrongInputsRef = useRef<number>(0);
  /** Le tirage en cours : mots faux tapes, et l'instant de la premiere frappe. */
  const hesitationsRef = useRef<{ faux: string[]; premiere: number }>({ faux: [], premiere: 0 });
  const totalTimeSpentRef = useRef<number>(0);
  const drawResolvedRef = useRef<boolean>(false);
  const pantheonHintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Chargement du profil
  useEffect(() => {
    const trimmed = playerName.trim();
    if (!trimmed) {
      // Le Training se joue sans compte : pas de fenetre de pseudo en y arrivant
      if (activeTabRef.current !== 'plateau') setIsAuthModalOpen(true);
      setProfile(null);
      return;
    }
    const slug = service.slugify(trimmed);
    void service.loadOrCreateProfile(slug, trimmed).then((loaded) => {
      if (loaded) {
        setProfile(loaded);
        const unlocked = computePantheonUnlocked(loaded.validatedBatches);
        const active = loaded.activeSession;
        const target =
          active && typeof active.batchIndex === 'number' && active.currentIndex < 30
            ? active.batchIndex
            : loaded.currentBatch || 0;
        setSelectedBatch(clampBatchIndex(target, unlocked));
      } else {
        setIsAuthModalOpen(true);
      }
    });
  }, [playerName]);

  // Abonnements temps réel Club
  useEffect(() => {
    const unsubLb = service.subscribeToLeaderboard(setLeaderboard);
    const unsubAct = service.subscribeToActivity(setActivities);
    return () => {
      unsubLb();
      unsubAct();
    };
  }, []);

  // Pause automatique dès que la page perd le focus
  useEffect(() => {
    if (screenMode !== 'quiz') return;
    const pauseAway = () => {
      if (document.hidden || !document.hasFocus()) {
        setAwayPaused(true);
        if (autoAdvanceRef.current) {
          clearTimeout(autoAdvanceRef.current);
          autoAdvanceRef.current = null;
        }
      }
    };
    document.addEventListener('visibilitychange', pauseAway);
    window.addEventListener('blur', pauseAway);
    return () => {
      document.removeEventListener('visibilitychange', pauseAway);
      window.removeEventListener('blur', pauseAway);
    };
  }, [screenMode]);

  // Nettoyage des timers au démontage
  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (autoAdvanceRef.current) clearTimeout(autoAdvanceRef.current);
    };
  }, []);

  // Défilement fluide de la solution sur mobile
  useEffect(() => {
    if (!showSolution) return;
    const t = setTimeout(() => {
      solutionPanelRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, 250);
    return () => clearTimeout(t);
  }, [showSolution]);

  // Raccourci touche Entrée pour passer au tirage suivant
  useEffect(() => {
    if (!showSolution) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      setIsPaused(false);
      advanceTurn(validationScore, sessionErrors);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Progression dérivée
  const progressValidated = useMemo(() => profile?.validatedBatches || [], [profile]);
  const progressCurrentBatch = profile?.currentBatch || 0;
  const progressSession = profile?.activeSession || null;
  const masterValidatedCount = countMasterValidated(progressValidated);
  const isPantheonUnlocked = computePantheonUnlocked(progressValidated);
  const inPantheon = isEliteBatch(selectedBatch);
  const masterProgressPct = Math.min(100, (masterValidatedCount / MASTER_TIER_BATCHES) * 100);
  const eliteValidatedCount = progressValidated.filter((b) => b > MASTER_TIER_BATCHES).length;
  const blacklistSet = useMemo(() => new Set(profile?.blacklistedVerbs || []), [profile]);

  const currentBatchWords = useMemo(() => getExpensiveBatchWords(selectedBatch), [selectedBatch]);

  // Ensemble des mots validés par le joueur courant
  const myValidatedWordsSet = useMemo(() => {
    const set = new Set<string>();
    for (const batchNum of progressValidated) {
      for (const w of getExpensiveBatchWords(batchNum - 1)) set.add(w.word);
    }
    return set;
  }, [progressValidated]);

  // Jauge collective du club
  const { clubMasterConquered, clubEliteConquered } = useMemo(() => {
    const masterSet = new Set<string>();
    const eliteSet = new Set<string>();
    for (const member of leaderboard) {
      for (const batchNum of member.validatedBatches || []) {
        const isElite = batchNum > MASTER_TIER_BATCHES;
        for (const entry of getExpensiveBatchWords(batchNum - 1)) {
          if (isElite) eliteSet.add(entry.word);
          else masterSet.add(entry.word);
        }
      }
    }
    return { clubMasterConquered: masterSet.size, clubEliteConquered: eliteSet.size };
  }, [leaderboard]);

  // Compteurs par lettre chère pour le Codex
  const letterCounts = useMemo(() => {
    const counts: Record<ExpensiveLetter, number> = { J: 0, K: 0, Q: 0, W: 0, X: 0, Y: 0, Z: 0 };
    for (const e of EXPENSIVE_WORDS_DB) {
      for (const ch of EXPENSIVE_LETTERS) {
        if (e.letters.includes(ch)) counts[ch] += 1;
      }
    }
    return counts;
  }, []);

  // Liste des mots avec Q sans U pour le Guide
  const qWithoutU = useMemo(
    () => EXPENSIVE_WORDS_DB.filter((e) => e.word.includes('Q') && !e.word.includes('U')),
    []
  );

  // Les 7 incontournables de 2 lettres pour le Guide
  const twoLetterWords = useMemo(() => EXPENSIVE_WORDS_DB.filter((e) => e.length === 2), []);

  // Résultats filtrés du Codex
  const filteredCodex = useMemo(() => {
    const q = normalizeStr(codexSearch.trim());
    const qRack = q.length >= 2 ? q.split('').sort().join('') : '';
    return programme.fiches.filter((entry) => {
      if (codexLetter !== 'ALL' && !entry.letters.includes(codexLetter)) return false;
      if (codexLength !== 'ALL' && entry.length !== codexLength) return false;
      if (codexStatus === 'VALIDATED' && !myValidatedWordsSet.has(entry.word)) return false;
      if (codexStatus === 'TODO' && myValidatedWordsSet.has(entry.word)) return false;
      if (codexStatus === 'BLACKLIST' && !blacklistSet.has(entry.word)) return false;
      if (q) {
        const matchWord = (entry.mots ?? [entry.word]).some((m) => m.includes(q));
        const matchRack = qRack !== '' && getAnagramRack(entry.word) === qRack;
        if (!matchWord && !matchRack) return false;
      }
      return true;
    }).sort((a, b) => (courts ? a.length - b.length : 0));
  }, [courts, programme, codexSearch, codexLetter, codexLength, codexStatus, myValidatedWordsSet, blacklistSet]);

  // Verrou séquentiel des lots
  const isBatchUnlocked = (target: number) => {
    if (!profile || target <= 0) return true;
    return (
      target <= progressCurrentBatch ||
      progressValidated.includes(target) ||
      progressValidated.includes(target + 1)
    );
  };

  const triggerPantheonHint = () => {
    setPantheonHint((n) => n + 1);
    if (pantheonHintTimer.current) clearTimeout(pantheonHintTimer.current);
    pantheonHintTimer.current = setTimeout(() => setPantheonHint(0), 4500);
  };

  const goToBatch = (target: number) => {
    if (isEliteBatch(target) && !isPantheonUnlocked) {
      triggerPantheonHint();
      setSelectedBatch(clampBatchIndex(target, false));
      return;
    }
    if (!isBatchUnlocked(target)) return;
    setSelectedBatch(clampBatchIndex(target, isPantheonUnlocked));
  };

  // Authentification club partagée
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tempNameInput.trim().toUpperCase();
    if (!cleaned) return;
    localStorage.setItem('faizers_verb_user', cleaned);
    setPlayerName(cleaned);
    setTempNameInput('');
    setIsAuthModalOpen(false);
  };

  // Gestion Bêtes Noires
  const handleToggleBlacklist = async (word: string) => {
    if (!profile) return;
    const current = profile.blacklistedVerbs || [];
    const next = current.includes(word) ? current.filter((w) => w !== word) : [...current, word];
    setProfile({ ...profile, blacklistedVerbs: next });
    void noterCarnet(profile.slug, cle, current, next);
    await service.updateBlacklistedWords(profile.slug, next);
  };

  const handleRemoveFromBlacklist = async (word: string) => {
    if (!profile) return;
    const next = (profile.blacklistedVerbs || []).filter((w) => w !== word);
    setProfile({ ...profile, blacklistedVerbs: next });
    void noterSortieBetes(profile.slug, cle, [word]);
    await service.updateBlacklistedWords(profile.slug, next);
  };

  // Sauvegarde session active
  const persistActiveSession = (slug: string, session: ActiveSessionData | null) => {
    void service.saveActiveSession(slug, session);
    setProfile((prev) => (prev ? { ...prev, activeSession: session } : null));
  };

  // Tirage courant et solutions attendues
  const currentWord = sessionWords[currentIndex] || '';
  const currentRack = useMemo(() => (currentWord ? getAnagramRack(currentWord) : ''), [currentWord]);
  // Scrabbles de 8 et + : ce qui est déjà sur la grille, retiré au sort à chaque tirage
  const currentFiche = programme.fiche(currentWord);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const posees = useMemo(() => lettresPosees(currentFiche), [currentFiche, currentIndex, sessionWords]);
  const currentExpectedSolutions = useMemo(
    () => (currentWord ? programme.solutions(currentWord) : []),
    [currentWord, programme]
  );

  // Démarrage Certification 30/30
  const handleStartValidation = (batchIndex = selectedBatch) => {
    if (isEliteBatch(batchIndex) && !isPantheonUnlocked) {
      triggerPantheonHint();
      return;
    }
    if (!isBatchUnlocked(batchIndex)) return;
    const words = getExpensiveBatchWords(batchIndex).map((w) => w.word);
    const shuffled = [...words].sort(() => Math.random() - 0.5);
    setSelectedBatch(batchIndex);
    setSessionWords(shuffled);
    setCurrentIndex(0);
    setSessionErrors([]);
    setValidationScore(0);
    setFoundSolutions([]);
    setIsTieBreakSession(false);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(secondesPour(shuffled[0]));
    setIsPaused(false);
    setAwayPaused(false);
    setUserInput('');
    drawResolvedRef.current = false;
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    hesitationsRef.current = { faux: [], premiere: 0 };
    totalTimeSpentRef.current = 0;
    setActiveTab('training');
    setScreenMode('quiz');

    if (profile) {
      persistActiveSession(profile.slug, {
        batchIndex,
        currentIndex: 0,
        sessionWords: shuffled,
        validationScore: 0,
        sessionErrors: [],
        lastSaved: Date.now(),
      });
    }
  };

  /** Les ratés entrent au carnet des Bêtes Noires (sans doublon), tout de suite : un lot quitté en route les garde. */
  const garderRates = async (mots: string[]) => {
    if (!profile || mots.length === 0) return;
    void noterEntreeBetes(profile.slug, cle, mots);
    const carnet = await service.addToBlacklist(profile.slug, mots);
    if (carnet.length > 0) setProfile((prev) => (prev ? { ...prev, blacklistedVerbs: carnet } : null));
  };

  // Reprise de session
  const handleResumeSession = () => {
    if (!progressSession) return;
    void garderRates(progressSession.sessionErrors || []);
    setSelectedBatch(progressSession.batchIndex);
    setSessionWords(progressSession.sessionWords);
    setCurrentIndex(progressSession.currentIndex);
    setValidationScore(progressSession.validationScore);
    setSessionErrors(progressSession.sessionErrors || []);
    setFoundSolutions([]);
    setIsTieBreakSession(false);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(secondesPour(progressSession.sessionWords[progressSession.currentIndex]));
    setIsPaused(false);
    setAwayPaused(false);
    setUserInput('');
    drawResolvedRef.current = false;
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    hesitationsRef.current = { faux: [], premiere: 0 };
    totalTimeSpentRef.current = 0;
    setScreenMode('quiz');
  };

  const handleRestartSession = () => {
    if (profile) persistActiveSession(profile.slug, null);
    handleStartValidation(selectedBatch);
  };

  // Démarrage du tie-break de sauvetage (27 à 29/30)
  const handleStartTieBreak = () => {
    if (!sessionErrors.length) return;
    const words = [...sessionErrors].sort(() => Math.random() - 0.5);
    setSessionWords(words);
    setCurrentIndex(0);
    setValidationScore(0);
    setSessionErrors([]);
    setFoundSolutions([]);
    setIsTieBreakSession(true);
    setIsBlacklistSession(false);
    setShowSolution(false);
    setTimeLeft(TIE_BREAK_SECONDS);
    setIsPaused(false);
    setAwayPaused(false);
    setUserInput('');
    drawResolvedRef.current = false;
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    hesitationsRef.current = { faux: [], premiere: 0 };
    setScreenMode('quiz');
  };

  // Session Express Bêtes Noires
  const handleStartBlacklistSession = () => {
    const words = profile?.blacklistedVerbs || [];
    if (!words.length) return;
    const shuffled = [...words].sort(() => Math.random() - 0.5);
    setSessionWords(shuffled);
    setCurrentIndex(0);
    setValidationScore(0);
    setSessionErrors([]);
    setFoundSolutions([]);
    setIsTieBreakSession(false);
    setIsBlacklistSession(true);
    setShowSolution(false);
    setTimeLeft(secondesPour(shuffled[0]));
    setIsPaused(false);
    setAwayPaused(false);
    setUserInput('');
    drawResolvedRef.current = false;
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    hesitationsRef.current = { faux: [], premiere: 0 };
    setActiveTab('training');
    setScreenMode('quiz');
  };

  // Finalisation de la session
  const finalizeSession = async (finalScore: number, finalErrors: string[]) => {
    setScreenMode('summary');
    if (timerRef.current) clearInterval(timerRef.current);
    if (autoAdvanceRef.current) clearTimeout(autoAdvanceRef.current);

    if (profile && !isTieBreakSession && !isBlacklistSession) {
      persistActiveSession(profile.slug, null);
    }

    // Deja fait a chaque raté ; repris ici si la connexion avait manqué
    if (!isBlacklistSession) await garderRates(finalErrors);

    if (isBlacklistSession) {
      if (finalScore > 0) playChime('victory');
      return;
    }

    const isSuccess = isTieBreakSession
      ? finalScore >= sessionWords.length
      : finalScore >= CERT_PASS_SCORE;

    if (isSuccess && profile) {
      playChime('victory');
      try {
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      } catch {
        /* ignore */
      }

      const currentBadges = { ...(profile.badges || {}) };
      let newBadge: { title: string; icon: string; desc: string } | null = null;

      if (!isTieBreakSession && finalScore === 30) {
        const avgTime = totalTimeSpentRef.current / 30;
        if (avgTime > 0 && avgTime < 4 && !currentBadges.lightning) {
          currentBadges.lightning = true;
          newBadge = {
            title: 'Badge Éclair débloqué !',
            icon: '⚡',
            desc: `Temps moyen inférieur à 4 s (${avgTime.toFixed(1)} s/mot) sur un lot complet !`,
          };
        }
      }

      let nextStreak30 = profile.streak30Count || 0;
      if (!isTieBreakSession && finalScore === 30) {
        nextStreak30 += 1;
        if (nextStreak30 >= 3 && !currentBadges.sniper) {
          currentBadges.sniper = true;
          newBadge = {
            title: 'Badge Sniper débloqué !',
            icon: '🎯',
            desc: `3 lots ${T.nom} validés consécutivement du 1er coup en 30/30 !`,
          };
        }
      } else {
        nextStreak30 = 0;
      }

      setIsRecordingValidation(true);
      const batchNumber = selectedBatch + 1;
      const updated = await service.recordBatchValidation(
        profile.slug,
        profile.displayName,
        batchNumber,
        finalScore,
        {
          badges: currentBadges,
          streak30Count: nextStreak30,
        }
      );
      setIsRecordingValidation(false);

      if (updated) {
        setProfile(updated);
        addXPToDb(150);
        updateStreak();
      }

      if (newBadge) {
        setBadgeToast(newBadge);
        setTimeout(() => setBadgeToast(null), 5000);
      }
    } else {
      if (!isTieBreakSession && finalScore < CERT_PASS_SCORE) {
        playChime('wrong');
      }
    }
  };

  // Avancement de tirage
  const advanceTurn = (newScore: number, newErrors: string[]) => {
    if (autoAdvanceRef.current) {
      clearTimeout(autoAdvanceRef.current);
      autoAdvanceRef.current = null;
    }
    const nextIdx = currentIndex + 1;
    if (nextIdx >= sessionWords.length) {
      void finalizeSession(newScore, newErrors);
      return;
    }

    setCurrentIndex(nextIdx);
    setFoundSolutions([]);
    setShowSolution(false);
    setUserInput('');
    setTimeLeft(isTieBreakSession ? TIE_BREAK_SECONDS : secondesPour(sessionWords[nextIdx]));
    drawResolvedRef.current = false;
    wordStartTimeRef.current = Date.now();
    wrongInputsRef.current = 0;
    hesitationsRef.current = { faux: [], premiere: 0 };

    if (profile && !isTieBreakSession && !isBlacklistSession) {
      persistActiveSession(profile.slug, {
        batchIndex: selectedBatch,
        currentIndex: nextIdx,
        sessionWords,
        validationScore: newScore,
        sessionErrors: newErrors,
        lastSaved: Date.now(),
      });
    }

    setTimeout(() => {
      inputRef.current?.focus();
    }, 40);
  };

  // Suivi du tirage : mot par mot, et dans le compte du jour lu par l'onglet Stats
  const noterFinTirage = (trouve: boolean, secondes: number) => {
    if (!profile || !currentWord) return;
    void service.recordWordAttempt(profile.slug, currentWord, { failed: !trouve, wrongInputs: wrongInputsRef.current, seconds: secondes });
    void noterTirage(profile.slug, cle, trouve, secondes);
    const h = hesitationsRef.current;
    void noterPassage(profile.slug, cle, currentWord, {
      ok: trouve, s: secondes, faux: h.faux,
      attente: h.premiere ? (h.premiere - wordStartTimeRef.current) / 1000 : secondes,
      lot: isBlacklistSession ? undefined : selectedBatch + 1,
      session: isBlacklistSession ? 'betes' : isTieBreakSession ? 'tiebreak' : 'lot',
    });
  };

  /** La saisie du tirage : premiere frappe, et tout mot complet faux, meme efface sans etre propose. */
  const suivreSaisie = (valeur: string) => {
    setUserInput(valeur);
    const h = hesitationsRef.current;
    if (valeur && !h.premiere) h.premiere = Date.now();
    if (valeur.length === currentRack.length && !currentExpectedSolutions.includes(valeur) && !h.faux.includes(valeur)) h.faux.push(valeur);
  };

  // Le temps de lire avant le tirage suivant ; dans les scrabbles, il s'allonge avec les mots qu'on n'a pas trouvés
  const tempsDeLecture = (trouve: boolean) => {
    const aLire = scrabbles ? currentExpectedSolutions.length - (trouve ? 1 : 0)
      : !trouve ? currentExpectedSolutions.length : 0;
    // 4 et 5 lettres, Lettres chères : la définition est sous chaque mot, il faut le temps de la lire
    return Math.max(trouve ? MOT_TROUVE_MS : 3800, aLire && 1500 + aLire * (scrabbles ? 1500 : 2500));
  };

  // Révélation d'échec
  const handleRevealFailure = () => {
    if (drawResolvedRef.current) return;
    drawResolvedRef.current = true;
    playChime('wrong');
    const spent = (Date.now() - wordStartTimeRef.current) / 1000;
    totalTimeSpentRef.current += spent;
    noterFinTirage(false, spent);
    if (currentWord && !isBlacklistSession) void garderRates([currentWord]);
    setShowSolution(true);

    const nextErrors = currentWord && !sessionErrors.includes(currentWord)
      ? [...sessionErrors, currentWord]
      : sessionErrors;
    setSessionErrors(nextErrors);

    autoAdvanceRef.current = setTimeout(() => {
      advanceTurn(validationScore, nextErrors);
    }, tempsDeLecture(false));
  };

  // Traitement d'une réponse utilisateur
  const handleAnswer = (submitted: string) => {
    if (showSolution || drawResolvedRef.current) return;
    const clean = normalizeStr(submitted.trim());
    if (!clean) return;

    if (currentExpectedSolutions.includes(clean)) {
      if (foundSolutions.includes(clean)) return;
      playChime('correct');
      const nextFound = [...foundSolutions, clean];
      setFoundSolutions(nextFound);
      setUserInput('');

      // Si toutes les anagrammes attendues sont trouvées
      if (nextFound.length >= (programme.toutesExigees ? currentExpectedSolutions.length : 1)) {
        drawResolvedRef.current = true;
        const spent = (Date.now() - wordStartTimeRef.current) / 1000;
        totalTimeSpentRef.current += spent;
        noterFinTirage(true, spent);
        const nextScore = validationScore + 1;
        setValidationScore(nextScore);

        if (isBlacklistSession && currentWord) {
          void handleRemoveFromBlacklist(currentWord);
        }

        setShowSolution(true);
        autoAdvanceRef.current = setTimeout(() => {
          advanceTurn(nextScore, sessionErrors);
        }, tempsDeLecture(true));
      }
    } else {
      wrongInputsRef.current += 1;
      if (!hesitationsRef.current.faux.includes(clean)) hesitationsRef.current.faux.push(clean);
      playChime('wrong');
    }
  };

  // Gestion du chronomètre du quiz
  useEffect(() => {
    if (screenMode !== 'quiz' || isPaused || awayPaused || showSolution) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }
    timerRef.current = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          handleRevealFailure();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [screenMode, isPaused, awayPaused, showSolution, currentIndex]);

  return (
    <div ref={racine} className={`club-${cle} ${activeTab === 'plateau' ? 'h-full flex flex-col' : 'min-h-screen pb-16'} bg-slate-50/60 text-slate-800 selection:bg-club-100`}>
      {/* Modal d'authentification partagée */}
      <AnimatePresence>
        {isAuthModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 10 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 10 }}
              className="bg-white rounded-3xl p-6 sm:p-8 max-w-md w-full shadow-2xl border border-slate-200"
            >
              <div className="flex items-center gap-3 mb-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-club-600 to-club-fin-700 text-white flex items-center justify-center shadow-md">
                  <Diamond className="w-6 h-6 text-amber-300" />
                </div>
                <div>
                  <p className="text-[11px] font-black uppercase tracking-widest text-club-600">
                    Club Faizers
                  </p>
                  <h2 className="text-xl font-black text-slate-900">Choisis ton pseudo</h2>
                </div>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed mb-4">
                Ton pseudo est partagé entre <strong>Verbes Club</strong> et{' '}
                <strong>{T.modal}</strong> pour conserver tes lots, tes Bêtes Noires et figurer
                au classement.
              </p>
              <form onSubmit={handleLoginSubmit} className="space-y-3">
                <input
                  type="text"
                  autoFocus
                  value={tempNameInput}
                  onChange={(e) => setTempNameInput(e.target.value)}
                  placeholder="Ex. ELONM, BADO, AMINA…"
                  className="w-full rounded-xl border-2 border-slate-200 px-4 py-3 text-base font-bold uppercase focus:border-club-500 focus:outline-none transition"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={!tempNameInput.trim()}
                    className="flex-1 rounded-xl bg-club-600 hover:bg-club-700 disabled:opacity-40 text-white font-bold py-3 text-sm transition"
                  >
                    Accéder au programme
                  </button>
                  {profile && (
                    <button
                      type="button"
                      onClick={() => setIsAuthModalOpen(false)}
                      className="rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold px-4 py-3 text-sm transition"
                    >
                      Annuler
                    </button>
                  )}
                </div>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Toast Badge débloqué */}
      <AnimatePresence>
        {badgeToast && (
          <motion.div
            initial={{ opacity: 0, y: -24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -24 }}
            className="fixed top-4 right-4 z-50 max-w-sm rounded-2xl bg-slate-900 text-white p-4 shadow-2xl border border-amber-400/40 flex items-center gap-3"
          >
            <span className="text-2xl">{badgeToast.icon}</span>
            <div>
              <p className="text-xs font-black text-amber-300">{badgeToast.title}</p>
              <p className="text-xs text-slate-300 mt-0.5">{badgeToast.desc}</p>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* En-tête collant identique à Verbes Club */}
      <header className="shrink-0 sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 shadow-sm">
        <div className="max-w-6xl mx-auto px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-br from-club-600 to-club-fin-700 text-white flex items-center justify-center shadow-sm shrink-0">
              <Diamond className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 leading-none">
                <span className="font-black text-sm sm:text-base tracking-tight text-slate-900 truncate">
                  FAIZERS <span className="text-club-600">{T.marque}</span>
                </span>
              </div>
              <p className="hidden sm:block text-[11px] text-slate-400 font-medium mt-0.5">
                {T.sousTitre}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {profile && (
              <button
                onClick={() => {
                  setTempNameInput(profile.displayName);
                  setIsAuthModalOpen(true);
                }}
                className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-slate-200/80 transition text-left"
                title="Changer de joueur"
              >
                <span className="w-6 h-6 rounded-full bg-club-600 text-white text-[11px] font-black flex items-center justify-center">
                  {profile.displayName.slice(0, 1)}
                </span>
                <div className="leading-tight">
                  <div className="flex items-center gap-1">
                    <span
                      className="text-xs font-black text-slate-800 max-w-[80px] truncate notranslate"
                      translate="no"
                    >
                      {profile.displayName}
                    </span>
                    {profile.badges?.sniper && <span title="Sniper">🎯</span>}
                    {profile.badges?.lightning && <span title="Éclair">⚡</span>}
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500">
                    {profile.completedBatches || 0} lot{(profile.completedBatches || 0) > 1 ? 's' : ''}
                  </span>
                </div>
              </button>
            )}

            <div className="px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-800 text-xs font-black flex items-center gap-1">
              <Flame className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
              <span>
                Lot {selectedBatch + 1}
                <span className="hidden sm:inline">
                  {' '}
                  / {inPantheon ? TOTAL_BATCHES : MASTER_TIER_BATCHES}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Barre d'onglets de navigation identique à Verbes Club */}
        <div className="max-w-6xl mx-auto px-2 xl:px-4 grid grid-cols-5 xl:flex gap-1 xl:gap-2 border-t border-slate-100 pt-1.5 xl:pt-2">
          {[
            { id: 'training' as TabMode, icon: Compass, label: 'Entraînement & Lots', short: 'Lots' },
            { id: 'team' as TabMode, icon: Users, label: 'Évolution des membres', short: 'Membres', live: true },
            { id: 'plateau' as TabMode, icon: Swords, label: 'Training', short: 'Training' },
            {
              id: 'blacklisted' as TabMode,
              icon: Target,
              label: 'Bêtes Noires',
              short: 'Bêtes',
              badge: profile?.blacklistedVerbs?.length || 0,
            },
            { id: 'codex' as TabMode, icon: BookOpen, label: cheres ? 'Codex Lettres Chères' : 'Codex', short: 'Codex' },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                data-testid={`club-tab-${tab.id}`}
                onClick={() => {
                  choisirOnglet(tab.id);
                  if (tab.id === 'training') setScreenMode('selector');
                }}
                className={`flex flex-col xl:flex-row items-center justify-center gap-0.5 xl:gap-2 px-1 xl:px-3.5 py-1.5 xl:py-2.5 rounded-xl text-[11px] sm:text-xs xl:text-sm font-bold transition-all relative min-w-0 xl:shrink-0 ${
                  active
                    ? 'text-club-700 bg-club-50'
                    : 'text-slate-500 hover:text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="relative">
                  <Icon className="w-4 h-4 shrink-0" />
                  {tab.live && (
                    <span className="xl:hidden absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-club-500 ring-2 ring-white" />
                  )}
                  {!!tab.badge && tab.badge > 0 && (
                    <span className="xl:hidden absolute -top-1.5 -right-3 bg-rose-500 text-white text-[9px] font-black px-1.5 rounded-full">
                      {tab.badge}
                    </span>
                  )}
                </span>
                <span className="hidden xl:inline">{tab.label}</span>
                <span className="xl:hidden">{tab.short}</span>
                {tab.id === 'training' && (
                  <span className="hidden xl:inline text-xs text-slate-400 font-normal">
                    #{selectedBatch + 1}
                  </span>
                )}
                {tab.live && (
                  <span className="hidden xl:inline bg-club-600 text-white text-[9px] px-1.5 py-0.2 rounded-full font-bold">
                    Live
                  </span>
                )}
                {!!tab.badge && tab.badge > 0 && (
                  <span className="hidden xl:inline bg-rose-500 text-white text-[10px] font-black px-1.5 py-0.2 rounded-full">
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <motion.div
                    layoutId={`activeTabUnderline-${cle}`}
                    className="absolute bottom-0 left-0 right-0 h-0.5 bg-club-600 rounded-full"
                  />
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Onglet Training : le plateau prend toute la hauteur sous l'en-tete */}
      {activeTab === 'plateau' && (
        <div className="flex-1 min-h-0" data-testid="club-training">
          <Suspense fallback={null}>
            <TrainingPage key={profile?.slug || 'invite'} modeFixe={MODE_DU_PROGRAMME[cle]} />
          </Suspense>
        </div>
      )}

      {/* Contenu principal */}
      <div className={activeTab === 'plateau' ? 'hidden' : 'max-w-5xl mx-auto px-4 py-6'}>
        {scrabbles && screenMode === 'selector' && (
          <nav aria-label="Longueur des scrabbles" className="mb-5 grid grid-cols-2 gap-1 rounded-2xl bg-slate-200/70 p-1 text-sm font-black sm:inline-grid">
            {([['sept', '/scrabbles', '7 lettres'], ['longs', '/scrabbles/8', '8 lettres et +']] as const).map(([c, to, label]) => (
              <Link
                key={c}
                to={to}
                aria-current={cle === c ? 'page' : undefined}
                data-testid={`programme-${c}`}
                className={`rounded-xl px-5 py-2 text-center transition ${cle === c ? 'bg-white text-club-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
        {/* ============================================================ */}
        {/* ONGLET 1 : ENTRAÎNEMENT & LOTS                               */}
        {/* ============================================================ */}
        {activeTab === 'training' && (
          <div>
            {/* Mode Sélecteur de lot */}
            {screenMode === 'selector' && (
              <div className="space-y-6">
                {/* Carte de Statut du Lot Actuel */}
                <div
                  className={`rounded-3xl p-6 sm:p-8 text-white shadow-xl relative overflow-hidden ${
                    inPantheon
                      ? 'bg-gradient-to-br from-slate-900 via-slate-800 to-club-950 ring-1 ring-amber-400/40'
                      : 'bg-gradient-to-r from-club-800 to-club-fin-900'
                  }`}
                >
                  <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-white/5 rounded-full blur-2xl pointer-events-none" />

                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 relative z-10">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        {inPantheon ? (
                          <span className="bg-amber-400/15 text-amber-200 border border-amber-300/40 text-xs uppercase tracking-widest font-black px-3 py-1 rounded-full flex items-center gap-1.5">
                            <Crown className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                            Panthéon{cheres ? ' 6L' : ''} · Lot n°{selectedBatch + 1}
                          </span>
                        ) : (
                          <span className="bg-club-500/30 text-club-200 border border-club-400/30 text-xs uppercase tracking-widest font-black px-3 py-1 rounded-full">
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
                        {courts && selectedBatch + 1 >= LOT_DES_COURANTS
                          ? 'Lot de fin : 30 tirages de mots courants'
                          : inPantheon
                          ? T.titreElite
                          : T.titreLot}
                      </h2>
                      <p className="text-club-100/80 text-sm mt-1 max-w-xl">
                        {cheres && <>{currentBatchWords[0]?.length} à {currentBatchWords[currentBatchWords.length - 1]?.length} lettres • </>}
                        {cheres ? '30/30 pour valider le lot.' : T.descriptionLot}
                      </p>
                    </div>

                    <div className="w-full sm:w-auto flex flex-col gap-2">
                      {progressSession &&
                      progressSession.batchIndex === selectedBatch &&
                      progressSession.currentIndex < 30 ? (
                        <div className="flex flex-col gap-2 w-full sm:w-auto">
                          <button
                            onClick={handleResumeSession}
                            className="w-full sm:w-auto flex items-center justify-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-amber-950 rounded-2xl font-black text-sm sm:text-base shadow-xl transition transform hover:-translate-y-0.5 border border-amber-200"
                          >
                            <Play className="w-5 h-5 text-amber-950 fill-amber-950 shrink-0" />
                            <span>Reprendre le Lot (Tirage {progressSession.currentIndex + 1}/30)</span>
                          </button>
                          <div className="flex items-center justify-between px-1 text-xs text-amber-200">
                            <span>
                              Score en cours : {progressSession.validationScore} /{' '}
                              {progressSession.currentIndex}
                            </span>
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
                          onClick={() => handleStartValidation()}
                          className="w-full sm:w-auto flex items-center justify-center gap-2.5 px-6 sm:px-8 py-3.5 sm:py-4 bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 hover:from-amber-500 hover:to-amber-600 text-amber-950 rounded-2xl font-black text-sm sm:text-base shadow-xl transition transform hover:-translate-y-0.5 border border-amber-200"
                        >
                          <Award className="w-5 h-5 text-amber-950 shrink-0" />
                          <span>Lancer la Certification<span className="hidden sm:inline"> (30 {T.unite}s)</span></span>
                        </button>
                      )}

                    </div>
                  </div>

                  <ActionsDuLot
                    cle={cle}
                    slug={profile?.slug || ''}
                    lot={selectedBatch + 1}
                    nombre={currentBatchWords.length}
                    unite={T.unite}
                    betes={currentBatchWords.filter((v) => blacklistSet.has(v.word)).length}
                    onApprendre={() => ouvrirCodexDuLot(selectedBatch + 1)}
                    onPlateau={() => ouvrirPlateauDuLot(selectedBatch + 1)}
                  />

                  {/* Sélecteur rapide de lots */}
                  <div className="mt-4 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <span className="text-xs text-club-200">Naviguer dans les lots :</span>
                    <div className="flex items-center gap-2 w-full sm:w-auto min-w-0">
                      <button
                        disabled={selectedBatch <= 0}
                        onClick={() => goToBatch(selectedBatch - 1)}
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
                          label={`Palier 1 · Maître ${T.nom} (${MASTER_TIER_BATCHES} lots)`}
                          className="text-slate-900"
                        >
                          {Array.from({ length: MASTER_TIER_BATCHES }).map((_, i) => (
                            <option
                              key={i}
                              value={i}
                              disabled={!isBatchUnlocked(i)}
                              className="text-slate-900"
                            >
                              {!isBatchUnlocked(i) ? '🔒 ' : ''}Lot n°{i + 1}{' '}
                              {progressValidated.includes(i + 1) ? '✓ (Validé)' : ''}
                            </option>
                          ))}
                        </optgroup>
                        {HAS_ELITE_TIER && (
                          <optgroup
                            label={`Palier 2 · Panthéon ${T.elite} ${
                              isPantheonUnlocked
                                ? '👑'
                                : `🔒 (${masterValidatedCount}/${MASTER_TIER_BATCHES})`
                            }`}
                            className="text-slate-900"
                          >
                            {Array.from({ length: ELITE_TIER_BATCHES }).map((_, k) => {
                              const i = MASTER_TIER_BATCHES + k;
                              return (
                                <option
                                  key={i}
                                  value={i}
                                  disabled={!isPantheonUnlocked}
                                  className="text-slate-900"
                                >
                                  {isPantheonUnlocked ? '👑' : '🔒'} Lot n°{i + 1}{' '}
                                  {progressValidated.includes(i + 1) ? '✓ (Validé)' : ''}
                                </option>
                              );
                            })}
                          </optgroup>
                        )}
                      </select>
                      <button
                        disabled={
                          selectedBatch >= TOTAL_BATCHES - 1 ||
                          !isBatchUnlocked(selectedBatch + 1)
                        }
                        onClick={() => goToBatch(selectedBatch + 1)}
                        className="shrink-0 px-3 py-1.5 bg-white/10 hover:bg-white/20 disabled:opacity-30 rounded-lg text-xs font-bold transition whitespace-nowrap"
                      >
                        <span className="hidden sm:inline">Lot suivant </span>→
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bandeau Palier 2 (Panthéon 6 lettres) */}
                {HAS_ELITE_TIER && (
                  <div className="rounded-3xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
                    <div className="flex items-center gap-3.5">
                      <div
                        className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                          isPantheonUnlocked
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-slate-100 text-slate-400'
                        }`}
                      >
                        {isPantheonUnlocked ? (
                          <Crown className="w-6 h-6 text-amber-600" />
                        ) : (
                          <Lock className="w-6 h-6" />
                        )}
                      </div>
                      <div>
                        <p className="text-sm font-black text-slate-900 flex items-center gap-2">
                          Palier 2 · Panthéon {T.nom} ({T.elite})
                          <span className="text-[11px] font-bold text-slate-400">
                            {ELITE_TIER_WORDS.toLocaleString('fr-FR')} {T.unite}s · {ELITE_TIER_BATCHES}{' '}
                            lots
                          </span>
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {isPantheonUnlocked
                            ? `Débloqué ! ${eliteValidatedCount}/${ELITE_TIER_BATCHES} lots Panthéon validés.`
                            : `Valide les ${MASTER_TIER_BATCHES} lots du Palier 1 (${T.palier1}) pour accéder ${cheres ? 'aux 6 lettres' : 'à la suite'} (${masterValidatedCount}/${MASTER_TIER_BATCHES}).`}
                        </p>
                      </div>
                    </div>
                    <div className="w-full sm:w-44 shrink-0">
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-club-600 rounded-full transition-all"
                          style={{ width: `${masterProgressPct}%` }}
                        />
                      </div>
                      <p className="text-[10px] font-bold text-slate-400 mt-1 text-right">
                        {Math.round(masterProgressPct)} % du Palier 1
                      </p>
                    </div>
                  </div>
                )}

                {pantheonHint > 0 && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      Le Panthéon se débloque une fois les {MASTER_TIER_BATCHES} lots du
                      Palier 1 validés ({masterValidatedCount}/{MASTER_TIER_BATCHES}).
                    </span>
                  </div>
                )}

              </div>
            )}

            {/* Mode Quiz (Away Paused Modal) */}
            {screenMode === 'quiz' && awayPaused && (
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/85 px-4 backdrop-blur-sm"
              >
                <div className="w-full max-w-sm rounded-3xl bg-white p-6 text-center shadow-2xl">
                  <Pause className="mx-auto h-10 w-10 text-club-600" />
                  <h2 className="mt-3 text-xl font-black text-slate-900">Partie en pause</h2>
                  <p className="mt-2 text-sm text-slate-600">
                    Tu as quitté la page : le chrono s’est arrêté
                    {showSolution ? '' : ` à ${timeLeft} s`}. Rien n’est compté pendant ton
                    absence.
                  </p>
                  <button
                    autoFocus
                    onClick={() => {
                      setAwayPaused(false);
                      if (showSolution && !isPaused) {
                        autoAdvanceRef.current = setTimeout(() => {
                          advanceTurn(validationScore, sessionErrors);
                        }, Math.max(2500, tempsDeLecture(foundSolutions.length > 0)));
                      } else {
                        setTimeout(() => inputRef.current?.focus(), 50);
                      }
                    }}
                    className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-club-600 px-5 py-3 text-base font-black text-white transition hover:bg-club-700"
                  >
                    <Play className="h-5 w-5" /> Reprendre
                  </button>
                </div>
              </div>
            )}

            {/* Mode Quiz - Arène du tirage identique à Verbes Club */}
            {screenMode === 'quiz' && (
              <div className="max-w-2xl mx-auto space-y-6">
                {/* Barre de progression & Header du tirage */}
                <div className="bg-white rounded-3xl p-6 border border-slate-200 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      {isTieBreakSession ? (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-orange-100 text-orange-800 flex items-center gap-1.5">
                          <Zap className="w-3.5 h-3.5 text-orange-600 fill-orange-500 animate-pulse" />{' '}
                          Tie-Break de Sauvetage (9s/mot)
                        </span>
                      ) : isBlacklistSession ? (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-rose-100 text-rose-800 flex items-center gap-1.5">
                          <Target className="w-3.5 h-3.5 text-rose-600" /> Révision des Bêtes
                          Noires
                        </span>
                      ) : (
                        <span className="text-xs font-black uppercase px-2.5 py-1 rounded-lg bg-club-100 text-club-800 flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5" /> Certification Officielle du Lot
                        </span>
                      )}
                      <span className="hidden sm:inline text-xs text-slate-400 font-semibold">
                        Mot de {currentWord.length} lettres
                      </span>
                    </div>

                    <div className="shrink-0 pl-2 text-sm font-black text-slate-700 whitespace-nowrap">
                      Tirage {currentIndex + 1} / {sessionWords.length}
                    </div>
                  </div>

                  {/* Jauge animée */}
                  <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <motion.div
                      className="h-full bg-club-600"
                      initial={false}
                      animate={{
                        width: `${((currentIndex + 1) / sessionWords.length) * 100}%`,
                      }}
                      transition={{ duration: 0.3 }}
                    />
                  </div>
                </div>

                {/* Arène du Tirage (DIRECTEMENT dans la carte blanche, comme Verbes Club !) */}
                <div className="bg-white rounded-2xl sm:rounded-3xl p-4 sm:p-8 border border-slate-200 shadow-lg text-center relative">
                  {/* Chrono */}
                  <div className="flex items-center justify-center gap-1.5 mb-4 sm:mb-6">
                    <Clock
                      className={`w-5 h-5 ${
                        timeLeft <= 5 ? 'text-red-500 animate-bounce' : 'text-slate-400'
                      }`}
                    />
                    <span
                      className={`text-xl sm:text-2xl font-black font-mono tabular-nums ${
                        timeLeft <= 5 ? 'text-red-500' : 'text-slate-700'
                      }`}
                    >
                      {timeLeft}s
                    </span>
                  </div>

                  {/* Tuiles de Scrabble (VerbRack DIRECTEMENT posé) */}
                  {posees && <LettresPosees lettres={posees} />}
                  <VerbRack rack={posees ? resteAuChevalet(currentWord, posees) : currentRack} />

                  {/* Indicateur Multi-Solutions */}
                  {!programme.toutesExigees && !showSolution && (
                    <p className="mb-5 text-sm text-slate-600">
                      {currentExpectedSolutions.length > 1
                        ? <><strong className="text-club-700">{currentExpectedSolutions.length} scrabbles possibles</strong>, trouves-en un.</>
                        : <><strong className="text-club-700">Un seul mot</strong> possible.</>}
                    </p>
                  )}
                  {programme.toutesExigees && currentExpectedSolutions.length > 1 && !showSolution && (
                    <div className="mb-5 max-w-md mx-auto">
                      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-club-50 border border-club-200 text-club-700 text-xs font-black uppercase tracking-wider mb-2.5">
                        <Sparkles className="w-3.5 h-3.5 text-club-600" />
                        <span>{currentExpectedSolutions.length} mots à trouver</span>
                      </div>
                      <div className="flex items-center justify-center flex-wrap gap-2">
                        {currentExpectedSolutions.map((sol, idx) => {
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
                                  <span translate="no" className="notranslate">
                                    {sol}
                                  </span>
                                </>
                              ) : (
                                <span>Mot #{idx + 1}</span>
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
                      key={`${selectedBatch}-${currentIndex}-${currentWord}`}
                      rack={currentRack}
                      value={userInput}
                      solutions={currentExpectedSolutions}
                      found={foundSolutions}
                      inputRef={inputRef}
                      onChange={suivreSaisie}
                      onAnswer={handleAnswer}
                      placeholder={T.saisie}
                      knownMessage="Mot admis au Scrabble, hors réponse attendue ici."
                      duplicateMessage="Mot déjà trouvé. Cherche l’autre anagramme."
                      accent="purple"
                    />
                  ) : (
                    /* Révélation de la Solution (exactement comme Verbes Club) */
                    <motion.div
                      ref={solutionPanelRef}
                      initial={{ scale: 0.95, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      className="scroll-mb-24 scroll-mt-4 max-w-md mx-auto"
                    >
                      {scrabbles && (
                        <div className={`mb-3 rounded-xl border p-4 ${foundSolutions.length ? 'bg-emerald-100/70 border-emerald-300' : 'bg-red-50/60 border-red-200'}`}>
                          <p className={`text-sm font-bold ${foundSolutions.length ? 'text-emerald-900' : 'text-red-700'}`}>
                            {foundSolutions.length ? 'Scrabble trouvé, +50 points' : 'Non trouvé'}
                          </p>
                          <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1.5">
                            {[...foundSolutions, ...currentExpectedSolutions.filter((m) => !foundSolutions.includes(m))].map((m, i) => (
                              <MotScrabble key={m} mot={m} base={currentFiche?.base} className={i === 0 ? 'w-full justify-center text-xl' : 'text-sm'} />
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="space-y-2 mb-3">
                        {!scrabbles && currentExpectedSolutions.map((sol) => {
                          const r = currentFiche?.rallonges?.[sol];
                          const info = r && currentFiche
                            ? { points: currentFiche.points, frontHooks: r.avant, backHooks: r.arriere, invariable: false }
                            : programme.fiche(sol);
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
                                <div className="flex items-center gap-2">
                                  <span
                                    translate="no"
                                    className={`notranslate font-black text-lg sm:text-xl tracking-wider ${
                                      wasFound ? 'text-emerald-900' : 'text-slate-800'
                                    }`}
                                  >
                                    {wasFound ? '✓ ' : '• '}
                                    {sol}
                                  </span>
                                  {info && (
                                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white/80 text-slate-700 border border-slate-200/80">
                                      {info.points} pts
                                    </span>
                                  )}
                                </div>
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

                              <DefinitionCourte mot={sol} className="mt-0.5 text-xs text-slate-700" />

                              {info && (info.frontHooks || info.backHooks || info.invariable) && (
                                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600">
                                  {info.frontHooks && (
                                    <span>
                                      ←{' '}
                                      <strong className="font-mono text-indigo-700">
                                        {info.frontHooks}
                                      </strong>
                                    </span>
                                  )}
                                  {info.backHooks && (
                                    <span>
                                      →{' '}
                                      <strong className="font-mono text-emerald-700">
                                        {info.backHooks}
                                      </strong>
                                    </span>
                                  )}
                                  {info.invariable && (
                                    <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.2 rounded">
                                      inv.
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Boutons d'action identiques à Verbes Club */}
                      <div className="flex items-center justify-center flex-wrap gap-2 sm:gap-3">
                        <button
                          type="button"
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
                                advanceTurn(validationScore, sessionErrors);
                              }, 2500);
                            }
                          }}
                          className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                        >
                          {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                          {isPaused ? 'Reprendre' : 'Pause'}
                        </button>

                        {profile && currentWord && (
                          blacklistSet.has(currentWord) ? (
                            <span className="px-3 py-2 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl text-xs font-bold flex items-center gap-1.5">
                              <BookmarkCheck className="w-3.5 h-3.5" /> Gardé
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void handleToggleBlacklist(currentWord)}
                              title="Ajouter ce mot aux Bêtes Noires"
                              className="px-3 py-2 bg-rose-100 hover:bg-rose-200 text-rose-800 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                            >
                              <Bookmark className="w-3.5 h-3.5" /> Garder
                            </button>
                          )
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setIsPaused(false);
                            advanceTurn(validationScore, sessionErrors);
                          }}
                          className="px-5 py-2 bg-club-600 hover:bg-club-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow"
                        >
                          Suivant →
                          <kbd className="hidden sm:inline ml-1 px-1 rounded bg-club-700/60 text-[10px] font-semibold">
                            Entrée
                          </kbd>
                        </button>
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Quitter le lot */}
                <div className="text-center">
                  <button
                    onClick={() => {
                      if (timerRef.current) clearInterval(timerRef.current);
                      if (autoAdvanceRef.current) clearTimeout(autoAdvanceRef.current);
                      setScreenMode('selector');
                    }}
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
                {!isBlacklistSession && !isTieBreakSession ? (
                  validationScore >= CERT_PASS_SCORE ? (
                    <div>
                      <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <Trophy className="w-10 h-10 animate-bounce" />
                      </div>
                      <h2 className="text-3xl font-black text-slate-800">
                        🎉 FÉLICITATIONS {playerName} !
                      </h2>
                      <p className="text-emerald-700 font-extrabold text-lg mt-1">
                        {isRecordingValidation
                          ? 'Enregistrement de la validation en cours…'
                          : `Lot n°${selectedBatch + 1} validé !`}
                      </p>
                      <p className="text-slate-500 text-sm mt-2">
                        Score parfait : <strong className="text-slate-800">{validationScore} / 30</strong> (≥ {CERT_PASS_SCORE}/30).
                        Ta progression est enregistrée dans ton parcours personnel.
                      </p>
                    </div>
                  ) : (
                    <div>
                      <div className="w-20 h-20 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto mb-4">
                        <AlertCircle className="w-10 h-10" />
                      </div>
                      <h2 className="text-2xl font-black text-slate-800">
                        {validationScore >= TIE_BREAK_MIN_SCORE
                          ? 'Quelques mots à consolider.'
                          : 'Reprenons les mots qui te résistent.'}{' '}
                        {validationScore} / 30 retrouvés
                      </h2>
                      <p className="text-slate-600 text-sm mt-2">
                        La Certification du Lot requiert un sans-faute de{' '}
                        <strong>{CERT_PASS_SCORE} / 30</strong>.
                      </p>

                      {/* Carte Spéciale Tie-Break de Sauvetage */}
                      {validationScore >= TIE_BREAK_MIN_SCORE &&
                        validationScore < CERT_PASS_SCORE && (
                          <div className="bg-amber-100 border-2 border-amber-300 rounded-2xl p-4 text-center my-4">
                            <div className="flex items-center justify-center gap-1.5 text-amber-900 font-black text-sm uppercase">
                              <Zap className="w-4 h-4 text-amber-600 fill-amber-500 animate-bounce" />
                              Tie-Break de Sauvetage Disponible !
                            </div>
                            <p className="text-xs text-amber-800 mt-1 max-w-md mx-auto">
                              Tu es à un cheveu de certifier ton lot ! Affronte tes{' '}
                              <strong>
                                {sessionErrors.length} mot{sessionErrors.length > 1 ? 's' : ''} manqué
                                {sessionErrors.length > 1 ? 's' : ''}
                              </strong>{' '}
                              en mort subite (9s/mot). Réussis la totalité sans faute pour valider ton lot immédiatement !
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
                        Tu as relevé le défi sous haute pression ({validationScore}/
                        {sessionWords.length} sans faute). Le lot est certifié !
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
                        Prends un court instant pour revoir les mots ci-dessous, puis retente l’épreuve complète.
                      </p>
                    </div>
                  )
                ) : (
                  <div>
                    <div className="w-20 h-20 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center mx-auto mb-4">
                      <Target className="w-10 h-10 animate-bounce" />
                    </div>
                    <h2 className="text-2xl sm:text-3xl font-black text-slate-800">
                      🎉 SESSION BÊTES NOIRES TERMINÉE !
                    </h2>
                    <p className="text-rose-600 font-extrabold text-base sm:text-lg mt-1">
                      {validationScore} mot{validationScore > 1 ? 's' : ''} maîtrisé
                      {validationScore > 1 ? 's' : ''} et retiré{validationScore > 1 ? 's' : ''} de votre carnet !
                    </p>
                    <p className="text-slate-500 text-sm mt-2">
                      Il vous reste actuellement{' '}
                      <strong className="text-slate-800">
                        {profile?.blacklistedVerbs?.length || 0} mot
                        {profile?.blacklistedVerbs?.length !== 1 ? 's' : ''}
                      </strong>{' '}
                      dans votre carnet de bêtes noires.
                    </p>
                  </div>
                )}

                {/* Mots manqués */}
                {sessionErrors.length > 0 && (
                  <div className="text-left bg-slate-50 p-4 rounded-2xl border border-slate-200">
                    <h4 className="text-xs font-bold text-slate-700 mb-2 uppercase">
                      Mots à retravailler ({sessionErrors.length}) :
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
                        <Play className="w-4 h-4 fill-white" />
                        <span>Continuer la session express</span>
                      </button>
                    ) : (
                      <button
                        onClick={() => {
                          setActiveTab('training');
                          setScreenMode('selector');
                        }}
                        className="px-6 py-3 bg-club-600 hover:bg-club-700 text-white rounded-2xl font-bold text-sm shadow transition"
                      >
                        Retour aux lots
                      </button>
                    )
                  ) : validationScore >= CERT_PASS_SCORE ||
                    (isTieBreakSession && validationScore >= sessionWords.length) ? (
                    selectedBatch < TOTAL_BATCHES - 1 ? (
                      <button
                        onClick={() => {
                          goToBatch(selectedBatch + 1);
                          setScreenMode('selector');
                        }}
                        className="px-6 py-3 bg-club-600 hover:bg-club-700 text-white rounded-2xl font-bold text-sm shadow transition"
                      >
                        Passer au Lot n°{selectedBatch + 2} ➔
                      </button>
                    ) : (
                      <button
                        onClick={() => setScreenMode('selector')}
                        className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-sm transition"
                      >
                        Retour aux lots
                      </button>
                    )
                  ) : (
                    <button
                      onClick={() => handleStartValidation(selectedBatch)}
                      className="px-6 py-3 bg-club-600 hover:bg-club-700 text-white rounded-2xl font-bold text-sm shadow transition flex items-center justify-center gap-2"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Retenter le Lot n°{selectedBatch + 1}</span>
                    </button>
                  )}

                  <button
                    onClick={() => {
                      if (isBlacklistSession) setActiveTab('blacklisted');
                      setScreenMode('selector');
                    }}
                    className="px-6 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-2xl font-bold text-sm transition"
                  >
                    Retour aux lots
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 2 : ÉVOLUTION DES MEMBRES                             */}
        {/* ============================================================ */}
        {activeTab === 'team' && (
          <div className="space-y-3">
            {/* Les membres d'abord : une ligne chacun */}
            <section className="bg-white rounded-2xl border border-slate-200 px-3 py-3 sm:px-5" data-testid="classement">
              <div className="flex items-baseline justify-between gap-2 px-1 pb-1.5">
                <h3 className="text-base font-bold text-slate-900">Classement {T.nom}</h3>
                <span className="text-xs text-slate-600">
                  {leaderboard.length} membre{leaderboard.length > 1 ? 's' : ''}
                </span>
              </div>

              {leaderboard.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">
                  Personne n’a encore validé de lot. Le lot n°1 t’attend.
                </p>
              ) : (
                <ol>
                  {leaderboard.map((member, idx) => {
                    const isMe = profile?.slug === member.slug;
                    const done = member.completedBatches || 0;
                    const masterDone = countMasterValidated(member.validatedBatches);
                    const pct = Math.min(100, Math.round((masterDone / MASTER_TIER_BATCHES) * 100));
                    return (
                      <li
                        key={member.slug}
                        className={`flex min-h-10 items-center gap-2 rounded-lg px-1 text-sm ${
                          isMe ? 'bg-club-50' : idx > 0 ? 'border-t border-slate-100' : ''
                        }`}
                      >
                        <span className="w-7 shrink-0 text-center font-bold tabular-nums text-slate-600">
                          {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}
                        </span>
                        <span className="flex min-w-0 flex-1 items-center gap-1">
                          <span className="truncate font-bold text-slate-900 notranslate" translate="no">{member.displayName}</span>
                          {isMe && <span className="shrink-0 text-xs font-bold text-club-700">toi</span>}
                          {member.badges?.sniper && <span title="Sniper" className="shrink-0 text-xs">🎯</span>}
                          {member.badges?.lightning && <span title="Éclair" className="shrink-0 text-xs">⚡</span>}
                        </span>
                        <span className="h-1.5 w-14 shrink-0 overflow-hidden rounded-full bg-slate-200 sm:w-36" title={`${pct} % du palier 1`}>
                          <span className="block h-full rounded-full bg-club-600" style={{ width: `${pct}%` }} />
                        </span>
                        <span className="w-14 shrink-0 text-right tabular-nums text-slate-700">
                          <strong className="text-slate-900">{done}</strong> lot{done > 1 ? 's' : ''}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>

            <AvancementTraining
              cle={cle}
              noms={Object.fromEntries(leaderboard.map((m) => [m.slug, m.displayName]))}
              moi={profile?.slug}
              onOuvrir={() => setActiveTab('plateau')}
            />

            <JaugeClub
              conquis={clubMasterConquered}
              total={MASTER_TIER_WORDS}
              unite={`${T.unite}s`}
              detail={T.jauge}
              bonus={clubEliteConquered > 0 ? `+ ${clubEliteConquered} ${T.unite}s du Panthéon.` : undefined}
              couleur="bg-club-600"
            />

            {/* Activité récente */}
            {activities.length > 0 && (
              <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
                <h3 className="text-sm font-black uppercase tracking-wider text-slate-700 mb-3">
                  Activité récente du club
                </h3>
                <ul className="divide-y divide-slate-100">
                  {activities.slice(0, 12).map((act, i) => (
                    <li
                      key={act.id || i}
                      className="py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="text-slate-700">
                        <strong className="text-slate-900 notranslate" translate="no">
                          {act.player}
                        </strong>{' '}
                        a validé le <strong>Lot #{act.batchNumber}</strong>
                        {act.score && (
                          <span className="text-emerald-600 font-bold"> ({act.score})</span>
                        )}
                      </span>
                      <span className="text-slate-400 shrink-0">
                        {new Date(act.timestamp).toLocaleDateString('fr-FR', {
                          day: 'numeric',
                          month: 'short',
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 3 : CARNET DES BÊTES NOIRES                           */}
        {/* ============================================================ */}
        {activeTab === 'blacklisted' && (
          <div className="space-y-6">
            <div className="bg-gradient-to-r from-rose-950 via-slate-900 to-slate-950 rounded-3xl p-6 text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-[10px] font-black uppercase tracking-widest text-rose-300">
                  Révision ciblée · {T.nom}
                </span>
                <h2 className="text-2xl font-black mt-1">
                  Carnet des Bêtes Noires ({profile?.blacklistedVerbs?.length || 0})
                </h2>
                <p className="text-xs text-slate-300 mt-1 max-w-xl">
                  Tes mots ratés ou gardés s’accumulent ici. Lance une Session Express pour les
                  dompter : chaque mot retrouvé sort automatiquement du carnet.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={!profile?.blacklistedVerbs?.length}
                  onClick={handleStartBlacklistSession}
                  className="px-5 py-3 rounded-2xl bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white font-black text-xs sm:text-sm shadow transition"
                >
                  Lancer Session Express
                </button>
                <Link
                  to={programme.plateau}
                  className="px-4 py-3 rounded-2xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs sm:text-sm transition flex items-center gap-1.5"
                >
                  <Swords className="w-4 h-4" />
                  <span>Plateau</span>
                </Link>
              </div>
            </div>

            {!(profile?.blacklistedVerbs?.length) ? (
              <div className="bg-white rounded-3xl border border-slate-200 p-10 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
                <h3 className="font-black text-slate-800">Carnet vierge !</h3>
                <p className="text-xs text-slate-500 mt-1">
                  Aucune Bête Noire pour l’instant. Clique sur l’icône marque-page d’un mot pour le
                  garder ici.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {profile.blacklistedVerbs.map((w) => {
                  const entry = programme.fiche(w);
                  if (!entry) {
                    return (
                      <div
                        key={w}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5 flex justify-between items-center"
                      >
                        <span className="font-mono font-black">{w}</span>
                        <button
                          onClick={() => void handleRemoveFromBlacklist(w)}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  }
                  return (
                    <WordRowCard
                      key={w}
                      entry={entry}
                      isBookmarked={true}
                      onToggleBookmark={handleToggleBlacklist}
                    />
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 4 : CODEX LETTRES CHÈRES                              */}
        {/* ============================================================ */}
        {activeTab === 'codex' && codexLot !== null && (
          <div className="space-y-3">
            <EnteteCodexLot
              lot={codexLot}
              nombre={getExpensiveBatchWords(codexLot - 1).length}
              unite={T.unite}
              toutOuvert={lotDeplie}
              onBasculer={() => setLotDeplie((v) => !v)}
              onRetour={() => { goToBatch(codexLot - 1); setScreenMode('selector'); retourAuLot(); }}
              onToutLeCodex={() => choisirOnglet('codex')}
            />
            <CodexFiches
              key={`${codexLot}|${lotDeplie}`}
              fiches={getExpensiveBatchWords(codexLot - 1)}
              valides={myValidatedWordsSet}
              betes={blacklistSet}
              onToggleBete={handleToggleBlacklist}
              toutOuvert={lotDeplie}
              avecSens
            />
          </div>
        )}
        {activeTab === 'codex' && codexLot === null && (
          <div className="space-y-3">
            {courts && <ClassementCourts programme={programme} />}
            <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 space-y-2.5">
              {/* Recherche mot ou tirage */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={codexSearch}
                  onChange={(e) => setCodexSearch(e.target.value)}
                  placeholder={T.recherche}
                  aria-label={T.recherche}
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white focus:border-club-500 focus:outline-none text-sm font-semibold"
                />
              </div>

              {/* Filtre par Lettre Chère : une seule rangée, même sur téléphone */}
              {cheres && (
                <div className="grid grid-cols-8 gap-1">
                  {(['ALL', ...EXPENSIVE_LETTERS] as ('ALL' | ExpensiveLetter)[]).map((letter) => (
                    <button
                      key={letter}
                      type="button"
                      aria-pressed={codexLetter === letter}
                      title={letter === 'ALL' ? 'Toutes les lettres' : `${letter} : ${LETTER_POINTS[letter]} points, ${letterCounts[letter]} mots`}
                      onClick={() => setCodexLetter(letter)}
                      className={`min-h-9 rounded-lg text-sm font-bold transition ${
                        codexLetter === letter ? 'bg-club-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-club-50 hover:text-club-700'
                      }`}
                    >
                      {letter === 'ALL' ? 'Tout' : letter}
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                {programme.longueurs.length > 0 && (
                  <select
                    aria-label="Longueur des mots"
                    value={String(codexLength)}
                    onChange={(e) => setCodexLength(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
                    className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 focus:border-club-500 focus:outline-none"
                  >
                    <option value="ALL">Toutes longueurs</option>
                    {programme.longueurs.map((len) => <option key={len} value={len}>{len} lettres</option>)}
                  </select>
                )}
                <select
                  aria-label="Avancement"
                  value={codexStatus}
                  onChange={(e) => setCodexStatus(e.target.value as typeof codexStatus)}
                  className="min-h-9 rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 focus:border-club-500 focus:outline-none"
                >
                  <option value="ALL">Validés ou non</option>
                  <option value="TODO">À apprendre</option>
                  <option value="VALIDATED">Validés</option>
                  <option value="BLACKLIST">Bêtes Noires</option>
                </select>
              </div>
            </div>

            <p className="px-1 text-xs text-slate-600">
              <strong>{filteredCodex.length.toLocaleString('fr-FR')}</strong> {unites(filteredCodex.length)}.{' '}
              {cle === 'sept' ? 'Touche une ligne pour la 8e lettre et les définitions.' : courts ? 'Lettres du tirage, puis ses mots. Touche une ligne pour les rallonges et les définitions.' : scrabbles ? 'Touche une ligne pour les définitions.' : '←R : une lettre devant. →S : une lettre derrière. Touche un mot pour sa définition, tirée du Wiktionnaire (CC BY-SA 4.0).'}
            </p>

            {filteredCodex.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
                Rien ne correspond à ces filtres.
              </div>
            ) : (
              <CodexFiches
                key={`${codexSearch}|${codexLetter}|${codexLength}|${codexStatus}`}
                fiches={filteredCodex}
                valides={myValidatedWordsSet}
                betes={blacklistSet}
                onToggleBete={handleToggleBlacklist}
              />
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* ONGLET 5 : GUIDE & STRATÉGIE                                 */}
        {/* ============================================================ */}
        {activeTab === 'guide' && !cheres && <GuideScrabbles programme={programme} />}
        {activeTab === 'guide' && cheres && (
          <div className="space-y-6">
            {/* Barème des 7 lettres chères */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
              <h2 className="text-lg font-black text-slate-900 mb-3 flex items-center gap-2">
                <Diamond className="w-5 h-5 text-club-600" />
                Les 7 Lettres Chères au Scrabble francophone
              </h2>
              <div className="grid grid-cols-7 gap-2">
                {EXPENSIVE_LETTERS.map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    onClick={() => {
                      setCodexLetter(ch);
                      setCodexLength('ALL');
                      choisirOnglet('codex');
                    }}
                    className="rounded-2xl border-2 border-[#d2b887] bg-[#f7e6c4] p-2 sm:p-3 text-center hover:scale-105 transition shadow-sm"
                  >
                    <div className="text-lg sm:text-2xl font-black text-[#4a3520]">{ch}</div>
                    <div className="text-[10px] sm:text-xs font-extrabold text-club-700">
                      {LETTER_POINTS[ch]} pts
                    </div>
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-3 leading-relaxed">
                Clique sur une lettre pour ouvrir tous ses mots dans le Codex. Placer une lettre à 10
                points sur une case Lettre Triple dans les deux sens rapporte{' '}
                <strong>60 points à elle seule</strong> — d’où l’importance capitale des mots courts de
                2 à 5 lettres !
              </p>
            </div>

            {/* Les 7 incontournables de 2 lettres */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
              <h3 className="text-base font-black text-slate-900 mb-3">
                Les 7 incontournables de 2 lettres (à savoir par cœur)
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {twoLetterWords.map((entry) => (
                  <WordRowCard
                    key={entry.word}
                    entry={entry}
                    isBookmarked={blacklistSet.has(entry.word)}
                    onToggleBookmark={handleToggleBlacklist}
                  />
                ))}
              </div>
            </div>

            {/* Mots avec Q sans U */}
            <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-base font-black text-slate-900">
                  Mots avec <span className="text-club-600">Q</span> sans{' '}
                  <span className="text-slate-400">U</span> ({qWithoutU.length})
                </h3>
                <span className="text-xs text-slate-400">L’arme anti-Q bloqué</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {qWithoutU.map((e) => (
                  <button
                    key={e.word}
                    type="button"
                    onClick={() => {
                      setCodexSearch(e.word);
                      setCodexLetter('ALL');
                      setCodexLength('ALL');
                      choisirOnglet('codex');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-club-50 hover:bg-club-100 border border-club-200 text-xs font-mono font-black text-club-900 transition flex items-center gap-1.5"
                  >
                    <span>{e.word}</span>
                    <span className="text-[10px] font-sans font-bold text-club-600">
                      {e.points} pts
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Structure du programme */}
            <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-3">
              <h3 className="text-base font-black text-amber-300">Comment le programme a été conçu</h3>
              <ul className="text-xs sm:text-sm text-slate-300 space-y-2 leading-relaxed">
                <li>
                  • <strong>Zéro déchet :</strong> contrairement à une liste brute, les
                  conjugaisons verbales en <code>-EZ</code> (<code>AIMEZ</code>, <code>PARLEZ</code>…)
                  et les pluriels réguliers en <code>+S</code> à partir de 4 lettres ont été écartés
                  pour ne garder que les racines utiles.
                </li>
                <li>
                  • <strong>Palier 1 · Maître Lettres Chères ({MASTER_TIER_BATCHES} lots) :</strong> les{' '}
                  {MASTER_TIER_WORDS.toLocaleString('fr-FR')} mots essentiels de 2 à 5 lettres,
                  classés par longueur croissante.
                </li>
                <li>
                  • <strong>Palier 2 · Panthéon ({ELITE_TIER_BATCHES} lots) :</strong> les{' '}
                  {ELITE_TIER_WORDS.toLocaleString('fr-FR')} mots de 6 lettres, débloqués dès le
                  Palier 1 terminé.
                </li>
                <li>
                  • <strong>Entraînement plateau intégré :</strong> l’onglet{' '}
                  <Link
                    to={programme.plateau}
                    className="text-club-300 underline font-bold inline-flex items-center gap-0.5"
                  >
                    Training <ChevronRight className="w-3 h-3" />
                  </Link>{' '}
                  te fait poser tes mots à lettres chères sur une vraie grille 15×15.
                </li>
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ClubExpensivePage;
