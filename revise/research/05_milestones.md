# 05 — Plan de découpage en milestones

Réponse à la **question Q5** de la méthodologie : quel chemin de livraison incrémental permet d'obtenir un produit utilisable rapidement, en réduisant le risque sur les composantes incertaines (qualité de génération de cartes, comportement du modèle 8B) ?

Méthodologie : voir [`00_methodologie.md`](00_methodologie.md). Statut : décision de pilotage, rédigée directement à partir des contraintes identifiées par l'utilisateur et des autres livrables du dossier de recherche.

---

## Résumé exécutif

Neuf milestones, **M0** à **M8**, livrant un produit minimal viable au M2 (SRS manuel), puis empilant les fonctionnalités à plus haut risque : génération LLM (M3), import des programmes officiels (M4), annales (M5), multi-élève (M6), analyses personnalisées (M7), polish et publication sur le Hub (M8). Chaque milestone est **livrable indépendamment** : on peut s'arrêter à M2 et avoir déjà un outil utilisable, ou viser M5 pour la valeur publique maximale. La séquence est dictée par **deux principes** : valider la couche de données et l'algorithme SM-2 avant tout LLM (M1), puis vérifier les chaînes d'outils sur 8B avant d'empiler les couches (M2 → M3 → M4 → M5).

---

## 1. Principes de découpage

Quatre principes guident la séquence.

**P1 — Le risque technique en tête.** SM-2 et le format `cards.md` sont des composants à **comportement déterministe** : ils doivent être validés par tests unitaires avant tout autre travail. Un bug dans SM-2 corrompt l'état de révision de manière silencieuse — découvrir cela au M5 est très coûteux.

**P2 — Le risque LLM en milieu de course.** Une fois la donnée stable, on introduit la génération LLM (M3). Si la qualité des cartes générées est insuffisante sur 8B, on retombe sur le mode manuel (M2 reste utile) ; on n'a pas perdu de travail.

**P3 — Valeur utilisateur dès que possible.** M2 est le premier livrable utilisable de bout en bout (SRS manuel + sessions). Un parent peut commencer à l'utiliser à la M2 même si M3-M5 ne sont pas livrés.

**P4 — Pas d'attente bloquante sur les agents externes.** Les téléchargements depuis eduscol (M4) et les annales (M5) sont les composantes les plus susceptibles de casser à cause de réorganisations de sites externes. On les place **après** que le SRS et la génération LLM aient prouvé leur valeur, pour ne pas bloquer les milestones précédents.

---

## 2. Vue d'ensemble

| ID | Nom | Valeur livrée | Risque technique principal | Dépend de |
|----|-----|---------------|----------------------------|-----------|
| **M0** | Cadrage & scaffold | Recherche + structure plugin | aucun | — |
| **M1** | Couche données | Parser/sérialiseur + SM-2 (sans tools) | Round-trip cards.md ; corrections SM-2 | M0 |
| **M2** | SRS manuel (chat-based) | Sessions de révision E2E pilotées dans le chat LM Studio sur deck écrit à la main | Chaînes d'outils sur 8B | M1 |
| **M2.5** | Web app de révision | SPA interactive locale (HTML/CSS/JS), serveur HTTP ad hoc, 5 templates embarqués | Lifecycle plugin, sandbox iframe, multi-navigateur | M2 |
| **M3** | Génération LLM + validation parent | Cartes proposées par le LLM, validées en batch | Qualité du prompt, robustesse du protocole de validation | M2.5 |
| **M4** | Mode `exam` — import programmes | Bootstrap d'un deck depuis un programme officiel | Stabilité des URLs eduscol, parsing PDF/HTML | M3, livrable 01 |
| **M5** | Annales corrigées | Pratique sur sujets réels | Qualité des corrigés, cartes type "question d'examen" | M4 |
| **M6** | Multi-élève + suivi parent | Famille avec plusieurs enfants | UX des contextes, scoping des outils | M5 (mais peut commencer plus tôt) |
| **M7** | Analyses personnalisées | "Tes points faibles cette semaine" | Qualité des résumés LLM | M6 |
| **M8** | Polish & Hub publish | Documentation + test cross-OS + publication | Test laure@8B, conformité Hub | M7 |
| M9+ | Roadmap post-v1 | Mode `study` (licence), FSRS, cloze, bidirectionnel… | — | M8 |

---

## 3. Détail par milestone

### M0 — Cadrage & scaffold

**Objectif** : disposer de la phase de recherche et de la structure de plugin prête pour le développement.

**Livrables** :

- ✅ Dossier `my-plugins/revise/research/` avec les six livrables (`00` à `05` + README).
- ⬜ Décision de l'utilisateur sur l'architecture proposée à l'issue de la revue de recherche.
- ⬜ Scaffold initial du plugin :
  - `manifest.json`, `package.json`, `tsconfig.json`, `.gitignore` (conformes au pattern des autres plugins du dépôt).
  - `node_modules` copié depuis `../wiki/` (workflow no-npm — voir `dev_environment.md`).
  - `src/index.ts` minimal qui exporte `main(ctx)` sans tools.
  - Test de chargement par `lms dev` : le plugin se charge sans erreur.

**Critère de passage** : la phase de recherche est validée (par revue avec l'utilisateur), et `lms dev` charge le plugin vide sans erreur.

**Non-livrables explicites** : aucune fonctionnalité, aucun outil exposé. C'est le squelette.

**Risque** : faible. Pattern reproduit depuis `wiki` et `filesystem`.

---

### M1 — Couche données (parser, sérialiseur, SM-2)

**Objectif** : établir une base de code testée et déterministe, avant toute interaction LLM ou utilisateur.

**Livrables** :

- `src/cardsFile.ts` : parser et sérialiseur `cards.md` (cf. `03_cards_md_schema.md`).
- `src/stateFile.ts` : lecture/écriture de `state.json`, schéma JSON validé (cf. `02_sm2_spec.md`).
- `src/srs.ts` : implémentation SM-2 (fonction `updateCard(cardState, quality) → cardState`).
- `src/idGen.ts` : génération d'identifiants 6-hex avec garantie d'unicité dans le deck.
- Suite de tests unitaires (`tests/`) :
  - **Round-trip cards.md** : `serialize(parse(f)) === normalize(f)` sur 10 fichiers.
  - **Édition humaine** : un fichier modifié par le parent re-parse correctement.
  - **SM-2** : trajectoires de révision validées contre les valeurs canoniques de Woźniak.
  - **state.json** : invariants (pas de doublon d'id, pas d'EF < 1.3, pas d'intervalle < 1).

**Critère de passage** : 100 % des tests passent en local et sur la machine de build (`xigh@192.168.1.232`). Pas de tools encore — le code est appelé depuis les tests uniquement.

**Risque** : moyen. Le parsing markdown peut être tatillon ; la robustesse aux éditions humaines est le gros sujet. Mitigation : tests aussi sur des fichiers édités à la main par l'utilisateur.

**Test de passage** : faire ouvrir un fichier `cards.md` exemple à un éditeur tiers (vim, VS Code, Obsidian), le modifier (réordonner cartes, ajouter du markdown riche, changer un tag), le sauvegarder. Le parser doit re-lire sans erreur.

---

### M2 — SRS manuel (premier produit utilisable)

**Objectif** : un parent peut écrire un deck à la main, et son enfant peut le réviser via le LLM en autonomie.

**Outils exposés** :

| Outil | Description |
|-------|-------------|
| `revise_list_decks` | Liste les decks d'un élève. |
| `revise_start_session` | Démarre une session : sélectionne les cartes dues, présente la première. |
| `revise_grade` | Soumet la note (Again/Hard/Good/Easy) et passe à la suivante. |
| `revise_progress` | Statistiques pour un deck ou tous : nombre dû aujourd'hui, taux de rétention. |

**Livrables additionnels** :

- `configSchematics.ts` : configuration utilisateur (chemin racine, élève courant).
- `toolsProvider.ts` : déclaration zod des 4 outils ci-dessus.
- Documentation utilisateur minimale dans `revise/README.md` : créer un deck à la main, lancer une session.
- Deck de test rédigé à la main (~20 cartes) sur un sujet simple (capitales européennes ou théorèmes de géométrie).

**Critère de passage** :

- Test E2E sur Mac (Gemma 4-E2B → vérifier que ça plante, comme attendu — confirme le floor) **et** sur `laure@192.168.1.59` (Qwen 3 VL 8B) → la session de révision tient les 4 outils sans dérapage.
- Une session complète sur 20 cartes, avec un mix de notes, met `state.json` à jour correctement (vérifié manuellement).

**Risque** : moyen-haut. C'est le **premier** test des chaînes d'outils en conditions réelles. Si Qwen 3 VL 8B dérape (saute des `revise_grade`, hallucine la fin de session…), il faut adapter le protocole — par exemple, retourner systématiquement le compteur "carte X / total" en sortie de `revise_grade` pour ancrer l'état.

**Décision de pivot possible** : si le 8B ne tient pas la chaîne, considérer un mode "session compacte" qui présente toutes les cartes en un seul appel et reçoit toutes les notes en un seul retour (moins fluide mais plus robuste). Cf. `feedback_small_model_tool_chains.md`.

**Note importante** : M2 livre un mode chat-based qui sert de **filet de sécurité** et de mode debug. Il ne reste pas le mode principal d'usage — la web app de M2.5 prend le relais pour l'usage quotidien. M2 garantit qu'on ait un produit utilisable même si M2.5 prenait du retard.

---

### M2.5 — Web app de révision

**Objectif** : déporter la session de révision dans une SPA interactive locale (lancée via `open` / `xdg-open`), pour fluidité maximale et pour que l'élève révise **sans LLM dans la boucle** (zéro token consommé pendant les sessions). C'est le mode principal d'usage à partir de cette milestone.

**Spécifications complètes** : voir [`06_couche_rendu.md`](06_couche_rendu.md). Conditions de viabilité runtime : voir [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md).

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_open_session` | Démarre serveur HTTP local sur port libre (`listen(0, '127.0.0.1')`), génère token de session, ouvre navigateur via `open` / `xdg-open`. Retourne `{ url, port, due_count, deck_title }`. |
| `revise_close_session` | Force la fermeture du serveur si l'élève a oublié de cliquer "Fin de session". |
| `revise_session_status` | Indique si une session est active, ses statistiques en temps réel. |

**Livrables** :

- `src/server/` : implémentation serveur HTTP Node natif (pas d'Express en v1).
  - `server.ts` — `http.createServer` + routing simple sur les endpoints documentés en `06` §3.3.
  - `port.ts` — sélection de port libre, lecture de l'adresse après `listen`.
  - `routes/` — handlers par endpoint.
  - `cleanup.ts` — registration de `controller.onAborted` + `process.on('SIGTERM')`.
- `src/web/` : SPA vanilla JS.
  - `index.html`, `app.css`, `app.js`, `api.js`, `card-renderer.js`, `keyboard.js`, `mobile.js`.
  - `lib/` vendorisé : marked, KaTeX, Prism.js (cf. `06_couche_rendu.md` §6).
- `src/templates/` : bibliothèque embarquée des 5 templates de référence.
  - `basic/`, `cloze/`, `vocab/`, `formula/`, `code/` — chacun avec `template.json`, `front.html`, `back.html`, `style.css`, `script.js?`, `README.md`.
- Tests :
  - **T-RT-1 à T-RT-7** issus de [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md) §9.2 — validation runtime LM Studio.
  - Tests E2E navigateur (Playwright) : démarrage session → flip carte → grade → carte suivante → fin session sur Chrome + Firefox a minima.
  - Round-trip de templates : interpolation `{{field}}` correcte sur les 5 templates.
  - Sandboxing iframe : un template malicieux ne peut pas modifier la SPA hôte.
- Documentation utilisateur dans `revise/README.md` : workflow web-app, raccourcis clavier, gestes mobiles.

**Critère de passage** :

- Session E2E complète Mac (laure) + Linux (xigh@192.168.1.232 ou local) sur **deux navigateurs** (Chrome + Firefox au minimum, Safari best-effort).
- Test sur 8B (Qwen 3 VL 8B sur laure) : `revise_open_session` retourne l'URL, l'élève ouvre le navigateur, fait 12 cartes, clôt la session, le LLM affiche le résumé renvoyé par le tool — sans hallucination de fin de session.
- Aucun port orphelin après 5 cycles séquentiels d'ouverture/fermeture de sessions (`lsof -i :48000-65000`).

**Risque** : moyen. Le runtime LM Studio est validé sur le papier (cf. `07`), mais les questions ouvertes Q-RT-1 à Q-RT-7 doivent être confirmées en M0 — sans quoi M2.5 peut nécessiter un repli (par exemple, retour au mode chat-based de M2 si le serveur ne survit pas au tool call retour).

**Plan B** : si le pattern serveur ad hoc rencontre un blocage non anticipé, l'alternative immédiate est le pattern « fichier HTML statique exporté + File System Access API » (cf. `06_couche_rendu.md` §2.1, alternative écartée). C'est Chrome/Edge only mais reste fonctionnel pour la majorité des familles.

---

### M3 — Génération LLM + validation parent

**Objectif** : automatiser la création de cartes depuis du contenu existant, avec validation explicite du parent comme garde-fou de qualité.

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_propose_cards` | Lit une page wiki (ou un fichier passé en argument), propose un batch de N cartes (N entre 5 et 20). Cartes générées en `validated: false` dans `cards.md`, **absentes** de `state.json`. |
| `revise_validate_cards` | Marque un sous-ensemble de cartes comme `validated: true` ; les insère dans `state.json` avec état initial SM-2. |
| `revise_reject_card` | Supprime une carte non validée. |
| `revise_edit_card` | Modifie le contenu d'une carte (recto, verso, tags) en préservant son id. |

**Livrables** :

- Prompt système pour la génération (à itérer) : doit produire le format `cards.md` directement, ou via un format intermédiaire (JSON) que le plugin convertit. Choix à arbitrer en M3 — recommandation : JSON intermédiaire pour fiabilité, conversion par le plugin.
- Mode "validation interactif" : `revise_validate_cards` peut prendre une liste d'ids à valider, ou `--all`, ou un range.

**Critère de passage** :

- Un parent peut, en 5-10 minutes, valider un batch de 20 cartes générées sur un chapitre de wiki (par exemple, un chapitre de cours de maths 3ᵉ).
- Les cartes validées entrent en SRS et sont révisables par l'enfant en M2-mode.
- Test de cohérence : aucune carte `validated: false` n'est jamais sélectionnée dans une session.

**Risque** : haut. La qualité des cartes générées dépend du modèle. Le parent peut juger 50 % des cartes inutilisables — c'est acceptable si le 50 % retenu vaut le coup. À mesurer empiriquement.

---

### M4 — Mode `exam` : import des programmes officiels

**Objectif** : un parent peut bootstrapper un deck pour le brevet ou le bac d'une matière en une seule commande.

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_import_program` | Argument : `level` (3e, 2nde, 1ere, terminale), `subject` (maths, francais…), optionnel `specialite`. Télécharge le programme officiel depuis l'URL hardcodée correspondante (cf. livrable 01), le stocke dans `wiki/sources/programmes/<level>/<subject>.md` (extraction texte si PDF). |
| `revise_list_programs` | Liste les programmes téléchargés. |
| `revise_refresh_program` | Re-télécharge un programme (au cas où les programmes officiels seraient mis à jour). |

**Livrables** :

- Tableau hardcodé des URLs (issu de `01_sources_inventaire.md`).
- Parser PDF (utiliser `pdf-parse` ou équivalent — à valider avec le constraint no-npm sur Mac, build sur `xigh@192.168.1.232` ne pose pas problème).
- Workflow recommandé documenté : `import_program` → `propose_cards` (chapitre par chapitre) → `validate_cards`.

**Critère de passage** :

- Téléchargement et parse réussis pour au moins **3 matières × 2 niveaux** (par exemple : maths 3ᵉ, maths Tle, français 1ère, philo Tle, histoire-géo 3ᵉ, histoire-géo Tle).
- Le contenu extrait est lisible dans le wiki et donne lieu à des cartes pertinentes en M3.

**Risque** : haut. Les sites institutionnels changent de structure régulièrement. Mitigation : pour chaque source, prévoir un test automatique qui se contente de **vérifier la disponibilité** (HEAD request, content-length non nul) — exécutable en CI, signal si une URL est tombée.

**Décision de pivot possible** : si certaines sources sont trop instables, retomber sur un fichier `programmes/<level>-<subject>.md` **livré avec le plugin** (snapshot statique des programmes), avec une mise à jour manuelle au début de chaque cycle scolaire.

---

### M5 — Annales corrigées

**Objectif** : pratique sur sujets réels, avec génération de cartes "type d'épreuve" complémentaires aux cartes "notion".

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_import_annales` | Argument : `level`, `subject`, `years_range`. Télécharge les sujets et corrigés disponibles. Stockage `wiki/sources/annales/<level>/<subject>/<year>/`. |
| `revise_show_annale` | Affiche un sujet d'annale ou son corrigé. |
| `revise_quiz_from_annale` | Génère une session courte (5-10 cartes) tirée d'un sujet d'annale. |

**Livrables** :

- Sources annales par matière, basées sur livrable 01. Plusieurs sources par matière (officielle + communautaire pour les corrigés).
- Format de citation : chaque carte issue d'une annale porte `source: wiki/sources/annales/2024/maths-bac/spe-jour1.pdf` dans son `card-meta`.

**Critère de passage** : pour 3 matières × 2 niveaux, au moins 3 années d'annales téléchargeables avec corrigé associé.

**Risque** : moyen-haut. Mêmes problématiques que M4 (URLs instables), plus la qualité variable des corrigés communautaires.

---

### M6 — Multi-élève + suivi parent

**Objectif** : une famille avec plusieurs enfants peut utiliser le plugin sans contorsion.

**Note** : la structure `~/Documents/revise/<eleve>/` est en place dès M0. Cette milestone livre les outils explicites et l'UX.

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_list_eleves` | Liste les élèves configurés. |
| `revise_set_current_eleve` | Bascule le contexte actif. |
| `revise_create_eleve` | Crée un nouveau dossier élève. |
| `revise_parent_dashboard` | Vue parent : tous les élèves, statut SRS de chaque deck, alertes (decks en retard de plus de N jours, decks vides). |

**Livrables** :

- Configuration utilisateur étendue : élève courant, mode (parent / élève) — utile pour limiter les outils disponibles selon le mode.
- Documentation : workflow famille type (parent prépare le matin, enfants révisent l'après-midi).

**Critère de passage** : un parent peut basculer entre 3 élèves sans confusion, et obtenir une vue dashboard en moins de 10 secondes.

**Risque** : faible. Pas de nouvelle technologie, surtout de l'UX.

---

### M7 — Analyses personnalisées

**Objectif** : la fonctionnalité originale du brief utilisateur — "des analyses personnalisées".

**Outils additionnels** :

| Outil | Description |
|-------|-------------|
| `revise_analyze_progress` | Arguments : `eleve`, optionnel `deck`, optionnel `since`. Lit `sessions.log` + `state.json` + cartes récemment ratées, produit une synthèse LLM. |
| `revise_weak_spots` | Liste les tags/chapitres avec le plus de lapses sur la période. |
| `revise_suggest_focus` | Recommande la prochaine matière/chapitre à travailler en priorité. |

**Livrables** :

- Templates de prompt par âge (collège vs lycée vs licence) — ton, niveau d'analyse, langage.
- Format de rendu : markdown structuré (statistiques en tête, synthèse narrative, recommandations en queue).
- Mode "lettre au parent" optionnel : sortie reformulée pour le parent (vue d'ensemble, points d'attention, suggestion de discussion).

**Critère de passage** : analyse produite en moins de 30 secondes sur 8B, lisible, factuellement correcte (pas d'hallucination de notes), cohérente avec `state.json`.

**Risque** : moyen. Risque d'hallucination ; risque de ton inadapté. Mitigation : le LLM ne **calcule** pas les statistiques (le plugin les fournit en entrée), il les **commente**. Cela limite drastiquement les hallucinations chiffrées.

---

### M8 — Polish & publication Hub

**Objectif** : le plugin est publié sur le Hub LM Studio sous `zexigh/revise`.

**Livrables** :

- README utilisateur complet du plugin (`my-plugins/revise/README.md`) : installation, configuration, premiers pas par scénario (élève collège, élève lycée, étudiant licence en mode `study`).
- Test cross-OS sur `laure@192.168.1.59` selon le pattern documenté dans le README parent.
- `manifest.json` propre (nom `revise`, owner `zexigh`, revision incrémentée).
- `lms push` réussi.

**Critère de passage** : plugin disponible publiquement sur le Hub, installable par un tiers, fonctionnel sur 8B Linux.

**Risque** : faible-moyen. Le push Hub est routinier (déjà fait pour `filesystem`), mais le test cross-OS peut surfacer des bugs spécifiques Linux.

---

## 4. Roadmap post-v1 (M9+)

À évaluer en fonction des retours utilisateurs après M8. Ordre indicatif :

| Numéro | Sujet | Justification du report |
|--------|-------|-------------------------|
| M9 | Mode `study` complet pour licence | UX différente (import perso), public plus restreint, pas de bibliothèque pré-construite. À valider en demande. |
| M10 | Cartes bidirectionnelles (LV1/LV2) | Utile pour vocabulaire mais demande un travail SRS spécifique (deux états par carte). |
| M11 | Cloze deletions (texte à trous) | Demande significative côté Anki — utile pour mémorisation factuelle. Pas trivial à parser. |
| M12 | Migration FSRS optionnelle | Peut attendre que les utilisateurs aient assez d'historique pour que FSRS améliore la rétention. Voir `02_sm2_spec.md` §6 pour les critères. |
| M13 | Voie technologique / professionnelle | Public moindre. À ouvrir si demande. |
| M14 | Internationalisation | Ouvrirait le plugin au public anglophone du Hub LM Studio. |
| M15 | Synchronisation entre appareils | Hors périmètre courant — `rsync` manuel suffit pour la v1. |

---

## 5. Critères transverses (s'appliquent à tous les milestones)

### 5.1 Tests

- Chaque milestone doit ajouter des tests qui restent verts.
- Pas de "tests désactivés temporairement" : un test cassé est un bug à corriger ou un test à supprimer (avec justification).
- Test fonctionnel sur 8B (laure) à la fin de chaque milestone livrant des outils.

### 5.2 Hygiène git

- Une branche par milestone (`feat/M2-srs-manuel`, etc.).
- Commits petits, messages descriptifs ; suivi du style des autres plugins du dépôt.
- Pas de merge de M(n+1) avant que M(n) soit testé en bout-en-bout.

### 5.3 Documentation

- Le README utilisateur du plugin (`revise/README.md`) est mis à jour à chaque milestone qui ajoute des outils.
- Les décisions importantes (par exemple : "on n'expose pas FSRS en v1") sont documentées dans le code, ou dans un fichier `revise/DECISIONS.md` si elles ne tiennent pas dans un commentaire.

### 5.4 Sécurité

- Aucune écriture en dehors du sandbox `~/Documents/revise/<eleve>/` et `~/Documents/revise/<eleve>/wiki/`.
- Téléchargements (M4, M5) : valider le content-type, limiter la taille, refuser les redirections vers domaines hors liste blanche.
- Pas d'exécution de code arbitraire issu de cartes ou de fichiers téléchargés.

---

## 6. Risques majeurs et mitigations

| # | Risque | Probabilité | Impact | Mitigation |
|---|--------|-------------|--------|------------|
| R1 | SM-2 mal implémenté → corruption silencieuse de l'état | moyenne | élevé | Tests unitaires exhaustifs en M1 ; valeurs de référence Woźniak ; audit du code par l'utilisateur. |
| R2 | Format `cards.md` casse au round-trip avec un éditeur tiers | moyenne | élevé | Round-trip testé en M1 sur fichiers édités manuellement (multi-éditeurs). |
| R3 | 8B ne tient pas les chaînes d'outils SRS | moyenne | élevé | Plan B "session compacte" en M2 ; dégradation gracieuse documentée. |
| R4 | Qualité des cartes générées par LLM trop variable | élevée | moyen | Validation parent en garde-fou (M3) ; itération sur le prompt système. |
| R5 | URLs eduscol changent en cours de cycle scolaire | élevée | moyen | Plan B "snapshot livré avec le plugin" (M4) ; CI qui vérifie disponibilité. |
| R6 | Droits sur les corrigés communautaires flous | moyenne | moyen | Limite stricte aux sources niveau 1-3 (cf. méthodologie) ; mention de l'auteur dans chaque carte. |
| R7 | Plugin trop verbeux pour un enfant en autonomie | moyenne | moyen | Tests UX sur public cible réel dès M2 ; raccourcir progressivement les sorties d'outils. |
| R8 | Fonctionnalité "analyses personnalisées" vague | élevée | faible | Définir 2-3 cas d'usage concrets en M7 avant code ; itérer sur petits exemples. |

---

## 7. Calendrier indicatif

Sans engagement de date — fonction du temps disponible. Ordres de grandeur en jours-personne :

| Milestone | Effort estimé | Cumul |
|-----------|---------------|-------|
| M0 | 1-2 j | 2 j |
| M1 | 3-5 j | 7 j |
| M2 | 3-4 j | 11 j |
| **M2.5** | **5-7 j** | **18 j** |
| M3 | 4-6 j | 24 j |
| M4 | 5-8 j | 32 j |
| M5 | 3-5 j | 37 j |
| M6 | 2-3 j | 40 j |
| M7 | 3-4 j | 44 j |
| M8 | 1-2 j | 46 j |

Soit environ **9-10 semaines à mi-temps** pour aller de la fin de la phase de recherche à un plugin publié sur le Hub (intégration de M2.5 ajoute ~1 semaine au planning initial). Estimation à recalibrer après M2.5 (premier point de vérité sur la complexité réelle de la web app).

---

## 8. Liens et références

- [`00_methodologie.md`](00_methodologie.md) — méthodologie de la phase de recherche.
- [`01_sources_inventaire.md`](01_sources_inventaire.md) — sources hardcodées en M4 et M5.
- [`02_sm2_spec.md`](02_sm2_spec.md) — algorithme et schéma JSON pour M1.
- [`03_cards_md_schema.md`](03_cards_md_schema.md) — format à parser/sérialiser en M1.
- [`04_comparatif_srs.md`](04_comparatif_srs.md) — décisions de modèle de données en M0/M1.
- [README parent du dépôt](../../README.md) — contexte des plugins, build/test cross-OS.
