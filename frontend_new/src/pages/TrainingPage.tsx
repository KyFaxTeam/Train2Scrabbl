import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { generateBatch } from '../services/trainingService';
import type { Puzzle, TrainingMode } from '../services/trainingService';
import { pseudoCourant, AucunVerbeJoue } from '../services/verbTargetsService';
import { firebaseVerbsService } from '../services/firebaseVerbsService';
import { firebaseExpensiveService } from '../services/firebaseExpensiveService';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useCapTraining } from '../components/Challenge/useChallenge';
import { TrainingBubble } from '../components/Challenge/TrainingBubble';
import { challengeService, isTrainingCardPending, CHALLENGE_START_MS, CHALLENGE_END_MS } from '../services/challengeService';
import { Rack3D } from '../components/Training/Rack3D';
import { CheresBilan, CheresIntro } from '../components/Training/CheresUi';
import { MotsRevises } from '../components/Training/MotsRevises';
import { ChoixDuLot } from '../components/Training/ChoixDuLot';
import {
    aServir, appliquerIssue, cleMot, lireRevue, lotAReviser, motsDuLot, noterGrilleDuLot, obligatoiresAFaire, premierCoup, CLE_DU_MODE,
    type CleRevue, type EtatLot, type IssueGrille, type RevueLot,
} from '../services/trainingProgressService';
import { choisirMelange, garderSession, lireSession, melangeChoisi, marquerFinie, oublierSession, type SessionTraining } from '../services/trainingSession';
import { lienGrille } from '../services/grillePartagee';
import { partager } from '../services/partage';
import { PROGRAMMES } from '../data/programmesClub';
import { noterExercice } from '../services/trainingHistory';
import { lireObligatoires, ordreDuLot } from '../services/journalErreurs';
import { MoveChecker } from '../engine/services/MoveChecker';
import { LETTRES_CHERES, introCheresVue, leconDuTop, marquerIntroCheresVue, type LigneBilan } from '../components/Training/cheres';
import { EngineWorkerClient, type InitProgress, type MoveReview } from '../engine/WorkerClient';
import { ArenaBoard, type Curseur } from '../components/Arena/ArenaBoard';
import { BOARD_SIZE } from '../constants';
import { useLearningStore } from '../store/useLearningStore';
import { XPFeedback } from '../components/Learning/XPFeedback';
import { useTouchDragDrop } from '../hooks/useTouchDragDrop';
import type { WordMastery } from '../types';
import { clsx } from 'clsx';
import confetti from 'canvas-confetti';
import { RefreshCw, Check, Eye, Flame, Loader2, AlertTriangle, Undo2, Shuffle, ArrowRight, ZoomIn, ZoomOut, X, SkipForward, LogIn, Dumbbell, Trophy, Layers, Gem, BookOpenCheck, ListChecks, Share2 } from 'lucide-react';

const MODE_KEY = 'faizers_training_mode';
const ZOOM_KEY = 'faizers_training_zoom';

function modeInitial(search: string): TrainingMode {
    const isChallengeOver = Date.now() >= CHALLENGE_END_MS;
    const param = new URLSearchParams(search).get('mode');
    if (param === 'cheres') return 'cheres';
    if (param === 'verbes') return 'verbes';
    if (param === 'libre') return 'libre';
    if (param === 'longs') return 'longs';
    if (param === 'courts') return 'courts';
    // Lien du CAP 125 : /training?mode=cap (uniquement si le défi est en cours)
    if (!isChallengeOver && param === 'cap') return 'cap';
    try {
        const saved = localStorage.getItem(MODE_KEY);
        if (saved === 'cap' && isChallengeOver) {
            localStorage.setItem(MODE_KEY, 'verbes');
            return 'verbes';
        }
        if (saved === 'libre' || saved === 'longs' || saved === 'courts' || saved === 'cheres' || saved === 'verbes' || (saved === 'cap' && !isChallengeOver)) return saved;
        // Premiere visite sans compte : les verbes demandent un pseudo, les
        // lettres cheres se jouent tout de suite. C'est la porte d'entree du club.
        return pseudoCourant() ? 'verbes' : 'cheres';
    } catch {
        return 'verbes';
    }
}

/** Libelles des onglets sur telephone. */
const COURT: Partial<Record<TrainingMode, string>> = { cheres: 'Chères', libre: '7 L', longs: '8 L+', courts: '4-5 L' };

const DIFFICULTY_LABEL: Record<Puzzle['metadata']['difficulty'], string> = {
    facile: 'Facile',
    moyen: 'Moyen',
    difficile: 'Difficile',
};

/** Un collage montre sur le plateau apres coup. */
interface Collage {
    word: string;
    row: number;
    col: number;
    direction: 'H' | 'V';
    score: number;
}

interface PlayResult {
    correct: boolean;
    top: Collage | null;
    title: string;
    playedWord: string;
    expectedWord: string;
    playedScore: number | null;
    bestScore: number | null;
    wordsFormed: string[];
    mastery?: WordMastery;
    /** Le coup a commenter (celui du joueur s'il a trouve, sinon la solution). */
    coup: { word: string; row: number; col: number; direction: 'H' | 'V' };
}

interface TrainingPageProps {
    /** Ouvert dans l'onglet Training d'un club : la categorie est celle du club. */
    modeFixe?: TrainingMode;
    /** Verbes sans pseudo ou sans lot joue : le club ouvre son pseudo ou ses lots. */
    versLeClub?: () => void;
    /**
     * Une seule grille, recue par un lien : on y cherche le top. Elle se joue hors
     * des lots, donc rien n'est inscrit au suivi du joueur ni a sa session.
     */
    partagee?: Puzzle;
}

const TrainingPage: React.FC<TrainingPageProps> = ({ modeFixe, versLeClub, partagee }) => {
    const navigate = useNavigate();
    const { recordTestResult, sessionCorrectStreak, startSession, endSession } = useLearningStore();

    const [puzzles, setPuzzles] = useState<Puzzle[]>([]);
    const [currentPuzzleIndex, setCurrentPuzzleIndex] = useState(0);
    const [placedTiles, setPlacedTiles] = useState<{ row: number; col: number; char: string; rackId: number }[]>([]);
    const [selectedRackTile, setSelectedRackTile] = useState<number | null>(null);
    /** Case choisie sur le plateau : les lettres touchees ensuite s'y posent l'une apres l'autre. */
    const [curseur, setCurseur] = useState<Curseur | null>(null);
    const [rackTiles, setRackTiles] = useState<{ char: string; id: number; used: boolean }[]>([]);
    const [feedback, setFeedback] = useState<'idle' | 'checking' | 'refused' | 'alternative' | 'success' | 'error'>('idle');
    const [refusal, setRefusal] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [progress, setProgress] = useState<InitProgress | null>(null);
    const [puzzleStartTime, setPuzzleStartTime] = useState<number>(Date.now());
    const [revealSolution, setRevealSolution] = useState(false);
    const [showXPFeedback, setShowXPFeedback] = useState(false);
    const [lastResult, setLastResult] = useState<PlayResult | null>(null);
    /** Collage montre en vert une fois l'exercice termine (par defaut : la solution du lot). */
    const [correction, setCorrection] = useState<Collage | null>(null);
    /** Apres une reussite : le coup du joueur, pour comparer avec le meilleur. */
    const [monCoup, setMonCoup] = useState<{ word: string; score: number } | null>(null);
    const [voirMonCoup, setVoirMonCoup] = useState(false);
    /** Mode verbes impossible : joueur non connecte, ou aucun verbe joue. */
    const [aucunVerbe, setAucunVerbe] = useState<{ connecte: boolean } | null>(null);
    const [annonce, setAnnonce] = useState<string | null>(null);
    /** Lettres cheres : les grilles jouees du lot, et le bilan affiche a la fin. */
    const [bilan, setBilan] = useState<LigneBilan[]>([]);
    const [voirBilan, setVoirBilan] = useState(false);
    const [introCheres, setIntroCheres] = useState(() => !introCheresVue());
    /** La liste des mots deja travailles (KPI de l'entrainement). */
    const [voirMots, setVoirMots] = useState(false);
    /** Revision d'un lot sur plateau : le lot, ses mots, et son avancement en base. */
    const [revue, setRevue] = useState<{ cle: CleRevue; lot: number; mots: string[]; etat: RevueLot | null } | null>(null);
    // Lu par startNewBatch et nextPuzzle, appeles depuis des fermetures plus anciennes que le rendu
    const revueRef = useRef(revue);
    /** Les obligatoires de la categorie du lot en revision : mot -> date de sa derniere erreur. */
    const obligRef = useRef<{ cle: CleRevue; oblig: Map<string, number> } | null>(null);
    /** Lot dont on vient de retrouver le dernier obligatoire : l'avis « passe au suivant ». */
    const [lotValide, setLotValide] = useState<number | null>(null);
    const majRevue = (r: typeof revue) => { revueRef.current = r; setRevue(r); };
    const [revueFinie, setRevueFinie] = useState(false);
    const [voirLots, setVoirLots] = useState(false);
    /** Le lot se calcule encore (les grilles arrivent une a une). */
    const generationEnCours = useRef(false);
    /** Le joueur a fini les grilles deja pretes : la suivante s'affichera des qu'elle arrive. */
    const attenteSuivante = useRef(false);
    const [attente, setAttente] = useState(false);
    const annonceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const annoncer = (texte: string) => {
        setAnnonce(texte);
        if (annonceTimer.current) clearTimeout(annonceTimer.current);
        annonceTimer.current = setTimeout(() => setAnnonce(null), 2600);
    };
    /** Le lien de la grille affichee vient d'etre copie (navigateur sans fenetre de partage). */
    const [lienCopie, setLienCopie] = useState(false);
    const batchToken = useRef(0);
    const resolvingPuzzle = useRef(false);
    /** Derniere grille enregistree (trouvee, ratee ou passee) : elle ne se rejoue pas au retour. */
    const grilleFinie = useRef<string | null>(null);
    const location = useLocation();
    const isChallengeOver = Date.now() >= CHALLENGE_END_MS;
    const [mode, setMode] = useState<TrainingMode>(() => modeFixe ?? modeInitial(location.search));
    const pseudo = useMemo(() => pseudoCourant(), []);
    const slug = useMemo(() => (pseudo ? firebaseVerbsService.slugify(pseudo) : ''), [pseudo]);
    // Training CAP 125 : uniquement les verbes rates dans les lots du defi
    const cap = useCapTraining(slug);
    const capRef = useRef(cap);
    useEffect(() => { capRef.current = cap; });

    // L'ancienne adresse /training ramene au dernier club ou l'on s'est entraine
    useEffect(() => {
        if (modeFixe && !partagee) try { localStorage.setItem(MODE_KEY, modeFixe); } catch { /* sans consequence */ }
    }, [modeFixe, partagee]);

    // Si le challenge est terminé, on bascule automatiquement le mode hors de 'cap'
    useEffect(() => {
        if (mode === 'cap' && isChallengeOver) {
            setMode('verbes');
            try { localStorage.setItem(MODE_KEY, 'verbes'); } catch { /* ignore */ }
        }
    }, [mode, isChallengeOver]);
    /** Plus aucun verbe a retrouver dans le training CAP. */
    const [capVide, setCapVide] = useState(false);
    const [capClosed, setCapClosed] = useState(false);
    const capLance = useRef(false);

    // Le plateau prend le plus grand carre qui tient dans l'espace libre. Sur un
    // ecran tout en hauteur (telephone) ce carre laisse du vide au-dessus et en
    // dessous : la loupe agrandit alors le plateau a toute la hauteur, et on le
    // fait defiler de cote. Les cases passent de ~24 a ~40 px a 375 px de large.
    const boardAreaRef = useRef<HTMLDivElement>(null);
    const boardScrollRef = useRef<HTMLDivElement>(null);
    const [area, setArea] = useState<{ w: number; h: number } | null>(null);
    // null : pas de choix du joueur - on zoome d'office sur telephone
    const [zoom, setZoom] = useState<boolean | null>(() => {
        try {
            const v = localStorage.getItem(ZOOM_KEY);
            return v === null ? null : v === '1';
        } catch { return null; }
    });
    const basculerZoom = () => {
        const z = !zoomActif;
        try { localStorage.setItem(ZOOM_KEY, z ? '1' : '0'); } catch { /* preference non conservee */ }
        setZoom(z);
    };
    useEffect(() => {
        const el = boardAreaRef.current;
        if (!el) return;
        const ro = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            setArea({ w: Math.floor(width), h: Math.floor(height) });
        });
        ro.observe(el);
        return () => ro.disconnect();
    });
    const MARGE = 8;
    const tailleAjustee = area ? Math.max(200, Math.min(area.w, area.h) - MARGE) : null;
    const tailleZoom = area ? Math.min(Math.max(area.w, area.h) - MARGE, 760) : null;
    // La loupe n'a de sens que si elle agrandit nettement le plateau
    const zoomUtile = !!(tailleAjustee && tailleZoom && tailleZoom > tailleAjustee * 1.2);
    // Telephone (zone etroite et plus haute que large) : loupe d'office
    const telephone = !!area && area.w < 520 && area.h > area.w * 1.1;
    const zoomActif = zoomUtile && (zoom ?? telephone);
    const boardSize = zoomActif ? tailleZoom : tailleAjustee;

    const currentPuzzle = puzzles[currentPuzzleIndex];

    /** Le joueur reprend la main apres un refus : le message et le bouton rouge s'effacent. */
    const effacerRefus = () => {
        setRefusal(null);
        setFeedback(f => (f === 'refused' || f === 'alternative' ? 'idle' : f));
    };

    // D&D: drop handler used by both desktop and touch
    const handleDropTile = useCallback((rackId: number, row: number, col: number) => {
        const puzzle = puzzles[currentPuzzleIndex];
        if (!puzzle || revealSolution) return;
        const isInitial = puzzle.boardConfig.initialTiles.some(t => t.row === row && t.col === col);
        if (isInitial) return;

        const existingPlaced = placedTiles.find(t => t.row === row && t.col === col);
        if (existingPlaced) {
            setPlacedTiles(prev => prev.filter(t => t !== existingPlaced));
            setRackTiles(prev => prev.map(t => t.id === existingPlaced.rackId ? { ...t, used: false } : t));
        }

        const rackTile = rackTiles.find(t => t.id === rackId);
        if (!rackTile) return;

        setPlacedTiles(prev => {
            const withoutOld = prev.filter(t => t.rackId !== rackId);
            return [...withoutOld, { row, col, char: rackTile.char, rackId }];
        });
        setRackTiles(prev => prev.map(t => t.id === rackId ? { ...t, used: true } : t));
        setSelectedRackTile(null);
        setCurseur(null);
        effacerRefus();
    }, [puzzles, currentPuzzleIndex, placedTiles, rackTiles, revealSolution]);

    /**
     * Range un jeton a la place `slot` du chevalet. Venant du chevalet, il change
     * de place (on reordonne ses lettres) ; venant du plateau, il y est repris.
     */
    const handleRackDrop = useCallback((rackId: number, slot: number) => {
        if (revealSolution) return;
        setPlacedTiles(prev => prev.filter(t => t.rackId !== rackId));
        setRackTiles(prev => {
            const from = prev.findIndex(t => t.id === rackId);
            if (from === -1) return prev;
            const reste = prev.filter((_, i) => i !== from);
            reste.splice(Math.max(0, Math.min(slot, reste.length)), 0, { ...prev[from], used: false });
            return reste;
        });
        setSelectedRackTile(null);
        effacerRefus();
    }, [revealSolution]);

    const melangerChevalet = () => {
        setRackTiles(prev => {
            const a = [...prev];
            for (let i = a.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [a[i], a[j]] = [a[j], a[i]];
            }
            return a;
        });
        setSelectedRackTile(null);
    };

    const { dragState, ghostRef, handleTouchStart, handleTouchMove, handleTouchEnd } = useTouchDragDrop(handleDropTile, handleRackDrop);

    useEffect(() => {
        startSession();
        // Le mode CAP attend le training du joueur (effet suivant)
        if (partagee) {
            setPuzzles([partagee]);
            setupPuzzle(partagee);
        } else if (mode !== 'cap' && !ouvrirLotDemande() && !reprendre(mode)) lancer(mode);
        return () => {
            sauver();
            batchToken.current++; // les grilles encore en calcul n'interessent plus personne
            endSession();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // La session en cours, telle qu'affichee. Dans un ref : le demontage et la
    // mise en veille du telephone lisent la derniere, pas celle de leur fermeture.
    const aGarder = useRef<{ mode: TrainingMode; debut: number; session: Omit<SessionTraining, 'ecoule' | 'finie'> } | null>(null);
    useEffect(() => {
        aGarder.current = partagee || puzzles.length === 0 ? null : {
            mode, debut: puzzleStartTime,
            session: {
                puzzles, index: currentPuzzleIndex, poses: placedTiles, chevalet: rackTiles,
                solutionVue: revealSolution, correction, monCoup, bilan, voirBilan, serie: sessionCorrectStreak,
                revue: revue && { cle: revue.cle, lot: revue.lot, etat: revue.etat },
            },
        };
    });
    const sauver = () => {
        const g = aGarder.current;
        if (!g) return;
        garderSession(slug, g.mode, {
            ...g.session,
            ecoule: Date.now() - g.debut,
            finie: grilleFinie.current === g.session.puzzles[g.session.index]?.id,
        });
    };
    useEffect(() => {
        sauver();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [puzzles, currentPuzzleIndex, placedTiles, rackTiles, revealSolution, correction, monCoup, bilan, voirBilan, revue, sessionCorrectStreak]);

    // Ecran eteint ou autre application : on garde la grille, et le chrono s'arrete
    useEffect(() => {
        let parti = 0;
        const onVisibilite = () => {
            if (document.hidden) {
                parti = Date.now();
                sauver();
            } else if (parti) {
                const absence = Date.now() - parti;
                parti = 0;
                setPuzzleStartTime(t => t + absence);
            }
        };
        document.addEventListener('visibilitychange', onVisibilite);
        return () => document.removeEventListener('visibilitychange', onVisibilite);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Mode CAP : on lance des que l'inscription et le training sont lus ; un non-inscrit repart sur ses verbes
    useEffect(() => {
        if (mode !== 'cap' || !cap.loaded || capLance.current) return;
        capLance.current = true;
        if (cap.member) startNewBatch('cap');
        else changerMode('verbes');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mode, cap.loaded, cap.member]);

    const setupPuzzle = (puzzle: Puzzle) => {
        resolvingPuzzle.current = false;
        setPlacedTiles([]);
        setCurseur(null);
        setFeedback('idle');
        effacerRefus();
        setRevealSolution(false);
        setCorrection(null);
        setMonCoup(null);
        setVoirMonCoup(false);
        setSelectedRackTile(null);
        setRackTiles(puzzle.rack.map((char, i) => ({ char, id: i, used: false })));
        setPuzzleStartTime(Date.now());
        setShowXPFeedback(false);
        setLienCopie(false);
    };

    const changerMode = (m: TrainingMode) => {
        if (m === mode) return;
        setMode(m);
        try { localStorage.setItem(MODE_KEY, m); } catch { /* preference non conservee */ }
        if (m === 'cap') capLance.current = true;
        majRevue(null);
        setRevueFinie(false);
        if (!reprendre(m)) lancer(m);
    };

    /**
     * Retrouver la grille laissee en changeant d'onglet, avec ses jetons poses.
     * Faux s'il n'y a rien a reprendre.
     */
    const reprendre = (m: TrainingMode): boolean => {
        const s = lireSession(slug, m);
        if (!s) return false;
        const r = s.revue && { ...s.revue, mots: motsDuLot(s.revue.cle, s.revue.lot) };
        majRevue(r);
        if (r) {
            // Le lot a pu avancer sur un autre appareil
            void lireRevue(slug, r.cle, r.lot).then(etat => {
                const cur = revueRef.current;
                if (etat && cur && cur.cle === r.cle && cur.lot === r.lot) majRevue({ ...cur, etat });
            });
        }
        if (s.puzzles.length === 0) {
            startNewBatch(m, r);
            return true;
        }

        // Grille deja enregistree, joueur parti avant d'enchainer : on passe a la suivante
        const aPasser = s.finie && !s.solutionVue && !s.voirBilan;
        const index = aPasser && s.index < s.puzzles.length - 1 ? s.index + 1 : s.index;
        setError(null);
        setAucunVerbe(null);
        setPuzzles(s.puzzles);
        setCurrentPuzzleIndex(index);
        setBilan(s.bilan);
        setVoirBilan(s.voirBilan);
        setupPuzzle(s.puzzles[index]);
        attenteSuivante.current = false;
        setAttente(false);
        if (index === s.index) {
            grilleFinie.current = s.finie ? s.puzzles[index].id : null;
            setPlacedTiles(s.poses);
            setRackTiles(s.chevalet);
            setPuzzleStartTime(Date.now() - s.ecoule);
            setRevealSolution(s.solutionVue);
            setCorrection(s.correction);
            setMonCoup(s.monCoup);
            if (aPasser) {
                // Derniere grille prete : la suite arrive, ou le lot est fini
                resolvingPuzzle.current = true;
                attenteSuivante.current = true;
                setAttente(true);
            }
        }
        useLearningStore.setState({ sessionCorrectStreak: s.serie });
        if (!s.voirBilan) startNewBatch(m, r, s.puzzles);
        return true;
    };

    /** Les verbes du training CAP encore a retrouver, les plus resistants d'abord. */
    const verbesCap = (cards = capRef.current.cards) => Object.entries(cards)
        .filter(([, carte]) => isTrainingCardPending(carte))
        .sort(([, a], [, b]) => (b.misses - b.hits) - (a.misses - a.hits) || a.addedAt - b.addedAt)
        .map(([verbe, carte]) => ({ verbe, lot: carte.lot, misses: carte.misses }));

    /** `reprise` : les grilles deja pretes d'une session retrouvee ; on ne calcule que celles qui manquent. */
    const startNewBatch = async (m: TrainingMode = mode, r: typeof revue = revueRef.current, reprise: Puzzle[] = []) => {
        // Un lot arrivant par morceaux, il faut savoir a quel lot chaque
        // exercice appartient : sans ce jeton, le double montage de
        // `StrictMode` (et un clic de plus sur « nouveau lot ») empilaient deux
        // series dans la meme liste — l'ecran annoncait 1/10.
        const token = ++batchToken.current;

        try {
            if (reprise.length === 0) {
                setError(null);
                setAucunVerbe(null);
                setCapVide(false);
                setCapClosed(false);
                setPuzzles([]);
                setCurrentPuzzleIndex(0);
                setBilan([]);
                setVoirBilan(false);
                attenteSuivante.current = false;
                setAttente(false);
                // Un lot en revision se reprend meme si l'on part avant sa premiere grille
                if (r) {
                    garderSession(slug, m, {
                        puzzles: [], index: 0, poses: [], chevalet: [], ecoule: 0, finie: false, solutionVue: false,
                        correction: null, monCoup: null, bilan: [], voirBilan: false, serie: 0,
                        revue: { cle: r.cle, lot: r.lot, etat: r.etat },
                    });
                } else {
                    oublierSession(slug, m);
                }
            }
            if (m === 'cap' && !challengeService.trainingOpen(capRef.current.me)) {
                setCapClosed(true);
                return;
            }
            const verbes = m === 'cap' ? verbesCap(await challengeService.readTraining(slug)) : [];
            if (batchToken.current !== token) return;
            if (m === 'cap' && verbes.length === 0) {
                setCapVide(true);
                return;
            }
            EngineWorkerClient.getInstance().setProgressListener(setProgress);

            // Revision d'un lot : une grille par mot encore a retrouver, les plus rates d'abord.
            // Les mots rates reviennent au lot suivant, jusqu'a ce que tout soit retrouve.
            let aReviser: string[] = [];
            if (r) {
                const prets = new Set(reprise.map(p => p.revue?.mot));
                // Les mots les plus rates d'abord : Betes (meme resolues), passages rates, hesitations
                // Les obligatoires d'abord (Betes, mots faux tapes, longues attentes), puis le facultatif
                const oblig = await lireObligatoires(slug, r.cle);
                if (batchToken.current !== token) return;
                obligRef.current = { cle: r.cle, oblig };
                const aFaire = new Set(obligatoiresAFaire(r.mots, r.etat, oblig).map(cleMot));
                aReviser = ordreDuLot(aServir(r.mots, r.etat, oblig).filter(mot => !prets.has(mot)), aFaire, r.etat?.rates);
                if (aReviser.length === 0 && reprise.length === 0) {
                    oublierSession(slug, m);
                    setRevueFinie(true);
                    return;
                }
            }

            // Le premier exercice s'affiche des qu'il est pret, les suivants se
            // calculent pendant que le joueur cherche. Auparavant les cinq
            // etaient generes en serie avant le premier pixel utile.
            let first = reprise.length === 0;
            const manquants = r ? aReviser.length : 5 - reprise.length;
            const dejaLa = new Set(reprise.map(p => p.origine?.verbe ?? p.solution.word));
            let prets = reprise.length;
            generationEnCours.current = true;
            // En reprise, deux cibles de reserve : un mot deja dans le lot est ecarte
            const lot = manquants <= 0 ? [] : await generateBatch(reprise.length > 0 && !r ? manquants + 2 : manquants, (puzzle) => {
                if (batchToken.current !== token || dejaLa.has(puzzle.origine?.verbe ?? puzzle.solution.word)) return;
                const index = prets++;
                setPuzzles(prev => [...prev, puzzle]);
                if (first) {
                    first = false;
                    setupPuzzle(puzzle);
                    setProgress(null);
                } else if (attenteSuivante.current) {
                    attenteSuivante.current = false;
                    setAttente(false);
                    setCurrentPuzzleIndex(index);
                    setupPuzzle(puzzle);
                }
            }, m, m === 'cap' ? {
                verbes,
            } : undefined, r ? {
                cle: r.cle, lot: r.lot, mots: aReviser,
                onInjouable: (mot) => { void noterIssue(r.cle, r.lot, mot, 'injouable'); },
            } : undefined, () => batchToken.current === token && prets < reprise.length + manquants);
            if (batchToken.current !== token) return;
            generationEnCours.current = false;
            // Aucun mot restant n'a pu donner de grille : le lot est fini
            if (r && lot.length === 0 && reprise.length === 0) {
                oublierSession(slug, m);
                setRevueFinie(true);
                return;
            }
            // Le joueur attendait une grille qui ne viendra pas (lot plus court) : fin du lot
            if (attenteSuivante.current) {
                attenteSuivante.current = false;
                setAttente(false);
                if (m === 'cheres' && prets > 0 && !r) setVoirBilan(true);
                else lancer(m);
            }
        } catch (e) {
            // Une grille retrouvee reste jouable meme si la suite n'a pas pu se calculer
            if (reprise.length > 0 && !attenteSuivante.current) {
                console.warn('Suite du lot non calculée', e);
                return;
            }
            if (e instanceof AucunVerbeJoue) {
                if (batchToken.current === token) setAucunVerbe({ connecte: e.connecte });
                return;
            }
            console.error('Echec du lot d entrainement', e);
            if (batchToken.current === token) {
                setError(e instanceof Error ? e.message : "Impossible de charger l’entraînement.");
            }
        } finally {
            if (batchToken.current === token) generationEnCours.current = false;
            EngineWorkerClient.getInstance().setProgressListener(null);
            setProgress(null);
        }
    };

    const estFixe = (row: number, col: number) => !!currentPuzzle?.boardConfig.initialTiles.some(t => t.row === row && t.col === col);
    const estPrise = (row: number, col: number) => estFixe(row, col) || placedTiles.some(t => t.row === row && t.col === col);

    /** La premiere case libre a partir de celle-ci (elle comprise ou non), dans le sens du curseur. */
    const caseLibre = ({ row, col, direction }: Curseur, comprise: boolean): Curseur | null => {
        const [dr, dc] = direction === 'H' ? [0, 1] : [1, 0];
        let r = comprise ? row : row + dr;
        let c = comprise ? col : col + dc;
        while (r < BOARD_SIZE && c < BOARD_SIZE && estPrise(r, c)) { r += dr; c += dc; }
        return r < BOARD_SIZE && c < BOARD_SIZE ? { row: r, col: c, direction } : null;
    };

    const poserAuCurseur = (index: number, depart: Curseur) => {
        const tile = rackTiles[index];
        const cible = caseLibre(depart, true);
        if (!tile || tile.used || !cible) return;
        setPlacedTiles(prev => [...prev, { row: cible.row, col: cible.col, char: tile.char, rackId: tile.id }]);
        setRackTiles(prev => prev.map((t, i) => i === index ? { ...t, used: true } : t));
        setSelectedRackTile(null);
        // Chevalet vide : le curseur reste sur le dernier jeton, que Retour arriere peut reprendre
        const suite = rackTiles.filter(t => !t.used).length > 1 ? caseLibre(cible, false) : null;
        setCurseur(suite ?? cible);
        effacerRefus();
    };

    const reprendreJeton = (jeton: { row: number; col: number; rackId: number }) => {
        setPlacedTiles(prev => prev.filter(t => t.rackId !== jeton.rackId));
        setRackTiles(prev => prev.map(t => t.id === jeton.rackId ? { ...t, used: false } : t));
        effacerRefus();
    };

    /** Le sens du mot en cours : celui des jetons deja poses, sinon celui du dernier curseur. */
    const sensPour = (row: number, col: number): 'H' | 'V' => {
        if (placedTiles.some(t => t.row === row)) return 'H';
        if (placedTiles.some(t => t.col === col)) return 'V';
        return curseur?.direction ?? 'H';
    };

    // Case d'abord, puis les lettres ; ou lettre d'abord, puis sa case. Les deux marchent.
    const handleRackClick = (index: number) => {
        if (rackTiles[index].used || revealSolution) return;
        if (curseur && caseLibre(curseur, true)) poserAuCurseur(index, curseur);
        else setSelectedRackTile(selectedRackTile === index ? null : index);
    };

    const handleBoardClick = (row: number, col: number) => {
        if (revealSolution || estFixe(row, col)) return;
        const pose = placedTiles.find(t => t.row === row && t.col === col);
        if (pose) {
            // Le jeton revient au chevalet, et la case attend sa remplacante
            reprendreJeton(pose);
            setCurseur({ row, col, direction: curseur?.direction ?? (placedTiles.some(t => t !== pose && t.col === col) ? 'V' : 'H') });
            return;
        }
        if (selectedRackTile !== null) {
            poserAuCurseur(selectedRackTile, { row, col, direction: sensPour(row, col) });
            return;
        }
        // Toucher deux fois la meme case : le mot change de sens
        setCurseur(curseur?.row === row && curseur.col === col
            ? { row, col, direction: curseur.direction === 'H' ? 'V' : 'H' }
            : { row, col, direction: sensPour(row, col) });
    };

    const handleLettre = (char: string) => {
        if (revealSolution || !curseur) return;
        const index = rackTiles.findIndex(t => t.char === char && !t.used);
        if (index !== -1) poserAuCurseur(index, curseur);
    };

    /** Retour arriere : reprend le jeton du curseur, sinon le precedent dans le sens du mot. */
    const handleEffacer = () => {
        if (revealSolution || !curseur) return;
        const [dr, dc] = curseur.direction === 'H' ? [0, 1] : [1, 0];
        let { row, col } = curseur;
        if (!placedTiles.some(t => t.row === row && t.col === col)) {
            do { row -= dr; col -= dc; } while (row >= 0 && col >= 0 && estFixe(row, col));
        }
        if (row < 0 || col < 0) return;
        const pose = placedTiles.find(t => t.row === row && t.col === col);
        if (pose) reprendreJeton(pose);
        setCurseur({ ...curseur, row, col });
    };

    const resetPlacement = () => {
        setPlacedTiles([]);
        setRackTiles(prev => prev.map(t => ({ ...t, used: false })));
        setSelectedRackTile(null);
        setCurseur(null);
        effacerRefus();
        setFeedback('idle');
    };

    /** Cle de repetition espacee, au format attendu par le magasin :
     *  `tirage - lettre d extension - mot`. Le champ du milieu est vide ici
     *  (l entrainement ne travaille pas de rallonge), mais il doit exister :
     *  `updateAfterTest` decoupe la cle sur les tirets et prend `slice(2)` comme
     *  mot. Avec une cle en deux morceaux, le mot enregistre etait la chaine
     *  vide - et les revisions qui revenaient plus tard ne portaient sur rien. */
    /** Mots courts : on cherche le meilleur coup de la grille, pas un scrabble. */
    const topCherche = !!partagee || mode === 'cheres' || mode === 'courts';

    const buildWordId = (puzzle: Puzzle) => `${[...puzzle.rack].sort().join('')}--${puzzle.solution.word}`;

    /** Inscrit l'exercice dans le suivi du club (mode verbes ou lettres cheres, joueur connecte). */
    const suivreExercice = async (puzzle: Puzzle, resultat: 'trouve' | 'passe' | 'solution') => {
        if (!puzzle.origine || !pseudo) return;
        // Training CAP 125 : trouve, le verbe en sort ; passe ou solution vue, il reste et reviendra
        if (puzzle.origine.source === 'cap') {
            await challengeService.recordTrainingResult(slug, puzzle.origine.verbe, resultat === 'trouve' ? 'hit' : resultat === 'passe' ? 'pass' : 'miss');
            return;
        }
        if (puzzle.origine.source.startsWith('cheres-')) {
            await firebaseExpensiveService.recordTrainingOutcome(
                firebaseExpensiveService.slugify(pseudo),
                puzzle.origine.verbe,
                { passed: resultat === 'trouve', seconds: (Date.now() - puzzleStartTime) / 1000 }
            );
            return;
        }
        firebaseVerbsService.recordTrainingResult(
            firebaseVerbsService.slugify(pseudo),
            puzzle.origine.verbe,
            resultat,
            (Date.now() - puzzleStartTime) / 1000
        );
    };

    /** Inscrit l'issue d'une grille du lot : tout de suite a l'ecran, puis en base. */
    const noterIssue = async (cle: CleRevue, lot: number, mot: string, issue: IssueGrille) => {
        const cur = revueRef.current;
        if (!cur || cur.cle !== cle || cur.lot !== lot) return;
        const etat = appliquerIssue(cur.etat, cur.mots, mot, issue);
        majRevue({ ...cur, etat });
        // Dernier obligatoire retrouve : le lot est valide, le reste est facultatif
        const o = obligRef.current;
        if (issue === 'trouve' && o?.cle === cle
            && obligatoiresAFaire(cur.mots, cur.etat, o.oblig).length > 0
            && obligatoiresAFaire(cur.mots, etat, o.oblig).length === 0) {
            setLotValide(lot);
        }
        const enBase = await noterGrilleDuLot(slug, cle, lot, mot, issue);
        const now = revueRef.current;
        if (enBase && now && now.cle === cle && now.lot === lot) majRevue({ ...now, etat: enBase });
    };

    /**
     * La suite de l'entrainement : le lot en revision s'il y en a un, sinon le lot
     * que le joueur doit reviser, sinon (ou s'il l'a demande) des grilles melangees.
     */
    const lancer = (m: TrainingMode) => {
        const cle = CLE_DU_MODE[m];
        if (revueRef.current || !cle || !slug || melangeChoisi(slug, m)) {
            startNewBatch(m);
            return;
        }
        const token = ++batchToken.current;
        setError(null);
        setAucunVerbe(null);
        setPuzzles([]);
        setVoirBilan(false);
        attenteSuivante.current = false;
        setAttente(false);
        void lotAReviser(slug, cle).then(choix => {
            if (batchToken.current !== token) return;
            const r = choix && { cle, lot: choix.lot, mots: motsDuLot(cle, choix.lot), etat: choix.etat };
            majRevue(r);
            startNewBatch(m, r);
        });
    };

    const commencerRevue = (e: EtatLot) => {
        setLotValide(null);
        const cle = CLE_DU_MODE[mode];
        if (!cle) return;
        setVoirLots(false);
        setRevueFinie(false);
        choisirMelange(slug, mode, false);
        const r = { cle, lot: e.lot, mots: e.mots, etat: e.revue };
        majRevue(r);
        startNewBatch(mode, r);
    };

    /** ?vue=plateau&lot=46, depuis la page du lot. Une revision deja commencee reprend a sa grille. */
    const ouvrirLotDemande = (): boolean => {
        const cle = CLE_DU_MODE[mode];
        const lot = Number(new URLSearchParams(location.search).get('lot'));
        const mots = cle && slug && lot > 0 ? motsDuLot(cle, lot) : [];
        if (!cle || mots.length === 0) return false;
        choisirMelange(slug, mode, false);
        const gardee = lireSession(slug, mode)?.revue;
        if (gardee?.lot === lot) return reprendre(mode);
        const token = ++batchToken.current;
        void lireRevue(slug, cle, lot).then(etat => {
            if (batchToken.current !== token) return;
            const r = { cle, lot, mots, etat };
            majRevue(r);
            startNewBatch(mode, r);
        });
        return true;
    };

    /** Lot termine : le suivant a reviser, ou les grilles melangees s'il n'en reste pas. */
    const lotSuivant = () => {
        majRevue(null);
        setRevueFinie(false);
        lancer(mode);
    };

    const quitterRevue = () => {
        choisirMelange(slug, mode, true);
        majRevue(null);
        setRevueFinie(false);
        startNewBatch(mode, null);
    };

    /** La grille est enregistree : y revenir apres un changement d'onglet ne la compte pas deux fois. */
    const clore = (puzzle: Puzzle) => {
        grilleFinie.current = puzzle.id;
        marquerFinie(slug, mode, puzzle.id);
    };

    const enregistrer = async (puzzle: Puzzle, correct: boolean, review: MoveReview | null, title: string) => {
        const responseTime = Date.now() - puzzleStartTime;
        await suivreExercice(puzzle, correct ? 'trouve' : 'solution');
        const mastery = partagee ? undefined : (await recordTestResult(buildWordId(puzzle), correct, responseTime)).mastery;
        clore(puzzle);
        if (!partagee) noterExercice({
            mot: puzzle.solution.word,
            joue: correct ? review?.verdict.word : undefined,
            tirage: [...puzzle.rack].sort().join(''),
            mode,
            statut: correct ? 'trouve' : 'rate',
            score: correct ? (review?.verdict.score ?? 0) : 0,
            top: review?.top?.score ?? puzzle.solution.score,
            origine: puzzle.origine?.verbe,
            secondes: Math.round(responseTime / 1000),
            lot: puzzle.revue?.lot,
        });
        if (puzzle.revue) void noterIssue(puzzle.revue.cle, puzzle.revue.lot, puzzle.revue.mot, correct ? 'trouve' : 'rate');

        if (correct && review?.verdict.word) {
            setMonCoup({ word: review.verdict.word, score: review.verdict.score ?? 0 });
        }
        if (puzzle.origine?.source.startsWith('cheres-')) {
            setBilan(prev => [...prev, {
                mot: correct ? (review?.verdict.word ?? puzzle.solution.word) : puzzle.solution.word,
                statut: correct ? 'top' : 'rate',
                score: correct ? (review?.verdict.score ?? 0) : 0,
                top: puzzle.solution.score,
            }]);
        }

        setLastResult({
            correct,
            top: review?.top ?? null,
            title,
            playedWord: review?.verdict.word ?? '(rien)',
            expectedWord: puzzle.solution.word,
            playedScore: review?.verdict.score ?? null,
            bestScore: review?.top?.score ?? (correct ? null : puzzle.solution.score),
            wordsFormed: review?.verdict.wordsFormed ?? [],
            mastery,
            coup: correct && review?.verdict.word && review.verdict.direction
                ? { word: review.verdict.word, row: review.verdict.row ?? 0, col: review.verdict.col ?? 0, direction: review.verdict.direction }
                : puzzle.solution,
        });

        if (correct) {
            setFeedback('success');
            confetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        } else {
            setFeedback('error');
            setRevealSolution(true);
        }
        setShowXPFeedback(true);
    };

    const checkAnswer = async () => {
        const puzzle = puzzles[currentPuzzleIndex];
        if (!puzzle || resolvingPuzzle.current || feedback === 'checking' || revealSolution) return;
        resolvingPuzzle.current = true;

        setFeedback('checking');
        effacerRefus();

        let review: MoveReview;
        try {
            review = await EngineWorkerClient.getInstance().checkMove(
                puzzle.boardConfig.initialTiles,
                placedTiles.map(t => ({ row: t.row, col: t.col, char: t.char })),
                puzzle.rack,
                puzzle.origine?.source === 'cap' || puzzle.revue?.cle === 'verbes' ? puzzle.origine?.verbe : undefined,
                topCherche
            );
        } catch (e) {
            resolvingPuzzle.current = false;
            setFeedback('refused');
            setRefusal(e instanceof Error ? e.message : "Le moteur n’a pas pu vérifier ce coup.");
            return;
        }

        const { verdict } = review;

        // Un coup illegal n'est pas une mauvaise reponse : c'est un coup que
        // l'arbitre refuse. On le dit, et le joueur corrige - sans que la
        // repetition espacee enregistre un echec de memoire qui n'en est pas un.
        if (!verdict.legal) {
            resolvingPuzzle.current = false;
            setFeedback('refused');
            setRefusal(verdict.reason ?? "Ce coup n’est pas jouable.");
            return;
        }

        const expected = puzzle.solution.word.toUpperCase();
        const played = (verdict.word ?? '').toUpperCase();
        const scrabble = verdict.tilesUsed === puzzle.rack.length;

        if (topCherche) {
            const isTop = (verdict.score ?? 0) >= puzzle.solution.score;
            // Grille partagee : le meme mot pose ailleurs, pour moins de points, n'est pas le top
            const isTarget = !partagee && played === expected;
            if (!isTarget && !isTop) {
                resolvingPuzzle.current = false;
                setFeedback('refused');
                setRefusal(`${played} est jouable (${verdict.score} pts), mais ce n’est pas le top (${puzzle.solution.score} pts). ${partagee ? 'Cherche encore.' : mode === 'courts' ? `Cherche un mot de ${expected.length} lettres.` : 'Trouve le meilleur coup avec ta lettre chère !'}`);
                return;
            }
        } else if (!scrabble) {
            resolvingPuzzle.current = false;
            const restants = puzzle.rack.length - verdict.tilesUsed;
            setFeedback('refused');
            setRefusal(mode === 'cap'
                ? `Pose toutes les lettres du chevalet pour retrouver la conjugaison attendue. Il reste ${restants} jeton${restants > 1 ? 's' : ''}.`
                : `${played} est jouable (${verdict.score} pts), mais ce n'est pas un scrabble : ` +
                `${restants} jeton${restants > 1 ? 's' : ''} reste${restants > 1 ? 'nt' : ''} au chevalet. ` +
                `Un scrabble pose les sept et rapporte la prime de 50.`
            );
            return;
        }

        if (mode === 'longs' && played.length < 8) {
            resolvingPuzzle.current = false;
            setFeedback('alternative');
            setRefusal(`${played} est un scrabble de 7 lettres (${verdict.score} pts). Cherche encore : il y a un mot de ${expected.length} lettres en t’appuyant sur la grille.`);
            return;
        }

        const targetFound = played === expected || review.matchesVerb
            || (puzzle.revue?.cle === 'sept' || puzzle.revue?.cle === 'longs') && PROGRAMMES[puzzle.revue.cle].solutions(puzzle.revue.mot).includes(played);
        // Revision d'un lot : un autre scrabble est jouable, mais ce n'est pas le mot du lot
        if (!targetFound && puzzle.revue && puzzle.revue.cle !== 'cheres' && puzzle.revue.cle !== 'courts') {
            resolvingPuzzle.current = false;
            setFeedback('alternative');
            setRefusal(`${played} est bien jouable (${verdict.score} pts), mais ce n’est pas le mot du lot ${puzzle.revue.lot} à retrouver. Cherche encore.`);
            return;
        }
        if (!targetFound && puzzle.origine?.source === 'cap') {
            resolvingPuzzle.current = false;
            setFeedback('alternative');
            const top = verdict.score === review.top?.score ? ' C’est le meilleur scrabble de la grille.' : '';
            setRefusal(`${played} est bien jouable (${verdict.score} pts).${top} Pour valider la carte CAP, place une conjugaison de ${puzzle.origine.verbe}.`);
            return;
        }

        const title = partagee ? 'Top trouvé !'
            : mode === 'cheres' ? 'Mot à lettre chère trouvé !'
            : mode === 'courts' ? 'Top de la grille !'
            : puzzle.rack.length !== 7 ? 'Conjugaison trouvée !'
            : targetFound ? 'Scrabble !' : 'Autre scrabble accepté';
        try {
            await enregistrer(puzzle, true, review, title);
        } catch (error) {
            console.warn('Training result could not be saved:', error);
            resolvingPuzzle.current = false;
            setFeedback('refused');
            setRefusal('Résultat non enregistré. Vérifie ta connexion puis valide à nouveau ton coup.');
        }
    };

    const abandonner = async () => {
        const puzzle = puzzles[currentPuzzleIndex];
        if (!puzzle || resolvingPuzzle.current || revealSolution) return;
        resolvingPuzzle.current = true;
        try {
            await enregistrer(puzzle, false, null, 'Solution révélée');
        } catch {
            resolvingPuzzle.current = false;
            setFeedback('refused');
            setRefusal('Résultat non enregistré. Vérifie ta connexion puis réessaie.');
        }
    };

    /**
     * Passer sans voir la reponse : compte comme non trouve (la repetition
     * espacee le reproposera, le suivi du club le range parmi les durs), mais
     * le tirage reste a trouver un autre jour.
     */
    const passer = async () => {
        const puzzle = puzzles[currentPuzzleIndex];
        if (!puzzle || resolvingPuzzle.current || revealSolution || feedback === 'checking') return;
        resolvingPuzzle.current = true;
        try {
            await suivreExercice(puzzle, 'passe');
        } catch {
            resolvingPuzzle.current = false;
            setFeedback('refused');
            setRefusal('Passage non enregistré. Vérifie ta connexion puis réessaie.');
            return;
        }
        clore(puzzle);
        void recordTestResult(buildWordId(puzzle), false, Date.now() - puzzleStartTime);
        noterExercice({
            mot: puzzle.solution.word,
            tirage: [...puzzle.rack].sort().join(''),
            mode,
            statut: 'passe',
            score: 0,
            top: puzzle.solution.score,
            origine: puzzle.origine?.verbe,
            secondes: Math.round((Date.now() - puzzleStartTime) / 1000),
            lot: puzzle.revue?.lot,
        });
        if (puzzle.revue) void noterIssue(puzzle.revue.cle, puzzle.revue.lot, puzzle.revue.mot, 'rate');
        if (puzzle.origine?.source.startsWith('cheres-')) {
            setBilan(prev => [...prev, { mot: puzzle.solution.word, statut: 'passe', score: 0, top: puzzle.solution.score }]);
        }
        annoncer(puzzle.revue
            ? `Passé : ce mot du lot ${puzzle.revue.lot} reviendra avant la fin de la révision.`
            : puzzle.origine?.source === 'cap'
            ? 'Passé : ce verbe reste dans ton training CAP et reviendra.'
            : 'Passé sans voir la réponse : ce tirage reviendra plus tard.');
        nextPuzzle();
    };

    /** Envoyer cette grille : la meme grille et le meme chevalet, sans la reponse. */
    const partagerGrille = async () => {
        if (!currentPuzzle) return;
        const texte = monCoup
            ? `J’ai fait ${monCoup.score} pts sur cette grille de Scrabble. Et toi ?`
            : 'Trouve le meilleur coup sur cette grille de Scrabble !';
        const url = lienGrille({ initialTiles: currentPuzzle.boardConfig.initialTiles, rack: currentPuzzle.rack });
        if (await partager('Faizers · Une grille à résoudre', texte, url) !== 'copie') return;
        setLienCopie(true);
        annoncer('Lien copié : colle-le dans WhatsApp.');
    };

    /** Apres une reussite : fermer la fenetre et montrer le meilleur scrabble sur le plateau. */
    const voirLeMeilleur = () => {
        if (!lastResult?.top) return;
        setCorrection(lastResult.top);
        setShowXPFeedback(false);
        setLastResult(null);
        setVoirMonCoup(false);
        setRevealSolution(true);
    };

    /**
     * Sur une erreur, fermer la fenetre ne passe PAS a l'exercice suivant :
     * elle recouvre le plateau, et c'est justement le plateau qu'il faut
     * regarder - le coup attendu y est affiche. Le joueur enchaine ensuite avec
     * le bouton du bas, quand il a fini de le regarder.
     */
    const handleContinueAfterFeedback = () => {
        const correct = lastResult?.correct ?? false;
        // `lastResult` est remis a zero dans les deux cas : c'est lui qui monte
        // la fenetre. Sans cela, l'enveloppe `fixed inset-0` restait dans le DOM
        // a opacite nulle apres l'animation de sortie et interceptait les clics
        // sur le plateau — verifie dans le navigateur.
        setShowXPFeedback(false);
        setLastResult(null);
        if (correct) nextPuzzle();
    };

    const nextPuzzle = () => {
        if (partagee) {
            navigate('/training');
            return;
        }
        if (currentPuzzleIndex < puzzles.length - 1) {
            const nextIndex = currentPuzzleIndex + 1;
            setCurrentPuzzleIndex(nextIndex);
            setupPuzzle(puzzles[nextIndex]);
        } else if (generationEnCours.current) {
            // La grille suivante se calcule encore : on l'attend au lieu de jeter
            // le lot en cours pour en recommencer un (ce qui arrivait avant).
            attenteSuivante.current = true;
            setAttente(true);
        } else if (mode === 'cheres' && !revueRef.current) {
            setVoirBilan(true);
        } else {
            lancer(mode);
        }
    };

    /** Les jetons du meilleur collage, pour montrer le coup sur le plateau. */
    const solutionTiles = useMemo(() => {
        if (!revealSolution || !currentPuzzle || voirMonCoup) return undefined;
        const { word, row, col, direction } = correction ?? currentPuzzle.solution;
        const occupees = new Set(currentPuzzle.boardConfig.initialTiles.map(t => `${t.row},${t.col}`));

        return word.split('').map((char, i) => ({
            row: row + (direction === 'V' ? i : 0),
            col: col + (direction === 'H' ? i : 0),
            char,
        })).filter(t => !occupees.has(`${t.row},${t.col}`));
    }, [revealSolution, currentPuzzle, correction, voirMonCoup]);

    /**
     * Ce que vaut le coup en cours de pose, affiche sur sa derniere lettre. Le
     * calcul ne lit pas le lexique : il donne les points, pas la validite du
     * mot (ce serait souffler la reponse).
     */
    const apercu = useMemo(() => {
        if (revealSolution || !currentPuzzle || placedTiles.length === 0) return undefined;
        const v = MoveChecker.preview(currentPuzzle.boardConfig.initialTiles, placedTiles);
        if (!v.legal || !v.word || v.row === undefined || v.col === undefined || v.score === undefined) return undefined;
        const fin = v.word.length - 1;
        return {
            row: v.row + (v.direction === 'V' ? fin : 0),
            col: v.col + (v.direction === 'H' ? fin : 0),
            score: v.score,
        };
    }, [revealSolution, currentPuzzle, placedTiles]);

    // Loupe : on recentre la vue sur les jetons du plateau, la ou se joue le coup
    useLayoutEffect(() => {
        const el = boardScrollRef.current;
        if (!el || !area || !boardSize || !currentPuzzle) return;
        const tuiles = currentPuzzle.boardConfig.initialTiles;
        if (!zoomActif || tuiles.length === 0) {
            el.scrollTo({ left: 0, top: 0 });
            return;
        }
        const cols = tuiles.map(t => t.col);
        const rows = tuiles.map(t => t.row);
        const centre = (v: number[]) => (Math.min(...v) + Math.max(...v) + 1) / 2 / 15;
        el.scrollTo({
            left: centre(cols) * boardSize + MARGE / 2 - el.clientWidth / 2,
            top: centre(rows) * boardSize + MARGE / 2 - el.clientHeight / 2,
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [zoomActif, currentPuzzle?.id, boardSize]);

    // Loupe : la case du curseur reste a l'ecran quand le mot avance
    useEffect(() => {
        const el = boardScrollRef.current;
        const cellule = curseur && el?.querySelector(`[data-cell="${curseur.row}-${curseur.col}"]`);
        if (!el || !cellule) return;
        const vue = el.getBoundingClientRect();
        const c = cellule.getBoundingClientRect();
        const hors = (debut: number, fin: number, min: number, max: number, marge: number) =>
            debut < min + marge ? debut - min - marge : fin > max - marge ? fin - max + marge : 0;
        const left = hors(c.left, c.right, vue.left, vue.right, c.width);
        const top = hors(c.top, c.bottom, vue.top, vue.bottom, c.height);
        if (left || top) el.scrollBy({ left, top, behavior: 'smooth' });
    }, [curseur]);

    // Entree : valider le coup, ou passer a l'exercice suivant apres la correction
    const actionPlateau = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey) return;
            if (showXPFeedback || voirLots || voirMots) return;
            const cible = e.target as HTMLElement | null;
            if (cible?.closest('input, textarea, select, a, [contenteditable], [role="dialog"]')) return;
            const bouton = actionPlateau.current;
            if (!bouton || bouton.disabled) return;
            // Après un clic sur le chevalet, le dernier jeton peut encore avoir le focus.
            if (cible?.closest('button') && cible !== bouton && !cible.closest('[data-chevalet]')) return;
            e.preventDefault();
            if (!e.repeat) bouton.click();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [showXPFeedback, voirLots, voirMots]);

    const boutonsMode = modeFixe ? null : (
        <div role="tablist" aria-label="Mode d'entraînement" className="flex bg-slate-100 rounded-full p-0.5 text-xs font-bold shrink-0">
            {(cap.member && !isChallengeOver
                ? [['cap', 'CAP 125'], ['verbes', 'Verbes'], ['cheres', 'Lettres chères'], ['courts', '4 et 5 lettres'], ['libre', '7 lettres'], ['longs', '8 et +']] as const
                : [['verbes', 'Verbes'], ['cheres', 'Lettres chères'], ['courts', '4 et 5 lettres'], ['libre', '7 lettres'], ['longs', '8 et +']] as const
            ).map(([m, label]) => (
                <button
                    key={m}
                    role="tab"
                    data-testid={`training-mode-${m}`}
                    aria-selected={mode === m}
                    onClick={() => changerMode(m)}
                    className={clsx(
                        'px-2.5 sm:px-3 py-1 rounded-full transition-colors whitespace-nowrap inline-flex items-center gap-1',
                        mode === m
                            ? m === 'cap'
                                ? 'bg-cyan-600 text-white shadow-sm'
                                : m === 'cheres'
                                    ? 'bg-purple-600 text-white shadow-sm'
                                    : 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-500 hover:text-slate-700'
                    )}
                >
                    {m === 'cheres' && <Gem className={clsx('w-3 h-3', mode === m ? 'text-purple-200' : 'text-purple-500')} />}
                    {COURT[m] ? <><span className="sm:hidden">{COURT[m]}</span><span className="hidden sm:inline">{label}</span></> : label}
                    {m === 'cap' && mode !== 'cap' && <TrainingBubble count={cap.summary.pending} />}
                </button>
            ))}
        </div>
    );

    const introOverlay = mode === 'cheres' && introCheres ? (
        <CheresIntro connecte={!!pseudo} onStart={() => { marquerIntroCheresVue(); setIntroCheres(false); }} />
    ) : null;

    const avisLotValide = lotValide !== null && (
        <div className="fixed inset-x-0 bottom-4 z-50 flex justify-center px-3" role="status" data-testid="training-lot-valide">
            <div className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-emerald-200">
                <p className="flex items-center gap-2 text-sm font-black text-emerald-700"><Trophy className="h-4 w-4" />Lot {lotValide} validé</p>
                <p className="mt-1 text-xs text-slate-600">Tu as retrouvé tous les mots obligatoires sur le plateau. Le reste du lot est facultatif, tu peux déjà passer au suivant.</p>
                <div className="mt-3 flex gap-2">
                    <button onClick={() => { setLotValide(null); setVoirLots(true); }} className="flex-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-700">Lot suivant</button>
                    <button onClick={() => setLotValide(null)} className="flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Continuer ce lot</button>
                </div>
            </div>
        </div>
    );

    const renderState = (content: React.ReactNode) => (
        <div className="h-full min-h-0 flex flex-col bg-slate-50">
            {introOverlay}
            {avisLotValide}
            {voirMots && <MotsRevises onClose={() => setVoirMots(false)} />}
            {voirLots && CLE_DU_MODE[mode] && <ChoixDuLot cle={CLE_DU_MODE[mode]!} slug={slug} onChoisir={commencerRevue} onClose={() => setVoirLots(false)} onVoirMots={() => { setVoirLots(false); setVoirMots(true); }} onLibre={revue ? () => { setVoirLots(false); quitterRevue(); } : undefined} />}
            {(mode === 'cheres' && voirBilan) && <div className="shrink-0 flex items-center gap-2 border-b border-slate-200 bg-white px-3 h-11">
                {!modeFixe && <h1 className="hidden lg:block text-lg font-bold text-slate-800 mr-1">Entraînement</h1>}
                {boutonsMode}
                <button onClick={() => setVoirMots(true)} title="Mes mots révisés" aria-label="Mes mots révisés"
                    className="ml-auto p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors">
                    <BookOpenCheck className="w-[18px] h-[18px]" />
                </button>
            </div>}
            {cap.member && !isChallengeOver && !(mode === 'cheres' && voirBilan) && <div data-testid="training-access" className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 py-2">
                {boutonsMode}
                <Link to="/verbs?vue=training" className="shrink-0 inline-flex items-center gap-1 text-xs font-bold text-cyan-700">
                    <Layers className="h-3.5 w-3.5" />Mes cartes
                </Link>
            </div>}
            <div className="min-h-0 flex-1">{content}</div>
        </div>
    );

    if (aucunVerbe) {
        return renderState(
            <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <LogIn className="w-6 h-6" />
                </div>
                <div className="max-w-sm space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-800">
                        {aucunVerbe.connecte ? 'Aucun verbe joué pour l’instant' : versLeClub ? 'Choisis ton pseudo' : 'Connecte-toi dans Verbes Club'}
                    </h2>
                    <p className="text-sm text-slate-500 leading-relaxed">
                        L’entraînement « Verbes du club » reprend les verbes de <strong>tes</strong> lots, jusqu’à celui où
                        tu en es, conjugués et cachés dans des scrabbles.{' '}
                        {aucunVerbe.connecte ? 'Joue un premier lot, puis reviens ici.' : 'Choisis ton pseudo, puis reviens ici.'}
                    </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs sm:max-w-sm">
                    {versLeClub ? (
                        <button
                            onClick={versLeClub}
                            className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 transition-colors"
                        >
                            {aucunVerbe.connecte ? 'Jouer un lot' : 'Choisir mon pseudo'}
                        </button>
                    ) : (
                        <Link
                            to="/verbs"
                            className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 transition-colors"
                        >
                            Aller à Verbes Club
                        </Link>
                    )}
                    {modeFixe ? (
                        <Link
                            to="/scrabbles?vue=plateau"
                            className="flex-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors"
                        >
                            Scrabbles libres
                        </Link>
                    ) : (
                        <button
                            onClick={() => changerMode('libre')}
                            className="flex-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors"
                        >
                            Scrabbles libres
                        </button>
                    )}
                </div>
            </div>
        );
    }

    if (mode === 'cap' && capClosed) {
        if (isChallengeOver) {
            return (
                <div className="h-full flex items-center justify-center">
                    <Loader2 className="w-6 h-6 animate-spin text-slate-400" />
                </div>
            );
        }
        const beforeStart = challengeService.now() < CHALLENGE_START_MS;
        return renderState(
            <div data-testid="training-cap-closed" className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
                <Dumbbell className="h-10 w-10 text-cyan-600" />
                <h2 className="text-lg font-bold text-slate-800">{beforeStart ? 'Le training s’ouvre au départ du défi.' : 'Les validations de lots sont closes.'}</h2>
                <p className="max-w-sm text-sm text-slate-500">{beforeStart ? 'Tes verbes ratés au CAP arriveront ici pendant le défi.' : 'Pour continuer le training CAP après les dix jours, il fallait valider les 125 lots dans le délai. Tes cartes et les gains de tes paliers restent conservés.'}</p>
                <Link to="/verbs?vue=training" className="rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-bold text-white">Voir mes cartes et mes gains</Link>
            </div>
        );
    }

    if (mode === 'cap' && capVide) {
        const boucle = !!cap.me?.finishedAt;
        return renderState(
            <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center" data-testid="training-cap-vide">
                <div className="w-14 h-14 rounded-2xl bg-cyan-50 text-cyan-600 flex items-center justify-center">
                    <Trophy className="w-7 h-7" />
                </div>
                <div className="max-w-sm space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-800">
                        {cap.summary.total === 0 ? 'Aucun verbe raté au CAP pour l’instant' : boucle ? 'Training CAP vidé : défi bouclé !' : 'Training CAP vidé. Bravo !'}
                    </h2>
                    <p className="text-sm text-slate-500 leading-relaxed">
                        {cap.summary.total === 0
                            ? 'Tes verbes ratés au CAP ayant une conjugaison de sept lettres arrivent ici, cachés dans des scrabbles.'
                            : boucle ? 'Tes 125 lots et ton training sont terminés.' : 'Rien à rattraper à la fin. Les prochains ratés de tes lots arriveront ici.'}
                    </p>
                </div>
                <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs sm:max-w-sm">
                    <Link to="/verbs" className="flex-1 px-4 py-2.5 rounded-xl bg-cyan-600 text-white font-bold text-sm hover:bg-cyan-700 transition-colors">
                        Retour au CAP 125
                    </Link>
                    <button onClick={() => changerMode('verbes')} className="flex-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors">
                        Verbes du club
                    </button>
                </div>
            </div>
        );
    }

    if (error && mode === 'cap') {
        return renderState(
            <div className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center" data-testid="training-cap-erreur">
                <div className="w-12 h-12 rounded-2xl bg-cyan-50 text-cyan-600 flex items-center justify-center"><Dumbbell className="w-6 h-6" /></div>
                <p className="max-w-sm text-sm text-slate-600 leading-relaxed">{error}</p>
                <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs sm:max-w-sm">
                    <Link to="/verbs?vue=training" className="flex-1 px-4 py-2.5 rounded-xl bg-cyan-600 text-white font-bold text-sm hover:bg-cyan-700 transition-colors">
                        Voir mes cartes
                    </Link>
                    <button onClick={() => startNewBatch()} className="flex-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors">
                        Réessayer
                    </button>
                </div>
            </div>
        );
    }

    if (error) {
        return renderState(
            <div className="h-full flex flex-col items-center justify-center gap-4 text-slate-500">
                <div className="text-red-500 font-bold text-lg">Oups!</div>
                <p className="text-center px-4">{error}</p>
                <button
                    onClick={() => startNewBatch()}
                    className="px-6 py-2 bg-amber-500 text-white font-bold rounded-lg hover:bg-amber-600 transition-colors"
                >
                    Réessayer
                </button>
            </div>
        );
    }

    if (revue && revueFinie) {
        const { du1er, jouables } = premierCoup(revue.etat);
        const injouables = Object.keys(revue.etat?.injouables ?? {}).length;
        return renderState(
            <div data-testid="training-revue-finie" className="h-full flex flex-col items-center justify-center gap-4 px-6 text-center">
                <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                    <Trophy className="w-7 h-7" />
                </div>
                <div className="max-w-sm space-y-1.5">
                    <h2 className="text-lg font-bold text-slate-800">Lot {revue.lot} révisé sur plateau</h2>
                    <p className="text-sm text-slate-600">
                        <strong className="text-2xl font-black tabular-nums text-emerald-700">{du1er}/{jouables}</strong> retrouvés du premier coup.
                    </p>
                    {injouables > 0 && (
                        <p className="text-xs text-slate-400">{injouables} mot{injouables > 1 ? 's' : ''} sans grille possible, compté{injouables > 1 ? 's' : ''} comme fait{injouables > 1 ? 's' : ''}.</p>
                    )}
                </div>
                <div className="flex flex-col sm:flex-row gap-2 w-full max-w-xs sm:max-w-sm">
                    <button onClick={lotSuivant} className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-sm hover:bg-emerald-700 transition-colors">
                        Continuer
                    </button>
                    <button onClick={() => setVoirLots(true)} className="flex-1 px-4 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors">
                        Choisir un lot
                    </button>
                </div>
            </div>
        );
    }

    if (mode === 'cheres' && voirBilan) {
        return renderState(<CheresBilan lignes={bilan} connecte={!!pseudo} onRejouer={() => lancer('cheres')} />);
    }

    if (!currentPuzzle) {
        // Le lexique pese 236 Ko : quelques secondes suffisent desormais. La
        // barre reste utile sur une connexion lente - et `received` peut
        // depasser `total` quand le serveur annonce la taille compressee.
        const pct = progress && progress.total
            ? Math.min(100, Math.round((progress.received / progress.total) * 100))
            : null;

        return renderState(
            <div className="h-full flex flex-col items-center justify-center gap-3 px-8 text-slate-500">
                <div className="w-full max-w-xs">
                    <div className="h-1.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                            className={clsx(
                                'h-full bg-emerald-500 transition-all duration-200',
                                pct === null && 'animate-pulse w-1/3'
                            )}
                            style={pct === null ? undefined : { width: pct + '%' }}
                        />
                    </div>
                </div>
                <p className="text-sm font-medium">
                    {progress
                        ? `Chargement du ${progress.step}${pct === null ? '' : ` — ${pct}%`}`
                        : 'Construction du plateau...'}
                </p>
                <p className="text-xs text-slate-400 text-center">
                    Le lexique (236 Ko) n’est téléchargé qu’une fois, puis conservé sur l’appareil.
                </p>
            </div>
        );
    }

    const origine = currentPuzzle.origine;

    const iconeHeader = 'p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors';
    const texteHeader = 'inline-flex items-center gap-1.5 min-h-9 px-2 rounded-full text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors';
    const boutonRond = 'w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-full flex items-center justify-center transition-all';

    return (
        <div
            className="h-full flex flex-col bg-slate-50 overflow-hidden"
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
        >
            {introOverlay}
            {avisLotValide}
            {voirMots && <MotsRevises onClose={() => setVoirMots(false)} />}
            {voirLots && CLE_DU_MODE[mode] && <ChoixDuLot cle={CLE_DU_MODE[mode]!} slug={slug} onChoisir={commencerRevue} onClose={() => setVoirLots(false)} onVoirMots={() => { setVoirLots(false); setVoirMots(true); }} onLibre={revue ? () => { setVoirLots(false); quitterRevue(); } : undefined} />}
            {/* En-tete */}
            <div className="bg-white/80 backdrop-blur-sm border-b border-slate-200/60 pl-3 pr-1.5 sm:px-4 h-11 flex justify-between items-center gap-2 z-30 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                    {!modeFixe && <h1 className="hidden lg:block text-lg font-bold text-slate-800 mr-1">Entraînement</h1>}
                    {boutonsMode}
                    {partagee && <span className="text-sm font-bold text-slate-800">Grille partagée</span>}
                    {!partagee && CLE_DU_MODE[mode] && (
                        <button
                            onClick={() => setVoirLots(true)}
                            data-testid="training-reviser-lot"
                            className={clsx(
                                'inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors',
                                revue ? 'bg-emerald-700 text-white hover:bg-emerald-800' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            )}
                        >
                            <ListChecks className="w-4 h-4" />
                            {revue
                                ? <>Lot {revue.lot} · <span className="tabular-nums"><span data-testid="training-revue-trouves">{Object.keys(revue.etat?.trouves ?? {}).length}</span>/{revue.mots.length}</span></>
                                : 'Réviser un lot'}
                        </button>
                    )}
                    {!partagee && <span className={clsx((!modeFixe || revue) && 'hidden sm:inline', 'text-xs text-slate-400 font-medium tabular-nums')}>
                        {currentPuzzleIndex + 1}/{puzzles.length}
                    </span>}
                    {!partagee && <span className={clsx(
                        'hidden sm:inline text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full',
                        currentPuzzle.metadata.difficulty === 'difficile' ? 'bg-red-100 text-red-600'
                            : currentPuzzle.metadata.difficulty === 'moyen' ? 'bg-amber-100 text-amber-700'
                                : 'bg-emerald-100 text-emerald-700'
                    )}
                        title={`${currentPuzzle.metadata.legalPlacements} collages légaux de ce mot sur ce plateau`}
                    >
                        {DIFFICULTY_LABEL[currentPuzzle.metadata.difficulty]}
                    </span>}
                </div>
                <div className="flex items-center shrink-0">
                    {sessionCorrectStreak > 0 && (
                        <div className="hidden sm:flex items-center gap-1 text-amber-500 px-1.5" title="Combo">
                            <Flame className="w-4 h-4" />
                            <span className="font-bold text-sm">{sessionCorrectStreak}</span>
                        </div>
                    )}
                    <button
                        onClick={() => setVoirMots(true)}
                        data-testid="training-mes-mots"
                        title="Mes mots révisés"
                        aria-label="Mes mots révisés"
                        className={clsx(iconeHeader, 'hidden sm:inline-flex')}
                    >
                        <BookOpenCheck className="w-[18px] h-[18px]" />
                    </button>
                    {zoomUtile && (
                        <button
                            onClick={basculerZoom}
                            aria-label={zoomActif ? 'Voir tout le plateau' : 'Agrandir le plateau'}
                            title={zoomActif ? 'Voir tout le plateau' : 'Agrandir le plateau'}
                            aria-pressed={zoomActif}
                            className={clsx(iconeHeader, zoomActif && 'text-emerald-600 bg-emerald-50')}
                        >
                            {zoomActif ? <ZoomOut className="w-[18px] h-[18px]" /> : <ZoomIn className="w-[18px] h-[18px]" />}
                        </button>
                    )}
                    <button onClick={partagerGrille} data-testid="training-partager" title="Partager cette grille" aria-label="Partager cette grille" className={iconeHeader}>
                        <Share2 className="w-[18px] h-[18px]" />
                    </button>
                    {!revealSolution && (
                        <>
                            {!partagee && <button onClick={passer} title="Passer, sans voir la réponse" aria-label="Passer, sans voir la réponse" className={texteHeader}>
                                <SkipForward className="hidden sm:block w-4 h-4" /> Passer
                            </button>}
                            <button onClick={abandonner} title="Voir la solution" aria-label="Voir la solution" className={texteHeader}>
                                <Eye className="hidden sm:block w-4 h-4" /> Solution
                            </button>
                        </>
                    )}
                    {!partagee && <button onClick={() => lancer(mode)} title="Nouveau lot d'exercices" aria-label="Nouveau lot d'exercices" className={clsx(iconeHeader, 'hidden sm:inline-flex')}>
                        <RefreshCw className="w-[18px] h-[18px]" />
                    </button>}
                </div>
            </div>

            {mode === 'cap' && (
                <div data-testid="training-cap-strip" className="shrink-0 bg-slate-950 text-white px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] sm:text-xs">
                    <p className="flex items-center gap-1.5 min-w-0 truncate">
                        <Dumbbell className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                        <span className="font-bold text-cyan-200">Training CAP 125</span>
                        <span className="tabular-nums"><strong data-testid="training-cap-pending">{cap.summary.pending}</strong> à retrouver</span>
                        <span className="hidden sm:inline text-slate-400 tabular-nums">· {cap.summary.cleared}/{cap.summary.total} retrouvés{cap.summary.reviews > 0 ? ` · réussite ${Math.round(cap.summary.hits / cap.summary.reviews * 100)} %` : ''}</span>
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                        <Link to="/verbs?vue=training" className="inline-flex items-center gap-1 font-bold text-cyan-200 hover:underline"><Layers className="w-3.5 h-3.5" />Mes cartes</Link>
                    </div>
                </div>
            )}

            {!revealSolution && origine?.source === 'cap' && (
                <p data-testid="training-cap-objective" className="shrink-0 px-3 py-1 text-center text-xs text-slate-600">
                    Conjugue <strong className="font-mono text-slate-900">{origine.verbe}</strong> et pose tous les jetons.
                </p>
            )}
            {partagee && !revealSolution && (
                <p data-testid="training-partage-objective" className="shrink-0 bg-emerald-700 px-3 py-1.5 text-center text-xs text-white">
                    Top à trouver : <strong>{partagee.solution.score} pts</strong>. Touche une case, puis tes lettres.
                </p>
            )}
            {mode === 'longs' && (
                <p data-testid="training-longs-objective" className="shrink-0 bg-emerald-700 px-3 py-1.5 text-center text-xs text-white">
                    Mot de <strong>{currentPuzzle.solution.word.length} lettres</strong> à trouver avec l’appui de la grille.
                </p>
            )}
            {mode === 'courts' && !revealSolution && (
                <p data-testid="training-courts-objective" className="shrink-0 bg-emerald-700 px-3 py-1.5 text-center text-xs text-white">
                    Top à trouver : <strong>{currentPuzzle.solution.score} pts</strong>, avec un mot de <strong>{currentPuzzle.solution.word.length} lettres</strong> du chevalet.
                </p>
            )}
            {mode === 'cheres' && (() => {
                const cheres = [...new Set(currentPuzzle.rack.filter(c => LETTRES_CHERES.has(c)))];
                const tops = bilan.filter(l => l.statut === 'top');
                return (
                    <div data-testid="training-cheres-objective" className="shrink-0 px-3 py-1.5 flex items-center justify-between gap-2 text-xs bg-gradient-to-r from-purple-700 to-fuchsia-600 text-white">
                        <p className="flex items-center gap-1.5 min-w-0">
                            <Gem className="w-3.5 h-3.5 shrink-0 text-purple-200" />
                            <span className="truncate">
                                {revealSolution ? 'Top de la grille' : 'Top à trouver'}{' '}
                                <strong data-testid="training-cheres-top" className="text-sm tabular-nums">{currentPuzzle.solution.score} pts</strong>
                                {cheres.length > 0 && <> avec {cheres.map((c, i) => (
                                    <React.Fragment key={c}>{i > 0 && ' ou '}<strong className="inline-flex items-center justify-center w-5 h-5 rounded bg-amber-50 text-purple-800 font-mono font-black align-middle">{c}</strong></React.Fragment>
                                ))}</>}
                            </span>
                        </p>
                        <p className="shrink-0 tabular-nums text-purple-100" title="Tops trouvés dans ce lot">
                            <Trophy className="inline w-3.5 h-3.5 -mt-0.5 mr-0.5" />
                            {tops.length}/{puzzles.length > 5 ? puzzles.length : 5}
                            {tops.length > 0 && <span className="hidden sm:inline"> · {tops.reduce((a, l) => a + l.score, 0)} pts</span>}
                        </p>
                    </div>
                );
            })()}
            {!partagee && !revealSolution && (mode === 'verbes' || mode === 'libre') && (
                <p data-testid="training-consigne" className="shrink-0 px-3 py-1 text-center text-xs text-slate-600">
                    Une case, puis tes 7 lettres{mode === 'verbes' ? <> : un verbe {revue ? <>du <strong>lot {revue.lot}</strong></> : 'de tes lots'}, conjugué.</> : revue ? <> : un mot du <strong>lot {revue.lot}</strong>.</> : ' en un seul mot.'}
                </p>
            )}

            {/* Consigne, sur une ligne. En jeu : ce qu'on cherche, sans dire lequel.
                Apres coup : le collage montre, et de quel verbe il vient. */}
            {revealSolution && (
                <div data-testid="training-context" className="shrink-0 px-3 pt-1.5 flex items-center justify-center gap-2 text-[11px] sm:text-xs text-slate-500 leading-4 min-w-0">
                    <p className="truncate">
                        {voirMonCoup && monCoup ? (
                            <>Ton coup · <strong className="text-slate-800">{monCoup.word}</strong> · {monCoup.score} pts</>
                        ) : (
                            <>
                                {partagee ? 'Top de la grille' : correction ? (topCherche ? 'Top de la grille' : 'Meilleur scrabble de la grille') : 'Solution de l’exercice'}
                                {' '}· <strong className="text-slate-800">{(correction ?? currentPuzzle.solution).word}</strong>
                                {' '}· {(correction ?? currentPuzzle.solution).score} pts
                                {origine && !correction && !origine.source.startsWith('cheres-') && <> · de <strong className="text-slate-800">{origine.verbe}</strong></>}
                            </>
                        )}
                    </p>
                    {revealSolution && monCoup && (
                        <button
                            onClick={() => setVoirMonCoup(v => !v)}
                            className="shrink-0 font-bold text-emerald-700 hover:underline underline-offset-2"
                        >
                            {voirMonCoup ? 'Voir le meilleur' : 'Voir mon coup'}
                        </button>
                    )}
                </div>
            )}

            {/* Plateau */}
            <div ref={boardAreaRef} className="flex-1 min-h-0 relative">
                <div ref={boardScrollRef} className="absolute inset-0 overflow-auto overscroll-contain" style={{ scrollbarWidth: 'thin' }}>
                    <div
                        className="flex items-center justify-center"
                        style={area && boardSize ? { width: Math.max(area.w, boardSize + MARGE), height: Math.max(area.h, boardSize + MARGE) } : undefined}
                    >
                        <div style={{ width: boardSize ?? '100%' }}>
                            <ArenaBoard
                                fluid
                                initialTiles={currentPuzzle.boardConfig.initialTiles}
                                placedTiles={revealSolution && !voirMonCoup ? [] : placedTiles}
                                solutionTiles={solutionTiles}
                                scoreBadge={apercu}
                                onCellClick={handleBoardClick}
                                curseur={revealSolution ? null : curseur}
                                onCurseur={setCurseur}
                                onLettre={handleLettre}
                                onEffacer={handleEffacer}
                                onDropTile={handleDropTile}
                                onPlacedTouchStart={handleTouchStart}
                            />
                        </div>
                    </div>
                </div>

                {attente && (
                    <div role="status" className="absolute left-1/2 -translate-x-1/2 top-2 z-20 max-w-[92%] px-3 py-1.5 rounded-full
                                    bg-slate-900/85 text-white text-xs font-medium shadow-lg text-center inline-flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Grille suivante en préparation…
                    </div>
                )}
                {annonce && (
                    <div role="status" className="absolute left-1/2 -translate-x-1/2 top-2 z-20 max-w-[92%] px-3 py-1.5 rounded-full
                                    bg-slate-900/85 text-white text-xs font-medium shadow-lg text-center">
                        {annonce}
                    </div>
                )}

                {refusal && (
                    <div
                        role={feedback === 'alternative' ? 'status' : 'alert'}
                        className={clsx(
                            'absolute left-2 right-2 bottom-2 z-20 mx-auto max-w-xl flex items-start gap-2 backdrop-blur border shadow-lg rounded-xl px-3 py-2 text-xs leading-snug',
                            feedback === 'alternative' ? 'bg-emerald-50/95 border-emerald-300 text-emerald-900'
                                : 'bg-amber-50/95 border-amber-300 text-amber-950',
                        )}
                    >
                        {feedback === 'alternative'
                            ? <Check className="w-4 h-4 shrink-0 mt-px text-emerald-600" />
                            : <AlertTriangle className="w-4 h-4 shrink-0 mt-px text-amber-600" />}
                        <span className="flex-1">{refusal}</span>
                        <button onClick={() => setRefusal(null)} aria-label="Fermer" className="-m-1 p-1 opacity-70 hover:opacity-100">
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                )}
            </div>

            {/* Chevalet : reprendre / melanger, les jetons, valider */}
            <div className="shrink-0 w-full px-2 pt-1 pb-2">
                <div className="mx-auto max-w-[520px] flex items-center gap-1.5 sm:gap-3">
                    {placedTiles.length > 0 && !revealSolution ? (
                        <button
                            onClick={resetPlacement}
                            aria-label="Reprendre les jetons posés"
                            title="Reprendre les jetons posés"
                            className={clsx(boutonRond, 'text-slate-600 bg-white border border-slate-200 shadow-sm hover:bg-slate-100')}
                        >
                            <Undo2 className="w-5 h-5" />
                        </button>
                    ) : (
                        <button
                            onClick={melangerChevalet}
                            disabled={revealSolution}
                            aria-label="Mélanger le chevalet"
                            title="Mélanger le chevalet"
                            className={clsx(boutonRond, 'text-slate-600 bg-white border border-slate-200 shadow-sm hover:bg-slate-100 disabled:opacity-40')}
                        >
                            <Shuffle className="w-5 h-5" />
                        </button>
                    )}

                    <div className="flex-1 min-w-0" data-chevalet>
                        <Rack3D
                            tiles={rackTiles}
                            selected={selectedRackTile}
                            disabled={revealSolution}
                            onTileClick={handleRackClick}
                            onTileTouchStart={handleTouchStart}
                            onDropOnSlot={handleRackDrop}
                            enMain={dragState.draggedTile?.rackId ?? null}
                            precieuses={mode === 'cheres' ? LETTRES_CHERES : undefined}
                        />
                    </div>

                    <button
                        ref={actionPlateau}
                        aria-keyshortcuts="Enter"
                        onClick={revealSolution ? () => { setLastResult(null); nextPuzzle(); } : checkAnswer}
                        disabled={feedback === 'checking' || (!revealSolution && placedTiles.length === 0)}
                        aria-label={revealSolution ? 'Exercice suivant' : 'Valider le coup'}
                        title={revealSolution ? 'Exercice suivant (Entrée)' : 'Valider le coup (Entrée)'}
                        className={clsx(
                            boutonRond,
                            'disabled:opacity-35 disabled:shadow-none',
                            revealSolution
                                ? 'bg-slate-800 text-white hover:bg-slate-700 shadow-md'
                                : feedback === 'refused'
                                    ? 'animate-shake bg-red-500 text-white'
                                    : feedback === 'success'
                                        ? 'bg-emerald-500 text-white'
                                        : 'bg-gradient-to-b from-amber-400 to-amber-500 text-amber-950 shadow-[0_3px_0_#b45309] active:translate-y-[2px] active:shadow-[0_1px_0_#b45309]'
                        )}
                    >
                        {feedback === 'checking' ? <Loader2 className="w-5 h-5 animate-spin" />
                            : revealSolution ? <ArrowRight className="w-5 h-5" strokeWidth={2.5} />
                                : <Check className="w-6 h-6" strokeWidth={3} />}
                    </button>
                </div>
            </div>

            {/* Fantome de glisser-deposer tactile */}
            {dragState.isDragging && dragState.draggedTile && (
                <div
                    ref={ghostRef}
                    className="fixed left-0 top-0 pointer-events-none z-50"
                    style={{ willChange: 'transform' }}
                >
                    <div className="w-11 h-11 rounded-lg bg-amber-500 text-amber-950 font-mono font-bold text-lg
                                    flex items-center justify-center shadow-xl shadow-amber-500/50
                                    ring-2 ring-white/60 scale-110">
                        {dragState.draggedTile.char}
                    </div>
                </div>
            )}

            {lastResult && (
                <XPFeedback
                    isOpen={showXPFeedback}
                    correct={lastResult.correct}
                    title={lastResult.title}
                    word={lastResult.correct ? lastResult.playedWord : lastResult.expectedWord}
                    mastery={lastResult.mastery}
                    continueLabel={lastResult.correct
                        ? partagee ? 'D’autres grilles' : (currentPuzzleIndex < puzzles.length - 1 ? 'Exercice suivant' : 'Nouveau lot')
                        : 'Voir le coup sur le plateau'}
                    details={
                        <div className="space-y-3 text-sm">
                            {lastResult.top && lastResult.playedScore === lastResult.top.score ? (
                                <div className="flex items-end justify-between">
                                    <div>
                                        <p className="text-slate-500">Ton coup</p>
                                        <p className="flex items-center gap-1 text-xs font-semibold text-emerald-600">
                                            <Check className="w-3.5 h-3.5" strokeWidth={3} /> {topCherche ? 'Top de la grille' : 'Meilleur scrabble de la grille'}
                                        </p>
                                    </div>
                                    <span className="text-2xl font-bold text-slate-900">
                                        {lastResult.playedScore}<span className="text-sm font-semibold text-slate-400"> pts</span>
                                    </span>
                                </div>
                            ) : (
                                <div className="space-y-1.5">
                                    {lastResult.playedScore !== null && (
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">Ton coup</span>
                                            <span className="font-bold text-slate-900">{lastResult.playedScore} pts</span>
                                        </div>
                                    )}
                                    {lastResult.bestScore !== null && (
                                        <div className="flex items-center justify-between">
                                            <span className="text-slate-500">{topCherche ? 'Top de la grille' : lastResult.top ? 'Meilleur scrabble de la grille' : 'Score de la solution'}</span>
                                            <span className="font-bold text-slate-900">{lastResult.bestScore} pts</span>
                                        </div>
                                    )}
                                </div>
                            )}
                            {lastResult.wordsFormed.length > 1 && (
                                <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                                    Mots formés
                                    {lastResult.wordsFormed.map(w => (
                                        <span key={w} className="px-1.5 py-0.5 rounded bg-slate-100 font-mono font-semibold text-slate-700">{w}</span>
                                    ))}
                                </div>
                            )}
                            {origine && (
                                <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs">
                                    <p className="text-slate-700">
                                        {origine.source.startsWith('cheres-') ? (
                                            <>
                                                <strong className="font-mono text-purple-700">{lastResult.expectedWord}</strong> · Mot à lettre chère
                                                {(() => {
                                                    const lecon = leconDuTop(currentPuzzle.boardConfig.initialTiles, lastResult.coup);
                                                    return lecon && <span data-testid="training-cheres-lecon" className="block mt-1 text-purple-800 font-medium">{lecon}</span>;
                                                })()}
                                            </>
                                        ) : (
                                            <>
                                                <strong className="font-mono">{lastResult.correct && origine.source === 'cap' ? lastResult.playedWord : lastResult.expectedWord}</strong> vient de <strong className="font-mono">{origine.verbe}</strong>
                                            </>
                                        )}
                                    </p>
                                    <p className="mt-0.5 text-slate-400">{origine.raison}</p>
                                    {origine.source === 'cap' && (
                                        <p data-testid="training-cap-verdict" className={clsx('mt-1.5 font-semibold', lastResult.correct ? 'text-emerald-700' : 'text-cyan-800')}>
                                            {lastResult.correct
                                                ? `${origine.verbe} sort de ton training CAP.`
                                                : `${origine.verbe} reste dans ton training CAP : il reviendra.`}
                                        </p>
                                    )}
                                </div>
                            )}
                            {lastResult.correct && (
                                <button onClick={partagerGrille} data-testid="training-partager-resultat"
                                    className="w-full py-2.5 rounded-xl font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 transition-colors inline-flex items-center justify-center gap-2">
                                    {lienCopie ? <><Check className="w-4 h-4" /> Lien copié</> : <><Share2 className="w-4 h-4" /> Partager cette grille</>}
                                </button>
                            )}
                            {mode === 'verbes' && !pseudo && (
                                <p className="text-xs text-slate-400">
                                    Connecte-toi dans Verbes Club : l'entraînement visera tes propres ratés.
                                </p>
                            )}
                            {mode === 'cheres' && !pseudo && (
                                <p className="text-xs text-slate-400">
                                    Connecte-toi dans Lettres Chères pour cibler tes lots et tes Bêtes Noires.
                                </p>
                            )}
                        </div>
                    }
                    onContinue={handleContinueAfterFeedback}
                    secondaryAction={lastResult.top && lastResult.playedScore !== null && lastResult.top.score > lastResult.playedScore
                        ? { label: topCherche ? `Voir le top (${lastResult.top.score} pts)` : `Voir le meilleur scrabble (${lastResult.top.score} pts)`, onClick: voirLeMeilleur }
                        : undefined}
                />
            )}
        </div>
    );
};

export default TrainingPage;
