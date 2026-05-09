# 03 — Schéma `cards.md` : format Markdown éditable humain et machine

Spécification du format de stockage des cartes pour le plugin `revise`. Réponse à la **question Q4** de la méthodologie : *quel format Markdown permet à un parent d'éditer manuellement les cartes sans corrompre l'état SRS ?*

Méthodologie : voir [`00_methodologie.md`](00_methodologie.md). Statut : décision de conception, rédigée directement (pas de recherche externe nécessaire).

---

## Résumé exécutif

Chaque deck est stocké dans un **fichier markdown unique** `cards.md`, avec un frontmatter YAML de niveau deck, et une suite de cartes séparées par `---` (règle horizontale markdown). Chaque carte porte ses métadonnées machine dans un **commentaire HTML `<!-- card-meta ... -->` au format YAML**, suivi des sections visibles `## Recto` et `## Verso`. L'**identité** d'une carte est portée par un identifiant court (`id: 8f3a2b`) inscrit dans le bloc `card-meta` — c'est cet identifiant qui sert de clé de référence dans `state.json`. Le contenu visible (recto, verso, tags, source) est librement éditable par le parent ; les blocs `card-meta` ne le sont pas. Le format est conçu pour le **round-trip** : un parser tolérant lit le fichier, le re-sérialiseur ré-écrit un fichier sémantiquement équivalent, les éditions humaines préservent toutes les données machine.

---

## 1. Objectifs et contraintes

Les contraintes proviennent de l'architecture cible décidée avec l'utilisateur (cf. [`README.md`](README.md) du dossier de recherche) :

| # | Contrainte | Justification |
|---|------------|---------------|
| C1 | Le **contenu** des cartes (recto, verso, tags, source) doit être **éditable manuellement** par le parent dans n'importe quel éditeur de markdown. | Le parent valide et corrige les cartes générées par le LLM. C'est sa principale tâche. |
| C2 | L'**état SRS** d'une carte (ease factor, intervalle, dates de révision, historique) **n'est jamais** dans `cards.md`. | Séparation des préoccupations : le parent éditerait par mégarde l'état si on l'y mettait. L'état SRS est dans `state.json`. |
| C3 | L'**identité d'une carte** est portée par un identifiant **stable**, indépendant du contenu. | Si le parent corrige une coquille au verso, la carte garde son historique de révisions dans `state.json`. |
| C4 | Le format doit être **valide en markdown standard** (CommonMark + GFM toléré). | Les éditeurs (Obsidian, Typora, VS Code, simple `vim`…) le rendent correctement. Aucune syntaxe propriétaire. |
| C5 | Le **parser** doit être **tolérant** aux variations de mise en forme (espaces, retours à la ligne, ordre des sections). | Un humain ne tape pas avec la régularité d'une machine. |
| C6 | La **génération** par le LLM doit être **fiable** : le format doit être simple à produire correctement par un modèle ≥ 8B sans tooling spécifique. | Pas de schéma exotique qui exige un fine-tuning. |
| C7 | Le contenu doit pouvoir contenir du **markdown riche** (gras/italique, listes, blocs de code, formules LaTeX, images, liens). | Maths, sciences, langues utilisent toutes ces ressources. |
| C8 | Le format doit être **versionable** (git, rsync, diff). | Pour la traçabilité familiale et le partage entre élèves. |

---

## 2. Vue d'ensemble du format

```markdown
---
deck: maths-3e
deck_title: Mathématiques — 3ᵉ
schema_version: 1
created: 2026-05-05
last_updated: 2026-05-05
program_ref: wiki/programmes/maths-3e.md
---

# Mathématiques — 3ᵉ

> Fichier géré par le plugin `revise`. Le **contenu** des cartes (recto, verso,
> tags, source) est librement éditable. **Ne modifiez pas** les blocs
> `<!-- card-meta ... -->` ni les identifiants — ils sont la référence machine
> pour l'état de révision dans `state.json`.

<!-- card-meta
id: 8f3a2b
tags: [géométrie, théorème]
source: wiki/pages/geometrie/pythagore.md
created: 2026-05-05
generated_by: llm
validated: true
-->
## Recto

Énoncer le théorème de Pythagore.

## Verso

Dans un triangle rectangle, le carré de l'hypoténuse est égal à la somme
des carrés des deux autres côtés :

$$a^2 + b^2 = c^2$$

où $c$ est la longueur de l'hypoténuse.

---

<!-- card-meta
id: a91c5d
tags: [algèbre, identité-remarquable]
created: 2026-05-05
-->
## Recto

Développer $(a+b)^2$.

## Verso

$$(a+b)^2 = a^2 + 2ab + b^2$$

---
```

Trois niveaux d'information :

1. **Frontmatter YAML** en tête : métadonnées du deck.
2. **Bloc `<!-- card-meta -->`** par carte : métadonnées machine de la carte.
3. **Sections `## Recto` et `## Verso`** : contenu visible, éditable.

---

## 3. Spécification détaillée

### 3.1 Frontmatter de deck (YAML, en tête de fichier)

Délimité par `---` en début et fin. Champs :

| Champ | Type | Obligatoire | Description |
|-------|------|-------------|-------------|
| `deck` | string (kebab-case) | ✅ | Identifiant du deck. Doit correspondre au nom du dossier. |
| `deck_title` | string | ⬜ | Titre lisible. Fallback : `deck`. |
| `schema_version` | int | ✅ | Version du schéma `cards.md`. Actuellement `1`. Voir §7. |
| `created` | date ISO 8601 | ✅ | Date de création du deck. |
| `last_updated` | date ISO 8601 | ⬜ | Mise à jour automatique par le plugin. Pas de valeur de référence : ignoré au parsing si absent. |
| `program_ref` | string (chemin relatif) | ⬜ | Lien vers la page du wiki qui constitue la source du deck (programme officiel ou fiche). |
| `description` | string ou bloc multilignes | ⬜ | Description libre. |

**Tolérance** : le parser ignore les champs inconnus avec un avertissement. Permet l'évolution du schéma sans rupture.

### 3.2 Structure d'une carte

Une carte est constituée de **trois éléments dans cet ordre obligatoire** :

1. Un bloc `<!-- card-meta ... -->` (YAML).
2. Une section `## Recto` (markdown libre, peut s'étendre sur plusieurs paragraphes).
3. Une section `## Verso` (markdown libre).

Les cartes sont **séparées par une règle horizontale `---`** sur sa propre ligne.

Le titre `# ...` éventuel en début de fichier (après le frontmatter) est ignoré par le parser — c'est un titre cosmétique pour l'éditeur humain.

### 3.3 Le bloc `card-meta`

Format : un commentaire HTML contenant un bloc YAML.

```markdown
<!-- card-meta
id: 8f3a2b
tags: [géométrie, théorème]
source: wiki/pages/geometrie/pythagore.md
created: 2026-05-05
generated_by: llm
validated: true
-->
```

| Champ | Type | Obligatoire | Description |
|-------|------|-------------|-------------|
| `id` | string (6-8 chars hex) | ✅ | Identifiant unique de la carte dans le deck. **Ne doit jamais être modifié.** |
| `tags` | liste de strings | ⬜ | Étiquettes pour le filtrage (matière, chapitre, type). |
| `source` | string (chemin relatif) | ⬜ | Lien vers la page du wiki d'où provient la carte (utile pour `analyse_personnalisée`). |
| `created` | date ISO 8601 | ⬜ | Date de génération. |
| `generated_by` | enum {`llm`, `parent`, `imported`} | ⬜ | Provenance. Par défaut `llm`. |
| `validated` | bool | ⬜ | Le parent a-t-il validé cette carte pour entrer en SRS ? Par défaut `false` ; `true` après validation. Voir §5.4. |
| `bidirectional` | bool | ⬜ | Réservé v2 — voir §6.2. |
| `cloze` | bool | ⬜ | Réservé v2 — voir §6.3. |

**Pourquoi un commentaire HTML et pas un frontmatter inline ?** Un commentaire HTML :

- est masqué dans tout rendu markdown (lecture confortable),
- est syntaxiquement valide en CommonMark, et préservé par tous les parsers,
- ne peut pas être confondu avec un séparateur YAML `---` (qui est aussi la règle horizontale).

L'utilisation de YAML *à l'intérieur* du commentaire donne une grammaire familière, simple à émettre par un LLM et à parser côté plugin.

### 3.4 Sections `## Recto` et `## Verso`

Les titres de niveau 2 `## Recto` et `## Verso` sont des **sentinelles textuelles** reconnues par le parser. Le contenu peut être n'importe quel markdown valide, multi-paragraphes, multi-niveaux (sous-listes, blocs de code, formules LaTeX en `$ ... $` ou `$$ ... $$`, tableaux, images en `![alt](path)`, liens).

Tolérance casse : `## Recto`, `## RECTO`, `## recto` sont tous acceptés. Idem pour `## Verso`. La sérialisation produit toujours `## Recto` / `## Verso` (capitalisée) pour la cohérence visuelle.

**Limitation** : le parser ne supporte pas la traduction des mots-clés (`## Front` / `## Back` ne sont pas reconnus). Ces noms sont en français parce que le public cible l'est. Si nécessaire, l'internationalisation passera par un champ dans le frontmatter de deck (`language: fr`).

### 3.5 Séparateurs

- Règle horizontale `---` sur sa propre ligne **entre cartes**.
- Aucun séparateur **avant la première carte** (la fin du frontmatter joue ce rôle).
- Un séparateur **après la dernière carte est toléré mais pas obligatoire** ; le sérialiseur en ajoute un par convention.

**Attention au parsing** : la fin du frontmatter YAML est aussi marquée par `---`. Le parser distingue par contexte (en début de fichier vs après le frontmatter). Convention : la première occurrence de `---` ferme le frontmatter ; toutes les suivantes sont des séparateurs de cartes.

---

## 4. Identité des cartes

### 4.1 Format de l'identifiant

- 6 caractères hexadécimaux minuscules : `[0-9a-f]{6}`.
- Espace de noms : 16 777 216 valeurs possibles. Probabilité de collision intra-deck à 1 000 cartes : ~0.003 %. Acceptable. Si un deck dépasse 5 000 cartes, le plugin avertit et le format passera à 8 chars (champ `schema_version` permet la migration).
- Génération : tirage aléatoire, vérification d'unicité dans le deck.

**Pourquoi pas un UUID ?** Encombrant à lire, peu utile (les cartes sont scopées au deck, pas globales).

### 4.2 Stabilité

L'identifiant est **immutable** une fois la carte créée. Conséquences :

- Le parent peut renommer le fichier `cards.md` (déplacer le deck), l'identifiant reste valide.
- Le parent peut **réordonner** les cartes dans le fichier — l'ordre n'est pas signifiant.
- Le parent peut éditer librement recto, verso, tags, source — l'identifiant lie toujours la carte à son historique.
- Si le parent **supprime** la section d'une carte (suppression visuelle), le plugin détecte la disparition au prochain parse et marque la carte comme `orphaned` dans `state.json` (sans la supprimer — l'historique est préservé pour analyse).

### 4.3 Création d'identifiant

**Seul le plugin** assigne des identifiants. Les outils concernés :

- `revise_propose_cards` : génère un batch de cartes candidates avec identifiants temporaires.
- `revise_validate_cards` : convertit les candidats en cartes définitives (les identifiants temporaires deviennent canoniques).
- À l'ouverture d'un deck édité manuellement par le parent : si une nouvelle section de carte apparaît sans `card-meta` ou avec un `id` manquant, le plugin assigne un identifiant et **réécrit le fichier** au prochain accès.

---

## 5. Round-trip humain ↔ machine

### 5.1 Ce que le parent peut éditer librement

- Le contenu de `## Recto` et `## Verso` (texte, formatage, formules, code, images).
- Les champs `tags` et `source` dans `card-meta`.
- Le frontmatter de deck (titre, description).
- L'ordre des cartes dans le fichier.
- La suppression d'une carte (avec effet documenté en §4.2).

### 5.2 Ce que le parent ne doit pas modifier

- Le champ `id` d'une carte.
- Le champ `schema_version` du deck.
- Les sentinelles `## Recto` / `## Verso` (en garder une de chaque par carte).
- La structure générale (séparateurs, ordre des trois éléments par carte).

Le commentaire en tête de fichier (rendu en blockquote) rappelle ces règles à toute personne ouvrant le fichier dans un éditeur.

### 5.3 Comportement du sérialiseur

À chaque écriture (génération, validation, mise à jour de tags via outil), le plugin **régénère le fichier complet** depuis sa représentation interne. Conséquences :

- Mise en forme normalisée : indentation, espacement, capitalisation des sentinelles.
- **Préservation du contenu** : chaque champ lu est ré-écrit ; aucun champ non reconnu n'est perdu (passe-plat).
- **Préservation de l'ordre** : si le parent a réordonné les cartes, l'ordre est conservé.
- Mise à jour de `last_updated`.

### 5.4 Cycle de vie d'une carte (`validated` flag)

```
[Carte générée par revise_propose_cards]
       │
       ▼
   validated: false
   Stockée dans cards.md, mais ABSENTE de state.json (pas en SRS).
       │
       │ revise_validate_cards (parent valide)
       ▼
   validated: true
   Entrée correspondante créée dans state.json (état initial SM-2).
       │
       │ Sessions de révision …
       ▼
   Mises à jour répétées de state.json par revise_grade.
   Le contenu de la carte dans cards.md ne change pas, sauf si le parent l'édite.
```

Cette séparation explicite **résout le risque de polluer le SRS** avec des cartes générées non vérifiées : tant qu'une carte n'est pas validée, elle n'apparaît pas dans les sessions.

### 5.5 Cas conflictuels

| Cas | Comportement du plugin |
|-----|------------------------|
| Deux cartes avec le même `id` | Avertissement à l'utilisateur ; le plugin propose de régénérer un identifiant pour la seconde. Pas de réécriture automatique. |
| Carte sans `card-meta` (ajoutée à la main par le parent) | Le plugin assigne un identifiant, ajoute le bloc, réécrit le fichier au prochain accès. |
| Carte sans `## Recto` ou `## Verso` | Erreur de parsing — la carte est ignorée et un avertissement est émis. Le parent corrige. |
| Carte présente dans `state.json` mais absente de `cards.md` | État `orphaned` dans `state.json`. Pas de suppression. Outil dédié `revise_purge_orphans` pour nettoyage volontaire. |
| Carte présente dans `cards.md` avec `validated: false` mais référencée dans `state.json` | Anomalie d'invariant. Avertissement, le plugin renomme l'état dans `state.json` en `dangling` et propose une réconciliation. |

---

## 6. Cas particuliers

### 6.1 Markdown riche

Tous les éléments suivants sont supportés et testés (par le parser, pas par les modèles LLM, qui peuvent en générer plus ou moins fidèlement) :

- Emphase (`*italic*`, `**bold**`).
- Listes ordonnées et non ordonnées.
- Blocs de code triple-backtick avec langage (` ```python `).
- Formules LaTeX en `$...$` et `$$...$$`.
- Tableaux GFM.
- Images locales en `![alt](chemin/relatif.png)`. Le chemin est résolu relativement au fichier `cards.md`.
- Liens vers des pages du wiki.

**Restriction** : pas de balises HTML autres que les commentaires `<!-- ... -->`. Si un usage légitime apparaît (par exemple `<sub>` pour des notations chimiques), il sera évalué à part.

### 6.2 Cartes bidirectionnelles (réservé v2)

Pour le vocabulaire (LV1, LV2), il est utile de tester dans les deux sens (FR → EN, EN → FR). Plutôt que dupliquer la carte :

- Champ `bidirectional: true` dans `card-meta`.
- À l'exécution, le plugin génère deux entrées d'état SRS distinctes (`<id>:fwd` et `<id>:bwd`) pointant sur la même carte avec inversion recto/verso.

Réservé pour la v2. Le champ est documenté ici pour réserver l'espace, mais ignoré en v1.

### 6.3 Cloze (texte à trous, réservé v2)

Style Anki cloze :

```
La capitale de la France est {{c1::Paris}}.
```

À l'exécution, le plugin masque la zone `c1` au recto et la révèle au verso. Plusieurs zones (`c1`, `c2`, `c3`) génèrent plusieurs cartes dérivées partageant la même base.

Réservé v2. Champ `cloze: true` dans `card-meta` quand activé. Ignoré en v1.

---

## 7. Évolution du schéma (`schema_version`)

Le champ `schema_version` (entier, actuellement `1`) signale au parser quelle grammaire utiliser. Politique :

- **Incrément majeur** : changements rétro-incompatibles (renommage de sentinelle, changement de séparateur). Le plugin doit détecter et migrer le fichier (ou refuser de l'ouvrir et demander confirmation).
- **Ajouts compatibles** : nouveaux champs optionnels dans le frontmatter ou `card-meta`, pas d'incrément. Les anciens parsers ignorent les champs inconnus.

Migrations prévues envisageables :

- v1 → v2 : ajout du support cloze + bidirectionnel (rétro-compatible si les nouveaux champs sont optionnels — pas d'incrément requis).
- v2 → v3 : si les identifiants doivent passer de 6 à 8 chars (deck > 5 000 cartes). Migration supportée par le plugin (réécriture).

---

## 8. Exemple complet (deck minimal de 3 cartes)

```markdown
---
deck: francais-1ere-bac
deck_title: Français — 1ère, bac de français
schema_version: 1
created: 2026-05-05
last_updated: 2026-05-05
program_ref: wiki/programmes/francais-1ere.md
description: |
  Cartes de révision pour l'épreuve anticipée de français (1ère).
  Couvre les quatre objets d'étude : poésie, théâtre, roman, littérature d'idées.
---

# Français — 1ère

> Fichier géré par le plugin `revise`. Modifiez librement le contenu des cartes ;
> ne touchez pas aux blocs `<!-- card-meta ... -->`.

<!-- card-meta
id: 4a2f1b
tags: [poésie, baudelaire, parcours-modernite]
source: wiki/pages/poesie/baudelaire-fleurs-mal.md
created: 2026-05-05
generated_by: llm
validated: true
-->
## Recto

Quel est le parcours associé aux *Fleurs du Mal* de Baudelaire pour l'épreuve
anticipée de français en 2026 ?

## Verso

**Alchimie poétique : la boue et l'or.**

Ce parcours invite à analyser comment Baudelaire transmute des sujets
traditionnellement perçus comme bas, laids, ou prosaïques en matière poétique.

---

<!-- card-meta
id: 7c08e3
tags: [théâtre, molière, comique]
created: 2026-05-05
generated_by: llm
validated: false
-->
## Recto

Citer trois ressorts du comique chez Molière.

## Verso

1. **Le comique de mots** : jeux de langage, calembours, répétitions
   (par exemple "Le pauvre homme !" dans *Tartuffe*).
2. **Le comique de gestes** : bastonnades, chutes, coups (héritage de la
   commedia dell'arte).
3. **Le comique de caractère** : exagération de traits psychologiques
   (l'avarice d'Harpagon, l'hypocrisie de Tartuffe, la misanthropie d'Alceste).

---

<!-- card-meta
id: 9f5a82
tags: [littérature-idees, montaigne]
source: wiki/pages/litterature-idees/montaigne-essais.md
created: 2026-05-05
generated_by: llm
validated: true
-->
## Recto

Quelle est la formule emblématique de Montaigne dans les *Essais* qui
résume son projet d'introspection ?

## Verso

> *« Je suis moy-mesmes la matiere de mon livre. »*

(Au lecteur, *Essais*, livre I.)

Cette formule pose Montaigne en sujet et objet de son écriture, fondant
ainsi un genre nouveau, l'essai, sur l'observation de soi.

---
```

---

## 9. Implications pour le plugin

### 9.1 Parser à implémenter

Bibliothèques candidates côté Node.js (le plugin sera en TypeScript / esbuild comme les autres du dépôt) :

- **Frontmatter** : `gray-matter` (parse YAML frontmatter), ou parser maison (50 lignes — le format est trivial).
- **Markdown** : pas besoin d'AST complet ; un découpage par regex sur les sentinelles suffit. Les sections `## Recto` et `## Verso` ne sont pas imbriquées dans une autre `##` (par convention de notre format), donc la séparation est non ambiguë.
- **YAML dans card-meta** : `js-yaml` (ou parser maison restreint aux types utilisés : strings, listes de strings, dates ISO, booléens).

Algorithme du parser, pseudo-Node :

```typescript
function parseCardsFile(content: string): { deck: DeckMeta, cards: Card[] } {
  // 1. Extraire frontmatter YAML (entre --- en tête).
  // 2. Splitter le reste sur la regex /^---$/m après la fin du frontmatter.
  //    → segments ; ignorer le titre H1 cosmétique en tête s'il y en a.
  // 3. Pour chaque segment :
  //    a. Extraire le commentaire <!-- card-meta ... --> par regex.
  //    b. Parser le YAML interne.
  //    c. Splitter le reste sur ## Recto et ## Verso.
  //    d. Renvoyer { meta, recto, verso }.
  // 4. Valider les invariants (id présent, recto et verso non vides).
}
```

### 9.2 Sérialiseur à implémenter

Symétrique du parser. Conventions de sortie :

- Frontmatter avec champs dans un ordre canonique (`deck`, `schema_version`, `deck_title`, `created`, `last_updated`, `program_ref`, `description`).
- `## Recto` et `## Verso` capitalisés.
- Une ligne vide entre `<!-- card-meta -->`, le titre `## Recto`, et le contenu.
- Une règle `---` sur sa propre ligne entre chaque carte.
- Encodage UTF-8 sans BOM, retours à la ligne `\n`.

Garantie attendue : `serialize(parse(file)) ≡ file` à la mise en forme près. Test à écrire en priorité.

### 9.3 Garde-fous au runtime

Le plugin doit refuser une opération destructrice si :

- Le fichier `cards.md` ne parse pas (signaler au parent, ne pas écraser).
- Une carte est référencée dans `state.json` mais a un `validated: false` dans `cards.md` (incohérence d'état).
- Deux cartes ont le même `id` (incohérence d'identité).

À l'inverse, le plugin **ne doit jamais** :

- Supprimer une carte du fichier sans intervention humaine explicite (`revise_remove_card`).
- Modifier le contenu visible (`## Recto`, `## Verso`) sans intervention humaine explicite (`revise_edit_card`).
- Renuméroter les `id` existants.

### 9.4 Tests prioritaires

À écrire en parallèle du parser :

1. **Round-trip** : `serialize(parse(f)) === normalize(f)` pour 10 fichiers d'exemple.
2. **Édition humaine** : un fichier édité par le parent (espacement modifié, ordre des cartes changé, mots ajoutés au verso) doit re-parser proprement et son état SRS doit rester valide.
3. **Génération** : un fichier produit par le sérialiseur depuis zéro doit re-parser identité.
4. **Robustesse** : fichiers malformés (manque sentinelle, YAML invalide, id dupliqué) → erreurs explicites, pas de crash.
5. **Markdown riche** : formules LaTeX, blocs de code, tableaux préservés intégralement.

### 9.5 Décisions ouvertes à confirmer

- **Longueur de l'identifiant** : 6 chars hex est suffisant pour la plupart des decks. Faut-il forcer 8 dès la v1 pour éviter une migration ? Trade-off : lisibilité vs durabilité. **Proposition** : rester à 6, traiter la migration si elle se présente (peu de decks dépasseront 1 000 cartes en pratique).
- **Sentinelles en français vs en anglais** : `## Recto` / `## Verso` sont en français. Si on veut publier le plugin sur le Hub LM Studio à un public international, faudra un mécanisme de localisation. **Proposition** : laisser en français pour v1 (public cible francophone), décider à v2.
- **Format de date** : ISO 8601 strict (`2026-05-05`) ou plus permissif ? **Proposition** : ISO 8601 strict.
- **Champ `validated` par défaut à `false` ou `true`** ? **Proposition** : `false` — la validation explicite par le parent est l'invariant central de sécurité du SRS.

---

## 10. Liens et références

- [`00_methodologie.md`](00_methodologie.md) — méthodologie de la phase de recherche.
- [`02_sm2_spec.md`](02_sm2_spec.md) — spécification SM-2, dont le schéma `state.json` qui complémente celui-ci.
- [`04_comparatif_srs.md`](04_comparatif_srs.md) — formats utilisés par Anki / Mochi / RemNote, qui ont guidé certains choix par contraste (notamment le rejet du SQLite Anki).
- [`05_milestones.md`](05_milestones.md) — calendrier d'implémentation du parser et du sérialiseur.
