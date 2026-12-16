import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, ChevronsDownUp, ChevronsUpDown, Swords, Target } from 'lucide-react';
import { lireRevue, type CleRevue } from '../../services/trainingProgressService';

/**
 * Ce qui appartient au lot, sous le bouton de certification : apprendre ses mots
 * (dans le Codex), les rejouer sur plateau, et ceux que le joueur y a rates.
 */
export const ActionsDuLot: React.FC<{
  cle: CleRevue;
  slug: string;
  lot: number;
  nombre: number;
  unite: string;
  /** Betes Noires du joueur qui sont dans ce lot. */
  betes: number;
  onApprendre: () => void;
  onPlateau: () => void;
}> = ({ cle, slug, lot, nombre, unite, betes, onApprendre, onPlateau }) => {
  const [revue, setRevue] = useState<{ pour: string; trouves: number } | null>(null);
  const pour = `${slug}/${cle}/${lot}`;
  useEffect(() => {
    if (!slug) return;
    let actif = true;
    void lireRevue(slug, cle, lot).then((r) => { if (actif) setRevue({ pour, trouves: Object.keys(r?.trouves ?? {}).length }); });
    return () => { actif = false; };
  }, [slug, cle, lot, pour]);
  const trouves = revue?.pour === pour ? revue.trouves : 0;

  const bouton = 'flex min-h-14 items-center gap-2.5 rounded-2xl border border-white/15 bg-white/10 px-3 py-2 text-left text-white transition hover:bg-white/20';
  return (
    <div className="relative z-10 mt-4 space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={onApprendre} data-testid="lot-apprendre" className={bouton}>
          <BookOpen className="h-5 w-5 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block text-sm font-black">Apprendre</span>
            <span className="block text-[11px] text-white/75">Les {nombre} {unite}s</span>
          </span>
        </button>
        <button type="button" onClick={onPlateau} data-testid="lot-plateau" className={bouton}>
          <Swords className="h-5 w-5 shrink-0" />
          <span className="min-w-0 leading-tight">
            <span className="block text-sm font-black">Sur plateau</span>
            <span className="block text-[11px] tabular-nums text-white/75">{trouves}/{nombre} retrouvés</span>
          </span>
        </button>
      </div>
      {betes > 0 && (
        <button type="button" onClick={onApprendre} data-testid="lot-betes" className="inline-flex min-h-8 items-center gap-1.5 text-xs font-bold text-white/90 hover:underline">
          <Target className="h-3.5 w-3.5 text-rose-300" />
          {betes} {unite}{betes > 1 ? 's' : ''} de ce lot dans tes Bêtes Noires
        </button>
      )}
    </div>
  );
};

/** En-tete du Codex quand il ne montre qu'un lot : le retour reste visible en descendant. */
export const EnteteCodexLot: React.FC<{
  lot: number;
  nombre: number;
  unite: string;
  toutOuvert: boolean;
  onBasculer: () => void;
  onRetour: () => void;
  onToutLeCodex: () => void;
}> = ({ lot, nombre, unite, toutOuvert, onBasculer, onRetour, onToutLeCodex }) => (
  <div className="flex flex-wrap items-center justify-between gap-2" data-testid="codex-lot">
    <button type="button" onClick={onRetour} data-testid="codex-lot-retour" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-black text-white hover:bg-slate-700">
      <ArrowLeft className="h-4 w-4" /> Lot {lot}
    </button>
    <button type="button" onClick={onBasculer} aria-pressed={toutOuvert} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">
      {toutOuvert ? <ChevronsDownUp className="h-4 w-4" /> : <ChevronsUpDown className="h-4 w-4" />}
      {toutOuvert ? 'Tout replier' : 'Tout déplier'}
    </button>
    <p className="w-full px-1 text-xs text-slate-600">
      Les <strong>{nombre} {unite}s</strong> du lot.{' '}
      <button type="button" onClick={onToutLeCodex} className="font-bold underline">Voir tout le Codex</button>
    </p>
  </div>
);
