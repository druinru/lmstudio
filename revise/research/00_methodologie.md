# Méthodologie de recherche — plugin `revise`

Document de référence pour la phase de cadrage du plugin LM Studio `revise`. Rédigé **avant** l'exécution de la recherche, afin de définir le cadre, les sources, les critères et les limites. Tout le travail consigné dans `01_*` à `05_*` suit la procédure décrite ici.

Auteur : zexigh — date de rédaction : 2026-05-05.

---

## 1. Objet et périmètre

### 1.1 Projet

`revise` est un plugin pour LM Studio destiné à :

- Permettre à des **élèves de la 3ᵉ à la Licence** de réviser pour leurs examens (brevet, baccalauréat général/technologique/professionnel, examens universitaires) **en autonomie**, à partir d'un modèle local de classe ≥ 8B.
- Permettre à un **parent** de superviser la préparation : importer les programmes officiels, valider des cartes générées par le LLM, suivre la progression.

Le plugin s'appuie sur :

- Un système de **flashcards à répétition espacée** (SRS, type SM-2/Anki).
- Un **stockage de contenu** (programmes, fiches de cours, annales corrigées) délégué au plugin existant `wiki` du même dépôt.
- Une **génération de cartes assistée par LLM** depuis le contenu du wiki.

### 1.2 Asymétrie collège/lycée vs licence

Une asymétrie structurelle a été identifiée en phase de cadrage et conditionne toute la recherche :

- **3ᵉ → Terminale** : programmes nationaux publiés au *Bulletin officiel de l'Éducation nationale* (BOEN) et sur eduscol ; annales nationales (brevet, bac) publiques ; corrigés communautaires fiables (APMEP, freemaths, labolycee, Sésamath…). → Mode **`exam`** : contenu pré-téléchargeable, le plugin peut bootstrapper un deck depuis un programme officiel.
- **Licence** : pas de programme national, syllabus défini par chaque université voire chaque enseignant ; annales locales (par établissement) ; corrigés rares ou inexistants. → Mode **`study`** : l'étudiant importe son propre matériel dans le wiki, le plugin génère des cartes à partir de ce qu'il y trouve, sans bibliothèque pré-construite.

La présente recherche couvre **principalement le périmètre 3ᵉ → Terminale** (où la question d'acquisition de contenu se pose vraiment). Pour la licence, la recherche se limite à confirmer cette asymétrie et à documenter pourquoi le mode `study` ne nécessite pas d'inventaire de sources.

### 1.3 Hors périmètre de la recherche

- **Implémentation** : aucun code n'est écrit pendant la phase de recherche. Seuls les artefacts markdown sont produits.
- **Téléchargement de masse** : la recherche documente la *faisabilité* d'extraction (URLs, formats, droits), pas l'extraction effective. Les téléchargements seront effectués par le plugin lui-même au moment de l'usage, via un outil dédié (`revise_import_program`).
- **Tests de modèles** : la recherche ne valide pas le comportement réel d'un modèle ≥ 8B sur les chaînes d'outils proposées. Cette validation aura lieu après l'implémentation, conformément au constat empirique consigné dans l'auto-mémoire `feedback_small_model_tool_chains.md`.
- **Spécialités rares du bac** : sur les ~15 spécialités existantes, la recherche couvre les plus demandées (mathématiques, NSI, SES, SVT, physique-chimie, HGGSP, HLP). Les autres (LLCER, LLCA, arts, biologie-écologie, EPPCS) sont mentionnées sans inventaire détaillé.

---

## 2. Questions de recherche

| ID | Question | Livrable |
|----|----------|----------|
| Q1 | Pour chaque niveau (3ᵉ → Terminale) et chaque matière, quelles sources permettent un téléchargement légal, stable et structurable des programmes officiels et des annales d'examen ? | `01_sources_inventaire.md` |
| Q2 | Quelle est la spécification exacte de l'algorithme SM-2 ? Comment se compare-t-il à FSRS ? Quel schéma JSON adopter pour l'état SRS d'une carte ? | `02_sm2_spec.md` |
| Q3 | Comment Anki, Mochi et RemNote modélisent-ils respectivement leurs cartes, decks, métadonnées et état de révision ? Quels patterns sont transférables ? | `04_comparatif_srs.md` |
| Q4 | Quel format Markdown permet à un parent d'éditer manuellement les cartes (correction d'une coquille, reformulation) sans corrompre l'état SRS séparément stocké ? | `03_cards_md_schema.md` |
| Q5 | Quel chemin de livraison incrémental permet d'obtenir un produit utilisable rapidement, en réduisant le risque sur les composantes incertaines (qualité de génération de cartes, comportement du modèle 8B) ? | `05_milestones.md` |
| Q6 | Quelle architecture de couche de rendu HTML/JS permet une révision interactive, autonome et sans dépendance LLM, tout en composant proprement avec le plugin Node ? Quel format de templates de cartes adopter (inspiré d'Anki) ? | `06_couche_rendu.md` |
| Q7 | Quelles capacités du runtime LM Studio (per-call controller, cycle de vie plugin, capacité réseau / subprocess, signaux d'arrêt) conditionnent la viabilité du pattern « serveur HTTP ad hoc local + `open` navigateur » ? | `07_lmstudio_runtime.md` |

---

## 3. Hiérarchie de confiance des sources

### 3.1 Pour Q1 — contenu pédagogique

Par ordre de priorité décroissante :

| Niveau | Type | Exemples | Justification |
|--------|------|----------|---------------|
| **1** | Officiel ministère | eduscol.education.fr, education.gouv.fr, BOEN | Source primaire, droits clairs (Etalab par défaut), stabilité institutionnelle |
| **2** | Institutionnel public | CNED, Réseau Canopé | Adossé au ministère, qualité contrôlée, droits documentés |
| **3** | Associatif / communautaire reconnu | APMEP (mathématiques), freemaths.fr, labolycee.org (physique-chimie), Sésamath, sujetsdebac.fr (gratuit) | Ressources sous licence libre ou tolérance explicite, communauté enseignante établie |
| **4** | Personnel enseignant en accès libre | Sites profs, blogs académiques | À évaluer cas par cas — pas de retenue par défaut |
| **5** | Commercial à paywall | Annabac, Le Robert, Hatier, Bordas… | **Exclu** — droits incompatibles, sauf preview ouverts |

Les niveaux **1 à 3** sont retenus pour l'usage automatisé du plugin. Le niveau 4 peut être mentionné pour information, mais n'est pas hardcodé dans le plugin (risque de disparition, droits flous). Le niveau 5 est exclu, sauf à documenter brièvement son existence pour information de l'utilisateur.

### 3.2 Pour Q2-Q3 — algorithmes et outils SRS

- **Spécifications canoniques** publiées par les auteurs (Piotr Woźniak pour SM-2, Anki team pour FSRS).
- **Documentation officielle des projets** (Anki manual, Mochi docs, RemNote docs).
- **Code source** lorsque disponible (Anki est sous AGPL, Mochi est propriétaire mais documenté, RemNote propriétaire).
- **Articles de référence** (papiers académiques, blog posts d'auteurs reconnus dans la communauté SRS — gwern, Andy Matuschak…).

Sont **exclues** : les vulgarisations sans citation primaire, les forums sans validation par les auteurs.

---

## 4. Méthode de collecte

### 4.1 Outils

- **WebSearch + WebFetch** pour l'inventaire et la vérification.
- **Pas de scraping massif** à cette étape — la recherche documente la faisabilité, pas l'extraction.
- **Délégation à des agents** (`general-purpose`) pour les recherches lourdes :
  - Q1 — agent A (sources de contenu)
  - Q2 + Q3 — agent B (algorithme SRS + comparatif outils, scope étendu aux *systèmes de templates HTML/CSS/JS* d'Anki, Mochi et RemNote pour informer Q6)
  - Q7 — agent C (runtime LM Studio : lecture du source local du plugin officiel `js-code-sandbox` + doc `@lmstudio/sdk` + plugins examples voisins)
- **Rédaction directe** par l'opérateur principal pour les livrables de synthèse / décision (Q4, Q5, Q6).

### 4.2 Données capturées par source

Pour chaque source identifiée :

- **URL canonique** — racine la plus stable possible, en privilégiant les pages institutionnelles plutôt que les sous-pages susceptibles d'être réorganisées.
- **Date de consultation** — les pages institutionnelles sont régulièrement réorganisées entre cycles scolaires.
- **Format brut** — PDF, HTML, JSON, archive ZIP.
- **Volume** — nombre approximatif de documents disponibles (commande de grandeur suffisante).
- **Profondeur** — années couvertes pour les annales (depuis quand les sujets sont-ils archivés ?).
- **Droits** — licence si déclarée explicitement, sinon mention « non précisée — régime Etalab par défaut pour productions publiques ».
- **Accessibilité** — direct, derrière formulaire, derrière captcha, etc.
- **Structurabilité** — indexation prévisible (URL pattern, métadonnées) ou archive plate ?

### 4.3 Périmètre temporel des annales

Les annales retenues couvrent les sessions **à partir de 2020**, pour deux raisons :

1. La réforme du baccalauréat de 2019 a redéfini les épreuves ; les annales antérieures portent sur des épreuves disparues (TPE, ECE…) et ont une valeur de révision réduite.
2. Pour le brevet, la structure d'épreuve est plus stable, mais 5 ans d'archive représentent déjà un volume largement suffisant pour la révision.

Les annales antérieures sont mentionnées si elles sont aisément récupérables, mais pas considérées comme prioritaires.

---

## 5. Critères d'évaluation

Chaque source candidate est évaluée sur trois axes.

### 5.1 Stabilité

- L'URL est-elle structurée selon un schéma stable (par exemple : `/path/{niveau}/{matière}/{année}.pdf`) ou ad hoc ?
- Y a-t-il une politique d'archivage explicite (URL pérennes, identifiants documentaires) ?
- Les pages BOEN possèdent des numéros de bulletin et arrêtés stables — **bon**.
- Les pages eduscol « ressources d'accompagnement » sont parfois réorganisées entre rentrées — **moyen**, à vérifier au moment de l'implémentation.

### 5.2 Légalité

La ressource est-elle :

1. **Sous licence ouverte explicite** (Creative Commons, Licence Ouverte / Open Licence — Etalab) ? → **Retenue**.
2. **Sous régime de réutilisation des informations publiques** (loi du 17 juillet 1978, code des relations entre le public et l'administration, par défaut pour les productions publiques) ? → **Retenue**.
3. **Sous tolérance non documentée** ? → **Mentionnée pour information**, non hardcodée dans le plugin.
4. **Sous interdiction explicite** ? → **Exclue**.

Pour les sujets et corrigés du baccalauréat et du brevet, le régime applicable est celui de la réutilisation des informations publiques — les sujets d'épreuve sont des productions du ministère, librement réutilisables sous réserve d'attribution et de non-altération du sens (Licence Ouverte 2.0).

### 5.3 Structurabilité

Le contenu est-il :

- **Indexé** par niveau/matière/année selon un schéma prévisible ?
- Disponible en **format machine** (HTML structuré, JSON) ou en **PDF** nécessitant extraction de texte ?
- Accompagné de **métadonnées** (épreuve, session, durée, coefficient, sujet vs corrigé) ?

Une source non structurable (PDF scanné sans OCR, archive plate sans métadonnées) reste utilisable en mode `study`, mais ne peut pas alimenter la fonction `revise_import_program` du mode `exam`.

---

## 6. Traçabilité et citations

Chaque fait factuel dans les livrables est accompagné :

- **D'un lien vers la source primaire** (jamais une référence indirecte sans lien vérifiable).
- **De la date de dernière vérification** sous la forme `[vérifié 2026-05-05]`.
- **Du chemin local vers une copie d'archive** si l'archive a été constituée. (Pas systématique à cette étape — les copies seront constituées par le plugin en production.)

Lorsque l'opérateur ou un agent s'appuie sur des connaissances pré-existantes (date de coupure janvier 2026), le fait est marqué explicitement avec la mention `[connaissance pré-cutoff, à vérifier]`. Cela permet à un relecteur de distinguer les éléments vérifiés en ligne de ceux qui demandent confirmation, et reflète une posture d'humilité face à la possibilité de changements post-cutoff (cf. auto-mémoire `feedback_knowledge_cutoff.md`).

Format de référence dans les documents :

```markdown
> Le programme de mathématiques de Terminale spécialité a été défini par
> l'arrêté du 17 janvier 2019 ([BOEN spécial n°8 du 25 juillet 2019][bo-2019]).
> [vérifié 2026-05-05]

[bo-2019]: https://www.education.gouv.fr/bo/19/Special8/MENE1921248A.htm
```

---

## 7. Limites connues

1. **Date de coupure des connaissances** : janvier 2026. Tout changement d'organisation post-cutoff du site eduscol (très fréquent en cycle scolaire) doit être revérifié au moment de l'implémentation. La date du jour, 2026-05-05, place la recherche en pleine session d'examens 2026 — les sites institutionnels sont sous tension, certaines pages peuvent être en cours de mise à jour.
2. **Évolutions des programmes** : les programmes du lycée ont été refondus en 2019 (réforme bac), avec des ajustements ultérieurs (notamment pour la spécialité maths en Première en 2022, pour l'enseignement scientifique). Les références retenues sont celles en vigueur pour les sessions d'examen **2026 et 2027**.
3. **Spécialités du bac** : sur ~15 spécialités, la recherche couvre les plus communes. Les autres (LLCER, LLCA, arts, biologie-écologie, EPPCS, NSI optionnel…) sont mentionnées sans inventaire détaillé. Le plugin pourra être étendu sans changement architectural.
4. **Licence — pas de programme national** : la recherche s'arrête au baccalauréat. Pour la licence, le plugin opérera en mode `study` (import utilisateur) sans bibliothèque pré-construite.
5. **Pas de validation comportementale du plugin** : le comportement d'un modèle ≥ 8B sur les chaînes d'outils du plugin n'est pas testé pendant la recherche. La validation interviendra en phase d'implémentation, sur le banc de test Linux (`laure@192.168.1.59`, modèle Qwen 3 VL 8B) déjà utilisé pour les autres plugins du dépôt.
6. **Spécialités du bac autres que la voie générale** : la voie professionnelle et la voie technologique ont leurs propres programmes et annales. La recherche couvre principalement la voie générale, plus volumineuse en demande potentielle. La voie technologique est mentionnée sans inventaire détaillé. La voie professionnelle est laissée hors périmètre.

---

## 8. Lien recherche → conception

Chaque livrable se termine par une section **Implications pour le plugin** qui traduit les constats en exigences techniques :

- **01** → quelles URLs hardcoder dans `revise_import_program`, quels parsers prévoir (HTML / extraction PDF), quelle stratégie de mise à jour.
- **02** → quel schéma JSON pour `state.json`, quelles bornes (EF min/max, intervalle max), quels défauts.
- **03** → quel parser/sérialiseur Markdown pour `cards.md`, quelles garanties de round-trip (édition humaine sans perte d'information machine).
- **04** → quelles fonctionnalités emprunter aux outils existants, lesquelles exclure, où on diverge sciemment.
- **05** → quelle séquence de versions (v0.1 → v1.0), quels critères de passage entre milestones.
- **06** → architecture de la SPA de révision (endpoints HTTP locaux, formats JSON, runtime navigateur), liste des templates de cartes v1, modèle de packaging (bibliothèque embarquée vs override par deck).
- **07** → primitives confirmées du per-call controller, durée de vie du plugin entre conversations, capacités réseau autorisées, signaux d'arrêt propre du serveur, contraintes éventuelles imposées par le Hub LM Studio.

Les livrables sont écrits avec en tête le lecteur cible : **un développeur reprenant le projet sans contexte, devant prendre des décisions d'implémentation justifiées**. Pas un manuel utilisateur, pas un mémoire académique — un dossier de spécifications.

---

## 9. Procédure d'exécution

L'exécution suit ces étapes, dans l'ordre :

1. **Rédaction de cette méthodologie** (00_methodologie.md) — fait avant tout le reste, sert de contrat.
2. **Lancement en arrière-plan** des deux recherches lourdes (Q1, Q2-Q3) déléguées à des agents.
3. **Rédaction par l'opérateur principal** des livrables ne nécessitant pas de recherche externe (Q4, Q5).
4. **Intégration des résultats des agents** dans les livrables `01_*`, `02_*`, `04_*` après revue.
5. **Mise à jour du README** avec le résumé exécutif et les renvois.
6. **Revue finale** par l'utilisateur — la recherche n'est validée qu'après cette revue.

---

## 10. Structure des livrables

```
revise/research/
├── 00_methodologie.md           # ce document
├── 01_sources_inventaire.md     # Q1 — déléguée à l'agent A
├── 02_sm2_spec.md               # Q2 — déléguée à l'agent B
├── 03_cards_md_schema.md        # Q4 — rédaction directe
├── 04_comparatif_srs.md         # Q3 — déléguée à l'agent B (même périmètre que 02)
├── 05_milestones.md             # Q5 — rédaction directe
├── 06_couche_rendu.md           # Q6 — rédaction directe
├── 07_lmstudio_runtime.md       # Q7 — déléguée à l'agent C
└── README.md                    # index + résumé exécutif + statut de chaque livrable
```

Le plugin de référence officiel `js-code-sandbox` (cf. `../../research/js-code-sandbox.md`) a été dépouillé en amont de la phase ; il sert de base de connaissances confirmée pour Q7 (per-call controller exposant `getWorkingDirectory()`, pattern `spawn` + listeners stdout/stderr + timeout, persistance du plugin entre conversations).

Chaque livrable est un document indépendant lisible isolément. Les renvois croisés se font par lien relatif markdown.

---

## 11. Annexe — version et historique

| Date | Version | Auteur | Changement |
|------|---------|--------|------------|
| 2026-05-05 | 1.0 | zexigh | Rédaction initiale avant lancement de la phase de recherche |
| 2026-05-05 | 1.1 | zexigh | Ajout de Q6 (couche de rendu HTML/JS) et Q7 (runtime LM Studio) après décision d'architecture : pattern « serveur HTTP ad hoc local + ouverture navigateur » pour les sessions de révision interactives. Décision motivée par : (1) le besoin d'autonomie de l'élève, (2) le souhait que la révision puisse se faire sans LLM dans la boucle, (3) la viabilité technique confirmée par lecture du plugin officiel `js-code-sandbox`. Aucune conclusion antérieure n'est invalidée — `cards.md` et `state.json` restent la source de vérité, le rendu HTML/JS est une couche supplémentaire. |
| 2026-05-05 | 1.2 | zexigh | Note de complétion. Sur les trois recherches déléguées, **l'agent B (Q2 + Q3) a livré ses deux fichiers complets** ; **les agents A (Q1) et C (Q7) ont stallé au moment de l'écriture finale** (watchdog 600s sans progrès), après avoir produit incrémentalement leur résumé exécutif et leur première ou deuxième section. L'opérateur principal a complété les sections manquantes en s'appuyant sur les findings consolidés par les agents (URLs, lignes du `.d.ts`, citations sourcées) — la partition entre travail d'agent et travail d'opérateur est documentée explicitement dans chaque livrable concerné (`01_sources_inventaire.md` §6, `07_lmstudio_runtime.md` §10). Cette pratique est conforme à la méthodologie §4.1 (recherche externe déléguée, synthèse-décision en direct) et préserve la traçabilité. |

Toute modification ultérieure de la méthodologie en cours de recherche doit être tracée dans ce tableau, avec justification dans le corps du document si la modification change les conclusions des livrables déjà produits.
