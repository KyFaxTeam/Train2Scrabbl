import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Trophy,
  Crown,
  Calendar,
  ArrowLeft,
  ShieldCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Medal,
} from 'lucide-react';
import { useChallenge, START_LABEL, CHALLENGE_END_LABEL } from '../components/Challenge/useChallenge';
import {
  CHALLENGE_NAME,
  CHALLENGE_LOTS,
  CHALLENGE_FIRST_PRIZE,
} from '../services/challengeService';

export const ChallengeHistoryPage: React.FC = () => {
  const navigate = useNavigate();
  const { loaded, rows, winner } = useChallenge();
  const [selectedEdition, setSelectedEdition] = useState<'cap125' | 'edition1'>('cap125');
  const [rulesOpen, setRulesOpen] = useState(false);

  // Participants éligibles ordonnés
  const eligibleRows = rows.filter((r) => r.prizeEligible !== false);

  // Statistiques globales de CAP 125
  const totalLotsValidated = eligibleRows.reduce((sum, r) => sum + r.lots, 0);
  const totalPrizesDistributed = eligibleRows.reduce((sum, r) => sum + (r.prize ?? r.earnedPrize ?? 0), 0);
  const finishersCount = eligibleRows.filter((r) => r.complete || r.lots >= CHALLENGE_LOTS).length;

  return (
    <div className="min-h-full bg-slate-950 text-slate-100 pb-16">
      {/* En-tête de la page */}
      <header className="border-b border-slate-800/80 bg-slate-900/60 backdrop-blur-md sticky top-0 z-20">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <button
            onClick={() => navigate('/verbs')}
            className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-300 hover:text-white transition px-3 py-1.5 rounded-xl hover:bg-white/5 border border-white/5"
            aria-label="Retour à la page des verbes"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Retour aux Verbes</span>
          </button>

          <div className="flex items-center gap-2">
            <span className="flex h-2 w-2 rounded-full bg-amber-400" />
            <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-400">
              Archives officielles
            </span>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-8 space-y-8">
        {/* Titre & Introduction */}
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/10 border border-amber-300/30 text-amber-300 text-xs font-black tracking-widest uppercase mb-3">
            <Trophy className="w-3.5 h-3.5" />
            Palmarès du Club Faizers
          </div>
          <h1 className="text-3xl sm:text-4xl font-black text-white tracking-tight">
            Historique des Challenges
          </h1>
          <p className="mt-2 text-slate-400 text-sm sm:text-base max-w-2xl">
            Retrouvez les grands défis officiels du club, les parcours des participants et les champions qui ont marqué l'histoire de nos entraînements.
          </p>
        </div>

        {/* Sélecteur d'éditions */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            onClick={() => setSelectedEdition('cap125')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-black transition ${
              selectedEdition === 'cap125'
                ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-400/20'
                : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Trophy className="w-4 h-4" />
            <span>Édition 2 · CAP 125 (Nov. 2026)</span>
            <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-slate-950/20 text-slate-900">
              Clôturé
            </span>
          </button>

          <button
            onClick={() => setSelectedEdition('edition1')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs sm:text-sm font-black transition ${
              selectedEdition === 'edition1'
                ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-400/20'
                : 'bg-slate-900 text-slate-400 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Crown className="w-4 h-4" />
            <span>Édition 1 · Défi Inaugural (Oct. 2026)</span>
          </button>
        </div>

        {/* ============================================================ */}
        {/* ÉDITION 2 : CAP 125                                          */}
        {/* ============================================================ */}
        {selectedEdition === 'cap125' && (
          <div className="space-y-6 sm:space-y-8">
            {/* Carte Héros du Défi */}
            <div className="relative overflow-hidden rounded-3xl border border-amber-300/30 bg-gradient-to-br from-amber-950/40 via-slate-900 to-slate-950 p-6 sm:p-8 text-white shadow-2xl">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl"
              />

              <div className="relative z-10">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Clôturé avec succès
                    </span>
                    <span className="text-xs text-slate-400 flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" /> Du {START_LABEL} au {CHALLENGE_END_LABEL}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-amber-200">
                    Dotation : {totalPrizesDistributed.toLocaleString('fr-FR')} F versés
                  </span>
                </div>

                <h2 className="text-2xl sm:text-3xl font-black text-white">
                  {CHALLENGE_NAME} · 125 Lots de Verbes ODS
                </h2>
                <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
                  L'aventure où chaque lot comptait : 14 paliers de 8 lots récompensés à 150 F chacun, et un super bonus pour le premier joueur à valider l'ensemble des 125 lots à 30/30.
                </p>

                {/* Vainqueur mis à l'honneur */}
                {winner ? (
                  <div className="mt-6 p-5 sm:p-6 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shadow-lg shadow-amber-400/30 shrink-0">
                        <Trophy className="w-8 h-8" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400 text-slate-950">
                            Grand Vainqueur
                          </span>
                          <span className="text-xs text-amber-200 font-semibold">1er à 125 lots</span>
                        </div>
                        <h3 className="text-xl sm:text-2xl font-black text-white mt-1">
                          {winner.displayName}
                        </h3>
                        <p className="text-xs text-amber-100/80 mt-0.5">
                          A bouclé le parcours complet et remporte le grand prix de {CHALLENGE_FIRST_PRIZE.toLocaleString('fr-FR')} F au total.
                        </p>
                      </div>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                      <span className="text-xs text-amber-200/80 font-semibold uppercase tracking-wider block">
                        Prime remportée
                      </span>
                      <span className="text-2xl sm:text-3xl font-black text-amber-300">
                        {(winner.prize ?? CHALLENGE_FIRST_PRIZE).toLocaleString('fr-FR')} F
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="mt-6 p-4 rounded-2xl bg-white/5 border border-white/10 text-slate-300 text-xs sm:text-sm">
                    Tous les paliers atteints sont définitivement acquis par les participants.
                  </div>
                )}

                {/* Chiffres clés */}
                <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-6 border-t border-white/10">
                  <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/5">
                    <span className="text-[11px] text-slate-400 font-medium block">Participants inscrits</span>
                    <span className="text-xl font-black text-white mt-1 block">{eligibleRows.length} / 9</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/5">
                    <span className="text-[11px] text-slate-400 font-medium block">Lots validés au total</span>
                    <span className="text-xl font-black text-amber-300 mt-1 block">{totalLotsValidated}</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/5">
                    <span className="text-[11px] text-slate-400 font-medium block">Finisseurs (125 lots)</span>
                    <span className="text-xl font-black text-emerald-300 mt-1 block">{finishersCount}</span>
                  </div>
                  <div className="p-3 rounded-2xl bg-white/[0.03] border border-white/5">
                    <span className="text-[11px] text-slate-400 font-medium block">Primes distribuées</span>
                    <span className="text-xl font-black text-amber-300 mt-1 block">{totalPrizesDistributed.toLocaleString('fr-FR')} F</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tableau d'Honneur et Classement */}
            <div className="rounded-3xl border border-slate-800 bg-slate-900/90 p-5 sm:p-7 shadow-xl">
              <div className="flex items-center justify-between gap-3 mb-6">
                <div>
                  <h3 className="text-lg sm:text-xl font-black text-white flex items-center gap-2">
                    <Medal className="w-5 h-5 text-amber-400" />
                    Tableau d'Honneur Final
                  </h3>
                  <p className="text-xs text-slate-400 mt-1">
                    Classement définitif basé sur les lots validés à 30/30 et l'ordre d'arrivée.
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-400 bg-slate-800 px-3 py-1 rounded-full">
                  {eligibleRows.length} joueur{eligibleRows.length > 1 ? 's' : ''}
                </span>
              </div>

              {!loaded ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  Chargement des résultats...
                </div>
              ) : eligibleRows.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  Aucun résultat enregistré pour cette édition.
                </div>
              ) : (
                <ol className="space-y-3">
                  {eligibleRows.map((row, index) => {
                    const isChampion = winner?.slug === row.slug;
                    const isTop3 = index < 3;
                    const prize = row.prize ?? row.earnedPrize ?? 0;
                    const isComplete = row.complete || row.lots >= CHALLENGE_LOTS;

                    return (
                      <li
                        key={row.slug}
                        className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border transition ${
                          isChampion
                            ? 'bg-amber-400/10 border-amber-300/40 shadow-md shadow-amber-400/5'
                            : isTop3
                            ? 'bg-slate-800/80 border-slate-700'
                            : 'bg-slate-950/60 border-slate-800/80'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          {/* Rang / Médaille */}
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                              isChampion
                                ? 'bg-amber-400 text-slate-950 shadow'
                                : index === 1
                                ? 'bg-slate-300 text-slate-950 shadow'
                                : index === 2
                                ? 'bg-amber-700 text-white shadow'
                                : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {index === 0 ? '🥇' : index === 1 ? '🥈' : index === 2 ? '🥉' : `${index + 1}`}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-sm sm:text-base text-white truncate notranslate" translate="no">
                                {row.displayName}
                              </span>
                              {isChampion && (
                                <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30">
                                  Champion
                                </span>
                              )}
                              {isComplete && !isChampion && (
                                <span className="text-[10px] font-bold text-emerald-300 flex items-center gap-1">
                                  <CheckCircle2 className="w-3 h-3" /> 125 bouclés
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex items-center gap-3 text-xs text-slate-400">
                              <span>
                                <strong className="text-white">{row.lots}</strong> / {CHALLENGE_LOTS} lots validés
                              </span>
                              <span>•</span>
                              <span className="text-amber-300 font-bold">
                                {prize.toLocaleString('fr-FR')} F acquis
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Barre de progression du joueur */}
                        <div className="flex items-center gap-3 sm:w-48 shrink-0">
                          <div className="flex-1 h-2 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                isComplete ? 'bg-emerald-400' : 'bg-amber-400'
                              }`}
                              style={{ width: `${Math.min(100, (row.lots / CHALLENGE_LOTS) * 100)}%` }}
                            />
                          </div>
                          <span className="text-xs font-black tabular-nums text-slate-300 w-12 text-right">
                            {Math.round((row.lots / CHALLENGE_LOTS) * 100)} %
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>

            {/* Règles et format de l'édition (Accordéon rétractable) */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
              <button
                onClick={() => setRulesOpen(!rulesOpen)}
                className="w-full flex items-center justify-between gap-3 text-left font-bold text-sm text-slate-200 hover:text-white transition"
              >
                <span className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  Règles officielles et barème des primes de CAP 125
                </span>
                {rulesOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {rulesOpen && (
                <div className="mt-4 pt-4 border-t border-slate-800 text-xs sm:text-sm text-slate-300 space-y-3 leading-relaxed">
                  <p>
                    • <strong>125 lots à valider à 30/30</strong> : chaque lot comportait 30 verbes ODS, chronométrés à 18 secondes par tirage, sans droit à l'erreur (30/30 obligatoire, pas de tie-break).
                  </p>
                  <p>
                    • <strong>150 F par palier</strong> : chaque bloc terminé de 8 lots (et 13 lots pour le dernier) rapportait immédiatement 150 F, indépendamment de la place finale.
                  </p>
                  <p>
                    • <strong>5 250 F pour le premier</strong> : le premier inscrit éligible ayant bouclé l'intégralité des 125 lots dans les délais remportait le super bonus de victoire.
                  </p>
                  <p>
                    • <strong>Plafond journalier</strong> : 48 nouveaux lots par jour et 8 validations par période glissante de 60 minutes.
                  </p>
                  <p>
                    • <strong>Précédent champion</strong> : Bado, champion de l'édition 1, était hors concours et hors dotation pour préserver l'équité des chances.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* ÉDITION 1 : DÉFI INAUGURAL                                   */}
        {/* ============================================================ */}
        {selectedEdition === 'edition1' && (
          <div className="space-y-6 sm:space-y-8">
            <div className="relative overflow-hidden rounded-3xl border border-amber-300/30 bg-gradient-to-br from-amber-950/30 via-slate-900 to-slate-950 p-6 sm:p-8 text-white shadow-2xl">
              <div
                aria-hidden
                className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-amber-400/10 blur-3xl"
              />

              <div className="relative z-10">
                <div className="flex items-center gap-2 mb-3">
                  <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-400/20 text-amber-300 border border-amber-400/30 flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5" /> Édition Fondatrice
                  </span>
                  <span className="text-xs text-slate-400">Octobre 2026</span>
                </div>

                <h2 className="text-2xl sm:text-3xl font-black text-white">
                  Défi Inaugural · La Première Épopée
                </h2>
                <p className="mt-2 text-sm text-slate-300 max-w-2xl leading-relaxed">
                  Le tout premier défi officiel du Club Faizers, marquant le lancement du programme complet de maîtrise des verbes du Scrabble francophone.
                </p>

                {/* Champion Inaugural */}
                <div className="mt-6 p-6 rounded-2xl bg-amber-400/10 border border-amber-400/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-16 h-16 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center font-black shadow-lg shadow-amber-400/30 shrink-0">
                      <Crown className="w-9 h-9" />
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-amber-400 text-slate-950">
                        Champion Émérite
                      </span>
                      <h3 className="text-2xl sm:text-3xl font-black text-white mt-1">
                        Bado
                      </h3>
                      <p className="text-xs text-amber-200 mt-0.5">
                        Premier conquérant des 125 lots de verbes du Club Faizers.
                      </p>
                    </div>
                  </div>
                  <div className="text-left sm:text-right shrink-0">
                    <span className="text-xs text-amber-200/80 font-semibold uppercase tracking-wider block">
                      Titre
                    </span>
                    <span className="text-lg sm:text-xl font-black text-amber-300">
                      Champion Inaugural 👑
                    </span>
                  </div>
                </div>

                <p className="mt-6 text-xs text-slate-400 leading-relaxed">
                  En hommage à cet exploit inaugural, Bado conserve son statut émérite et est resté hors concours lors de l'édition CAP 125 afin de stimuler l'émergence de nouveaux talents au sein du club.
                </p>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default ChallengeHistoryPage;
