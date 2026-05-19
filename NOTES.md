# Notes — LM Studio plugins, observations & patterns

Session du 2026-05-09. Construction de deux plugins UI-bridge
(`wait-input` et `ask-user`) qui ouvrent un formulaire dans le
navigateur et bloquent le tool call jusqu'à soumission.

Le but de la session était initialement de tester la **faisabilité
technique** d'un round-trip LLM ↔ navigateur via un tool LM Studio.
Plusieurs observations marquantes en ont émergé qu'on veut conserver
pour les autres plugins (notamment `revise`).

---

## 1. Plugins créés

### `wait-input/` — spike fixe

- Tool `wait_input` (sans paramètres).
- Pose **4 questions QCM lambda hardcodées** dans le module.
- Rôle : prouver que le pattern "tool synchrone qui ouvre une page +
  attend un POST + résout la promise" fonctionne dans LM Studio.
- État : ✅ validé bout-en-bout. Restera utile comme template ou
  démonstrateur.

### `ask-user/` — généralisation

- Tool `ask_user(question, options[], allow_free_response?)`.
- Le **LLM** fournit la question et les options ; le plugin se
  contente de la rendre + collecter la réponse.
- Une option supplémentaire "Autre — réponse libre" apparaît si
  `allow_free_response: true`, avec un `<textarea>` qui se révèle à
  la sélection.
- Rôle : brique réutilisable pour interactions structurées
  (sélection de deck, confirmation, choix de ton, etc.).
- État : ✅ validé. Premier candidat à intégrer dans `revise`.

---

## 2. Architecture commune

### Le pattern "tool bloquant" via promesse

```ts
return new Promise<Result>((resolve, reject) => {
  const server = http.createServer((req, res) => {
    if (POST /submit) {
      // valider, répondre 200 au navigateur,
      // puis resolve() pour rendre la main au LLM
      resolve(...);
    }
  });
  server.listen(0, "127.0.0.1", () => spawn opener);
});
```

Le tool LM Studio est `async`, donc tant qu'on ne `resolve()` pas,
le LLM attend. Très propre : pas de polling, pas de webhook, pas
d'état persistant.

### Précautions opérationnelles à garder

- **`server.close()` différé de ~50ms après `res.end()`** : sinon le
  navigateur reçoit un `ERR_CONNECTION_RESET` au lieu de l'écran de
  confirmation.
- **Sentinelle `settled`** pour éviter qu'un POST tardif et un
  timeout déclenchent à la fois `resolve` et `reject`.
- **`server.listen(0, "127.0.0.1")`** : port aléatoire libre, bind
  loopback uniquement (pas joignable depuis le LAN).
- **Limite de body** (`16 KB` sur `/progress`, `64 KB` sur
  `/submit`) avec `req.destroy()` pour bloquer un client malveillant.
- **Pages full self-contained** : data inlinée en JSON, rendu DOM via
  `document.createElement` + `textContent` uniquement (jamais
  d'`innerHTML`). Empêche toute injection si la question/options
  vient d'une source non maîtrisée.

### Progress events via `ctx.status()`

Le SDK LM Studio permet d'appeler `ctx.status(...)` plusieurs fois
pendant l'exécution du tool. Chaque appel met à jour la pastille
visible dans le chat.

- Côté page : `fetch("/progress", ...)` en fire-and-forget à chaque
  changement (`.catch(() => {})`).
- Côté serveur : handler `/progress` qui appelle un callback
  `onProgress` injecté depuis le wrapper du tool.
- Côté tool : `onProgress: (ev) => ctx.status(...)`.

⚠️ **Seul le DERNIER `ctx.status` est persisté** dans le
`.conversation.json`. Les statuts intermédiaires sont visibles en
direct mais écrasés à mesure. Pour un debug ou un audit, il faut les
voir à l'œil nu pendant l'exécution.

---

## 3. Observations critiques sur les modèles (le gros sujet)

C'est l'apport principal de la session, à appliquer partout.

### 3.1 Coût caché des descriptions de tools

Mesure observée :

| Plugins activés | tokenCount d'une conversation 2-messages |
|---|---|
| 5 plugins (web-search, filesystem, docx, revise, wait-input) | 5 257 |
| 1 plugin (wait-input seul) | 641 |

→ ~88% du contexte d'une conv. courte = **descriptions de tools**
injectées dans le system prompt. Le `revise_start_session` est notre
plus gros consommateur (~60 lignes de protocole strict).

### 3.2 Petits modèles ≠ raisonnement, juste autocomplete

Constaté en direct :

- **Qwen3-VL-8b** : tool appelé correctement, résultat correct, mais
  hallucination sur la restitution (invente une réponse à Q2).
- **liquid/lfm2-24b-a2b** (24B total / 2B actifs) : pire — confond
  totalement "résultat soumis" avec "questionnaire à remplir",
  ressort le QCM avec des options inventées et demande à l'user de
  cliquer "Envoyer".
- **openai/gpt-oss-20b** : impeccable. Routing parfait, restitution
  fidèle.

Mécanismes empilés :

1. **Suivi d'état émergent avec l'échelle** : comprendre "le tool a
   été appelé → le user a interagi → on est en restitution" demande
   un mini-modèle de la situation. Cette capacité n'apparaît
   réellement qu'à partir de ~14B dense ou MoE avec ≥4B actifs.
2. **Déséquilibre fine-tuning** : les datasets entraînent à
   **émettre** des tool calls correctement, peu à **digérer** des
   résultats. Tous les petits modèles sont meilleurs en routing
   qu'en restitution.
3. **Format collapse** : un small model voit "Q1, Q2, Q3, Q4" + le
   mot "QCM" et pattern-matche sur "produire un QCM-formatté",
   indépendamment du contexte.
4. **MoE 2B-actif + quantization** : la "tête linguistique" qui
   reformule du JSON est trop peu profonde dans `lfm2-24b-a2b`. Q4
   par défaut dans LM Studio érode encore les couches subtiles.

### 3.3 Le pattern `summary` qui sauve les petits modèles

Ajout d'un champ pré-formaté dans le retour du tool :

```ts
{
  status: "submitted",
  summary: "**L'utilisateur a SOUMIS sa réponse via le navigateur " +
           "(formulaire fermé, ne lui redemande pas de cliquer) :**\n\n" +
           "Question : ...\nChoix : **Vert**",
  // ... données structurées en plus
}
```

Effet observé sur **strictement le même modèle** (`lfm2-24b-a2b`),
avant/après ajout du `summary` :

- **Avant** : recrache un faux QCM avec options inventées, demande à
  cliquer Envoyer.
- **Après** : *"Tu as choisi Vert / Go / Windows / Bière. Le
  formulaire s'est fermé automatiquement après soumission. Aucun
  clic supplémentaire nécessaire."* — propre, fidèle, et a
  paraphrasé l'instruction défensive.

**Règle générale** : pour les petits modèles, les tools doivent
retourner des données **prêtes à citer**, pas des données à
**interpréter**. JSON brut = compose mal. JSON + résumé textuel = il
copie-colle le résumé.

### 3.4 Instruction défensive DANS le tool result, pas dans la description

Mettre l'anti-pattern (*"le formulaire est déjà fermé, ne lui
redemande pas de cliquer"*) dans le `summary` du résultat est
beaucoup plus efficace que dans la description du tool, parce que
c'est lu **au moment où le modèle décide quoi dire**, pas dans le
système prompt parmi d'autres descriptions.

### 3.5 N'exposer au LLM QUE ce qu'il doit dire

Avant : le retour incluait `duration_ms: 9148`. Le modèle a écrit
*"Tu as terminé en 9,148 ms"* (interprétant la virgule française
comme séparateur de milliers). Suppression du champ → problème
disparu.

**Règle générale** : tout champ technique dans un retour de tool
devient une tentation de l'inclure dans la réponse user-facing. La
règle inverse "on rajoutera plus tard si besoin" est plus saine.

---

## 4. Patterns à appliquer à `revise`

### 4.1 Audit des descriptions

`revise_start_session` (~60 lignes de protocole strict) est utile
sur un modèle ≥30B dense, mais nuisible sur un 8B :

- consomme ~30% du budget tool-defs à lui seul ;
- le modèle ne peut pas réellement appliquer toutes les règles, le
  protocole devient décoratif.

Piste : version courte du protocole dans la description, version
longue **dans le system prompt du chat** (lue 1× au lieu d'être
ré-évaluée à chaque décision de tool).

### 4.2 Ajouter un `summary` dans `revise_grade`

Le retour actuel `{kind: "next", current: {recto, verso, ...}}` peut
laisser un petit modèle ré-afficher le verso à l'étape 1 (alors que
le protocole l'interdit). Un champ :

```ts
next_action: "Affiche UNIQUEMENT le recto et attends la réponse de
              l'élève. Ne mentionne pas le verso encore."
```

aiderait beaucoup à hold-the-line.

### 4.3 Brancher `ask-user` pour le choix de deck

Aujourd'hui : `revise_list_decks` retourne du JSON, le LLM dresse
une liste textuelle, l'élève répond en texte libre, le LLM doit
matcher. Plein de friction.

Avec `ask_user` :

```
ask_user({
  question: "Quel deck veux-tu réviser ?",
  options: ["Histoire (12 dues)", "Maths (5 dues)", "Anglais (0)"],
  allow_free_response: false
})
→ "Histoire (12 dues)"
```

UX déterministe, pas d'erreur de matching.

### 4.4 `ask_user` pour confirmer fin de session

À la place de *"veux-tu continuer ?"* en texte libre, un
`ask_user({question:"Continuer ?", options:["Oui","Pause"]})` est
beaucoup plus net pour un petit modèle.

---

## 5. Curiosités diverses

- **GPT-OSS leak du format Harmony** : LM Studio ne filtre pas
  toujours les tokens `<|channel|>final<|message|>` ni la phase
  `analysis` cachée. Sortie observée : *"Need to call ask_user."* en
  clair avant la vraie réponse. Problème côté inference engine, pas
  côté plugin. Bonne nouvelle : on observe le raisonnement
  littéralement.
- **`requestConfirmToolCall`** : LM Studio demande confirmation à
  chaque appel d'outil de plugin en mode dev. Désactivable dans les
  settings pour un plugin de confiance.
- **Port aléatoire à chaque appel** (observé : 58257, 58318, 58664,
  58781, 60361) — confirme que `listen(0)` fait son boulot et qu'il
  n'y a aucune fuite de socket entre invocations.

---

## 6. Modèles testés cette session

| Modèle | Taille | Routing | Restitution | Note |
|---|---|---|---|---|
| qwen/qwen3-vl-8b | 8B dense | ✅ | 🔶 (hallucination Q2) | trop petit pour bien digérer |
| liquid/lfm2-24b-a2b | 24B/2B MoE | ✅ | ❌ avant `summary`, ✅ après | a2b = "active 2B" : tête linguistique trop fine |
| openai/gpt-oss-20b | 20B reasoning | ✅ | ✅ | mais leak Harmony format |

Empirique : seuil pratique de fiabilité de restitution autour de
**14B dense** ou **MoE avec ≥4B actifs**. Sous ce seuil, le pattern
`summary` devient une nécessité, pas une optimisation.
