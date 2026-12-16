import { useEffect, useRef } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';

/**
 * Les vues d'un lot dans son club, portees par l'adresse pour que le bouton
 * Retour du telephone ramene au lot :
 *   ?vue=codex&lot=46    les mots du lot, dans le Codex
 *   ?vue=plateau&lot=46  le lot a reviser sur plateau (lu par TrainingPage)
 *   ?vue=plateau         l'onglet Training
 */
export function useLotDuClub<Onglet extends string>(setOnglet: (o: Onglet | 'training' | 'codex' | 'plateau') => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const navigation = useNavigationType();
  const params = new URLSearchParams(location.search);
  const vue = params.get('vue');
  const lot = Number(params.get('lot')) || null;
  const vueAvant = useRef(vue);

  useEffect(() => {
    const quittee = vueAvant.current && !vue;
    vueAvant.current = vue;
    if (vue === 'plateau' || vue === 'codex') setOnglet(vue);
    else if (quittee && navigation === 'POP') setOnglet('training');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);

  return {
    /** Le Codex ne montre que ce lot (null : tout le Codex). */
    codexLot: vue === 'codex' ? lot : null,
    ouvrirCodexDuLot: (n: number) => navigate(`${location.pathname}?vue=codex&lot=${n}`),
    ouvrirPlateauDuLot: (n: number) => navigate(`${location.pathname}?vue=plateau&lot=${n}`),
    /** Changer d'onglet a la main : l'adresse ne doit plus designer l'ancienne vue. */
    choisirOnglet: (o: Onglet) => {
      setOnglet(o);
      if (location.search) navigate(location.pathname, { replace: true });
    },
    retourAuLot: () => {
      // Arrive par un lien direct : il n'y a pas de page du lot derriere
      if (location.key === 'default') {
        setOnglet('training');
        navigate(location.pathname, { replace: true });
      } else navigate(-1);
    },
  };
}
