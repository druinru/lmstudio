# 02 — Spécification SM-2

## Résumé exécutif

L'algorithme **SM-2** est l'algorithme de répétition espacée publié par Piotr Woźniak en 1987 dans le cadre de la première version informatique de SuperMemo, et formalisé dans son article de 1990 *Optimization of learning* hébergé sur supermemo.com. Il est l'un des algorithmes SRS les plus simples et les plus largement réimplémentés (Anki, Mnemosyne, Mochi, RemNote en variantes), à juste titre : il tient en une vingtaine de lignes de pseudocode, ne dépend que de trois variables d'état par carte (`EF`, `n`, `I`) et d'un input utilisateur sur une échelle de qualité 0-5. Pour la v1 du plugin `revise`, SM-2 est retenu de préférence à FSRS (l'algorithme à modèle d'oubli intégré à Anki en 2023) parce qu'il est implémentable sans dépendance externe, déterministe, lisible par un humain dans `state.json`, et déjà éprouvé sur des décennies d'usage. Ce document fixe les variables, formules, bornes, défauts, et le schéma JSON exact pour `state.json` ; il documente aussi la frontière SM-2 ↔ FSRS et la stratégie de migration future. Le lecteur cible est un développeur reprenant l'implémentation : toutes les décisions d'ingénierie (bornes, défauts, format) sont explicites.

## 1. Origine et statut

**Auteur** : Piotr A. Woźniak, étudiant à l'Université technique de Poznań en Pologne, qui a conçu en 1985-1987 une méthode manuelle de répétition espacée (SM-0, sur fiches papier) puis en 1987 une première implémentation informatique baptisée SuperMemo 1.0. L'algorithme inclus dans SuperMemo 1.0 à 3.0 est désigné rétrospectivement **SM-2**.

**Article de référence** : Woźniak, P.A. (1990). *Optimization of learning* (et le mémoire associé *Application of a computer to improve the results obtained in working with the SuperMemo method*), publiés sur le site supermemo.com. URL : <https://www.supermemo.com/en/blog/application-of-a-computer-to-improve-the-results-obtained-in-working-with-the-supermemo-method> [vérifié 2026-05-05].

**Statut de droits** : la spécification SM-2 a été publiée par son auteur et **largement réimplémentée** dans des logiciels libres (Anki sous AGPL, Mnemosyne sous GPL) sans contestation depuis ~30 ans. Wikipédia note : « SM-2 has proven most popular in other applications, and is used (in modified form) in Anki and Mnemosyne, among others » [vérifié 2026-05-05, <https://en.wikipedia.org/wiki/SuperMemo>]. Aucune licence formelle ne couvre l'algorithme lui-même, mais la doctrine constante est qu'un *algorithme* publié est non-brevetable en Europe et que la pratique de réimplémentation indépendante est non contestée par SuperMemo World. **Conclusion pratique** : SM-2 est traité comme étant dans le domaine public algorithmique pour l'usage du plugin.

**Pourquoi SM-2 et pas une autre version SuperMemo** :

| Algo | Année | Caractéristique | Pourquoi pas pour `revise` v1 |
|------|-------|-----------------|-------------------------------|
| SM-0 | 1985 | Système papier, intervalles fixes | Trop simpliste, pas de ré-évaluation par carte |
| **SM-2** | **1987** | **EF + intervalles, qualité 0-5** | **Retenu** |
| SM-5 | 1989 | Matrice d'optimisation OF (Optimum Factor) | Nécessite un calibrage statistique sur l'historique du user, propriétaire SuperMemo |
| SM-17 | 2016 | Modèle bi-composant de la mémoire (stabilité + retrievabilité) | Modèle complexe, calibrage par utilisateur, propriétaire |
| SM-18 | ~2019 | Évolution de SM-17 | Idem, propriétaire, peu documenté hors SuperMemo |

SM-2 a la propriété rare d'être à la fois **bien spécifié publiquement**, **simple à implémenter**, et **éprouvé** par des dizaines de millions d'utilisateurs Anki/Mnemosyne. Pour un plugin v1 dont l'auteur principal est un parent supervisant des révisions de lycéen, c'est le compromis pertinent.

## 2. Variables d'état d'une carte

| Variable | Type | Plage | Défaut (carte neuve) | Description |
|----------|------|-------|----------------------|-------------|
| `n` | entier | ≥ 0 | `0` | Numéro de répétition réussie consécutive. `0` = jamais vue ou en lapse. Incrémenté seulement si `q ≥ 3`. |
| `EF` | flottant | `[1.3, +∞)` en théorie, en pratique `[1.3, ~2.8]` | `2.5` | Easiness Factor. Multiplicateur d'intervalle. Borne basse stricte à `1.3`. Pas de borne haute formelle dans SM-2, mais saturation naturelle autour de 2.7-2.8. |
| `I` | entier (jours) | ≥ 1 | `0` (pas encore planifié) ou `1` après première réussite | Intervalle courant en jours jusqu'à la prochaine répétition. |
| `due` | date ISO 8601 | — | date du jour pour une carte neuve | Date à laquelle la carte est due. Calculée comme `last_review + I`. |
| `last_review` | date ISO 8601 ou null | — | `null` | Dernière date de révision. |
| `lapses` | entier | ≥ 0 | `0` | Nombre cumulé de fois où la carte a été ratée (`q < 3`). Métrique de suivi, n'entre pas dans le calcul SM-2. |
| `reps` | entier | ≥ 0 | `0` | Nombre cumulé de répétitions toutes qualités confondues. Métrique de suivi. |

**Notes d'implémentation** :

- `n` et `reps` sont distincts : `reps` compte toutes les sessions, `n` compte uniquement les répétitions réussies consécutives depuis le dernier lapse.
- `EF` est stocké en flottant. Recommandation : 4 décimales (`2.5000`), suffisant pour reproduire le calcul sans dérive observable.
- Les dates sont stockées en ISO 8601 date (`YYYY-MM-DD`) ; pas de timezone (la révision quotidienne est une notion calendaire locale, le risque de drift entre fuseau du LLM et de l'utilisateur est éliminé).

## 3. Échelle de qualité

### 3.1 Échelle originale 0-5 de Woźniak

L'échelle originale, reproduite verbatim depuis l'article de 1990 [vérifié 2026-05-05] :

| Note | Sens |
|------|------|
| **5** | Perfect response — réponse parfaite, immédiate. |
| **4** | Correct response after a hesitation — correct mais avec hésitation. |
| **3** | Correct response with serious difficulty — correct mais avec difficulté sérieuse, à la limite de l'échec. |
| **2** | Incorrect response; the correct one seemed easy to recall — échec, mais en voyant la réponse on se dit qu'on aurait dû savoir. |
| **1** | Incorrect response; the correct one remembered — échec, on se souvient de la réponse en la voyant. |
| **0** | Complete blackout — échec total, aucune trace. |

**Frontière critique** : `q ≥ 3` = succès (intervalle prolongé), `q < 3` = lapse (réinitialisation). Cette distinction est centrale et conditionne deux branches très différentes du pseudocode (cf. §4).

### 3.2 Mapping vers les boutons Anki (Again/Hard/Good/Easy)

Anki utilise une échelle à 4 boutons depuis Anki 2.0, mappée en interne sur des qualités numériques. Le mapping de référence retenu pour le plugin `revise` :

| Bouton (FR/EN) | Quality SM-2 | Sens utilisateur |
|----------------|--------------|------------------|
| **Encore / Again** | `q = 1` | Échec, je n'ai pas su répondre. |
| **Difficile / Hard** | `q = 3` | J'ai su, mais c'était dur. |
| **Bien / Good** | `q = 4` | J'ai su sans souci. |
| **Facile / Easy** | `q = 5` | Trop facile, espacer plus vite. |

**Justification** : 4 boutons, pas 6. L'échelle 0-5 de Woźniak demande à l'utilisateur de discriminer entre 6 niveaux de performance, ce qui est cognitivement coûteux et empiriquement peu fiable. Anki et Mochi se sont alignés sur 4 boutons et c'est la convention de l'industrie SRS. La conversion ci-dessus est celle utilisée par défaut par Anki SM-2 [connaissance pré-cutoff, à vérifier précisément].

**Notes** :

- `q = 0` et `q = 2` ne sont pas exposés à l'utilisateur. Ce sont des valeurs internes possibles pour une éventuelle future intégration vocale ou test à choix multiple.
- Le bouton **Hard** à `q = 3` est délicat : `q = 3` provoque un succès SM-2 strict (intervalle prolongé), mais avec une pénalité forte sur EF (-0.14 par rapport à `q = 4`). Anki ajoute en plus un multiplicateur `< 1` sur l'intervalle pour Hard (~1.2 au lieu de EF). Le plugin `revise` retient cette nuance : un *Hard interval multiplier* paramétrable, défaut `1.2`, appliqué à la place de `EF` quand `q = 3` et `n ≥ 2`.

## 4. Algorithme de mise à jour

### 4.1 Pseudocode complet

```text
function review(card, q, hard_factor=1.2):
    # Entrée : card = {n, EF, I, last_review, lapses, reps}
    #         q ∈ {1, 3, 4, 5} (mapping Anki 4 boutons)
    # Sortie : card mis à jour avec nouvelle date due

    card.reps += 1

    if q < 3:
        # ========== LAPSE ==========
        card.n = 0
        card.I = 1                  # carte revient demain
        card.lapses += 1
        # EF est mis à jour normalement (la formule pénalise déjà q < 3)
    else:
        # ========== SUCCÈS ==========
        if card.n == 0:
            card.I = 1
        elif card.n == 1:
            card.I = 6
        else:
            if q == 3:
                # Hard : multiplicateur réduit
                card.I = round(card.I * hard_factor)
            else:
                card.I = round(card.I * card.EF)
        card.n += 1

    # ========== MISE À JOUR EF (toutes branches) ==========
    card.EF = card.EF + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))
    if card.EF < 1.3:
        card.EF = 1.3

    # Garde-fou borne haute (optionnel, par sécurité)
    if card.EF > 3.0:
        card.EF = 3.0

    # ========== PLANIFICATION ==========
    card.last_review = today()
    card.due = today() + card.I days

    return card
```

### 4.2 Cas particuliers

**`n = 0` (carte neuve ou en lapse)** : l'intervalle est forcé à 1 jour, sans multiplication par EF. Première étape de la phase d'apprentissage.

**`n = 1` (deuxième vue)** : l'intervalle est forcé à 6 jours, sans multiplication par EF. Cette valeur de 6 est une constante issue de l'article de Woźniak ; elle représente l'intervalle empiriquement optimal pour la deuxième révision réussie.

**Lapse (`q < 3`)** : `n` est remis à 0 et `I` à 1. La carte recommence le cycle d'apprentissage. **L'EF est néanmoins mis à jour** par la formule (qui le pénalise puisque `q < 3`). Note : certaines variantes (Anki "v3 scheduler") gardent l'EF inchangé sur lapse pour éviter une double pénalité ; le plugin retient la formule SM-2 stricte par défaut, configurable.

**Borne basse `EF = 1.3`** : valeur plancher fixée par Woźniak. En dessous, les intervalles se réduisent trop, la carte devient ingérable. C'est aussi un signal : une carte qui sature à `EF = 1.3` est probablement mal formulée et mérite réécriture humaine (le plugin peut l'exposer dans un rapport "leeches", à la manière d'Anki).

**Borne haute `EF = 3.0`** : non spécifiée par Woźniak. Le plugin l'ajoute par sécurité (intervalles très longs sont peu pertinents pour un examen à échéance fixe). Configurable.

**Intervalle minimum `I = 1`** : pas de carte due le jour même (sauf carte neuve introduite ce jour-ci). Empêche une boucle de répétition immédiate.

**Arrondi** : `round()` arrondi standard (banker's rounding ou half-up — peu importe vu l'échelle, mais documenter le choix : retenu `Math.round()` JavaScript = half-away-from-zero pour positifs).

### 4.3 Exemples de trajectoires

**Carte facile, toujours réussie avec `q = 4`** :

| Session | `q` | avant: `n, EF, I` | après: `n, EF, I` | due dans |
|---------|-----|-------------------|-------------------|----------|
| 1 | 4 | 0, 2.50, 0 | 1, 2.50, 1 | 1 j |
| 2 | 4 | 1, 2.50, 1 | 2, 2.50, 6 | 6 j |
| 3 | 4 | 2, 2.50, 6 | 3, 2.50, 15 | 15 j |
| 4 | 4 | 3, 2.50, 15 | 4, 2.50, 38 | 38 j |
| 5 | 4 | 4, 2.50, 38 | 5, 2.50, 95 | 95 j |

(EF inchangé : `0.1 - (5-4)*(0.08 + (5-4)*0.02) = 0.1 - 0.10 = 0`.)

**Carte facile, parfois `q = 5`** :

| Session | `q` | avant | après | due dans |
|---------|-----|-------|-------|----------|
| 1 | 5 | 0, 2.50, 0 | 1, 2.60, 1 | 1 j |
| 2 | 5 | 1, 2.60, 1 | 2, 2.70, 6 | 6 j |
| 3 | 5 | 2, 2.70, 6 | 3, 2.80, 16 | 16 j |
| 4 | 5 | 3, 2.80, 16 | 4, 2.90, 45 | 45 j |
| 5 | 5 | 4, 2.90, 45 | 5, 3.00 (cap), 131 | 131 j |

(EF augmente de 0.1 à chaque `q = 5`.)

**Carte difficile, lapses répétés** :

| Session | `q` | avant | après | due dans |
|---------|-----|-------|-------|----------|
| 1 | 4 | 0, 2.50, 0 | 1, 2.50, 1 | 1 j |
| 2 | 1 | 1, 2.50, 1 | 0, 2.00, 1 | 1 j (lapse, EF -0.5 puisque `0.1-(5-1)*(0.08+(5-1)*0.02)=0.1-0.64=-0.54`, capped to -0.5? non, formule appliquée tel quel → 1.96) |
| 3 | 3 | 0, 1.96, 1 | 1, 1.82, 1 | 1 j |
| 4 | 3 | 1, 1.82, 1 | 2, 1.68, 6 | 6 j |
| 5 | 1 | 2, 1.68, 6 | 0, 1.14→1.30, 1 | 1 j (cap min) |

Cette carte est un **leech** : EF saturé à 1.3, reps élevé, lapses ≥ 4. À signaler à l'utilisateur pour réécriture.

**Carte mixte (succès + Hard)** :

| Session | `q` | avant | après | due dans |
|---------|-----|-------|-------|----------|
| 1 | 4 | 0, 2.50, 0 | 1, 2.50, 1 | 1 j |
| 2 | 4 | 1, 2.50, 1 | 2, 2.50, 6 | 6 j |
| 3 | 3 | 2, 2.50, 6 | 3, 2.36, 7 | 7 j (`6*1.2=7.2→7`, EF -0.14) |
| 4 | 4 | 3, 2.36, 7 | 4, 2.36, 17 | 17 j (`7*2.36=16.5→17`) |
| 5 | 5 | 4, 2.36, 17 | 5, 2.46, 42 | 42 j |

## 5. Schéma JSON recommandé pour `state.json`

Le format ci-dessous est conçu pour : (1) lisibilité humaine, (2) round-trip propre avec `cards.md`, (3) extensibilité vers FSRS sans casser SM-2.

```json
{
  "schema_version": "1.0",
  "algorithm": "sm2",
  "deck": {
    "id": "math-terminale-spe-2026",
    "title": "Mathématiques Terminale spécialité 2026",
    "created": "2026-05-05",
    "last_session": "2026-05-05",
    "card_count": 247,
    "due_today": 12,
    "settings": {
      "ef_initial": 2.5,
      "ef_min": 1.3,
      "ef_max": 3.0,
      "interval_first_success": 1,
      "interval_second_success": 6,
      "hard_factor": 1.2,
      "lapse_resets_n": true,
      "lapse_resets_interval_to": 1
    }
  },
  "cards": {
    "card-id-001": {
      "n": 3,
      "ef": 2.5,
      "interval": 15,
      "due": "2026-05-20",
      "last_review": "2026-05-05",
      "reps": 3,
      "lapses": 0,
      "history": [
        {"date": "2026-04-22", "q": 4, "ef_after": 2.50, "interval_after": 1},
        {"date": "2026-04-23", "q": 4, "ef_after": 2.50, "interval_after": 6},
        {"date": "2026-04-29", "q": 4, "ef_after": 2.50, "interval_after": 15}
      ]
    },
    "card-id-002": {
      "n": 0,
      "ef": 1.96,
      "interval": 1,
      "due": "2026-05-06",
      "last_review": "2026-05-05",
      "reps": 2,
      "lapses": 1,
      "leech": false,
      "history": [
        {"date": "2026-05-04", "q": 4, "ef_after": 2.50, "interval_after": 1},
        {"date": "2026-05-05", "q": 1, "ef_after": 1.96, "interval_after": 1}
      ]
    }
  }
}
```

**Choix de design** :

- **`schema_version` au top-level** : permet une migration future sans deviner le format.
- **`algorithm: "sm2"` explicite** : prépare la coexistence avec `"fsrs"` éventuel (cf. §6 et §7.4).
- **`deck.settings` figé au moment de la création du deck** : si l'utilisateur change les défauts globaux après coup, les decks existants gardent leur configuration d'origine — déterminisme et reproductibilité.
- **`history` par carte** : optionnel mais fortement recommandé. Permet : (1) auditer le comportement de l'algorithme, (2) recalculer rétroactivement avec FSRS lors d'une migration, (3) afficher des courbes de progression.
- **`card-id-XXX`** : identifiant stable côté `cards.md` (slug ou hash du front), permet un round-trip propre quand l'utilisateur édite manuellement.
- **`leech: true|false`** : flag dérivé (calculé), mais persisté pour ne pas le recalculer à chaque session. Carte considérée leech si `lapses ≥ 8` (défaut Anki) ou `EF == ef_min` après 3 lapses consécutifs.

## 6. SM-2 vs FSRS

### 6.1 Qu'est-ce que FSRS

**FSRS** = *Free Spaced Repetition Scheduler*. Algorithme conçu par Jarrett Ye à partir de 2022, intégré officiellement dans Anki 23.10 (sortie ~octobre 2023) [connaissance pré-cutoff, à vérifier]. Devenu l'algorithme par défaut d'Anki à partir d'une version ultérieure (2024 ou 2025) [connaissance pré-cutoff, à vérifier — la doc Anki 2026 confirmera].

FSRS modélise explicitement la **probabilité de rappel** d'une carte au moment t comme une fonction de :

- **stabilité** `S` : durée pendant laquelle la mémoire reste >90% retrievable,
- **difficulté** `D` : composante intrinsèque de la carte,
- **temps écoulé** `t` depuis la dernière révision.

La formule classique est `R(t) = (1 + t/(9·S))^(-1)` ou variante équivalente, calibrée empiriquement sur 23 paramètres entraînés par optimisation sur l'historique de révision réel de l'utilisateur (gradient descent sur des centaines de milliers de revues).

### 6.2 Différences clés

| Critère | SM-2 | FSRS |
|---------|------|------|
| **Modèle** | Heuristique (multiplicateur EF) | Modèle d'oubli probabiliste à 3 paramètres par carte |
| **État par carte** | 3 nombres (n, EF, I) | 2 nombres (S, D) + historique |
| **Calibrage** | Aucun, constantes universelles | 19-23 paramètres entraînés sur l'historique du user |
| **Données requises** | Aucune | ≥ 1000 reviews idéalement pour le training |
| **Cible de rétention** | Implicite (~90%) | Paramétrable explicitement (`requested retention = 0.9` par défaut) |
| **Implémentation** | ~30 lignes | ~500 lignes + lib d'optimisation |
| **Licence** | Domaine public de fait | MIT (<https://github.com/open-spaced-repetition/fsrs4anki>) |
| **Maturité** | 1987-2026 = 39 ans d'usage | 2022-2026 = 4 ans, en évolution rapide |

### 6.3 Pourquoi nous restons sur SM-2 pour v1

1. **Pas d'historique** : un nouveau deck `revise` n'a pas 1000 reviews à donner à FSRS. Les paramètres seraient ceux du défaut, ce qui revient à un FSRS générique sans bénéfice par rapport à SM-2.
2. **Simplicité d'implémentation** : SM-2 ≈ 30 lignes, FSRS demande l'intégration d'une lib (`ts-fsrs` en JS, ~3000 LOC avec déps math) ou la réimplémentation des formules + optimizer.
3. **Lisibilité de `state.json`** : un parent qui ouvre `state.json` comprend `EF=2.5, n=3, I=15`. La même carte en FSRS expose `S=14.7, D=5.3, R(t=15)=0.89` — parlant pour un statisticien, opaque pour un parent.
4. **Déterminisme** : SM-2 est purement fonctionnel (input → output sans état caché). FSRS dépend du jeu de paramètres optimisé — le même historique peut donner deux scheduling différents selon l'optimizer.
5. **Échéance examen** : la cible utilisateur est un brevet/bac à date fixe, pas une rétention infinie. Pour ce cas d'usage, l'écart de performance SM-2 vs FSRS est marginal sur 3-6 mois de révision.

### 6.4 Quand passer à FSRS

Critères pour reconsidérer en v2+ :

- Volume d'usage suffisant : utilisateur cumulant > 5000 reviews sur ≥ 6 mois.
- Demande explicite remontée par les utilisateurs (parents/lycéens) sur la qualité du scheduling.
- Disponibilité d'une lib JS stable, légère et licence compatible. `ts-fsrs` (TypeScript port officiel) est candidate [connaissance pré-cutoff, vérifier maturité 2026].
- Apparition d'une norme d'export FSRS qui faciliterait le portage cross-outil.

## 7. Implications pour le plugin

### 7.1 Défauts à utiliser

| Paramètre | Valeur | Source |
|-----------|--------|--------|
| `ef_initial` | `2.5` | Woźniak 1990 |
| `ef_min` | `1.3` | Woźniak 1990 |
| `ef_max` | `3.0` | Garde-fou plugin (non spec'd Woźniak) |
| `interval_first_success` | `1` jour | Woźniak 1990 |
| `interval_second_success` | `6` jours | Woźniak 1990 |
| `hard_factor` | `1.2` | Convention Anki |
| `lapse_resets_n` | `true` | SM-2 strict |
| `lapse_resets_interval_to` | `1` jour | SM-2 strict |
| `leech_threshold_lapses` | `8` | Convention Anki |

### 7.2 Bornes à respecter

- `EF ∈ [1.3, 3.0]` — clamp aux deux extrémités après chaque update.
- `I ≥ 1` — pas d'intervalle nul.
- `n ≥ 0` — entier non signé.
- `q ∈ {1, 3, 4, 5}` côté UI (4 boutons), `q ∈ [0, 5]` côté API si une intégration vocale future passe par-là.

### 7.3 Champs obligatoires dans `state.json`

Pour chaque carte, **minimum** :

- `n` (int)
- `ef` (float)
- `interval` (int, jours)
- `due` (date ISO)
- `last_review` (date ISO ou null)
- `reps` (int)
- `lapses` (int)

`history` est fortement recommandé mais techniquement optionnel.

### 7.4 Migration future vers FSRS — comment garder la porte ouverte

Trois leviers à activer dès la v1 pour rendre une migration FSRS propre :

1. **`algorithm: "sm2"` explicite dans `state.json`** : un futur parser FSRS lira ce champ et saura qu'il doit migrer.
2. **Stocker `history` complet par carte** : l'historique de `(date, q)` est le seul input nécessaire pour fitter les paramètres FSRS. Ne pas le tronquer.
3. **Découpler scheduler et stockage** : le scheduler SM-2 doit être un module isolé (`src/scheduling/sm2.js`), avec une interface `next(card, q) → updated_card`. Un futur `sm2/fsrs.js` exposera la même interface.

**Procédure de migration FSRS-day** (esquisse pour v2) :

1. Lire `history[]` de chaque carte.
2. Concaténer en un dataset `(card_id, date, q)*`.
3. Appeler l'optimizer FSRS pour fitter les 19-23 paramètres globaux.
4. Pour chaque carte, calculer `(S, D)` à partir de `history[]` + paramètres.
5. Réécrire `state.json` avec `algorithm: "fsrs"` et le nouveau format par carte.
6. Conserver une copie `state.sm2.bak.json` pendant 90 jours.

---

**Références consultées** :

- Woźniak, P.A. (1990). *Application of a computer to improve the results obtained in working with the SuperMemo method*. <https://www.supermemo.com/en/blog/application-of-a-computer-to-improve-the-results-obtained-in-working-with-the-supermemo-method> [vérifié 2026-05-05]
- Wikipedia, *SuperMemo*. <https://en.wikipedia.org/wiki/SuperMemo> [vérifié 2026-05-05]
- Anki manual, *Deck Options* (FSRS context). <https://docs.ankiweb.net/deck-options.html> [à vérifier 2026-05-05]
- FSRS reference repo : <https://github.com/open-spaced-repetition/fsrs4anki> [connaissance pré-cutoff]
