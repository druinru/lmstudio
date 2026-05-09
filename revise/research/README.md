# Plugin `revise` — dossier de recherche

Phase de cadrage préalable au développement du plugin `revise` pour LM Studio.

**Date de phase** : 2026-05-05.
**Statut global** : ✅ recherche complétée — prête pour revue utilisateur.

---

## Objet

`revise` permettra à des élèves de la 3ᵉ à la Licence de réviser pour leurs examens (brevet, baccalauréat, examens universitaires) en autonomie via un modèle local LM Studio (≥ 8B), avec :

- import des programmes officiels et annales corrigées (mode `exam`, collège/lycée),
- import libre du matériel personnel (mode `study`, licence),
- génération de flashcards par le LLM,
- répétition espacée (SRS, type SM-2),
- analyses personnalisées de progression.

Le plugin réutilise le plugin `wiki` du même dépôt pour le stockage de contenu.

---

## Lecture de ce dossier

**Pour comprendre la démarche** → commencer par [`00_methodologie.md`](00_methodologie.md). Ce document décrit les questions de recherche, la hiérarchie des sources, les critères d'évaluation et les limites assumées. Il est le contrat de la phase de recherche.

**Pour les findings** → les livrables `01_*` à `05_*` ci-dessous, lisibles indépendamment.

**Pour la suite** → la décision de lancer le développement, l'ordre des milestones et les jalons sont dans [`05_milestones.md`](05_milestones.md).

---

## Livrables

| # | Livrable | Question | Statut |
|---|----------|----------|--------|
| 00 | [Méthodologie](00_methodologie.md) | Comment la recherche est-elle conduite ? | ✅ v1.2 (amendée Q6/Q7 + note de complétion) |
| 01 | [Inventaire des sources de contenu](01_sources_inventaire.md) | Q1 — Programmes officiels et annales : où, format, droits ? | ✅ Agent A §1 + opérateur §2-7 |
| 02 | [Spécification SM-2](02_sm2_spec.md) | Q2 — Algorithme SRS, schéma d'état | ✅ Agent B (~3450 mots) |
| 03 | [Schéma `cards.md`](03_cards_md_schema.md) | Q4 — Format Markdown éditable humain + machine | ✅ Opérateur |
| 04 | [Comparatif Anki / Mochi / RemNote](04_comparatif_srs.md) | Q3 — Modèles de données + systèmes de templates | ✅ Agent B (~4150 mots, scope étendu templates) |
| 05 | [Plan de découpage en milestones](05_milestones.md) | Q5 — Ordre de livraison incrémental | ✅ Opérateur (amendé M2.5 web app, total 9-10 semaines) |
| 06 | [Couche de rendu HTML/JS](06_couche_rendu.md) | Q6 — Architecture SPA, endpoints, templates | ✅ Opérateur |
| 07 | [Runtime LM Studio](07_lmstudio_runtime.md) | Q7 — Per-call controller, lifecycle, réseau | ✅ Agent C §0-1 + opérateur §2-11 |

Légende : ✅ rédigé · 🟡 en cours · ⬜ non démarré · 🔴 bloqué.

---

## Résumé exécutif

**Architecture validée** : `revise` sera un plugin LM Studio Node.js qui sépare proprement (1) une **couche données** où vivent les cartes (`cards.md` éditable humainement) et l'état SRS (`state.json`, géré exclusivement par le plugin), (2) une **couche pédagogie** qui propose des cartes via le LLM et les fait valider par le parent, et (3) une **couche rendu interactive** qui vit dans le navigateur via une SPA locale servie par un serveur HTTP ad hoc démarré à la demande. Le LLM est dans la boucle pour la **génération** et l'**analyse**, mais **pas pendant la révision** : zéro token consommé pendant qu'un enfant clique sur "Good / Hard / Again", expérience fluide sur tablette comme sur ordinateur.

**Algorithme SRS retenu** : SM-2 (Woźniak 1987), public domain, simple, prouvé sur 30+ ans. Mapping 4 boutons Anki adopté : Again=1, Hard=3 (multiplicateur 1.2), Good=4, Easy=5. Bornes : EF ∈ [1.3, 3.0], défaut 2.5 ; intervalle ≥ 1 jour. Schéma `state.json` versionné pour permettre une migration future vers FSRS sans casser l'existant. Voir [`02_sm2_spec.md`](02_sm2_spec.md).

**Format de stockage `cards.md`** : un fichier markdown par deck, frontmatter YAML de niveau deck, cartes séparées par `---`, métadonnées machine dans un commentaire HTML `<!-- card-meta -->`, sections visibles `## Recto` et `## Verso` libres en markdown. Identifiant carte (6 hex) immutable une fois créé : le parent peut tout éditer sauf l'`id`, et l'historique SRS dans `state.json` reste lié. Cycle de vie via flag `validated: false → true` : aucune carte n'entre en SRS sans validation explicite, c'est le garde-fou contre les cartes générées non vérifiées. Voir [`03_cards_md_schema.md`](03_cards_md_schema.md).

**Templates de cartes** : pattern Anki adopté directement — interpolation `{{Field}}`, conditionnels `{{#Field}}...{{/Field}}`, cloze `{{c1::text}}`, CSS personnalisable, JS opt-in. Bibliothèque embarquée v1 de **5 templates** : `basic`, `cloze`, `vocab` (avec audio TTS Web Speech API), `formula` (KaTeX), `code` (Prism.js). Override possible par deck dans un dossier `templates/` local. Stockage en fichiers HTML/CSS/JS sur disque (rejet du SQLite Anki — édition humaine prioritaire). Voir [`04_comparatif_srs.md`](04_comparatif_srs.md) et [`06_couche_rendu.md`](06_couche_rendu.md).

**Sources de contenu inventoriées** : ~25 URLs hardcodables au total. Programmes officiels via `eduscol.education.gouv.fr` et `education.gouv.fr/bo` (Etalab / Licence Ouverte 2.0, stables). Annales bac via les pages spécialités d'eduscol + APMEP (mathématiques, archive ancienne) + Labolycée (physique-chimie). Annales brevet via eduscol + freemaths.fr. Pas d'OCR nécessaire (PDFs natifs textuels). **Risque identifié** : transition des programmes cycle 4 (refonte BO 2026, déploiement 5ᵉ→3ᵉ jusqu'en 2028) — le plugin doit gérer la coexistence ancien/nouveau programme par session d'examen. Voir [`01_sources_inventaire.md`](01_sources_inventaire.md).

**Runtime LM Studio validé** par lecture directe des `.d.ts` de `@lmstudio/sdk@1.5.0` et du source de plusieurs plugins officiels (`js-code-sandbox`, `wikipedia`, `dice`…). Le pattern « serveur HTTP local + open browser » est viable : pas de sandbox active par défaut, `child_process` et `http.createServer().listen(0, '127.0.0.1')` non bloqués, persistance du process plugin entre conversations confirmée. **Limitation importante** : aucune primitive de confirmation utilisateur native côté tool (la confirmation doit être implémentée dans la SPA — ce qui est précisément le pattern adopté). Cleanup à enregistrer aux deux niveaux `controller.onAborted` + `process.on('SIGTERM')`. Sept tests runtime à passer en M0 pour confirmer les hypothèses. Voir [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md).

**Roadmap** : 9 milestones M0 → M8 (avec M2.5 intercalée pour la web app), effort total ~46 jours-personne, soit ~9-10 semaines à mi-temps. Premier livrable utilisable à M2 (SRS chat-based manuel), expérience utilisateur cible à M2.5 (web app), valeur publique maximale à M5 (annales). Roadmap post-v1 (mode `study` licence, FSRS, cloze interactif, partage de decks, multilingue) reportée explicitement à M9+. Voir [`05_milestones.md`](05_milestones.md).

**Conséquence pour le plugin frère `filesystem`** : la confirmation utilisateur native (`requestConfirmToolCall`) **n'est pas accessible** depuis un tools provider (uniquement depuis un prediction-loop-handler). Le débat ouvert sur le protocole 2-step write de `filesystem` ne peut donc pas être résolu par une primitive SDK existante — l'option 2 (drop two-step, reposer sur les backups, comme `wiki` le fait déjà) est la voie réaliste à acter. Voir [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md) §9.3.

**Statut décisionnel** : **prêt pour revue par l'utilisateur**. Aucun blocage architectural. Quelques décisions ouvertes (longueur d'identifiant de carte, MathJax vs KaTeX, token de session dès v1 ou pas) sont listées dans les sections « Décisions ouvertes » des livrables concernés, à trancher avant d'attaquer M0.

---

## Décisions de cadrage déjà actées

Issues de la conversation préparatoire avec l'utilisateur (2026-05-05). Documentées ici pour traçabilité — pas l'objet de remise en question dans la recherche, mais les conditions d'entrée.

1. **Périmètre élève** : 3ᵉ → Licence.
2. **Périmètre matières** : toutes (avec couverture détaillée des plus communes pour le lycée).
3. **Autonomie de l'enfant** : le plugin doit être utilisable seul une fois le contenu validé par le parent.
4. **SRS** : oui, vraie répétition espacée (pas un simple quiz aléatoire).
5. **Annales corrigées** : incluses (Sujets-zéro, annales nationales, corrigés communautaires reconnus).
6. **Modèle cible** : ≥ 8B, conformément au floor empirique constaté sur les autres plugins du dépôt.

Architecture cible (à valider en sortie de recherche) :

- **Couche contenu** : plugin `wiki` réutilisé (programmes en `sources/`, fiches en `pages/`, annales en `sources/annales/`).
- **Couche pédagogie (données)** : nouveau plugin `revise` (Node.js) avec :
  - `decks/<deck>/cards.md` — cartes lisibles humainement, éditables par le parent ;
  - `decks/<deck>/state.json` — état SRS (SM-2), géré exclusivement par le plugin ;
  - `sessions.log` — historique pour analyse de progression.
- **Couche rendu (interactive)** : SPA HTML/CSS/JS servie par un **serveur HTTP local ad hoc** lancé par le plugin lors d'une session ; le navigateur de l'élève est ouvert via `open` / `xdg-open` ; la SPA dialogue avec le serveur en JSON sur `127.0.0.1:PORT` ; le LLM n'est plus dans la boucle pendant la révision (UX fluide, zéro token consommé). Templates de cartes inspirés d'Anki (HTML+CSS+JS interpolés).
- **Multi-élève** : un sous-dossier par élève dès le départ (`~/Documents/revise/<eleve>/`).
- **Deux modes** :
  - `exam` (collège/lycée) — bootstrap depuis programmes officiels téléchargés ;
  - `study` (licence) — import utilisateur dans le wiki.

---

## Liens transverses

- Dépôt parent : [`my-plugins/`](../../README.md) — voir le README pour le contexte global des plugins LM Studio.
- Plugin réutilisé : [`my-plugins/wiki/`](../../wiki/README.md) (statut Hub : non publié, validé end-to-end sur Mistral Ministral 3 14B reasoning).
- Auto-mémoires applicables :
  - `feedback_small_model_tool_chains.md` — floor 8B pour les chaînes d'outils.
  - `feedback_knowledge_cutoff.md` — humilité sur les changements post-cutoff (janvier 2026).
  - `dev_environment.md` — Mac local sans node/npm, build/test sur SSH.
