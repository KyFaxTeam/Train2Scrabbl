import React, { useEffect, useState } from 'react';

type Definitions = Record<string, string>;

let chargees: Definitions | null = null;
let enCours: Promise<Definitions> | null = null;

/** Les definitions ne se chargent qu'a la premiere fiche qui en a besoin, une seule fois. */
function charger(): Promise<Definitions> {
  enCours ??= import('../../data/definitionsCourtes')
    .then((m) => (chargees = m.DEFINITIONS_COURTES))
    .catch((e) => { enCours = null; throw e; });
  return enCours;
}

/** 4 et 5 lettres : le sens du mot en une ligne. Rien si on ne l'a pas, le lien du mot reste la. */
export const DefinitionCourte: React.FC<{ mot: string; className?: string }> = ({ mot, className = 'text-xs text-slate-600' }) => {
  const [definitions, setDefinitions] = useState(chargees);
  useEffect(() => {
    if (definitions) return;
    let actif = true;
    charger().then((d) => { if (actif) setDefinitions(d); }).catch(() => {});
    return () => { actif = false; };
  }, [definitions]);
  const texte = definitions?.[mot];
  return texte ? <span data-testid="definition-courte" className={`block leading-snug ${className}`}>{texte}</span> : null;
};
