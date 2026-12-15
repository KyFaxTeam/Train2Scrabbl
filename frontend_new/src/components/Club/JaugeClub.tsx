import React, { useEffect, useRef } from 'react';

/** Ce que le club a conquis ensemble, en un bandeau : il suit le classement, il ne le precede pas. */
export const JaugeClub: React.FC<{ conquis: number; total: number; unite: string; detail: string; bonus?: string; couleur: string }> = ({
  conquis, total, unite, detail, bonus, couleur,
}) => {
  const pct = Math.min(100, Math.round((conquis / total) * 100));
  return (
    <section className="rounded-2xl border border-slate-200 bg-white px-4 py-3" data-testid="jauge-club">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <h3 className="font-bold text-slate-900">
          Le club ensemble : {conquis.toLocaleString('fr-FR')} {unite} sur {total.toLocaleString('fr-FR')}
        </h3>
        <span className="font-bold tabular-nums text-slate-900">{pct} %</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
        <div className={`h-full rounded-full ${couleur}`} style={{ width: `${pct}%` }} />
      </div>
      <p className="mt-2 text-xs text-slate-600">{detail}{bonus && <> <strong>{bonus}</strong></>}</p>
    </section>
  );
};

/** Changer d'onglet ramene en haut : le defilement se fait dans le conteneur de Layout, pas dans la fenetre. */
export function useHautDePage(onglet: string) {
  const racine = useRef<HTMLDivElement | null>(null);
  const precedent = useRef(onglet);
  useEffect(() => {
    if (precedent.current === onglet) return;
    precedent.current = onglet;
    racine.current?.closest('.overflow-y-auto')?.scrollTo({ top: 0, behavior: 'instant' });
  }, [onglet]);
  return racine;
}
