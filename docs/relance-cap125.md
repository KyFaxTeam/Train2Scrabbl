# Relance CAP 125 — édition publiée

## Objectif

Apprendre les 125 lots de verbes, avec une progression visible et des gains réguliers. La réussite d'un joueur ne met pas fin au challenge des autres.

## Calendrier et inscription

- Départ : vendredi 30 octobre 2026 à 20 h, heure du Bénin.
- Clôture : dimanche 8 novembre 2026 à 23 h 59, heure du Bénin.
- Inscription gratuite et volontaire, rouverte le 6 novembre pour tous, dans la limite de neuf participants rémunérés.
- Tous les inscrits commencent cette édition à zéro lot et zéro franc. Leur profil et leur progression personnelle restent conservés.
- Bado est hors concours et hors dotation pour cette édition.
- Chacun s'entraîne et valide ses lots aux horaires qui lui conviennent pendant le challenge.

## Une règle de progression

Lire et travailler un lot, puis réussir sa certification habituelle de 30/30 pour le valider. Le chronomètre est de 18 secondes pour les tirages du challenge, les sessions normales et les révisions ; le tie-break conserve ses neuf secondes. Une solution partielle ne peut jamais faire dépasser le plafond de 18 secondes. Aucun délai imposé entre apprentissage et test. Les lots se débloquent dans l'ordre.

Chaque nouveau lot validé compte une seule fois. Le plafond est de 48 nouveaux lots par jour (doublé le 6 novembre) et de 8 sur toute période glissante de 60 minutes. Le quota journalier se réinitialise à minuit au Bénin ; les lots et les gains restent acquis. Refaire un lot déjà validé ne consomme pas de quota et ne rapporte pas une seconde prime.

Les 125 lots demandent au minimum trois dates de participation : deux journées à 48 lots donnent 96 lots, puis il reste 29 lots. L'entraînement libre reste disponible après épuisement du quota.

## Gains automatiques

Chaque bloc terminé de huit lots rapporte 150 F (100 F + 50 % de bonus pour tous). Le dernier bloc contient treize lots, du 113e au 125e, et rapporte également 150 F. Il n'y a aucun test de palier supplémentaire.

| Lots validés | Gains de progression acquis |
| --- | ---: |
| 8 | 150 F |
| 16 | 300 F |
| 24 | 450 F |
| 40 | 750 F |
| 80 | 1 500 F |
| 112 | 2 100 F |
| 125 | 2 250 F |

Le premier inscrit éligible qui valide les 125 lots **et termine son training CAP** gagne 5 250 F au total : ses 2 250 F de progression plus 3 000 F de bonus. L’ordre serveur de fin du parcours complet (lots et training) départage les arrivées simultanées. Le gagnant est connu immédiatement, sans finale ni rendez-vous collectif.

Les huit autres peuvent valider leurs lots jusqu’à la date limite et gagner chacun jusqu’à 2 250 F. Après cette date, un joueur ayant validé les 125 lots à temps peut encore terminer son training CAP. Les primes déjà acquises restent dues même si un joueur ne termine pas les 125 lots. Budget maximal : 5 250 + 8 × 2 250 = 23 250 F. Le site affiche les gains acquis ; le paiement reste réalisé par l'organisateur.

## Parcours à l'écran

- Présentation : dates, inscription gratuite, 150 F par palier et 5 250 F au premier finisseur.
- Inscription : rappel du départ à zéro et de la conservation du profil personnel.
- Carte coach : progression sur 125 lots, gains acquis, prochain palier, quotas et bouton pour continuer.
- Après un palier : les 150 F apparaissent immédiatement dans les gains.
- Classement : progression de tous, premier finisseur identifié, rappel que les autres restent rémunérés.
- Quota atteint : heure de reprise indiquée et entraînement libre accessible.
- Saisie : les infinitifs corrects sont reconnus immédiatement. Après une pause de 500 ms sur une proposition complète, jaune pour un mot admis hors réponse attendue, orange pour un mot absent du dictionnaire du jeu. La proposition reste modifiable ; cette indication automatique ne compte pas comme une erreur.
- Pause automatique dès que la page perd le focus (autre application, autre onglet) : le chrono et le passage au mot suivant attendent « Reprendre ».
- Training : une seule réussite retire le verbe ; aucun compteur d'échecs n'est affiché.
- Signal sonore discret ; le bouton son coupe tous les sons du parcours, au plus une fois par construction sur le tirage. Une indisponibilité du dictionnaire ne produit jamais de verdict négatif.
- Lettres : une seule ligne sur téléphone, avec largeur, hauteur et taille de texte adaptées au nombre de lettres. Sur grand écran, les tuiles gardent leur hauteur de 64 px. Les onglets restent contenus sur écran étroit.

## Prévisualisation et données

La version publique est disponible sur https://wwl-faizers.web.app/verbs depuis le 27 octobre 2026. Elle utilise la base Firebase du club. Le nouvel état est séparé du profil habituel et de l'ancienne édition : les inscriptions commencent à zéro sans effacer l'historique personnel.

Sur localhost et 127.0.0.1, le transport utilise le stockage du navigateur et ne lit ni ne modifie la base de production. Le mode de test `VITE_CAP125_DATABASE_EMULATOR=true` utilise exclusivement l'émulateur Firebase local ; il n'est pas activé dans la version publiée.

Le panneau local permet d'essayer : inscription à zéro, défi actif, palier gagné, quota journalier atteint, training accumulé, 125 lots avec training restant, premier parcours complet et clôture. Il simule également l'heure pour vérifier les règles sans attendre les dates réelles.

La publication a été autorisée par l'organisateur. Les règles Firebase contrôlent les neuf places, les dates, la progression séquentielle, l'immutabilité des résultats, les quotas et l'ordre d'arrivée avec l'heure du serveur. Les primes sont calculées à partir des lots enregistrés. Deux registres ajoutés dans la transaction de l'édition conservent l'ordre des inscriptions et des finisseurs.

L'identification reste celle du club, par pseudo. La certification 30/30 provient du parcours dans le navigateur ; cette édition n'ajoute ni authentification individuelle ni correction des réponses côté serveur. Le versement reste soumis à la vérification de l'organisateur.

Les règles déployées ont été relues depuis Firebase et correspondent aux règles testées. Les fichiers JavaScript servis correspondent à la compilation finale. La page publique a été vérifiée sur ordinateur et mobile, sans créer de joueur de test ni d'inscription dans la base réelle.

## Vérifications effectuées

Compilation de production réussie. Vérifications réussies : 16 tests de règles métier, cinq tests du service, 18 parcours d'interface sur ordinateur et mobile, neuf tests des règles Firebase dans l'émulateur et deux tests avec le SDK Firebase réel sur une compilation de production isolée.

- Règles : 24 lots par jour, 8 par heure, minuit au Bénin, absence de double comptage, budget maximal et attribution immédiate du premier prix.
- Service : neuf places atomiques, exclusion de Bado, progression séquentielle, reprise après rechargement et ordre d'arrivée conservé.
- Interface sur ordinateur et mobile : inscription à zéro, premier lot du challenge, prime automatique, quotas, classement, navigation clavier et absence de requêtes vers la base réelle.
- Chronomètre : 18 secondes au lancement, à la reprise et au tirage suivant, en session normale comme en challenge ; le temps après solution partielle reste plafonné à 18 secondes.
- Retour de saisie : distinction mot admis/non admis, absence de pénalité automatique, une seule alerte par construction, son coupé conservé après rechargement, propositions périmées ignorées et fonctionnement dégradé sans dictionnaire.
- Production isolée : inscription réelle dans l'émulateur et rechargement, horloge fictive ignorée, absence des outils de démonstration, neuf admissions concurrentes, reprise d'un client sans cache et ordre des finisseurs conservé.
- Après publication : contrôles en lecture seule des dates, des primes, du bouton d'inscription, de la disposition mobile et ordinateur, absence d'erreur JavaScript et correspondance des fichiers publiés.


## Training CAP : règle retenue

Le Training existant (`/training?mode=cap`) est adapté, avec le même plateau et sept jetons. Seuls les infinitifs attendus et non retrouvés avant la fin d’un tirage CAP alimentent ce parcours. Une erreur de frappe ou une proposition invalide ne crée pas une carte ; un mot déjà trouvé parmi plusieurs anagrammes ne devient pas un raté.

**Seuls les verbes ayant au moins une conjugaison de sept lettres jouable dans le lexique du jeu entrent dans le training obligatoire.** Les autres ne sont pas ajoutés, y compris les verbes employés seulement à l’infinitif. La longueur de l’infinitif ne détermine pas l’admission : AIMER peut produire AIMERAI. Il n’y a ni plateau avec plus ou moins de sept lettres, ni révision express de l’infinitif pour vider ce compteur.

Une conjugaison attendue trouvée et placée légalement, sans avoir affiché la solution de l’exercice, suffit à valider le verbe. Un autre scrabble légal du même tirage ne valide pas cette carte. Passer sans voir la solution ou demander la solution laisse la carte en attente ; les exercices sont reproposés dans les séries suivantes. Les cartes validées et leurs statistiques sont conservées.

Les gains des paliers sont inchangés et indépendants du training. Le bonus du champion exige 125 lots validés avant le 8 novembre à 23 h 59 et un training terminé. Le training peut être terminé après cette date, sans nouvelle date limite ; seule la validation des lots est limitée aux dix jours. Le classement affiche les verbes restants pendant la phase finale. Un rappel apparaît tous les deux paliers, au quota, après un lot échoué et à la fin des 125 lots ; le compteur et l’accès aux cartes restent visibles.

Le stockage est séparé : `verb_mastery/challenges/cap125-2026-10-training/<pseudo>/cards/<verbe>`, avec un index `pending/<verbe>`. Carte et index changent dans une même écriture atomique ; une révision de carte protège les écritures concurrentes. Firebase refuse une fin de défi tant qu’un marqueur pending existe, et interdit d’effacer les cartes ou de modifier le training d’un parcours terminé. Les réponses restent vérifiées par le moteur côté navigateur, comme pour les certifications de lots ; ce mécanisme ne remplace pas une authentification et une vérification des réponses côté serveur.

Après toute modification du lexique ou des règles de conjugaison, régénérer `src/data/capTrainingVerbs.ts` avec `node scripts/generate-cap125-training-verbs.mjs`, puis les règles avec `node scripts/generate-cap125-rules.mjs`. Le test de cohérence parcourt les 3 741 verbes du CAP pour vérifier l’admission au training.


### Vérifications de cette intégration locale

- Cohérence de l’admission au training avec le moteur sur les 3 741 verbes du CAP et leurs anagrammes attendues.
- Parcours navigateur sur ordinateur et téléphone : exclusion des verbes sans forme de sept lettres, passage, solution vue, reprise des cartes, conjugaison placée, refus d’un autre scrabble pourtant légal, rappels aux paliers, quota et attribution du bonus.
- Correction du chronomètre : à l’expiration d’un tirage comportant plusieurs infinitifs, seules les réponses manquantes alimentent le training. Les écritures ne sont plus déclenchées dans un updater React qui peut être évalué deux fois.
- Treize tests des règles Firebase, plus un scénario avec le véritable SDK sur deux pages concurrentes : cartes persistantes, index pending atomique, version de carte, fin du défi ordonnée.
- Régression des sessions normales à 18 secondes et des retours jaune/orange, compilation TypeScript et build de production.

Les tests utilisent uniquement le stockage local isolé ou l’émulateur Firebase sur 127.0.0.1:9000. Cette intégration a été publiée le 30 octobre 2026 sur https://wwl-faizers.web.app, avec les règles Firebase correspondantes. Les deux agents de contrôle UI n’ont pas démarré à cause de leur limite d’utilisation ; les vérifications navigateur ont été réalisées par les tests Playwright locaux.


### Vérification UX et publication du 30 octobre

La consigne répétée juste avant le plateau est masquée pendant le jeu et conservée en version accessible. Le débriefing reste visible après la réponse. Pour un inscrit, les onglets du Training CAP et le lien vers ses cartes restent accessibles même lorsque l’autre mode affiche un écran vide, un chargement ou une erreur. Les vingt tests du Training CAP passent sur ordinateur et téléphone, dont six nouveaux cas d’accès dans ces états.

Le déploiement de `database,hosting` sur `wwl-faizers` a réussi. Les inscriptions existantes ont été conservées. Après publication, les contrôles publics en lecture seule vérifient les règles affichées, les dates, les gains, l’inscription, l’absence de débordement et d’erreur navigateur sur ordinateur et mobile. Les fichiers JavaScript publiés du Training, du challenge et de ses règles d’interface correspondent au build local par SHA-256.


### Séparation de la date limite des lots et du training

La limite du 8 novembre 2026 à 23 h 59 concerne les 125 lots. Pendant la période des lots, les inscrits peuvent déjà travailler leur training. Après cette date, seuls ceux ayant validé les 125 lots à temps peuvent continuer le Training CAP et enregistrer la fin de leur parcours. Le bonus reste attribué au premier parcours complet enregistré, même après les dix jours. Les gains des paliers ne changent pas.

Aucun nouveau lot et aucun nouveau raté du CAP ne peuvent être ajoutés après cette date. Les cartes existantes des finisseurs peuvent toujours être passées, revues et validées ; les cartes des joueurs n’ayant pas atteint 125 lots restent consultables avec leurs gains acquis. Les écrans du défi distinguent donc la fin des validations de lots de la phase training.

Vérifications : 64 tests métier et navigateur, 13 tests des règles Firebase et un scénario avec le véritable SDK Firebase après échéance. Les cas 125 lots à temps, 124 lots seulement, ajout de raté tardif et attribution du bonus après l’échéance sont couverts.

La correction autorisant le training après les dix jours pour les finisseurs à temps a été publiée sur Firebase Hosting et dans les règles de la base le 30 octobre 2026. Les contrôles publics après publication confirment les nouveaux textes sur ordinateur et mobile et la correspondance du code publié avec le build testé.


### Visibilité pour les inscrits avant le départ

Un onglet déjà ouvert conservait l’ancien JavaScript jusqu’au rechargement, malgré la nouvelle version correctement publiée. L’onglet du joueur a été actualisé et le bloc Mon training est apparu. Un encadré explicite « Objectif : 125 lots + Training CAP terminé » a ensuite été ajouté à la carte des inscrits avant le départ, avec le prix de 3 500 F, le rôle des erreurs du CAP et le délai distinct des lots et du training. Publication Hosting vérifiée directement dans l’onglet réel du joueur.


### Correction du tirage sur téléphone

Le rendu en flex pouvait renvoyer la dernière lettre seule sur une deuxième ligne, notamment à cause de l’arrondi des largeurs fractionnaires. Le tirage utilise désormais une grille à une seule ligne. Sur petit écran, les tuiles diminuent en largeur et en hauteur (44 px de hauteur maximum), avec des espaces réduits pour les tirages longs. La hauteur de 64 px reste conservée sur grand écran. La mention de longueur du verbe est masquée sur téléphone pour éviter son chevauchement avec le compteur de tirages.

Vérifications à 320, 360, 375, 393, 650 et 1280 px, sur des tirages de 6, 7 et 9 lettres. Chaque test impose une seule ligne, aucune sortie du conteneur et une police lisible. Le cas CHIADER avec « CHIA » saisi dans un écran de 360 × 520 px vérifie aussi le rendu avec un espace vertical réduit.
