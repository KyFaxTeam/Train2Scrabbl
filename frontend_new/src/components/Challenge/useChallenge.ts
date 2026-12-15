import { useEffect, useMemo, useState } from 'react';
import { challengeService, rankChallenge, summarizeTraining, PREVIEW_CLOCK_EVENT, CHALLENGE_START_MS, CHALLENGE_END_MS, CHALLENGE_LEARNING_END_MS, type ChallengeParticipant, type ChallengeTrainingCards } from '../../services/challengeService';

/** Participants et trainings en direct, classement calculé. */
export function useChallenge() {
  const [participants, setParticipants] = useState<ChallengeParticipant[] | null>(null);
  const [training, setTraining] = useState<Record<string, ChallengeTrainingCards> | null>(null);
  const now = useServerNow(1000);
  useEffect(() => challengeService.subscribe(setParticipants), []);
  useEffect(() => challengeService.subscribeTraining(setTraining), []);
  const summaries = useMemo(() => Object.fromEntries(Object.entries(training ?? {}).map(([slug, cards]) => [slug, summarizeTraining(cards)])), [training]);
  const ranking = useMemo(() => rankChallenge(participants ?? [], now, summaries), [participants, now, summaries]);
  return { loaded: participants !== null, training: training ?? {}, ...ranking };
}

/** Le training CAP 125 d'un joueur, sans horloge : pour les pages lourdes comme le plateau. */
export function useCapTraining(slug: string) {
  const [participants, setParticipants] = useState<ChallengeParticipant[] | null>(null);
  const [training, setTraining] = useState<Record<string, ChallengeTrainingCards> | null>(null);
  useEffect(() => (slug ? challengeService.subscribe(setParticipants) : undefined), [slug]);
  useEffect(() => (slug ? challengeService.subscribeTraining(setTraining) : undefined), [slug]);
  const me = participants?.find((participant) => participant.slug === slug) ?? null;
  const cards = useMemo(() => (training && slug ? training[slug] || {} : {}), [training, slug]);
  const summary = useMemo(() => summarizeTraining(cards), [cards]);
  return {
    loaded: !slug || (participants !== null && training !== null),
    /** Inscrit et éligible : le training CAP lui est ouvert. */
    member: !!me && me.prizeEligible,
    me, cards, summary,
  };
}

/** Heure du serveur, rafraîchie à l'intervalle donné (à n'utiliser que dans de petits composants). */
export function useServerNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => challengeService.now());
  useEffect(() => {
    const refresh = () => setNow(challengeService.now());
    const t = setInterval(refresh, intervalMs);
    window.addEventListener(PREVIEW_CLOCK_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => { clearInterval(t); window.removeEventListener(PREVIEW_CLOCK_EVENT, refresh); window.removeEventListener('storage', refresh); };
  }, [intervalMs]);
  return now;
}

/** Suit aussi les retours en arrière de l'horloge de démonstration. */
export function useReached(target: number | null): boolean {
  const now = useServerNow(1000);
  return target !== null && now >= target;
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Date du club, indépendante du fuseau horaire de l'appareil. */
function dayLabel(ms: number): string {
  const d = new Date(ms);
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Porto-Novo' });
  const parts = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Porto-Novo', hour12: false }).formatToParts(d);
  const hour = parts.find((p) => p.type === 'hour')?.value || '00';
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return `${day} à ${hour} h${minute ? pad2(minute) : ''}`;
}

export const START_LABEL = dayLabel(CHALLENGE_START_MS);
/** Alias conservé pour les vues existantes. */
export const BONUS_DEADLINE_LABEL = dayLabel(CHALLENGE_END_MS);
export const CHALLENGE_END_LABEL = dayLabel(CHALLENGE_END_MS);
export const LEARNING_END_LABEL = dayLabel(CHALLENGE_LEARNING_END_MS);

export function challengeDay(now: number): number {
  return Math.floor((now - CHALLENGE_START_MS) / 86_400_000) + 1;
}
