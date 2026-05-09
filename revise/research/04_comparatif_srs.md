# 04 — Comparatif Anki / Mochi / RemNote

## Résumé exécutif

Les trois outils dominants de l'écosystème SRS à mai 2026 — **Anki**, **Mochi**, **RemNote** — partagent un noyau commun (héritage SM-2, migration progressive vers FSRS) mais divergent sur le modèle de données, le stockage, le système de templates et la cible utilisateur. Anki est l'outil de référence : open source AGPL, modèle de cartes le plus expressif (note types + multiple card types via templates HTML/CSS/JS), stockage SQLite, écosystème d'addons. Mochi est sa contrepartie commerciale "design-first" : markdown natif, templates Mustache simples, sync Pro à 5$/mois, scheduler SM-2 modifié. RemNote est l'hybride note-taking + SRS : document-centrique, "Rems" comme unités atomiques, templates limités au markdown étendu, FSRS v6 récemment intégré (2025-2026). Pour le plugin `revise`, le pattern templating d'Anki (HTML + Mustache `{{Field}}` / `{{#Field}}` / `{{cloze:Field}}` + CSS personnalisable + JS optionnel) est l'inspiration directe — c'est la convention que des millions d'utilisateurs connaissent déjà, et elle s'aligne naturellement sur la couche de rendu HTML/JS prévue (cf. Q6). Le stockage SQLite d'Anki est explicitement rejeté au profit d'un duo `cards.md` + `state.json` éditable à la main, qui répond à un cas d'usage spécifique : un parent qui veut corriger une coquille sans ouvrir un GUI ou un browser SQLite.

## 1. Critères de comparaison

| # | Critère | Pertinence pour `revise` |
|---|---------|--------------------------|
| 1 | Card model (note types, fields, card types) | Fondamental — détermine ce qu'on stocke |
| 2 | Deck structure (hiérarchie, options) | Important — UX d'organisation |
| 3 | Scheduling algorithm (SM-2/FSRS/custom) | Cf. `02_sm2_spec.md` |
| 4 | Storage format (binaire/texte, sync) | Critique — éditabilité humaine |
| 5 | Sync mechanism | Faible — `revise` est local-first |
| 6 | License (open/closed, AGPL/MIT/proprio) | Important — réutilisation de patterns |
| 7 | Customizability (templates, addons) | Critique — Q6 |
| 8 | Target audience | Pour calibrer notre persona |
| 9 | **Système de templates (HTML/CSS/JS)** | **Critique — architecture rendu Q6** |

## 2. Anki

### 2.1 Vue d'ensemble

Anki est un logiciel de flashcards à répétition espacée créé en 2006 par Damien Elmes. Disponible sur desktop (Windows, macOS, Linux), mobile (AnkiMobile iOS commercial, AnkiDroid open source) et web (AnkiWeb). Sous **AGPLv3**, sauf AnkiMobile (iOS) qui est commercial mais financé par les auteurs originaux pour soutenir le développement. AnkiWeb sert de service de sync centralisé (gratuit). [vérifié 2026-05-05, <https://docs.ankiweb.net/>]

Cible : étudiants en médecine, langues, sciences, et plus largement toute personne ayant un volume de cartes important (>5000) et tolérant une UI austère. Communauté active (~10M users, addons par milliers).

### 2.2 Modèle de carte

Trois niveaux de hiérarchie :

1. **Note Type** (anciennement *model*) : définit la **structure** d'une note. Composé de :
   - Une liste de **fields** typés (texte, mais avec rendering HTML).
   - Un ou plusieurs **card types**, chacun avec un template Front + Back + (CSS partagé pour le note type).
2. **Note** : instance d'un note type, contenant les valeurs des fields.
3. **Card** : généré à partir d'un (note, card type). Une note peut produire 1, 2 ou N cartes (ex. note "Vocabulary" → carte FR→EN + carte EN→FR + carte audio→FR).

Note types built-in : `Basic`, `Basic (and reversed card)`, `Basic (optional reversed card)`, `Cloze`. Les utilisateurs peuvent définir leurs propres note types arbitrairement complexes.

Cette séparation note/card est **la primitive de génération multi-cartes** la plus puissante de l'écosystème. Le plugin `revise` adopte une version simplifiée : un *card type* unique par défaut, mais les fields restent extensibles.

### 2.3 Modèle de deck

- **Hiérarchie** : decks et sous-decks (notation `Parent::Child::Grandchild`). Un deck enfant hérite de la configuration parente sauf override.
- **Deck options** : profil de paramètres scheduling (new cards/day, max reviews/day, learning steps, lapse settings, FSRS params…). Plusieurs decks peuvent partager un même *deck options preset*.
- **Filtered decks** (decks dynamiques) : decks virtuels construits par requête (ex. *toutes les cartes taguées `:bac` et leech*). Utilisés pour les sessions de cram pré-examen.

### 2.4 Algorithme de scheduling

Anki a connu plusieurs schedulers :

| Version | Période | Statut 2026 |
|---------|---------|-------------|
| **SM-2 (legacy v1)** | 2006-2018 | Abandonné, plus de nouveaux decks |
| **v2 scheduler** | 2018-2021 | Maintenu pour compatibilité |
| **v3 scheduler** | 2021-2023 | Implémentation Rust de SM-2 modifié, défaut historique |
| **FSRS** | 2023-présent | Disponible depuis Anki 23.10. Recommandé pour nouveaux utilisateurs. |

État 2026 : « Anki 23.10, AnkiMobile 23.10, and AnkiWeb all support [FSRS]. AnkiDroid supports it in 2.17+. » [vérifié 2026-05-05, <https://docs.ankiweb.net/deck-options.html>]. FSRS n'est pas le défaut imposé sur les decks existants mais est recommandé pour les nouveaux. La rétention cible par défaut est 0.90.

Caractéristique notable : FSRS suppose que **"Hard" = succès avec hésitation**. Si l'utilisateur l'utilise pour signaler un échec, les intervalles deviennent "unreasonably high". À documenter dans l'UI `revise`.

### 2.5 Stockage

**Format** : SQLite. Le fichier collection est :

- `collection.anki2` (legacy v11 schema, JSON dans TEXT columns).
- `collection.anki21` (intermédiaire).
- `collection.anki21b` (moderne, schema v18, Protobuf dans BLOB columns, compression zstd) [vérifié 2026-05-05].

**Tables principales** : `cards`, `notes`, `col` (collection-level config), `revlog` (review history), `graves` (deletions for sync), `notetypes`, `decks`, `deck_config`.

**Format de package** : `.apkg` = ZIP contenant la base SQLite + le dossier `media/`.

**Implications pour nous** : SQLite est performant et atomique mais **opaque**. Pour qu'un parent corrige une coquille dans une carte, il doit ouvrir Anki, naviguer dans le browser. Le plugin `revise` rejette ce modèle au profit du couple `cards.md` + `state.json` (cf. §8.3).

### 2.6 Système de templates (CRUCIAL POUR NOUS)

Le système de templates Anki est le pivot de ce comparatif. Il détermine l'inspiration directe pour la couche de rendu du plugin `revise`.

#### 2.6.1 Structure d'un template

Un *card type* d'un note type contient trois sections éditables :

1. **Front Template** : HTML rendu côté recto.
2. **Back Template** : HTML rendu côté verso.
3. **Styling (CSS)** : feuille de style **partagée** par tous les card types du note type.

Anki rend la carte dans une `WebView` (Chromium-based sur desktop, WKWebView sur iOS, Android WebView sur AnkiDroid). En pratique, **c'est du HTML standard** — n'importe quelle technique web fonctionne, sous réserve de compatibilité multi-plateforme.

[vérifié 2026-05-05, <https://docs.ankiweb.net/templates/intro.html>] : "In Anki, templates are written in HTML, which is the language that web pages are written in. The styling section is CSS, which is the language used for styling web pages."

#### 2.6.2 Syntaxe d'interpolation `{{Field}}`

```html
What's the capital city of {{Country}}?
```

- Case-sensitive : `{{Front}}` ≠ `{{front}}`.
- Le contenu du field est **inséré tel quel** (HTML autorisé).
- Variantes de filtrage :
  - `{{text:Field}}` — strip HTML, garde le texte brut.
  - `{{type:Field}}` — input text avec comparaison auto à la réponse attendue.
  - `{{hint:Field}}` — masqué jusqu'au clic sur "show hint".
  - `{{furigana:Field}}`, `{{kana:Field}}`, `{{kanji:Field}}` — pour le japonais.

[vérifié 2026-05-05, <https://docs.ankiweb.net/templates/fields.html>]

#### 2.6.3 Champs spéciaux

- `{{FrontSide}}` — disponible uniquement dans le back template, insère le HTML rendu du front. Permet le pattern "front + answer below" sans dupliquer le code.
- `{{Tags}}`, `{{Type}}`, `{{Deck}}`, `{{Subdeck}}`, `{{Card}}`, `{{CardFlag}}` — métadonnées de la carte.

#### 2.6.4 Conditions `{{#Field}} ... {{/Field}}`

Syntaxe Mustache-like :

```html
{{#Tags}}
    Tags: {{Tags}}
{{/Tags}}

{{^Notes}}
    (no notes available)
{{/Notes}}
```

- `{{#Field}}...{{/Field}}` : section affichée si `Field` est non-vide.
- `{{^Field}}...{{/Field}}` : section affichée si `Field` est vide (negation).

**Contrainte critique** : les conditionnels sur le **front** contrôlent en plus la *génération* de cartes (une carte au front entièrement vide n'est pas créée). Les conditionnels sur le back contrôlent uniquement l'affichage. [vérifié 2026-05-05, <https://docs.ankiweb.net/templates/generation.html>]

#### 2.6.5 Cloze deletions

Syntaxe dans le **field** (côté contenu, pas côté template) :

```text
Canberra was founded in {{c1::1913}}.
The capital of France is {{c1::Paris::city}}.
```

- `{{cN::text}}` : N est l'index de la cloze, `text` est masqué côté front.
- `{{cN::text::hint}}` : `hint` s'affiche entre crochets pendant la révision.
- Les clozes sont indexées : tous les `c1` d'une note sont sur la même carte. Une note avec `{{c1::A}}` et `{{c2::B}}` génère 2 cartes.
- Nesting depuis Anki 2.1.56 : `{{c1::Canberra was {{c2::founded}}}} in 1913` (limite ~3-8 niveaux).

Côté **template**, on appelle `{{cloze:Field}}` pour activer le rendu cloze. Et conditionnels `{{#c1}}...{{/c1}}` pour cibler une carte cloze spécifique.

[vérifié 2026-05-05, <https://docs.ankiweb.net/editing.html>]

#### 2.6.6 CSS

Toute CSS standard. Classes utiles :

- `.card` : applique à toutes les cartes du note type.
- `.card1`, `.card2`, … : cible un card type spécifique.
- `.win`, `.mac`, `.linux`, `.mobile`, `.android`, `.iphone`, `.ipad` : cibler par plateforme.
- `.nightMode` : mode sombre (Anki injecte cette classe automatiquement).

[vérifié 2026-05-05, <https://docs.ankiweb.net/templates/styling.html>]

#### 2.6.7 JavaScript

JS est exécuté dans la WebView au rendu de chaque carte. **Pas garanti** : "Javascript functionality is provided without any support or warranty." Précautions :

- Ne pas utiliser `document.write()` (bloque le rendu, comportement non défini).
- `window.alert` peut être indisponible.
- Tester sur toutes les plateformes — chaque client (Desktop / iOS / Android / Web) a un moteur web légèrement différent.

Pattern courant pour partager un état entre front et back : la lib non officielle [Persistence.js](https://github.com/SimonLammer/anki-persistence) (localStorage/sessionStorage wrapped), très utilisée par les addons.

#### 2.6.8 iframe

Anki ne place **pas** la carte dans un iframe par défaut sur desktop ; le rendu se fait directement dans la WebView. Mais sur AnkiWeb (review en ligne), il y a un iframe sandbox. Attention au CSP : pas de `eval`, pas d'inline scripts dans certains contextes. **Pour `revise`, on retient la simplicité d'Anki desktop : rendu direct, pas d'iframe** (cf. Q6).

### 2.7 Licence et écosystème

- **License** : AGPLv3 pour Anki Desktop et AnkiDroid.
- **AnkiMobile (iOS)** : commercial (~25€), revenus reversés au développement core.
- **AnkiWeb** : service de sync gratuit, hébergé par Damien Elmes.
- **Addons** : marketplace officiel (https://ankiweb.net/shared/addons/), Python pour desktop. Plusieurs milliers d'addons. La couche addons est explicitement non garantie en compatibilité entre versions.
- **Communauté** : forums.ankiweb.net actif, sub-reddit r/Anki (~500k membres en 2026, [connaissance pré-cutoff]).

## 3. Mochi

### 3.1 Vue d'ensemble

Mochi (mochi.cards) est un client SRS commercial développé par Mochi Cards, LLC, lancé vers 2020 [connaissance pré-cutoff]. Disponible desktop (macOS Intel/Apple Silicon, Windows, Linux), mobile (iOS, Android), web. **Pas open source** — quelques composants annexes sur GitHub (mochi-cards/open-source) sous MIT [vérifié 2026-05-05].

Modèle économique :

- **Free** : 0$, illimité offline, pas de sync.
- **Pro** : 5$/mois, sync, dynamic fields, AI integrations, deck publishing.

Cible : utilisateurs valorisant l'esthétique et l'expérience markdown-natif, fuyant l'UI brutaliste d'Anki. Volume utilisateurs modeste comparé à Anki.

### 3.2 Modèle de carte

- **Card** : un document Markdown unique. La séparation front/back peut être implicite (la première ligne = front, le reste = back) ou explicite via `---` qui découpe le card en plusieurs "sides" révélables séquentiellement [vérifié 2026-05-05, recherche docs Mochi].
- **Templates** (Pro feature) : structure réutilisable avec champs nommés.
- Cloze deletions supportés.

### 3.3 Modèle de deck

- Decks plats par défaut, organisation par **tags** plutôt que par hiérarchie stricte.
- **Custom Views / Filters** : requêtes sauvegardées sur les tags + métadonnées.
- Pas de filtered decks dynamiques au sens Anki, mais les Views jouent un rôle approchant.

### 3.4 Algorithme de scheduling

**SM-2 modifié** [vérifié 2026-05-05, search]. Les modifications observées :

- Easing factor doit être ajusté manuellement par l'utilisateur (?), pas automatique sur chaque review.
- Cards do not reset interval on incorrect answer by default — c'est une rupture nette avec SM-2 strict.

Il n'y a pas (à ma connaissance, mai 2026) de support FSRS dans Mochi. [connaissance pré-cutoff, à vérifier]

### 3.5 Stockage

- **Format** : non documenté publiquement en détail. JSON probable côté local, sync via API propriétaire.
- **Export** : possible (formats documentés dans `mochi.cards/docs/api/`).
- **Backup** : feature explicite ("Back up and sync your data across devices").

### 3.6 Système de templates

Mochi utilise **Mustache** comme moteur de templating, syntaxe `<< MyField >>` au lieu de `{{ MyField }}` (le double-brace conflicte avec markdown/cloze).

```text
<< Front >>
---
<< Back >>

<<# OptionalField >>
  This text appears only if OptionalField is non-empty: << OptionalField >>
<</ OptionalField >>
```

[vérifié 2026-05-05, search results : "Templates use Mustache to render fields, so you can also use conditional tags like <<# My Field >> foobar <</ My Field>>"]

**Dynamic fields** (Pro) : champs dont la valeur est *calculée* par Mochi à partir d'un input — ex. `Translation`, `Audio TTS`, `Image search`, `Reading (kana)`. Le champ dynamique remplace la valeur dans le template comme un field normal. C'est l'innovation principale de Mochi vs Anki.

**Markdown étendu** : `---` pour multi-sides, cloze deletions, LaTeX, code blocks avec syntax highlighting. Le rendu HTML final n'est pas exposé (markdown → HTML interne).

**Limites vs Anki** : pas de CSS personnalisable globalement (theming système seulement), pas de JS arbitraire, pas de hiérarchie de note types avec multi-card-types par note.

### 3.7 Licence

Propriétaire. Quelques bibliothèques annexes (API client Python, intégrations) sous MIT. Pas de fork possible. [vérifié 2026-05-05]

## 4. RemNote

### 4.1 Vue d'ensemble

RemNote (remnote.com) est un outil hybride **note-taking + SRS**. Lancé ~2020 par Moritz Wallawitsch et Martin Schneider. Inspiré par Roam Research côté graph-of-notes et Anki côté SRS. Web app principale, desktop wrapper, mobile.

Modèle économique : freemium, plan Pro pour usage avancé.

Cible : étudiants/chercheurs prenant beaucoup de notes structurées et voulant un SRS intégré sans switch d'outil.

### 4.2 Modèle de carte

Concept central : **Rem** (de "remember" et "remark"). Une Rem est une unité atomique de note, généralement une ligne d'une liste à puces. N'importe quelle Rem peut être "promue" en flashcard via un séparateur :

- `Concept >> Descriptor` (forward only)
- `Concept << Descriptor` (backward only)
- `Concept <> Descriptor` (both)

Cloze deletions : sélection d'un mot dans une Rem normale → la transforme en cloze card.

C'est un modèle **différent d'Anki** : pas de note type explicite, pas de fields nommés. La structure de la flashcard est dérivée du contexte hiérarchique de la Rem dans le document.

### 4.3 Modèle de deck

- **Documents** : pages markdown-like contenant des arbres de Rems.
- **Folders** : conteneurs de documents.
- **Tags** : transversaux aux documents.
- Pas de "deck" au sens Anki — la révision est filtrée par document, par tag, ou globale.
- Hiérarchie via la structure des bullets (Rem peuvent être imbriquées arbitrairement).

### 4.4 Algorithme de scheduling

Deux algorithmes disponibles :

- **Anki SM-2 (defaut)** : implémentation maison de SM-2 avec quelques modifications [vérifié 2026-05-05, <https://help.remnote.com/en/articles/6026144-the-anki-sm-2-spaced-repetition-algorithm>] :
  - Trois phases : Learning, Exponential, Relearning.
  - Quality scale à 4 niveaux : Forgot / Partially recalled / Recalled with effort / Easily recalled.
  - Defaults : Starting Ease 230%, Easy Bonus 1.3, Lapse Interval Multiplier 0.1, Interval Multiplier 1, Minimum Ease 130%, Learn Ahead 15 min.
  - Variantes : random noise sur intervalles, late-review bonus.
- **FSRS v6** : intégré récemment (2025) [vérifié 2026-05-05, <https://help.remnote.com/en/articles/9124137-the-fsrs-spaced-repetition-algorithm>]. Beta requérant activation manuelle. Weights par défaut entraînés sur dataset large, optimisation user-specific possible mais non requise.

### 4.5 Stockage

- **Format** : base de données propriétaire côté serveur (cloud-first). Local cache pour offline.
- **Export** : Markdown, JSON. Pas de format ouvert canonique.
- **Sync** : automatique via cloud RemNote.

### 4.6 Système de templates / patterns

RemNote a des **templates de Rem** (depuis ~2022) : une Rem peut être configurée comme template, et appliquée à d'autres Rems pour les structurer. Exemple : un template "Personne" avec champs "Date de naissance", "Profession", appliqué à chaque Rem-personne.

Mais : **pas de templating HTML/CSS/JS**. Le rendu d'une carte est imposé par RemNote (markdown rendu, pas customisable globalement). Quelques options de styling locales (callouts, couleurs) mais pas de feuille de style utilisateur.

C'est **le système le plus pauvre** des trois sur l'axe "customisation visuelle de carte". Le pari de RemNote : l'utilisateur ne devrait pas avoir à designer ses cartes, le markdown structuré suffit.

### 4.7 Licence

Propriétaire, freemium. Pas de fork. [vérifié 2026-05-05]

## 5. Tableau de synthèse

| Critère | Anki | Mochi | RemNote |
|---------|------|-------|---------|
| **License** | AGPLv3 (desktop), commercial (iOS) | Propriétaire | Propriétaire |
| **Lancement** | 2006 | ~2020 | ~2020 |
| **Stockage** | SQLite (collection.anki21b) | JSON propriétaire | DB cloud propriétaire |
| **Format export** | `.apkg` (ZIP+SQLite+media) | Mochi export, Markdown | Markdown, JSON |
| **Édition fichier brut** | Non (SQLite) | Partiel (markdown) | Non |
| **Card model** | Note types + multi card types | Card markdown + templates | Rem hierarchy |
| **Champs nommés** | Oui, arbitraire | Oui (templates) | Implicite |
| **Cloze** | `{{c1::text}}` | Sélection markdown | Sélection markdown |
| **Deck hiérarchie** | `Parent::Child` | Tags + Views | Documents + folders |
| **Scheduler** | FSRS (2026 default) ou v3 SM-2 | SM-2 modifié | SM-2 (default) ou FSRS v6 |
| **Templates** | HTML + CSS + JS, Mustache `{{...}}` | Markdown + Mustache `<<...>>`, dynamic fields | Rem templates, pas de HTML |
| **CSS user** | Oui (per note type) | Non (theming système) | Non |
| **JS user** | Oui (best-effort) | Non | Non |
| **Sync** | AnkiWeb (gratuit) | Pro 5$/mois | Cloud (gratuit + Pro) |
| **Mobile natif** | AnkiDroid (libre), AnkiMobile (payant) | Oui (free + pro) | Oui |
| **Cible** | Power users volume | Design-conscious users | Note-takers SRS-curious |

## 6. Patterns à adopter pour `revise`

### 6.1 D'Anki

1. **Templating HTML + Mustache `{{Field}}` / `{{#Field}}` / `{{cloze:Field}}` + CSS personnalisable**.
   - C'est la convention que la communauté SRS connaît déjà.
   - HTML est le format natif du navigateur, idéal pour notre couche de rendu (Q6) qui sert via HTTP local.
   - Mustache est trivial à parser/rendre côté JS (lib `mustache.js` ~5kb gz, ou impl maison ~100 lignes).
2. **Cloze deletions `{{c1::text}}` dans les fields**.
   - Notation reconnue, utilisateurs pré-existants Anki transitionnent sans friction.
3. **Conditional sections `{{#Field}}...{{/Field}}` et `{{^Field}}...{{/Field}}`**.
   - Permet des cards.md riches sans templates explosés en variantes.
4. **`{{FrontSide}}` dans back template**.
   - Pattern reconnaissable : "voir le recto en haut, la réponse en bas".
5. **CSS classes `.card`, `.nightMode`** au minimum.
6. **Note types avec multi-card-types**, à terme.
   - Pas pour v1 (un seul card type), mais on garde la structure mentale ouverte pour v2.

### 6.2 De Mochi

1. **Markdown comme format primaire de field**.
   - Les fields sont du markdown rendu en HTML au moment du templating.
   - C'est ce qui rend `cards.md` éditable à la main par un parent.
2. **Séparateur `---` pour multi-sides** (à considérer, pas garanti).
3. **Dynamic fields (concept)** — pour v2+ uniquement, en tant que pattern intéressant : un field peut être *calculé* (ex. TTS d'un autre field, traduction, image générée). Pour `revise`, équivalent : un field `audio:Front` qui pointe vers un fichier WAV TTS pré-généré.

### 6.3 De RemNote

1. **Promotion Rem → carte par séparateur ligne** (`>>`, `<<`, `<>`) — **considéré et écarté** : trop magique, ambigu, pénible à parser robustement. On préfère un format markdown explicite.
2. **Template Rem (concept)** — pas pour v1, mais l'idée d'un *type de carte* (e.g. "Définition", "Date historique") nommé et réutilisable est inspirante pour v2 (cf. note types Anki).

## 7. Patterns à rejeter pour `revise`

| Pattern | Origine | Pourquoi rejeté |
|---------|---------|-----------------|
| **Stockage SQLite** | Anki | Opaque, non éditable à la main, conflit avec git (binaire). Le persona "parent qui corrige une coquille" demande du texte plat. |
| **Sync centralisé** | Anki, Mochi, RemNote | Hors périmètre v1. Local-first, l'utilisateur gère ses fichiers (Dropbox/Syncthing/git si besoin). |
| **JS arbitraire dans les cartes** | Anki | Surface d'attaque + complexité. Une couche statique HTML+CSS suffit pour la v1. |
| **Markdown séparateurs implicites (Mochi `---`, RemNote `>>`)** | Mochi, RemNote | Ambigu, fragile pour parsing déterministe. Préférer headings explicites. |
| **Formats binaires d'export (.apkg)** | Anki | `revise` reste tout-texte. L'export Anki sera un feature de v2 (sortie `.apkg` via `genanki` ou équivalent), mais le stockage natif reste markdown. |
| **Easing factor manuel** | Mochi | Confus pour un utilisateur lycéen. SM-2 strict avec EF auto-update est la convention. |
| **Sync cloud propriétaire** | Mochi (Pro), RemNote | `revise` est local. |
| **Multi-card-types par note (v1)** | Anki | Trop complexe pour v1. Un seul card type par défaut, extensible v2. |
| **Templating sans CSS user (v1)** | Mochi, RemNote | On veut un thème système par défaut + override per-deck possible. CSS exposé. |

## 8. Implications pour le plugin

### 8.1 Modèle de carte retenu

- **Une card** = un document markdown structuré dans `cards.md`.
- **Fields nommés** : `front`, `back`, `notes` (optionnel), `tags` (liste), `cloze` (optionnel, contenu cloze-formaté).
- **Card type unique en v1** : "Basic" (front + back + notes optionnelles). Cloze cards = cas particulier où `cloze` est présent.
- **Pas de note type au sens Anki en v1**. Toutes les cartes ont le même schéma. Le concept de note type peut être réintroduit en v2 si le besoin émerge (ex. cartes "Date historique" avec fields date+événement+contexte).
- **ID stable** : slug du field `front` ou hash, persisté dans `cards.md` comme commentaire HTML ou frontmatter de section.

### 8.2 Modèle de deck retenu

- **Un deck** = un dossier contenant `cards.md` + `state.json` + (optionnel) `templates/` + (optionnel) `media/`.
- **Pas de hiérarchie native v1** : un deck est un dossier indépendant. La hiérarchie se gère côté wiki (le plugin parent qui pointe sur des decks).
- **Tags** transversaux, déclarés par carte.
- **Filtres** : implémentés côté UI de révision (`due today`, `tag = bac-2026`, etc.), pas de filtered decks persistants.

### 8.3 Stockage retenu

- **`cards.md`** : source de vérité du contenu pédagogique. Markdown éditable à la main. Format à finaliser dans `03_cards_md_schema.md`.
- **`state.json`** : source de vérité du state SRS. Format spécifié dans `02_sm2_spec.md` §5.
- **Découplage strict** : un parent peut éditer `cards.md` (corriger une coquille, reformuler une question) sans risquer de corrompre `state.json`. Inversement, le scheduler peut mettre à jour `state.json` sans toucher `cards.md`.
- **Append-only history** dans `state.json` : permet rollback et audit.
- **Aucune dépendance SQLite** ; Node intègre `fs` et un parser markdown/JSON suffit.

### 8.4 Système de templates retenu

Inspiré directement d'Anki (cf. §2.6) avec simplifications :

- **Format** :
  - `templates/front.html` (template recto, HTML + Mustache).
  - `templates/back.html` (template verso).
  - `templates/style.css` (CSS partagée).
  - Optionnel : `templates/script.js` (JS, off par défaut, opt-in per deck).
- **Syntaxe d'interpolation** : `{{Field}}`, `{{#Field}}`, `{{^Field}}`, `{{/Field}}`.
- **Champs spéciaux** : `{{FrontSide}}` (back uniquement), `{{Tags}}`, `{{Deck}}`, `{{CardId}}`.
- **Cloze** : si une carte a un field `cloze`, on rend `{{cloze:cloze}}` qui transforme `{{c1::text}}` en span masquable.
- **Fallback templates embarqués** : si le deck n'a pas de dossier `templates/`, le plugin utilise une bibliothèque embarquée (1-3 templates v1 : Basic, Cloze, Q&A avec notes).
- **Override per-deck** : poser un dossier `templates/` dans le deck override le défaut. Pas de cascade fine field-par-field — c'est tout ou rien par fichier (front, back, style, script).
- **Pas d'iframe** : rendu direct dans la page de révision (cf. Q6).
- **CSP raisonnable** : `default-src 'self'`, `script-src 'self'`, `style-src 'self' 'unsafe-inline'` (CSS user inline OK), médias `media-src 'self' blob:` pour audio/images locaux.

Détails complets dans `06_couche_rendu.md`.

### 8.5 Décisions ouvertes à revoir

1. **Scheduler** : SM-2 v1, FSRS v2+ (cf. `02_sm2_spec.md` §6). Décision : SM-2 d'abord.
2. **Multi-card-types par note** : v2+, déclencheur = demande utilisateur explicite. Décision v1 : un seul card type.
3. **JavaScript user** : opt-in per deck via fichier `templates/script.js`. Off par défaut. Décision : autoriser dès v1 mais sans support officiel ni doc encourageante.
4. **Sync** : hors périmètre. Si demande forte v2+, intégration optionnelle via plugin git (commit + push automatique).
5. **Format d'export Anki** : v2+, nice-to-have pour interop.
6. **Dynamic fields à la Mochi** : v2+, déclencheur = besoin TTS pour langue/lecture orale.
7. **Hiérarchie de decks native** : si un utilisateur a >50 decks, à reconsidérer. v1 : dossiers + tags suffisent.
8. **Filtered decks** : v2+, low priority. Les filtres dans l'UI de révision couvrent déjà 90% du besoin.
9. **Random noise sur intervalles (RemNote)** : à benchmarker. Marginal mais évite que toutes les cartes du même batch d'import tombent dues le même jour.

---

**Références consultées** :

- Anki Manual. <https://docs.ankiweb.net/> [vérifié 2026-05-05]
  - Templates intro : <https://docs.ankiweb.net/templates/intro.html>
  - Fields : <https://docs.ankiweb.net/templates/fields.html>
  - Card generation : <https://docs.ankiweb.net/templates/generation.html>
  - Styling : <https://docs.ankiweb.net/templates/styling.html>
  - Editing & cloze : <https://docs.ankiweb.net/editing.html>
  - Deck options & FSRS : <https://docs.ankiweb.net/deck-options.html>
- Mochi documentation. <https://mochi.cards/docs/> [vérifié 2026-05-05 (partiel : page racine OK, sous-pages templates/* en 404 ce jour, recherche externe utilisée en complément)]
- RemNote help center.
  - SM-2 : <https://help.remnote.com/en/articles/6026144-the-anki-sm-2-spaced-repetition-algorithm> [vérifié 2026-05-05]
  - FSRS : <https://help.remnote.com/en/articles/9124137-the-fsrs-spaced-repetition-algorithm> [vérifié 2026-05-05]
- Wikipedia, *SuperMemo*. <https://en.wikipedia.org/wiki/SuperMemo> [vérifié 2026-05-05]
- Anki SQLite schema discussion. <https://forums.ankiweb.net/t/sqlite3-collection-anki2-schema/40000> [vérifié 2026-05-05]
- Anki Persistence (community lib). <https://github.com/SimonLammer/anki-persistence> [connaissance pré-cutoff]
