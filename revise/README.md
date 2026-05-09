# revise — révision par répétition espacée

Plugin LM Studio pour faire réviser un élève (3ᵉ → Licence) en autonomie sur un modèle local, avec algorithme SM-2 et stockage en markdown éditable.

**Version actuelle** : M2 (SRS manuel chat-based). Le parent écrit les decks à la main, l'élève les révise via le chat LM Studio. La web app M2.5 (SPA + serveur HTTP local) viendra dans une itération suivante.

## Prérequis

- LM Studio installé.
- Un modèle ≥ 8B chargé (Qwen 3 / Mistral Small / Llama 3 — testé sur Qwen 3 VL 8B). Les modèles 4B perdent le fil des chaînes d'outils.
- Le plugin installé via `lms push` ou en local via `lms dev`.

## Tools exposés

| Tool | Rôle |
|---|---|
| `revise_list_decks` | Liste les decks de l'élève actif et combien sont dus aujourd'hui. |
| `revise_start_session` | Ouvre une session sur un deck, retourne la première carte due. |
| `revise_grade` | Note la carte courante (1/3/4/5), retourne la suivante ou un récap. |
| `revise_progress` | Statistiques d'un deck ou de tous les decks. |
| `revise_abort_session` | Interrompt une session en cours sans noter la carte courante. |
| `revise_open_html` | Spike visuel auto-portant. **Ne persiste pas** les grades — utilitaire de prévisualisation. |
| `revise_open_session` | **Mode principal** : lance un serveur HTTP local + navigateur, l'élève clique les cartes, **chaque grade est appliqué à state.json** en direct. Bloque jusqu'à fin de session ou abort. |

## Configuration

Trois champs dans les settings LM Studio :

- **Revise root path** : dossier racine. Default `~/Documents/revise`.
- **Current student** : nom de l'élève actif. Default `default`. Crée un sous-dossier par élève.
- **Maximum cards per session** : cap sur les cartes par session. Default `20`.

Layout disque qui en résulte :

```
~/Documents/revise/
└── default/
    └── decks/
        └── capitales-europeennes/
            ├── cards.md       # éditable à la main
            ├── state.json     # géré par le plugin
            └── session.json   # éphémère, présent pendant une session
```

## Format `cards.md`

Spec complète : voir `research/03_cards_md_schema.md`. En résumé :

```markdown
---
deck: mon-deck
schema_version: 1
deck_title: Mon deck
created: 2026-05-09
---

# Mon deck

> Modifiez librement le contenu des cartes ; ne touchez pas aux blocs
> <!-- card-meta ... --> ni aux identifiants.

<!-- card-meta
id: a1b2c3
tags: [chapitre1]
generated_by: parent
-->
## Recto

Quelle est la question ?

## Verso

La réponse.

---
```

Règles :
- Le frontmatter YAML porte les métadonnées du deck (`deck`, `schema_version` sont obligatoires).
- Chaque carte = un commentaire `<!-- card-meta -->` + `## Recto` + `## Verso`, séparés par `---`.
- L'`id` (6 hex) est la clé qui lie la carte à son historique dans `state.json`. **Ne jamais le modifier.**
- Le contenu (`## Recto`, `## Verso`, `tags`, `source`) est libre — markdown riche supporté (formules LaTeX `$...$`, listes, blocs de code, tableaux GFM, images).
- Le champ `validated: false` exclut une carte du SRS. Absent ou `true` = la carte est révisable.

## Algorithme SRS

SM-2 (Woźniak 1987). 4 boutons mappés sur 4 qualités :

| Bouton | Quality | Sens |
|---|---|---|
| Encore / Again | `q = 1` | L'élève n'a pas su. |
| Difficile / Hard | `q = 3` | Su, mais avec effort (multiplicateur 1.2 sur l'intervalle). |
| Bien / Good | `q = 4` | Su sans souci. |
| Facile / Easy | `q = 5` | Trivial — espacer plus vite. |

Bornes : `EF ∈ [1.3, 3.0]`, intervalle minimum 1 jour. Spec complète et trajectoires : `research/02_sm2_spec.md`.

## Premier test, pas à pas

### 1. Installer le plugin en local

Sur la machine où tourne LM Studio :

```bash
cd /path/to/my-plugins/revise
cp -R ../filesystem/node_modules ./   # workflow no-npm
lms dev
```

Le plugin s'enregistre dans le catalogue local de LM Studio.

### 2. Copier le deck d'exemple

```bash
mkdir -p ~/Documents/revise/default/decks/
cp -R sample-decks/capitales-europeennes ~/Documents/revise/default/decks/
```

12 capitales européennes, déjà au format attendu.

### 3. Ouvrir LM Studio, charger un modèle ≥ 8B, activer le plugin `revise`

Vérifier que les 5 tools `revise_*` apparaissent dans la liste.

### 4. Lancer une session via le chat

Demander en français :

> Liste mes decks de révision.

Le modèle doit appeler `revise_list_decks` et te dire qu'il y a un deck `capitales-europeennes` avec 12 cartes dues.

> Lance une session sur les capitales européennes.

Le modèle appelle `revise_start_session` et te montre la première question (le **recto** seulement). Il doit attendre que tu répondes avant de révéler le verso.

> Paris ? (ou n'importe quelle réponse)

Le modèle révèle le verso, te demande comment c'était. Tu réponds par exemple « bien ». Le modèle appelle `revise_grade` avec `q=4`, et la carte 2 arrive.

Continue jusqu'à la fin. À la dernière carte, le modèle reçoit `kind: "complete"` avec un récap (par exemple `12 cartes : 9 good, 2 hard, 1 again`).

### 5. Vérifier l'état persisté

```bash
cat ~/Documents/revise/default/decks/capitales-europeennes/state.json
```

Tu dois voir une entrée `cards["a1b2c3"]` avec `n: 1`, `ef: 2.5`, `interval: 1`, `due: <demain>`, `last_review: <aujourd'hui>` (pour les cartes notées Good ; Hard donne `ef: 2.36`, etc.).

### 6. Re-tester demain (ou modifier la date système)

Relance une session — les cartes graded q=1 (Again) sont à nouveau dues, les q=4 (Good) attendent 6 jours, etc.

## Vérifier la progression

Demander :

> Comment ça avance sur ce deck ?

Le modèle appelle `revise_progress` et te montre : nombre de cartes en SRS, dues aujourd'hui, en apprentissage, matures, total reps, total lapses, leeches.

## Que faire si …

- **Le modèle perd le fil et invente la fin de session.** Symptôme typique des modèles ~4B. Solution : passer à un 8B+. Si ça arrive même sur 8B, baisser `sessionMaxCards` à 5-10.
- **Le modèle révèle le verso direct.** La description du tool est explicite, mais certains modèles expérimentés-en-RP outrepassent la consigne. Re-prompter : « ne montre que le recto, attends ma réponse ».
- **Une session bloquée** (le `session.json` est resté). Demander « abandonne la session sur le deck X » → le modèle appelle `revise_abort_session`.
- **Édition manuelle du deck pendant une session** : tolérée si tu ne touches pas aux `id`. Si tu changes l'`id`, l'historique de cette carte dans `state.json` devient orphelin (préservé, pas supprimé).

## Session visuelle via `revise_open_session` (mode principal)

Pour le test final FL7 ce sera le chemin par défaut. Le plugin lance un serveur HTTP local éphémère (`http.createServer().listen(0, '127.0.0.1')`), ouvre le navigateur sur cette URL, sert une SPA HTML qui présente les cartes une à une. Chaque clic Encore/Difficile/Bien/Facile envoie un POST au plugin qui applique SM-2 et met à jour `state.json`.

Demande au modèle :

> Ouvre la session de révision sur les capitales européennes.

Le modèle appelle `revise_open_session(deck="capitales-europeennes")`, le navigateur s'ouvre, et le tool **bloque** jusqu'à ce que l'élève termine. Pendant que l'élève clique, le `ctx.status` côté LM Studio défile en temps réel : « Carte 3/12 · Bien · revue dans 6 j. »

À la fin (queue épuisée, clic Arrêter, fermeture d'onglet, ou timeout 30 min), le tool retourne un récap structuré (`status`, `tally`, `graded[]`, `summary`) que le LLM peut commenter.

Architectural note : c'est le pattern validé par le plugin frère `ask-user`. Le plugin Node persiste pendant l'attente, le serveur n'écoute que sur `127.0.0.1` (jamais exposé), un nouveau port libre est sélectionné à chaque session.

## Spike visuel via `revise_open_html`

Pour évaluer rapidement le rendu d'une session sans engager le travail M2.5 (serveur HTTP + SPA full), demander :

> Ouvre une session HTML sur les capitales européennes.

Le modèle appelle `revise_open_html`, le plugin génère un fichier `revise-<deck>-<timestamp>.html` dans `os.tmpdir()` et l'ouvre dans le navigateur par défaut (`open` macOS / `xdg-open` Linux / `explorer` Windows).

La page :
- Affiche le recto seul, espace ou clic pour révéler le verso.
- 4 boutons Again/Hard/Good/Easy (raccourcis 1/2/3/4) qui font un tally local.
- Écran final avec récap.
- **Aucune persistance** : les grades cliqués dans la page ne touchent pas à `state.json`. C'est un spike pour juger l'UX, pas un substitut à la session chat-based.

## Composer avec les autres plugins

`revise` est complémentaire des autres plugins du dépôt :

- **`filesystem`** — pour lire/écrire un deck à la main si tu veux y accéder hors LM Studio.
- **`anonymize`** — n/a (les decks ne contiennent pas de PII en pratique).
- **`wiki`** — sera la source des programmes officiels et fiches en M3+ (pas encore branché en M2).

## Statut et milestones

Cette livraison couvre **M0 → M2** du plan détaillé dans `research/05_milestones.md`.

À venir :
- **M2.5** : web app SPA locale (l'élève clique des boutons au lieu de chatter).
- **M3** : génération de cartes par le LLM avec validation parent (`validated: false → true`).
- **M4** : import des programmes officiels (eduscol).
- **M5** : annales corrigées.
- **M6** : multi-élève.
- **M7** : analyses personnalisées.
- **M8** : publication Hub.

## Liens

- [`research/`](research/) — phase de cadrage complète (8 livrables).
- [Plan de milestones](research/05_milestones.md).
- [Spec SM-2](research/02_sm2_spec.md).
- [Schéma `cards.md`](research/03_cards_md_schema.md).
