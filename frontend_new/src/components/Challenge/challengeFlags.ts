import { useEffect, useRef, type RefObject } from 'react';

// Mémoire de l'appareil pour l'affiche du Challenge 125. Ce module n'importe pas
// Firebase : le Layout peut le lire au démarrage sans alourdir le premier écran.

// Une nouvelle édition demande une nouvelle invitation, sans réinscription automatique.
const POSTER_SEEN_KEY = 'faizers_cap125_relance_2026_affiche_vue_v2';

/** L'affiche n'apparaît qu'une fois par appareil ; ensuite, le bandeau de la page Verbes prend le relais. */
export function isPosterSeen(): boolean {
  try {
    return localStorage.getItem(POSTER_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function markPosterSeen() {
  try {
    localStorage.setItem(POSTER_SEEN_KEY, '1');
  } catch {
    // stockage indisponible (navigation privée) : l'affiche pourra revenir, sans gravité
  }
}

/** Pseudo mémorisé sur cet appareil par la page Verbes. */
export function storedPlayerName(): string {
  try {
    return (localStorage.getItem('faizers_verb_user') || '').trim();
  } catch {
    return '';
  }
}

/** Garde le clavier dans la modale puis rend le focus au bouton qui l'a ouverte. */
export function useChallengeDialog(open: boolean, panel: RefObject<HTMLElement>, onClose: () => void) {
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = () => Array.from(panel.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'
    ) ?? []).filter((element) => element.getClientRects().length > 0);
    const focusFirst = () => (focusable()[0] ?? panel.current)?.focus();
    const frame = window.requestAnimationFrame(focusFirst);

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      }
      if (event.key !== 'Tab') return;
      const items = focusable();
      const first = items[0];
      const last = items[items.length - 1];
      if (!first) {
        event.preventDefault();
        panel.current?.focus();
      } else if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    const containFocus = (event: FocusEvent) => {
      if (event.target instanceof Node && panel.current && !panel.current.contains(event.target)) focusFirst();
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', containFocus);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusin', containFocus);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [open, panel]);
}
