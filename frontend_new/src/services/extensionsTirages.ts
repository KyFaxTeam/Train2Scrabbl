import { useEffect, useState } from 'react';
import { EngineWorkerClient } from '../engine/WorkerClient';

/** Ce que donne une huitieme lettre : +S -> TANIERES, ARSENITE... */
export interface ExtensionTirage { lettre: string; mots: string[] }

/**
 * Les extensions viennent du lexique deja charge par le moteur : rien de plus a telecharger,
 * et les memes mots que sur le plateau. Les fiches d'un lot s'affichent ensemble, donc leurs
 * demandes sont groupees : le lexique n'est parcouru qu'une fois par lot.
 */
const connues = new Map<string, Promise<ExtensionTirage[]>>();
let attente: { tirage: string; resolve: (e: ExtensionTirage[]) => void; reject: (e: unknown) => void }[] = [];

function envoyer() {
  const lot = attente;
  attente = [];
  EngineWorkerClient.getInstance().extensions(lot.map((d) => d.tirage))
    .then((r) => lot.forEach((d) => d.resolve(r[d.tirage] ?? [])))
    .catch((e) => lot.forEach((d) => { connues.delete(d.tirage); d.reject(e); }));
}

export function extensionsDe(tirage: string): Promise<ExtensionTirage[]> {
  let p = connues.get(tirage);
  if (!p) {
    p = new Promise((resolve, reject) => {
      if (attente.length === 0) setTimeout(envoyer, 0);
      attente.push({ tirage, resolve, reject });
    });
    connues.set(tirage, p);
  }
  return p;
}

/** `null` tant que le lexique charge, `undefined` s'il est indisponible. */
export function useExtensions(tirage: string | null): ExtensionTirage[] | null | undefined {
  const [etat, setEtat] = useState<{ tirage: string; liste?: ExtensionTirage[] } | null>(null);
  useEffect(() => {
    if (!tirage) return;
    let actif = true;
    extensionsDe(tirage)
      .then((liste) => { if (actif) setEtat({ tirage, liste }); })
      .catch(() => { if (actif) setEtat({ tirage }); });
    return () => { actif = false; };
  }, [tirage]);
  return etat && etat.tirage === tirage ? etat.liste : null;
}
