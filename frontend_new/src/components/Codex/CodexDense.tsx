import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, BookmarkCheck, Check } from 'lucide-react';
import { resteAuChevalet, type FicheClub } from '../../data/programmesClub';
import type { VerbEntry } from '../../data/masterVerbsDb';
import { Extensions, MotScrabble } from '../Scrabbles/ScrabblesUi';
import { DefinitionCourte } from '../Scrabbles/DefinitionCourte';
import { VerbInfo } from '../Verbs/VerbInfo';
import { getVerbFacts } from '../Verbs/verbFacts';

/**
 * Les Codex servent a balayer beaucoup de mots d'un coup : une ligne par mot, sans carte,
 * et le detail au toucher. Les cartes restent pour les lots, ou l'on s'arrete sur 30 mots.
 */
const PAR_VAGUE = 300;

function ListeDense<T extends { word: string; length: number }>({ items, colonnes, ligne, detail, etat, toutOuvert = false }: {
  items: T[];
  colonnes: string;
  ligne: (item: T) => React.ReactNode;
  detail: (item: T) => React.ReactNode;
  etat?: (item: T) => React.ReactNode;
  /** Un lot a apprendre : tous les details ouverts ; le toucher referme. */
  toutOuvert?: boolean;
}) {
  const [combien, setCombien] = useState(items.length < PAR_VAGUE * 1.5 ? items.length : PAR_VAGUE);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const suite = useRef<HTMLButtonElement | null>(null);
  const reste = items.length - combien;

  // La suite arrive en descendant : pas de page a tourner pendant qu'on lit.
  useEffect(() => {
    const el = suite.current;
    if (!el || reste <= 0) return;
    const vue = new IntersectionObserver(([e]) => { if (e.isIntersecting) setCombien((n) => n + PAR_VAGUE); }, { rootMargin: '1200px' });
    vue.observe(el);
    return () => vue.disconnect();
  }, [reste]);

  const groupes: { longueur: number; mots: T[] }[] = [];
  for (const item of items.slice(0, combien)) {
    const dernier = groupes[groupes.length - 1];
    if (dernier?.longueur === item.length) dernier.mots.push(item);
    else groupes.push({ longueur: item.length, mots: [item] });
  }
  // Les scrabbles de 8 et + alternent les longueurs dans chaque lot : pas de titres dans ce cas.
  const titres = groupes.every((g, i) => i === 0 || g.longueur > groupes[i - 1].longueur);
  const affiches = titres ? groupes : [{ longueur: 0, mots: items.slice(0, combien) }];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-2 py-1 sm:px-4 sm:py-2" data-testid="codex-dense">
      {affiches.map((g) => (
        <section key={g.longueur}>
          {g.longueur > 0 && affiches.length > 1 && (
            <h3 className="px-1.5 pb-1 pt-3 text-xs font-bold text-slate-500">{g.longueur} lettres</h3>
          )}
          <ul className={`grid grid-flow-row-dense gap-x-3 ${colonnes}`}>
            {g.mots.map((item) => {
              const deplie = toutOuvert !== (ouvert === item.word);
              return (
                <li key={item.word} className={`min-w-0 ${deplie ? 'col-span-full my-1 rounded-lg bg-club-50' : 'border-b border-slate-100'}`}>
                  <button
                    type="button"
                    aria-expanded={deplie}
                    onClick={() => setOuvert(ouvert === item.word ? null : item.word)}
                    className="flex min-h-8 w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm leading-tight hover:bg-club-50"
                  >
                    {ligne(item)}
                    {etat?.(item)}
                  </button>
                  {deplie && <div className="px-1.5 pb-3 pt-1">{detail(item)}</div>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {reste > 0 && (
        <button ref={suite} type="button" onClick={() => setCombien((n) => n + PAR_VAGUE)} className="w-full py-3 text-xs font-bold text-club-700">
          Afficher la suite ({reste})
        </button>
      )}
    </div>
  );
}

const Mot: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = '' }) => (
  <span translate="no" className={`notranslate font-bold tracking-wide text-slate-900 ${className}`}>{children}</span>
);

/** Codex Lettres Cheres et Scrabbles. */
export const CodexFiches: React.FC<{
  fiches: FicheClub[];
  valides: Set<string>;
  betes: Set<string>;
  onToggleBete: (word: string) => void;
  toutOuvert?: boolean;
  /** Un lot a apprendre : le sens est sous chaque mot, sans rien toucher (4 et 5 lettres, Lettres cheres). */
  avecSens?: boolean;
}> = ({ fiches, valides, betes, onToggleBete, toutOuvert, avecSens }) => {
  const scrabbles = Boolean(fiches[0]?.mots);
  return (
    <ListeDense
      items={fiches}
      toutOuvert={toutOuvert}
      colonnes={scrabbles ? 'grid-cols-1 lg:grid-cols-2' : avecSens ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'}
      ligne={(f) => f.mots ? (
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span translate="no" className="notranslate w-[5.25rem] shrink-0 font-mono text-xs text-club-700">
            {f.base ?? resteAuChevalet(f.word, '')}
          </span>
          {avecSens && f.rallonges ? (
            <span className="min-w-0 flex-1 space-y-1.5 py-0.5">
              {f.mots.map((m) => <span key={m} className="block"><Mot className="text-[13px]">{m}</Mot><DefinitionCourte mot={m} /></span>)}
            </span>
          ) : <Mot className="min-w-0 flex-1 text-[13px]">
            {f.mots.map((m, i) => {
              const d = f.base ? m.indexOf(f.base) : -1;
              return (
                <React.Fragment key={m}>
                  {i > 0 && '  '}
                  <span className="mr-1.5 inline-block">
                    {d >= 0 ? <>{m.slice(0, d)}<span className="text-club-600">{f.base}</span>{m.slice(d + f.base!.length)}</> : m}
                  </span>
                </React.Fragment>
              );
            })}
          </Mot>}
        </span>
      ) : (
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <Mot>{f.word}</Mot>
          {f.frontHooks && <span translate="no" className="notranslate ml-1.5 font-mono text-xs font-bold text-indigo-700">←{f.frontHooks}</span>}
          {f.backHooks && <span translate="no" className="notranslate ml-1.5 font-mono text-xs font-bold text-emerald-700">→{f.backHooks}</span>}
          {avecSens && <DefinitionCourte mot={f.word} />}
        </span>
      )}
      etat={(f) => (
        <>
          {betes.has(f.word) && <BookmarkCheck className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-label="Bête Noire" />}
          {valides.has(f.word) && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-label="Validé" />}
        </>
      )}
      detail={(f) => (
        <div className="space-y-2 text-sm">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {!f.rallonges && (f.mots ?? [f.word]).map((m) => <MotScrabble key={m} mot={m} base={f.base} />)}
            {!f.mots && <span className="text-xs text-slate-600">{f.points} points</span>}
          </div>
          {!f.mots && !avecSens && <DefinitionCourte mot={f.word} className="max-w-prose text-[13px] text-slate-700" />}
          {!f.mots && (f.frontHooks || f.backHooks ? (
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {[...f.frontHooks].map((c) => <MotScrabble key={`a${c}`} mot={c + f.word} base={f.word} />)}
              {[...f.backHooks].map((c) => <MotScrabble key={`b${c}`} mot={f.word + c} base={f.word} />)}
            </div>
          ) : <p className="text-xs text-slate-600">Aucune lettre ne le rallonge.</p>)}
          {f.rallonges && f.mots?.map((m) => {
            const r = f.rallonges![m];
            return (
              <div key={m} className="space-y-0.5">
                <MotScrabble mot={m} />
                {!avecSens && <DefinitionCourte mot={m} className="max-w-prose text-[13px] text-slate-700" />}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="text-xs text-slate-500">{r.avant || r.arriere ? 'Rallonges :' : 'Aucune lettre ne le rallonge.'}</span>
                  {[...r.avant].map((c) => <MotScrabble key={`a${c}`} mot={c + m} base={m} />)}
                  {[...r.arriere].map((c) => <MotScrabble key={`b${c}`} mot={m + c} base={m} />)}
                </div>
              </div>
            );
          })}
          {f.mots && !f.base && f.length === 7 && <Extensions tirage={resteAuChevalet(f.word, '')} />}
          <button
            type="button"
            onClick={() => onToggleBete(f.word)}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:border-rose-300 hover:text-rose-700"
          >
            {betes.has(f.word) ? <BookmarkCheck className="h-3.5 w-3.5 text-rose-600" /> : <Bookmark className="h-3.5 w-3.5" />}
            {betes.has(f.word) ? 'Retirer des Bêtes Noires' : 'Garder en Bête Noire'}
          </button>
        </div>
      )}
    />
  );
};

/** Codex Verbes : le verbe, sa nature, ses rallonges, puis le sens sur la meme ligne. */
export const CodexVerbes: React.FC<{ verbes: VerbEntry[]; betes?: Set<string>; toutOuvert?: boolean }> = ({ verbes, betes, toutOuvert }) => (
  <ListeDense
    items={verbes}
    toutOuvert={toutOuvert}
    etat={(v) => betes?.has(v.word) && <BookmarkCheck className="h-3.5 w-3.5 shrink-0 text-rose-600" aria-label="Bête Noire" />}
    colonnes="grid-cols-1 md:grid-cols-2"
    ligne={(v) => {
      const f = getVerbFacts(v.word, v.details);
      return (
        <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
          <Mot className="shrink-0">{v.word}</Mot>
          {f.nature && <span className={`shrink-0 text-xs font-bold ${f.nature === 'vi' ? 'text-teal-700' : 'text-indigo-700'}`}>{f.nature}</span>}
          {f.frontHooks && <span translate="no" className="notranslate shrink-0 font-mono text-xs font-bold text-indigo-700">←{f.frontHooks}</span>}
          {f.shownBackHooks && <span translate="no" className="notranslate shrink-0 font-mono text-xs font-bold text-emerald-700">→{f.shownBackHooks}</span>}
          {f.futureTrap && <span translate="no" className="notranslate shrink-0 font-mono text-xs font-bold text-rose-700">✗A</span>}
          <span className="min-w-0 truncate text-xs text-slate-600">{f.definition}</span>
        </span>
      );
    }}
    detail={(v) => (
      <div className="space-y-1.5">
        <VerbInfo word={v.word} details={v.details} clampDefinition={false} />
        <p className="text-sm"><MotScrabble mot={v.word} /></p>
      </div>
    )}
  />
);
