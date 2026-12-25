import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, BookmarkCheck, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { LOT_DES_COURANTS, resteAuChevalet, type FicheClub, type ProgrammeClub } from '../../data/programmesClub';
import { useExtensions } from '../../services/extensionsTirages';
import { DefinitionCourte } from './DefinitionCourte';

/** Un mot (la partie deja posee en couleur) et le lien vers sa definition. */
export const MotScrabble: React.FC<{ mot: string; base?: string; className?: string }> = ({ mot, base, className = '' }) => {
  const i = base ? mot.indexOf(base) : -1;
  return (
    <a
      href={`https://1mot.net/${mot.toLowerCase()}`}
      target="_blank"
      rel="noreferrer"
      translate="no"
      title={`Définition de ${mot}`}
      className={`notranslate group inline-flex items-center gap-1 font-black tracking-wide text-slate-800 hover:text-club-700 ${className}`}
    >
      <span>
        {base && i >= 0 ? (
          <>{mot.slice(0, i)}<span className="text-club-600">{base}</span>{mot.slice(i + base.length)}</>
        ) : mot}
      </span>
      <ExternalLink className="w-3 h-3 text-slate-300 group-hover:text-club-600" />
    </a>
  );
};

/** La huitieme lettre : les lettres qui marchent, puis leurs mots au toucher. */
export const Extensions: React.FC<{ tirage: string }> = ({ tirage }) => {
  const [ouvert, setOuvert] = useState(false);
  const liste = useExtensions(tirage);
  if (liste === undefined) return null;
  return (
    <div className="mt-2 border-t border-slate-200/80 pt-1.5" data-testid="extensions">
      {liste?.length === 0 ? (
        <p className="py-1 text-xs text-slate-500">Aucune 8e lettre possible</p>
      ) : (
        <button
          type="button"
          disabled={!liste}
          aria-expanded={ouvert}
          onClick={() => setOuvert((o) => !o)}
          className="flex min-h-8 w-full items-center justify-between gap-2 rounded-md text-left text-xs text-slate-500 hover:text-club-700"
        >
          <span>
            8e lettre :{' '}
            <span translate="no" className="notranslate font-mono font-bold tracking-wider text-club-700">
              {liste ? liste.map((e) => e.lettre).join(' ') : '…'}
            </span>
          </span>
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 transition-transform ${ouvert ? 'rotate-180' : ''}`} />
        </button>
      )}
      {ouvert && liste && (
        <dl className="mt-1 space-y-1.5 text-sm">
          {liste.map((e) => (
            <div key={e.lettre} className="flex gap-2">
              <dt translate="no" className="notranslate w-6 shrink-0 font-mono font-bold text-club-700">+{e.lettre}</dt>
              <dd className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                {e.mots.map((m) => <MotScrabble key={m} mot={m} />)}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
};

/** Fiche d'un tirage : les lettres en titre, tous les mots dessous. Meme gabarit que la fiche mot. */
export const TirageCard: React.FC<{
  entry: FicheClub;
  isBookmarked: boolean;
  onToggleBookmark: (word: string) => void;
  validated?: boolean;
}> = ({ entry, isBookmarked, onToggleBookmark, validated }) => (
  <div
    data-testid="tirage-card"
    className={`self-start p-2.5 sm:p-3 rounded-xl border transition ${
      validated ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50 hover:bg-club-50/60 border-slate-200/80 hover:border-club-200'
    }`}
  >
    <div className="flex items-center justify-between gap-2 mb-1.5">
      <span translate="no" className="notranslate font-mono font-bold text-sm tracking-widest text-slate-600">
        {entry.base && <><span className="text-club-700">{entry.base}</span> + </>}
        {resteAuChevalet(entry.word, entry.base ?? '')}
      </span>
      <span className="flex items-center gap-1.5 shrink-0">
        <span className="bg-slate-200/70 text-slate-700 text-[10px] font-bold px-1.5 sm:px-2 py-0.5 rounded">{entry.length}L</span>
        <button
          type="button"
          onClick={() => onToggleBookmark(entry.word)}
          title={isBookmarked ? 'Retirer des Bêtes Noires' : 'Garder en Bête Noire'}
          aria-label={isBookmarked ? `Retirer ${entry.word}` : `Garder ${entry.word}`}
          className={`p-1 rounded-md transition ${isBookmarked ? 'text-rose-600' : 'text-slate-300 hover:text-rose-500'}`}
        >
          {isBookmarked ? <BookmarkCheck className="w-3.5 h-3.5 fill-rose-500" /> : <Bookmark className="w-3.5 h-3.5" />}
        </button>
      </span>
    </div>
    <div className={entry.rallonges ? 'space-y-1.5 text-sm' : 'flex flex-wrap gap-x-3 gap-y-1 text-sm'}>
      {entry.mots?.map((m) => entry.rallonges
        ? <div key={m}><MotScrabble mot={m} /><DefinitionCourte mot={m} /></div>
        : <MotScrabble key={m} mot={m} base={entry.base} />)}
    </div>
    {entry.length === 7 && <Extensions tirage={resteAuChevalet(entry.word, '')} />}
  </div>
);

/** Les lettres deja posees sur la grille, au-dessus du chevalet. */
export const LettresPosees: React.FC<{ lettres: string }> = ({ lettres }) => (
  <div className="mb-4" data-testid="lettres-posees">
    <p className="mb-1.5 text-xs font-bold text-slate-500">Déjà sur la grille</p>
    <div className="flex flex-wrap justify-center gap-1 sm:gap-1.5" role="group" aria-label={`Déjà posé : ${lettres.split('').join(', ')}`}>
      {[...lettres].map((c, i) => (
        <span key={i} translate="no" className="notranslate flex h-9 w-8 sm:h-12 sm:w-11 items-center justify-center rounded-md sm:rounded-lg bg-club-700 text-base sm:text-xl font-black text-white shadow-sm">{c}</span>
      ))}
    </div>
    <p className="mt-4 text-xs font-bold text-slate-500">Ton chevalet</p>
  </div>
);

/** 4 et 5 lettres : pourquoi les lots sont dans cet ordre, et d'ou viennent les mots courants. */
export const ClassementCourts: React.FC<{ programme: ProgrammeClub }> = ({ programme }) => (
  <details className="group rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600" data-testid="classement-courts">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-bold text-slate-800">
      Comment les lots sont classés
      <ChevronDown className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
    </summary>
    <ul className="mt-3 max-w-prose list-disc space-y-2 pl-5 leading-relaxed">
      <li>Les mots qui rapportent le plus en partie passent d’abord, d’après des centaines de parties simulées au meilleur coup.</li>
      <li>
        <strong>Les lettres comptent :</strong> les mots avec <strong>V, H ou F</strong> servent le plus, puis ceux avec <strong>M ou D</strong>.
        Les mots sans ces lettres viennent ensuite, ils restent au programme.
      </li>
      <li>À lettres égales, 4 lettres servent plus souvent que 5.</li>
      <li>Palier 1 : {programme.lotsMaitre} lots, les plus utiles. Palier 2 : {programme.lotsElite} lots, dont les mots de tous les jours (PAIN, FORET) à partir du lot {LOT_DES_COURANTS}.</li>
      <li>Pas de verbes, de formes conjuguées, de pluriels simples ni de lettres chères : ils ont leur programme, ou se déduisent.</li>
    </ul>
    <p className="mt-3 text-xs text-slate-500">
      Mots courants repérés avec{' '}
      <a href="http://www.lexique.org" target="_blank" rel="noreferrer" className="underline">Lexique 3.83</a> (New et Pallier, CC BY-SA 4.0).
      Définitions raccourcies du{' '}
      <a href="https://fr.wiktionary.org" target="_blank" rel="noreferrer" className="underline">Wiktionnaire</a> (CC BY-SA 4.0).
    </p>
  </details>
);

export const GuideScrabbles: React.FC<{ programme: ProgrammeClub }> = ({ programme }) => {
  const longs = programme.cle === 'longs';
  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
        <h2 className="text-lg font-black text-slate-900 mb-2">Pourquoi ces mots rapportent tant</h2>
        <p className="text-sm text-slate-600 leading-relaxed max-w-prose">
          Poser ses 7 lettres d’un seul coup s’appelle faire un scrabble : <strong>50 points de bonus</strong>, en plus des points du mot.
          {longs
            ? ' Le mot peut compter 8 lettres ou plus : il suffit que tes 7 jetons complètent ce qui est déjà sur la grille.'
            : ' Quand tu reconnais un tirage, tu ne cherches plus : tu sais déjà quels mots il contient.'}
        </p>
      </div>
      {longs ? (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
          <h3 className="text-base font-black text-slate-900 mb-3">Les deux façons de dépasser 7 lettres</h3>
          <dl className="space-y-4 text-sm text-slate-600">
            <div>
              <dt className="font-bold text-slate-800">Le raccord, 8 lettres</dt>
              <dd>Ton mot passe par une lettre déjà posée. Dans la certification, cette lettre change à chaque passage : apprends le mot entier.</dd>
            </div>
            <div>
              <dt className="font-bold text-slate-800">La rallonge, 9 lettres et plus</dt>
              <dd>Un mot est déjà là, tu poses tes 7 lettres devant, derrière, ou des deux côtés : <strong>REM<span className="text-club-600">PLACE</span>MENT</strong>.</dd>
            </div>
          </dl>
        </div>
      ) : (
        <div className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-sm">
          <h3 className="text-base font-black text-slate-900 mb-2">Retiens le tirage, pas seulement le mot</h3>
          <p className="text-sm text-slate-600 leading-relaxed max-w-prose">
            Les lettres sont affichées par ordre alphabétique, comme tu peux les ranger sur ton chevalet. Connaître plusieurs mots du même tirage
            te donne plusieurs places où le poser.
          </p>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed max-w-prose">
            Sous chaque tirage, la ligne <strong>8e lettre</strong> dit quelles lettres déjà posées sur la grille donnent un scrabble de 8.
            Touche-la pour voir les mots.
          </p>
        </div>
      )}
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-3">
        <h3 className="text-base font-black text-amber-300">Comment le programme a été conçu</h3>
        <ul className="list-disc pl-5 text-xs sm:text-sm text-slate-300 space-y-2 leading-relaxed">
          <li>Les tirages sont classés du plus probable au moins probable, d’après les 100 lettres du sac.</li>
          <li>Palier 1 : {programme.lotsMaitre} lots de 30. Palier 2 : {programme.lotsElite} lots, débloqués ensuite.</li>
          {longs && <li>Les formes conjuguées et les pluriels simples n’ont pas de fiche à eux : ils se travaillent dans Verbes Club.</li>}
          <li>
            Les tirages de tes lots reviennent sur une vraie grille dans{' '}
            <Link to={programme.plateau} className="text-club-300 underline font-bold inline-flex items-center gap-0.5">Training <ChevronRight className="w-3 h-3" /></Link>.
          </li>
        </ul>
      </div>
    </div>
  );
};
