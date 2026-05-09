# 06 — Couche de rendu HTML/JS

Architecture de la **couche de présentation interactive** du plugin `revise`. Réponse à la **question Q6** de la méthodologie : *quelle architecture de rendu HTML/JS permet une révision interactive, autonome et sans dépendance LLM, en composant proprement avec le plugin Node ?*

Méthodologie : voir [`00_methodologie.md`](00_methodologie.md). Statut : décision de conception, rédigée directement à partir de la discussion avec l'utilisateur (2026-05-05) et de la lecture du plugin de référence `js-code-sandbox`.

---

## Résumé exécutif

Pendant une session de révision, le plugin `revise` lance un **serveur HTTP local** sur `127.0.0.1:PORT` (port libre choisi à l'exécution), ouvre le navigateur de l'élève via `open` (macOS) ou `xdg-open` (Linux) sur l'URL servie, et fait dialoguer une **SPA statique** (HTML + CSS + JS embarqués) avec ce serveur en JSON. La SPA gère **tout le cycle de révision** sans solliciter le LLM : présentation des cartes, raccourcis clavier, animations, audio, formules LaTeX, coloration de code. Les notes (Again / Hard / Good / Easy) sont POSTées au serveur, qui met à jour `state.json` puis envoie la carte suivante. À la fin, le serveur s'éteint proprement. Les cartes sont rendues via des **templates HTML/CSS/JS** inspirés d'Anki : on livre une **bibliothèque v1 de 5 templates** (`basic`, `cloze`, `vocab`, `formula`, `code`), surchargeables par deck. Cible navigateur : **tous navigateurs modernes** (Chrome, Firefox, Safari, Edge) — pas de dépendance à la File System Access API. Sécurité : serveur sur `localhost` uniquement, port aléatoire, CSP restrictive dans la SPA, sandbox par iframe au niveau des cartes pour isoler le JS de templates.

---

## 1. Question reposée et contexte

La méthodologie initiale (v1.0) considérait `cards.md` comme stockage **et** comme représentation rendue à l'élève (markdown rendu dans le chat LM Studio par le LLM). La conversation utilisateur du 2026-05-05 a réorienté l'architecture :

> *« est-ce qu'on peut executer un serveur (...) pour les cards etc on peut faire du html non ? On prépare un template avec JavaScript ... que l'apprenant pourra réutiliser ... »*

Trois constats motivent le déport du rendu hors du chat :

1. **LM Studio ne rend pas le HTML interactif dans les sorties d'outils.** La surface chat reste markdown. Toute interactivité (animations, audio, exécution JS) doit vivre ailleurs.
2. **L'élève doit pouvoir réviser sans LLM dans la boucle.** Un appel d'outil par carte (et un appel LLM derrière chaque appel d'outil) consomme des tokens et ralentit la session. La révision est une activité *répétitive et fluide*, pas conversationnelle.
3. **Les templates HTML/JS sont une matière première réutilisable.** Un template "vocabulaire avec audio" bien fait sert pour l'anglais, l'allemand, l'espagnol — et peut être partagé entre familles, comme Anki distribue ses "note types".

Le périmètre de Q6 est donc :

- **Pattern d'exécution** : où vit le rendu, comment il est lancé et arrêté.
- **API serveur ↔ client** : protocole, formats, sécurité.
- **Système de templates** : format, librairie embarquée, surcharge.
- **UX cible** : raccourcis, animations, mobile, accessibilité.

Les questions de runtime LM Studio (le serveur peut-il vraiment vivre ? le port peut-il rester ouvert entre conversations ?) sont traitées dans [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md). Ce livrable assume que le pattern est viable et se concentre sur le quoi.

---

## 2. Décisions d'architecture

### 2.1 Pattern : serveur HTTP local ad hoc

**Décision** : un outil `revise_open_session` démarre un `http.createServer()` Node natif sur `127.0.0.1` à un port libre. Le navigateur est ouvert via `child_process.exec('open URL')` ou `xdg-open URL`. Le serveur sert : (a) la SPA elle-même (HTML/CSS/JS), (b) une API JSON pour les opérations de session, (c) les templates et les assets statiques.

**Alternatives écartées** :

- *Fichier HTML statique + File System Access API* — Chrome/Edge only, prompt de permission par session, modèle d'autorité partagée sur `state.json` (la SPA et le plugin écrivent tous les deux). Rejeté : trop fragile pour un usage famille avec multiples navigateurs/appareils.
- *Application native Electron embarquée* — surdimensionné pour une SPA de 200 lignes, doublerait la complexité du plugin. Rejeté.
- *Sortie HTML statique générée + ouverte par `open`* — pas d'interactivité de session (les notes ne reviennent pas au plugin sans serveur ou export manuel). Rejeté.

### 2.2 Cible navigateur : tous navigateurs modernes

**Décision** : Chrome ≥ 100, Firefox ≥ 100, Safari ≥ 16, Edge ≥ 100. Pas de dépendance à des API exotiques.

**Justification** : le pattern serveur localhost ne demande rien de plus que `fetch()` et JSON, qui sont universels. Limiter à Chrome/Edge serait une contrainte gratuite. Le seul moment où la cible matters est le choix des libs côté SPA — voir §6 sur la stack technique.

**Conséquence** : pas de Web Components avec custom elements legacy, pas de Shadow DOM v0, pas d'API File System Access. ES modules, `fetch`, `async/await`, `IntersectionObserver` — tout cela est sûr.

### 2.3 Templates : bibliothèque embarquée + override par deck

**Décision** : le plugin **embarque** 5 templates de référence (cf. §5). Un deck peut **surcharger** en plaçant un dossier `templates/` à sa racine, qui prend la priorité sur la bibliothèque embarquée. Les templates utilisateur peuvent contenir HTML, CSS, et JS arbitraires — c'est explicitement un point d'extension.

**Justification** :

- **Bibliothèque embarquée** : un parent qui démarre n'a rien à configurer. Les 5 templates couvrent ~90 % des cas pédagogiques (notion, cloze, vocab, formule, code).
- **Override par deck** : un parent expert (ou un partage communautaire) peut créer un template sur mesure (par exemple : "carte d'identification de plante" avec image cliquable). Pas besoin de modifier le plugin.

**Modèle inspiré d'Anki**. Anki est l'antécédent évident — voir `04_comparatif_srs.md`, section sur les templates Anki. Cinq différences délibérées avec Anki :

| Aspect | Anki | `revise` |
|--------|------|----------|
| Interpolation | `{{Field}}` (mustache-like) | Idem |
| Stockage | dans la base SQLite | Fichiers `.html`/`.css`/`.js` sur disque |
| Édition | dans l'app Anki | Dans l'éditeur de texte du parent |
| Sandboxing | webview/iframe | iframe HTML |
| Versioning | non | Champ `template_version` dans le manifeste de template |

---

## 3. Architecture détaillée

### 3.1 Vue d'ensemble

```
┌──────────────────────────────────────────────────────────────────┐
│                        LM Studio (chat)                          │
│                              ↑                                   │
│      tool result : "Session ouverte → http://localhost:48273"   │
│                              ↑                                   │
└──────────────────────────────│───────────────────────────────────┘
                               │
                               │
┌──────────────────────────────│───────────────────────────────────┐
│  Plugin revise (Node.js)     │                                   │
│  ┌───────────────────────────┴───────────────────────────────┐   │
│  │  toolsProvider                                            │   │
│  │  └─ revise_open_session(eleve, deck) → URL                │   │
│  │       │                                                   │   │
│  │       ├─ http.createServer() sur 127.0.0.1:PORT  ─────────┼───┐
│  │       ├─ child_process.exec('open ${URL}')                │   │
│  │       └─ retourne URL au LLM                              │   │
│  │                                                           │   │
│  │  ┌─────────────────────────────────────────────────────┐  │   │
│  │  │  Serveur HTTP                                       │  │   │
│  │  │  ├── GET /                       → app.html         │  │   │
│  │  │  ├── GET /static/{js,css}        → assets SPA       │  │   │
│  │  │  ├── GET /templates/{name}/*     → fichiers tpl     │  │   │
│  │  │  ├── GET /api/session            → métadonnées      │  │   │
│  │  │  ├── GET /api/cards/next         → carte due        │  │   │
│  │  │  ├── POST /api/cards/:id/grade   → écrit state.json │  │   │
│  │  │  ├── POST /api/session/end       → ferme + résumé   │  │   │
│  │  │  └── POST /api/session/keepalive → ping             │  │   │
│  │  └─────────────────────────────────────────────────────┘  │   │
│  └───────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────┘
                                                                  │
                                                                  │
┌─────────────────────────────────────────────────────────────────▼┐
│  Navigateur (Chrome/Firefox/Safari/Edge)                         │
│                                                                  │
│  ┌──────────────────────────────────────────────────────────┐    │
│  │  SPA — index.html + app.js + app.css                     │    │
│  │                                                          │    │
│  │  ┌──────────────────────────────────────────────────┐    │    │
│  │  │ Iframe sandbox (rendered card)                   │    │    │
│  │  │                                                  │    │    │
│  │  │   Template appliqué : {field} → valeur           │    │    │
│  │  │   CSS du template                                │    │    │
│  │  │   JS du template (animations, audio, MathJax…)  │    │    │
│  │  └──────────────────────────────────────────────────┘    │    │
│  │                                                          │    │
│  │  Boutons grade : Again / Hard / Good / Easy              │    │
│  │  Raccourcis : Espace flip, 1/2/3/4 grade                 │    │
│  └──────────────────────────────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────┘
```

### 3.2 Cycle de vie d'une session

| Étape | Acteur | Action |
|-------|--------|--------|
| 1 | Élève (chat) | « Je veux réviser les maths » |
| 2 | LLM | Appelle `revise_open_session(eleve='alice', deck='maths-3e')` |
| 3 | Plugin | Sélectionne port libre (heuristique : 48000-65000), démarre serveur HTTP |
| 4 | Plugin | Charge `state.json` du deck, calcule la liste des cartes dues |
| 5 | Plugin | Lance `open http://localhost:PORT` |
| 6 | Plugin → LLM | Retourne `{ url, port, due_count, deck_title }` |
| 7 | LLM → élève | « Session ouverte dans ton navigateur. 12 cartes à réviser. » |
| 8 | Navigateur | Charge `/`, parse SPA |
| 9 | SPA | `GET /api/session` → métadonnées |
| 10 | SPA | `GET /api/cards/next` → carte 1 |
| 11 | SPA | Render carte dans iframe avec le template approprié |
| 12 | Élève | Réfléchit, appuie Espace → recto bascule en verso |
| 13 | Élève | Note la carte (`Good`) → SPA `POST /api/cards/{id}/grade` |
| 14 | Plugin | Met à jour `state.json` (algo SM-2 — cf. `02_sm2_spec.md`) |
| 15 | Plugin → SPA | Retourne `{ next_card | session_complete }` |
| 16 | … | Boucle 11-15 jusqu'à plus de cartes dues |
| 17 | SPA | `POST /api/session/end` |
| 18 | Plugin | Écrit `sessions.log`, ferme le serveur, log « Session fermée » |
| 19 | SPA | Affiche écran de fin (résumé + bouton « Fermer l'onglet ») |

**Cas dégénérés** :

- **L'élève ferme l'onglet sans fin de session** : le serveur reste actif. Heartbeat `POST /api/session/keepalive` envoyé toutes les 30 s par la SPA ; si pas de heartbeat pendant 5 min, le serveur s'auto-éteint et écrit `sessions.log` avec marqueur `aborted`.
- **L'élève rafraîchit la page** : le serveur tient encore ; la SPA re-`GET /api/session`, reprend là où elle en était (la carte courante n'est pas perdue tant qu'elle n'a pas été *gradée*).
- **Le plugin est rechargé pendant la session** (`lms dev` qui rebuild) : le serveur meurt avec le process. La SPA reçoit des erreurs de fetch. Affichage : « La session a été interrompue. » avec bouton de relance.

### 3.3 API HTTP serveur ↔ SPA

Toutes les routes répondent en JSON `application/json; charset=utf-8`. Erreurs renvoyées au format `{ "error": { "code": "...", "message": "..." } }`.

#### `GET /api/session`

Métadonnées de la session courante.

```json
{
  "eleve": "alice",
  "deck": "maths-3e",
  "deck_title": "Mathématiques — 3ᵉ",
  "due_count": 12,
  "new_count": 4,
  "review_count": 8,
  "started_at": "2026-05-05T14:32:00+02:00"
}
```

#### `GET /api/cards/next`

Renvoie la prochaine carte due (ou `session_complete: true`).

```json
{
  "card": {
    "id": "8f3a2b",
    "template": "basic",
    "fields": {
      "front": "Énoncer le théorème de Pythagore.",
      "back": "Dans un triangle rectangle, $a^2 + b^2 = c^2$ où $c$ est l'hypoténuse."
    },
    "tags": ["géométrie", "théorème"],
    "metadata": {
      "phase": "review",
      "lapses": 0,
      "ease": 2.5
    }
  },
  "remaining": 11
}
```

Si plus de cartes dues : `{ "session_complete": true, "summary": { ... } }`.

#### `POST /api/cards/:id/grade`

Body : `{ "quality": "again" | "hard" | "good" | "easy", "time_ms": 4200 }`.

Plugin met à jour `state.json` et `sessions.log`. Réponse : la carte suivante (même format que `/api/cards/next`) ou `session_complete`.

#### `POST /api/session/keepalive`

Body : `{}`. Renvoie `{ "ok": true }`. Le plugin met à jour le timestamp d'activité.

#### `POST /api/session/end`

Body : `{}`. Plugin ferme proprement, écrit le résumé. Réponse :

```json
{
  "summary": {
    "cards_reviewed": 12,
    "again": 1,
    "hard": 2,
    "good": 7,
    "easy": 2,
    "duration_ms": 312000,
    "next_due_in_minutes": 1440
  }
}
```

Après réponse, le serveur initie son `close()`.

#### `GET /templates/:name/*`

Serveur statique pour les fichiers de templates : `front.html`, `back.html`, `style.css`, `script.js`, `template.json`.

### 3.4 Format des templates

Un template est un dossier avec une structure normalisée :

```
templates/basic/
├── template.json     # manifeste
├── front.html        # template HTML pour le recto
├── back.html         # template HTML pour le verso
├── style.css         # styles spécifiques au template
├── script.js         # JS optionnel (init, animations, audio…)
└── README.md         # documentation à destination des parents
```

**`template.json`** (manifeste) :

```json
{
  "name": "basic",
  "version": "1.0.0",
  "title": "Carte basique",
  "description": "Carte recto/verso simple, sans interactivité.",
  "author": "revise core team",
  "license": "MIT",
  "fields": [
    { "name": "front", "type": "markdown", "required": true, "label": "Recto" },
    { "name": "back",  "type": "markdown", "required": true, "label": "Verso" }
  ],
  "schema_version": 1
}
```

**`front.html`** (template d'interpolation) :

```html
<div class="card-front">
  {{front}}
</div>
```

**`back.html`** :

```html
<div class="card-front">
  {{front}}
</div>
<hr>
<div class="card-back">
  {{back}}
</div>
```

L'interpolation `{{nom}}` est résolue par la SPA : si `field.type === "markdown"`, la valeur est rendue par `marked` (ou `markdown-it`) avant injection. Si `field.type === "html"`, brutalement injectée. Si `field.type === "text"`, escapée.

**Pourquoi rendre le markdown côté SPA et pas côté plugin ?** Pour que le template puisse appliquer son propre rendu si nécessaire (par exemple, le template `formula` peut vouloir traiter les délimiteurs `$$...$$` avec MathJax avant rendu markdown).

### 3.5 Structure de la SPA

Pas de framework lourd (pas de React, pas de Vue). Vanilla JS modulaire — la SPA fait < 1000 lignes.

```
src/web/
├── index.html        # squelette
├── app.css           # styles SPA (hors templates)
├── app.js            # entry point, gestion d'état session
├── api.js            # client HTTP wrappers
├── card-renderer.js  # interpolation template + iframe sandbox
├── keyboard.js       # raccourcis clavier
├── mobile.js         # gestes tactiles
└── lib/              # libs externes vendorisées
    ├── marked.min.js
    ├── mathjax/      # bundle minimal
    └── prism/        # bundle minimal
```

État SPA stocké dans une simple closure dans `app.js` :

```javascript
const state = {
  session: null,        // métadonnées GET /api/session
  currentCard: null,    // carte affichée
  flipped: false,       // recto ou verso visible
  startedAt: null,      // timestamp début de carte
  remaining: 0,         // cartes restantes
  ended: false
};
```

Pas de routeur, pas de gestion d'historique navigateur (la SPA est mono-page). En cas de back/forward, c'est ignoré.

---

## 4. Sandbox des templates

Chaque carte est rendue **dans un iframe** (sans `srcdoc` brut, mais via blob URL ou `srcdoc` selon ce qui marche le mieux cross-browser). Avantages :

- **Isolation CSS** : le CSS d'un template ne fuit pas dans la SPA.
- **Isolation JS** : le JS d'un template ne peut pas réécrire la SPA ou ses boutons de grade.
- **Sandbox attribut** : `<iframe sandbox="allow-scripts allow-same-origin">` permet le JS mais limite les capacités (pas de top-level navigation, pas de popups, pas de plugins).

**Communication SPA ↔ iframe** : `postMessage`. Le template peut signaler des événements (par exemple, "l'élève a cliqué sur 'Show answer' dans la carte" → SPA bascule en verso).

**Limites** : un template malicieux pourrait essayer d'envoyer des `fetch()` vers d'autres origines pour exfiltrer des données. Mitigation par CSP au niveau du serveur :

```
Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-src 'self'
```

`connect-src 'self'` interdit les requêtes vers des domaines externes. Note : `'unsafe-inline'` pour scripts est nécessaire pour les templates user-defined ; ce n'est pas un risque tant que les templates sont locaux à la machine.

---

## 5. Bibliothèque de templates v1

### 5.1 `basic` — Carte basique

- **Cas d'usage** : notion à mémoriser, définition, théorème énoncé.
- **Champs** : `front` (markdown), `back` (markdown).
- **JS** : aucun.
- **CSS** : typographie simple, séparateur entre front et back côté verso.

### 5.2 `cloze` — Texte à trous

- **Cas d'usage** : phrase à compléter, identité à trouver, date à mémoriser.
- **Champs** : `text` (markdown avec syntaxe `{{c1::mot caché}}{{c2::autre}}`).
- **JS** : remplace les `{{cN::...}}` par `[ ... ]` côté recto, par les valeurs en surbrillance côté verso.
- **CSS** : surbrillance jaune sur les mots révélés.

Exemple : `{{c1::Paris}} est la capitale de la {{c2::France}}.` → 2 cartes dérivées (révéler c1 ou c2).

### 5.3 `vocab` — Vocabulaire avec audio

- **Cas d'usage** : LV1/LV2, vocabulaire technique.
- **Champs** : `term` (texte), `translation` (texte), `language` (code BCP-47), `example_sentence` (markdown optionnel).
- **JS** : bouton audio TTS via `speechSynthesis` (Web Speech API native — disponible Chrome/Firefox/Safari/Edge).
- **CSS** : layout deux colonnes (terme | traduction), bouton play stylisé.

### 5.4 `formula` — Formule mathématique

- **Cas d'usage** : maths, physique, chimie.
- **Champs** : `prompt` (markdown), `formula` (LaTeX), `derivation` (markdown optionnel pour le verso).
- **JS** : initialise MathJax sur le contenu chargé.
- **CSS** : centrage de la formule, taille de police agrandie pour les formules.

### 5.5 `code` — Snippet de code

- **Cas d'usage** : NSI, programmation, configuration shell.
- **Champs** : `prompt` (markdown), `code` (texte), `language` (string : python, js, bash…), `expected_output` (texte optionnel), `explanation` (markdown).
- **JS** : applique Prism.js avec le langage donné. Optionnel : champ "tape ta réponse" avec comparaison textuelle (sans exécution — l'exécution viendrait via composition avec `js-code-sandbox` en M9+).
- **CSS** : police monospace, fond sombre pour le bloc de code.

---

## 6. Stack technique côté SPA

**Côté serveur (plugin Node.js)** :

- `http` natif (pas d'Express, pour minimiser les dépendances). Le routage interne est trivial — quelques `if`/`switch` sur `req.method` et `req.url`.
- Pas de framework ; les contraintes sont faibles (1 client à la fois, requêtes simples).
- Si plus de complexité s'impose en M3+, considération d'`express` (ajout de ~200 KB acceptable).

**Côté client (navigateur)** :

- Vanilla JS ES2021. Pas de bundler nécessaire — fichiers servis directement.
- `marked` pour le rendu markdown (~30 KB minified).
- `MathJax` ou `KaTeX` pour les formules (KaTeX plus léger, MathJax plus complet — décision en M2).
- `Prism.js` pour la coloration de code (langages bundle minimal).
- Web Speech API native pour TTS (pas de lib).

**Pas de** :

- Framework JS (React/Vue/Svelte) — la SPA est trop simple.
- TypeScript côté SPA — vanilla JS sera lisible et debuggable. Le plugin Node lui reste TypeScript comme les autres.
- Service Worker / PWA — pas nécessaire pour v1.

---

## 7. UX cible

### 7.1 Raccourcis clavier

| Touche | Action |
|--------|--------|
| `Espace` | Flip recto ↔ verso |
| `Enter` | Idem |
| `1` | Grade : Again |
| `2` | Grade : Hard |
| `3` | Grade : Good |
| `4` | Grade : Easy |
| `?` | Affiche l'aide |
| `Escape` | Pause session |

Les raccourcis ne sont actifs que sur le recto/verso. Pas de chiffres avant le verso (on ne peut grader une carte qu'après avoir vu la réponse).

### 7.2 Mobile

- Tap sur la carte → flip.
- Swipe gauche → Again, swipe droit → Good, swipe haut → Easy, swipe bas → Hard. (Configurable.)
- Boutons grade visibles en bas de l'écran (ne pas obliger les gestes — accessibilité).
- Layout responsive : `meta viewport`, breakpoint à 600 px.

### 7.3 Animations

- Flip de carte : transformation CSS 3D (`transform: rotateY(180deg)`), durée 250 ms.
- Carte suivante : fondu rapide (100 ms) plutôt que de claquer.
- Feedback de grade : flash discret de couleur (rouge again, orange hard, vert good, bleu easy).

### 7.4 Accessibilité

- Tous les boutons ont des labels `aria-label`.
- Contraste WCAG AA minimum.
- Mode sombre auto via `prefers-color-scheme`.
- Pas d'animations forcées si `prefers-reduced-motion`.

### 7.5 Écran de fin de session

```
✓ Session terminée

12 cartes révisées en 5 min 12 s
   3 you missed (Again)
   2 hard
   5 good
   2 easy

Prochaine session due dans : 1 jour

[ Fermer l'onglet ] [ Voir mes statistiques ]
```

---

## 8. Sécurité

| Surface | Risque | Mitigation |
|---------|--------|------------|
| Serveur sur localhost | Autre app sur la même machine accède aux cartes | Bind sur `127.0.0.1` strict, port aléatoire. Pas d'authentification (suffisant pour usage local). Si menace réelle : token de session (URL contient `?t=randomtoken`) vérifié à chaque requête. |
| Templates user-defined avec JS | XSS / exfiltration | CSP `connect-src 'self'`. Iframe sandbox. Pas d'accès `parent` ni `top`. |
| Téléchargement de templates externes (M9+) | Injection malicieuse | Validation au chargement : pas de `<script src="https://...">` sauf domaines liste blanche. |
| `state.json` corruption | Session foireuse → perte d'historique | Écritures atomiques (write to `.tmp`, rename), lock file pendant la session pour éviter qu'un autre process LM Studio touche au fichier. |
| Port number guessing | Découverte du serveur | Port aléatoire dans 48000-65000 (≈ 17 000 ports) + token URL. Brute force impossible en local pour une session courte. |

### 8.1 Token de session (recommandation)

Au lancement, le plugin génère un token aléatoire (24 chars). L'URL ouverte est `http://localhost:PORT/?t=TOKEN`. La SPA stocke le token et l'envoie sur chaque requête (header `X-Session-Token`). Le serveur refuse les requêtes sans token valide.

Cela protège contre le scénario où un script tiers sur la machine essaie de découvrir le serveur et de voler les cartes.

---

## 9. Performance

| Métrique | Cible |
|----------|-------|
| Temps de démarrage du serveur | < 100 ms |
| Time to first card displayed | < 500 ms (depuis `open` browser) |
| Latence d'un grade (POST → carte suivante affichée) | < 50 ms |
| Taille de la SPA (HTML+JS+CSS+libs) | < 500 KB |
| Mémoire serveur Node.js | < 50 MB |

Stratégies :

- **Préchargement de la carte suivante** : pendant que l'élève réfléchit, la SPA fetch silencieusement la carte +1. Si le grade arrive, l'affichage est instantané.
- **Cache des templates** : `front.html`, `back.html`, `style.css`, `script.js` sont fetch une fois par type, mis en cache dans la SPA.
- **Headers `Cache-Control`** sur les routes `/static/*` et `/templates/*` (immutables tant que le serveur tourne).

---

## 10. Limitations et décisions ouvertes

| # | Limitation | Décision |
|---|------------|----------|
| L1 | Pas de synchronisation entre appareils | Hors périmètre. `rsync` manuel pour v1, sync iCloud/Drive si l'utilisateur veut. M15+ pour solution intégrée. |
| L2 | Pas de mode hors ligne (le plugin doit tourner) | Déféré : pattern B (HTML statique exporté + FSA) en M9+ pour mobilité. |
| L3 | Pas de support tablette tactile sans clavier physique | Mobile-first dans la v1 atténue ; touche dédiée pour l'aide ; gestes documentés. |
| L4 | Templates user-defined sans IDE intégré | Le parent édite à la main dans VS Code / Obsidian. Documentation précise dans le README. M11+ pourrait apporter un éditeur visuel. |
| L5 | Pas de partage de decks/templates entre utilisateurs | Hors périmètre v1. M14+ : un format `.revisedeck` zip standardisé pour le partage. |
| L6 | Le plugin actif consomme RAM même hors session | Acceptable pour v1. Considérer un mode "veille" qui décharge `state.json` après 30 min. |
| L7 | Une seule session active à la fois | Limite implicite : un seul élève révise via LM Studio à un instant donné. Multi-session n'est pas un cas d'usage cible (le parent / autre enfant peut juste utiliser un autre navigateur). |

---

## 11. Implications pour le plugin

### 11.1 Outils à exposer (mise à jour de M2 et nouveaux pour ce livrable)

| Outil | Phase | Description |
|-------|-------|-------------|
| `revise_open_session` | **Nouveau, M2.5** | Démarre serveur + ouvre navigateur. Retourne URL et stats. |
| `revise_close_session` | Nouveau, M2.5 | Force la fermeture du serveur (cas où l'élève a oublié de fermer). |
| `revise_session_status` | Nouveau, M2.5 | Indique si une session est en cours, depuis quand, combien de cartes restent. |
| `revise_grade` | **Modifié** | Ne devient plus l'outil principal d'usage. Conservé comme fallback CLI / debug, mais l'usage normal passe par la SPA. |
| `revise_start_session` | **Renommé** | → `revise_session_summary` (résumé après une session). |

Mise à jour de [`05_milestones.md`](05_milestones.md) : intercaler **M2.5 — Web app de révision** entre M2 et M3, avec :

- Implémentation du serveur HTTP local.
- Implémentation de la SPA (vanilla JS).
- 5 templates de référence livrés.
- Tests E2E navigateurs (Chrome, Firefox, Safari).
- Documentation utilisateur.

Effort estimé : **5-7 jours-personne** pour M2.5 (premier passage), à recalibrer.

### 11.2 Dépendances Node ajoutées

Aucune nouvelle dépendance npm — `http` est natif. Bonne nouvelle pour le workflow no-npm sur Mac (cf. `dev_environment.md`) : on n'a pas à mettre à jour `node_modules`.

Si on adopte plus tard `express` ou `fastify` pour faciliter le routage en M5+ (annales), c'est une décision séparée.

### 11.3 Nouvelle structure du plugin

```
my-plugins/revise/
├── manifest.json
├── package.json
├── tsconfig.json
└── src/
    ├── index.ts
    ├── configSchematics.ts
    ├── toolsProvider.ts
    ├── cardsFile.ts          # parser/sérialiseur cards.md
    ├── stateFile.ts          # state.json
    ├── srs.ts                # SM-2
    ├── server/               # NOUVEAU
    │   ├── server.ts         # http.createServer + routing
    │   ├── routes/           # handlers par endpoint
    │   └── port.ts           # sélection de port libre
    ├── web/                  # NOUVEAU — SPA
    │   ├── index.html
    │   ├── app.js
    │   ├── app.css
    │   ├── api.js
    │   ├── card-renderer.js
    │   ├── keyboard.js
    │   ├── mobile.js
    │   └── lib/
    └── templates/            # NOUVEAU — bibliothèque embarquée
        ├── basic/
        ├── cloze/
        ├── vocab/
        ├── formula/
        └── code/
```

À la build, `src/web/` et `src/templates/` sont copiés tels quels dans `dist/` (esbuild gère les fichiers JS, copie statique pour HTML/CSS/templates).

### 11.4 Tests à prévoir

| Test | Phase | Outil |
|------|-------|-------|
| Démarrage serveur sur port libre | M2.5 | unit |
| Routes API : codes de retour, JSON conforme | M2.5 | unit |
| Cycle complet de session (démarrage → 5 grades → end) | M2.5 | integration (pas de browser réel) |
| Templates : interpolation correcte des champs | M2.5 | unit |
| Sandboxing iframe : pas d'accès parent | M2.5 | E2E (Playwright) |
| Raccourcis clavier | M2.5 | E2E (Playwright) |
| Mobile gestures | M2.5 | E2E (Playwright avec émulation tactile) |
| Compat Firefox/Safari | M2.5 | E2E manuel |

### 11.5 Décisions ouvertes à confirmer en implémentation

1. **MathJax vs KaTeX** : KaTeX plus léger (~250 KB vs MathJax ~5 MB) mais moins complet. Pour le périmètre lycée, KaTeX suffit. Décision : KaTeX en v1.
2. **Token de session** : à mettre dès v1 ou différer ? Recommandation : dès v1 (faible coût, sécurité significative).
3. **Format d'export de session** (pour analyse offline post-session) : JSON dans `sessions/<date>.json` ? CSV ? Décision en M7 (analyses personnalisées).
4. **Heartbeat** : 30 s ou autre ? Décision en M2.5 après tests réels.
5. **Sandbox `allow-scripts allow-same-origin`** : `allow-same-origin` est requis pour que les templates puissent fetch `/static/lib/...` ? À tester. Si problème, vendoriser les libs **dans** chaque template.

---

## 12. Liens et références

- [`00_methodologie.md`](00_methodologie.md) — méthodologie de la phase de recherche.
- [`02_sm2_spec.md`](02_sm2_spec.md) — algorithme appelé sur `POST /api/cards/:id/grade`.
- [`03_cards_md_schema.md`](03_cards_md_schema.md) — source de vérité côté données ; ce livrable est la couche de présentation au-dessus.
- [`04_comparatif_srs.md`](04_comparatif_srs.md) — système de templates Anki, source d'inspiration.
- [`05_milestones.md`](05_milestones.md) — à amender pour intégrer M2.5.
- [`07_lmstudio_runtime.md`](07_lmstudio_runtime.md) — vérification que le pattern serveur ad hoc est bien viable sur le runtime LM Studio.
- `../../research/js-code-sandbox.md` — précédent prouvant le pattern subprocess + spawn.
