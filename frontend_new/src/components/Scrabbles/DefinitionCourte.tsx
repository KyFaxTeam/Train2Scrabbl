import React, { useEffect, useState } from 'react';

type Definitions = Record<string, string>;
type Liste = 'cheres' | 'courts';

const FICHIERS: Record<Liste, () => Promise<Definitions>> = {
  cheres: () => import('../../data/definitionsCheres').then((m) => m.DEFINITIONS_CHERES),
  courts: () => import('../../data/definitionsCourtes').then((m) => m.DEFINITIONS_COURTES),
};
const chargees: Partial<Record<Liste, Definitions>> = {};
const enCours: Partial<Record<Liste, Promise<Definitions>>> = {};

/** Les definitions ne se chargent qu'a la premiere fiche qui en a besoin, une seule fois. */
function charger(liste: Liste): Promise<Definitions> {
  return (enCours[liste] ??= FICHIERS[liste]()
    .then((d) => (chargees[liste] = d))
    .catch((e) => { delete enCours[liste]; throw e; }));
}

/** 4 et 5 lettres, Lettres cheres : le sens du mot en une ligne. Rien si on ne l'a pas, le lien du mot reste la. */
export const DefinitionCourte: React.FC<{ mot: string; className?: string }> = ({ mot, className = 'text-xs text-slate-600' }) => {
  // Les deux programmes n'ont aucun mot en commun : une lettre chere dit dans quelle liste chercher
  const liste: Liste = /[JKQWXYZ]/.test(mot) ? 'cheres' : 'courts';
  const [, rafraichir] = useState(0);
  const definitions = chargees[liste];
  useEffect(() => {
    if (chargees[liste]) return;
    let actif = true;
    charger(liste).then(() => { if (actif) rafraichir((n) => n + 1); }).catch(() => {});
    return () => { actif = false; };
  }, [liste]);
  const texte = definitions?.[mot];
  return texte ? <span data-testid="definition-courte" className={`block leading-snug ${className}`}>{texte}</span> : null;
};
