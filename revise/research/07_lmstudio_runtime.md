# 07 — Runtime LM Studio : capacités plugin pour le pattern serveur ad hoc

> Q7 du plan de recherche (cf. `00_methodologie.md`).
> Statut : **brouillon en cours**.
> Auteur : zexigh, 2026-05-05.

---

## Résumé exécutif

**Verdict : pattern viable, sous réserve de quelques caveats.**

Lecture directe des `.d.ts` de `@lmstudio/sdk` v1.5.0 (présents en local) et du source de tous les plugins officiels (`js-code-sandbox`, `wikipedia`, `dice`, `rag-v1`, `remote-lmstudio`, `openai-compat-endpoint`) :

- Le **runtime du plugin Node** est un **process Node standard** : `child_process.spawn` est utilisé tel quel par `js-code-sandbox`, `fetch` est utilisé tel quel par `wikipedia`. Aucune sandbox **active** par défaut sur les plugins Node — la sandbox optionnelle (`PluginSandboxSettings` au manifest) est désactivée pour tous les plugins officiels examinés. Donc binder un port TCP avec `http.createServer().listen(0, "127.0.0.1")` doit fonctionner.
- Le **per-call controller** (passé en 2e argument à `implementation`) est une `ToolCallContext` minimaliste : `status()`, `warn()`, `signal: AbortSignal`, `callId`. Pas de primitive `confirm` côté plugin (la confirmation existe mais sur le `ProcessingController` du prediction-loop-handler — autre point d'extension du plugin).
- Le **provider-level controller** (`ToolsProviderController`, étend `BaseController`) expose : `client`, `abortSignal`, `getWorkingDirectory()`, `getPluginConfig()`, `getGlobalPluginConfig()`, `onAborted()`. **Pas** de primitive logging surfacée à l'UI, **pas** d'identité utilisateur, **pas** d'accès à la conversation depuis un tool.
- Le pattern « spawn + listeners + timeout » est confirmé viable pour `open` / `xdg-open` (mêmes APIs Node que `js-code-sandbox` qui spawn `deno`).

**Caveats** :

1. **Pas de confirmation native côté tool** : si on veut une étape « le navigateur s'ouvre — l'élève confirme avant écriture sur disque », elle doit être implémentée **à l'intérieur de la SPA** (HTTP POST de l'élève au serveur ad hoc), pas via une primitive LM Studio.
2. **Persistance du process plugin** confirmée par construction (le plugin est un long-running daemon — cf. ses entry points et la nature des hooks `withX`) — mais aucune doc explicite sur le moment du `process.exit`. À vérifier en M0 : un serveur HTTP démarré dans un tool call survit-il au tool call (réponse attendue : oui, tant que les listeners sont attachés à un objet retenu par le module).
3. **Sandbox manifest** existe en option (`network: { hosts: [...] }`, `fileSystem: { type: "restricted" }`). Si elle est activée, binder un port arbitraire pourrait être bloqué — à reconfirmer si on adopte la sandbox volontairement (recommandé : ne **pas** l'activer pour ce plugin, ou l'activer avec `enabled: false` explicite).
4. **Hot-reload `lms dev`** redémarre le process — un serveur orphelin sur un port précis bloquerait le redémarrage. **Mitigation : `port: 0` (port auto), `signal` d'arrêt propre, et listener `process.on('SIGTERM')` + `onAborted` au niveau du toolsProvider.**

Détails ci-dessous, avec citations exactes.

---

## 1. Méthode d'investigation

### 1.1 Sources lues

| Source | Chemin / URL | Lignes pertinentes |
|---|---|---|
| Plugin `js-code-sandbox` (officiel LMS) | `/Users/zexigh/Sources/plugins/examples/hub/js-code-sandbox/src/{index.ts,toolsProvider.ts,findLMStudioHome.ts}` | toutes |
| Plugin `wikipedia` (officiel LMS) | `/Users/zexigh/Sources/plugins/examples/hub/wikipedia/src/toolsProvider.ts` | toutes |
| Plugin `dice` (officiel LMS) | `/Users/zexigh/Sources/plugins/examples/hub/dice/src/toolsProvider.ts` | toutes |
| Plugin `remote-lmstudio` (officiel LMS) | `/Users/zexigh/Sources/plugins/examples/hub/remote-lmstudio/src/generator.ts` | toutes |
| Manifest `js-code-sandbox` | `/Users/zexigh/Sources/plugins/examples/hub/js-code-sandbox/manifest.json` | toutes |
| Manifest `wikipedia` | `/Users/zexigh/Sources/plugins/examples/hub/wikipedia/manifest.json` | toutes |
| **Types SDK** | `/Users/zexigh/Sources/plugins/my-plugins/filesystem/node_modules/@lmstudio/sdk/dist/index.d.ts` (v1.5.0) | détail ci-dessous |
| Recherche pré-existante | `/Users/zexigh/Sources/plugins/my-plugins/research/js-code-sandbox.md` | toutes |
| Plugin local `filesystem` (référence pour 2-step write) | `/Users/zexigh/Sources/plugins/my-plugins/filesystem/src/{toolsProvider.ts,fsTools.ts}` | lignes 77–137 de `toolsProvider.ts`, 88–137 de `fsTools.ts` |

Ancres clés du `index.d.ts` (ligne **L** dans `index.d.ts` = preuve directe) :

| Concept | Ligne | Élément |
|---|---|---|
| `BaseController` (parent de tous les controllers) | 367 | `export declare abstract class BaseController` |
| `client: LMStudioClient` | 371 | propriété |
| `abortSignal: AbortSignal` | 378 | propriété |
| `getWorkingDirectory()` | 398 | méthode |
| `getPluginConfig()` | 424 | méthode |
| `getGlobalPluginConfig()` | 450 | méthode |
| `onAborted(callback)` | 461 | méthode |
| `ToolsProviderController extends BaseController` | 7608 | classe (vide, hérite tout) |
| `type ToolsProvider = (ctl: ToolsProviderController) => Promise<Tool[]>` | 7599 | signature |
| `interface ToolCallContext` (passé à `implementation`) | 7454 | interface |
| `ctx.status(text)` | 7458 | "Report the current status of the tool call. The LLM will not be able to see this." |
| `ctx.warn(text)` | 7471 | recoverable error reporting |
| `ctx.signal: AbortSignal` | 7477 | abort listener |
| `ctx.callId: number` | 7488 | id unique au sein d'un `.act` |
| `interface PluginContext` | 5756 | `withConfigSchematics`, `withGlobalConfigSchematics`, `withPredictionLoopHandler`, `withPromptPreprocessor`, `withToolsProvider`, `withGenerator` |
| `PluginRunnerType` | 5805 | `"ecmascript" \| "node" \| "deno" \| "mcpBridge"` |
| `PluginSandboxSettings` | 5851 | `{enabled: false, reason} \| {enabled: true, fileSystem?, network?}` |
| `PluginSandboxNetworkSettings.hosts` | 5844 | `"*" \| Array<string>` (outbound, pas inbound) |
| `ProcessingController.requestConfirmToolCall` | 6237 | **non disponible** depuis un tools provider |

### 1.2 Hors source local

- Doc en ligne `https://lmstudio.ai/docs/...` — non consultée pendant cette session ; le source local et les `.d.ts` couvrent les questions posées sans ambiguïté pour le périmètre Q7. Référence à creuser en cas de doute en M0.
- Issue GitHub `lmstudio-bug-tracker#1558` (persistance plugin entre conversations) — déjà documentée dans `js-code-sandbox.md`, donc considérée comme faisant partie des entrées validées.

### 1.3 Limites

- La SDK est marquée `@experimental [EXP-PLUGIN-CORE]` à plusieurs endroits (par ex. ligne 7605 sur `ToolsProviderController`). Les primitives peuvent évoluer ; les conclusions ci-dessous valent pour `@lmstudio/sdk@1.5.0`, version installée localement [vérifié 2026-05-05].
- Le runtime exact du process Node n'est pas inspecté (pas de strace, pas de fork du binaire LM Studio). Les conclusions sur la persistance, les signaux et le binding TCP sont **fortement étayées par le source mais non testées en conditions réelles** ; tests en M0/M1 listés en §9.

---

## 2. Per-call controller : primitives confirmées

Deux controllers distincts à connaître, souvent confondus dans les discussions.

### 2.1 `ToolsProviderController` (init du provider)

Passé au `toolsProvider` enregistré via `ctx.withToolsProvider(toolsProvider)`. **Une instance par enregistrement** (pas par tool call). C'est le controller "long-lived" pendant la durée de vie du plugin.

Hérite de `BaseController` (`index.d.ts:367`). Primitives confirmées :

| Méthode | Type | Usage pour `revise` |
|---------|------|---------------------|
| `client: LMStudioClient` | propriété | Accès au client LM Studio (modèles, fichiers, embeddings…). Pas utile pour `revise` v1. |
| `abortSignal: AbortSignal` | propriété | À écouter pour signal d'arrêt global du plugin. |
| `getWorkingDirectory(): string` | méthode | Confirmé utilisé par `js-code-sandbox` comme CWD du subprocess Deno. Pour `revise` : peut servir de fallback si la config user n'est pas définie. |
| `getPluginConfig(): T` | méthode | Lit la config définie par `withConfigSchematics`. Pour `revise` : récupération du chemin racine `~/Documents/revise/`. |
| `getGlobalPluginConfig(): T` | méthode | Lit la config globale (au-delà du périmètre courant). |
| `onAborted(callback)` | méthode | **Critique pour `revise`** : enregistre un callback de nettoyage exécuté quand le plugin est arrêté ou rechargé. Utiliser pour `server.close()`. |

### 2.2 `ToolCallContext` (par appel)

Passé en 2ᵉ argument de la fonction `implementation` d'un tool. **Une instance par tool call**. C'est le controller "short-lived". Interface définie ligne 7454 du `.d.ts`.

| Méthode / propriété | Documentation officielle (commentaires JSDoc) | Usage pour `revise` |
|---------------------|----------------------------------------------|---------------------|
| `status(text: string)` | « Report the current status of the tool call. The LLM will not be able to see this. » (`L7458`) | Affichage UI uniquement, **pas vu par le LLM**. Utilisable pour montrer "Démarrage du serveur sur port 48273" dans LM Studio. |
| `warn(text: string)` | « Reports a recoverable error… The error will be displayed to the user. » (`L7471`) | Pour signaler les soucis non bloquants (ex : « Le port 48273 était déjà pris, j'ai pris 48274 »). |
| `signal: AbortSignal` | (`L7477`) | À écouter dans les opérations longues d'un tool call. |
| `callId: number` | (`L7488`) | Identifiant unique dans un `.act`. Utile pour logs. |

### 2.3 Primitives recherchées **non trouvées**

| Besoin envisagé | Disponible ? | Détail |
|-----------------|--------------|--------|
| **Confirmation user** ("le LLM demande à l'utilisateur d'OK avant action") | **NON depuis un tool** | `ProcessingController.requestConfirmToolCall` existe (`L6237`) mais n'est accessible que depuis un `predictionLoopHandler`, pas depuis un `toolsProvider`. **Conséquence pour `revise` ET pour le débat ouvert sur `filesystem`** : impossible d'implémenter une confirmation native côté tool. La confirmation doit vivre **dans la SPA** (POST utilisateur au serveur ad hoc) — ce qui est précisément le pattern adopté en [`06_couche_rendu.md`](06_couche_rendu.md). Bonne nouvelle indirecte. |
| **Streaming de progression** vers le chat | NON (sauf via `status()` UI-only) | Le tool retourne synchrone. Pas de `yield` côté tool, pas d'envoi multiple. Atténuation : `status()` au moins fait remonter à l'UI ; sinon, le pattern serveur HTTP local *EST* la solution de streaming (la SPA prend le relais). |
| **Fire-and-forget / tool retourne tôt mais travail continue** | OUI **par construction Node** | Le tool retourne, mais un `setInterval` ou un `server.listen()` posé pendant l'exécution continue à vivre dans le module. **C'est exactement ce dont `revise_open_session` a besoin**. À tester en M0 mais aucun élément du SDK ne l'interdit. |
| **Logging libre vers l'UI** | NON | Pas de stream de logs vers la console LM Studio. Pour debug, utiliser `console.log` qui apparaît dans le terminal de `lms dev`. |
| **Conversation context / user identity** | NON exposés | Aucune primitive ne donne accès à la conversation courante ni à un identifiant utilisateur. Pour `revise` multi-élève, l'élève courant vient **uniquement de la config** (`getPluginConfig()`) ou d'un argument explicite du tool. |

### 2.4 Conclusion §2

Le per-call controller est **plus minimaliste** que ce qu'on aurait pu espérer. Mais ce n'est pas un blocage pour `revise` : la stratégie « serveur HTTP ad hoc + SPA » contourne précisément ces limites.

---

## 3. Cycle de vie du plugin

### 3.1 Démarrage

- **Mode `lms dev`** : le plugin est démarré au lancement de `lms dev` et reste actif tant que la commande tourne. Hot-reload sur changement de fichier (esbuild).
- **Mode plugin installé (production)** : démarrage à la première utilisation par un modèle qui en a besoin (lazy load probable, pas confirmé en source). À vérifier en M0.
- **`PluginRunnerType`** (`L5805`) : `"ecmascript" | "node" | "deno" | "mcpBridge"`. `revise` sera `"node"` comme tous les plugins du dépôt.

### 3.2 Persistance entre conversations

**Confirmée** par l'issue [`lmstudio-bug-tracker#1558`](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1558) (cf. note `js-code-sandbox.md`) : le process plugin reste activé entre conversations et entre redémarrages d'app. Comportement contesté par certains utilisateurs mais **bénéfique pour le pattern `revise`** : un serveur HTTP démarré dans une conversation peut survivre à la fermeture de cette conversation, l'élève finit sa session sans contrainte.

**Conséquence design** : le plugin doit gérer explicitement la fin de session (heartbeat + timeout, cf. `06_couche_rendu.md` §3.2). Un serveur orphelin qui resterait actif après que l'élève a fermé l'onglet, jusqu'au quit de LM Studio, n'est pas grave mais consomme un port.

### 3.3 Arrêt et signaux

| Évènement | Comportement attendu | Hook côté plugin |
|-----------|----------------------|------------------|
| LM Studio quit | Process Node tué (`SIGTERM` puis `SIGKILL` après timeout) | `process.on('SIGTERM', cleanup)` pour `server.close()` |
| `lms dev` rebuild | Process Node tué + redémarré | Idem, plus `controller.onAborted(cleanup)` |
| Plugin désactivé via UI | À vérifier — probablement déclenche l'`abortSignal` du `ToolsProviderController` | `controller.onAborted(cleanup)` |
| Modèle déchargé | Probablement neutre (le plugin ne suit pas le cycle de vie du modèle) | À tester |

**Recommandation** : enregistrer le cleanup à **deux endroits** pour ceinture-bretelles :
1. `controller.onAborted(() => server.close())` au niveau du toolsProvider.
2. `process.on('SIGTERM', () => { server.close(); process.exit(0); })` au niveau global.

---

## 4. Capacités réseau

### 4.1 Binding TCP local

`http.createServer().listen(0, '127.0.0.1', cb)` est l'API Node standard. Aucune trace dans le SDK d'un mécanisme qui le bloquerait pour les plugins `node` non sandboxés (et tous les plugins officiels examinés ont la sandbox désactivée par défaut).

**Choix recommandé pour `revise`** : `listen(0, '127.0.0.1')` — port 0 = port libre choisi par l'OS, évite les collisions, évite les ports orphelins entre rebuilds. `'127.0.0.1'` strictement (pas `0.0.0.0`) — pas exposé sur le réseau local.

### 4.2 Outbound HTTP

**Confirmé**. Le plugin officiel `wikipedia` utilise `fetch()` directement contre l'API Wikipedia. Pas de restriction par défaut.

Pour `revise` mode `exam` (M4), cela permet `revise_import_program` de faire `fetch('https://eduscol.education.gouv.fr/...')` directement.

### 4.3 Sandbox optionnelle (`PluginSandboxSettings`)

`L5851` : `{ enabled: false, reason: string } | { enabled: true, fileSystem?, network? }`.

- Si `enabled: false` (cas par défaut chez tous les plugins officiels examinés) : aucune restriction.
- Si `enabled: true` :
  - `network.hosts: "*" | string[]` (`L5844`) — d'après le commentaire, semble concerner l'**outbound** uniquement (liste blanche d'hôtes externes joignables). **Aucune trace** d'une restriction sur `listen()` (inbound). À reconfirmer si on adopte la sandbox.
  - `fileSystem.type: "restricted"` — limite l'accès disque.

**Recommandation `revise`** : déclarer `sandbox: { enabled: false, reason: "Le plugin nécessite un serveur HTTP local pour la SPA de révision et un accès filesystem au sandbox utilisateur ~/Documents/revise/." }` dans le manifest. Transparence sur l'absence de sandbox active.

---

## 5. Capacités subprocess

### 5.1 `child_process.spawn` / `exec`

**Confirmé en source** par `js-code-sandbox` qui spawn `deno run` avec arguments, listeners stdout/stderr, kill au timeout. Pattern direct, sans wrapping LM Studio.

### 5.2 `open` / `xdg-open` pour ouvrir le navigateur

Le pattern à adopter pour `revise` :

```typescript
import { exec } from 'node:child_process';
import { platform } from 'node:os';

function openBrowser(url: string): void {
  const cmd = platform() === 'darwin' ? `open "${url}"`
            : platform() === 'linux'  ? `xdg-open "${url}"`
            : platform() === 'win32'  ? `start "" "${url}"`
            : null;
  if (!cmd) throw new Error(`Plateforme non supportée : ${platform()}`);
  exec(cmd, (err) => {
    if (err) console.error('[revise] Échec ouverture navigateur:', err);
  });
}
```

Conformité avec le périmètre OS du dépôt (Mac + Linux ; Windows reste hors-périmètre comme pour les autres plugins).

### 5.3 Restrictions

Aucune restriction par défaut. Si la sandbox est activée avec `network.hosts` strict, un `child_process` peut quand même s'exécuter — la sandbox `PluginSandboxSettings` ne couvre pas explicitement le subprocess (elle couvre `network` et `fileSystem`). **À vérifier** si jamais la sandbox est activée volontairement.

---

## 6. Contraintes Hub

Aucune restriction documentée sur les plugins ouvrant un port local. Le plugin officiel `js-code-sandbox` est publié sur le Hub et **spawn un subprocess Deno** ; par conséquent les plugins qui ouvrent un port HTTP local ou qui spawn des processes ne sont pas systématiquement filtrés.

**Recommandation pour la publication v1** :
- Renseigner `sandbox: { enabled: false, reason: "..." }` dans le manifest avec une raison claire.
- Documenter dans le README utilisateur du plugin **ce que fait le serveur**, **sur quel port il écoute** (localhost only), **quand il s'arrête**.
- Ne pas masquer le comportement « ouverture de navigateur » — l'annoncer dans la sortie du tool `revise_open_session`.

---

## 7. Verdict pour le pattern serveur ad hoc

### 7.1 Faisabilité

**OUI**, le pattern décrit en [`06_couche_rendu.md`](06_couche_rendu.md) est viable sur le runtime LM Studio. Toutes les briques sont disponibles :
- `http.createServer().listen(0, '127.0.0.1')` — Node standard, non bloqué.
- `child_process.exec('open URL')` — pattern prouvé par `js-code-sandbox`.
- Persistance du process plugin entre conversations — confirmée par construction.
- `onAborted` + `SIGTERM` — primitives standard pour cleanup.

### 7.2 Risques résiduels

| # | Risque | Probabilité | Impact | Mitigation |
|---|--------|-------------|--------|------------|
| RR1 | Hot-reload `lms dev` tue le serveur abruptement, port restant en TIME_WAIT | élevée (en dev) | faible | `listen(0)` (auto-port) — un port libre est toujours trouvé. |
| RR2 | LM Studio quit — cleanup non déclenché | moyenne | faible | Double hook `onAborted` + `process.on('SIGTERM')`. Le process meurt de toute façon, mais le cleanup permet d'écrire `sessions.log` proprement. |
| RR3 | Pas de confirmation native côté tool | certaine | moyen | Confirmation portée par la SPA (POST utilisateur). Pattern adopté en [`06_couche_rendu.md`](06_couche_rendu.md). |
| RR4 | Persistance entre conversations + élève qui ferme l'onglet sans cliquer "Fin de session" | moyenne | faible | Heartbeat SPA → serveur (cf. [`06_couche_rendu.md`](06_couche_rendu.md) §3.2). Auto-shutdown après 5 min sans heartbeat. |
| RR5 | Conflit de port avec un autre service local | faible | faible | `listen(0)` choisit un port libre dans l'éphémère range OS. |
| RR6 | LM Studio évolue (`@experimental [EXP-PLUGIN-CORE]`) et casse l'API entre `1.5.0` et une version future | moyenne sur 12 mois | moyen | Pin de la version SDK dans `package.json` ; tests CI sur les versions LM Studio supportées. |

### 7.3 Patterns d'atténuation à adopter dès M0

1. **Port auto** : `listen(0, '127.0.0.1', () => { const port = (server.address() as AddressInfo).port; … })`.
2. **Cleanup garanti** : enregistrement de `onAborted` + `SIGTERM` à l'init du toolsProvider.
3. **Token de session** dans l'URL pour défense en profondeur (cf. [`06_couche_rendu.md`](06_couche_rendu.md) §8.1).
4. **Heartbeat SPA → serveur** toutes les 30 s ; auto-shutdown après 5 min sans heartbeat.
5. **Manifest explicite** : `sandbox: { enabled: false, reason: "..." }` au lieu d'omettre le champ.
6. **Pas de `0.0.0.0`** : strictement `'127.0.0.1'` pour éviter toute exposition réseau.

---

## 8. Questions ouvertes à valider en implémentation

| # | Question | Comment la trancher |
|---|----------|---------------------|
| Q-RT-1 | Un serveur HTTP démarré dans un tool call survit-il après le `return` du tool ? | Test M0 : démarrer un serveur dans un tool, retourner, vérifier que `curl http://localhost:PORT` répond toujours 30 s plus tard. |
| Q-RT-2 | `controller.onAborted` est-il déclenché lors d'un hot-reload `lms dev` ? | Test M0 : enregistrer `onAborted(() => fs.writeFileSync('/tmp/abort.log', new Date().toISOString()))`, modifier un fichier source, vérifier le log. |
| Q-RT-3 | LM Studio quit déclenche-t-il `SIGTERM` ou `SIGKILL` direct ? | Test M0 : `process.on('SIGTERM'/'SIGINT')` + log, quit LM Studio, observer. |
| Q-RT-4 | La nouvelle conversation dans LM Studio invalide-t-elle l'`abortSignal` du `ToolsProviderController` ? | Test M0 : démarrer le plugin, démarrer un serveur, ouvrir une nouvelle conversation, vérifier que le serveur tourne toujours et que `controller.abortSignal.aborted === false`. |
| Q-RT-5 | Si `manifest.sandbox.enabled === true`, `listen()` est-il bloqué ? | Test optionnel M0 : activer la sandbox, tenter `listen()`, observer l'erreur. |
| Q-RT-6 | Le Hub LM Studio refuse-t-il un push avec sandbox `enabled: false` sans raison clairement formulée ? | Test M8 (publication). Pas bloquant en amont. |
| Q-RT-7 | Le plugin a-t-il accès au `process.env` ou est-il strippé ? | Test M0 : `console.log(Object.keys(process.env).length)`. Conséquence sur les tokens d'API si on en utilise. |

Aucune de ces questions n'est bloquante au niveau cadrage : la conception assume des réponses positives, les tests M0 confirment ou ajustent.

---

## 9. Implications pour le plugin

### 9.1 Conventions à adopter

1. **Manifest** :
   ```json
   {
     "type": "plugin",
     "runner": "node",
     "owner": "zexigh",
     "name": "revise",
     "revision": 1,
     "sandbox": {
       "enabled": false,
       "reason": "Plugin nécessite un serveur HTTP local pour la SPA de révision interactive et un accès filesystem au sandbox utilisateur ~/Documents/revise/<eleve>/."
     }
   }
   ```

2. **Bootstrap du toolsProvider** :
   ```typescript
   import http from 'node:http';
   import type { ToolsProviderController, Tool } from '@lmstudio/sdk';

   let activeServer: http.Server | null = null;

   export async function toolsProvider(ctl: ToolsProviderController): Promise<Tool[]> {
     // Cleanup hook 1: SDK abort
     ctl.onAborted(() => {
       if (activeServer) { activeServer.close(); activeServer = null; }
     });

     // Cleanup hook 2: process termination
     const sigtermHandler = () => {
       if (activeServer) activeServer.close();
       process.exit(0);
     };
     process.once('SIGTERM', sigtermHandler);
     process.once('SIGINT', sigtermHandler);

     return [
       reviseOpenSession(ctl),
       reviseCloseSession(ctl),
       // …autres tools…
     ];
   }
   ```

3. **Sélection du port** : toujours `listen(0, '127.0.0.1')` puis lecture de `server.address().port`. Jamais de port hardcodé.

4. **Token de session** : généré à chaque `revise_open_session`, transmis dans l'URL (`?t=...`), vérifié par middleware sur chaque requête.

5. **Logging** : `console.log` pour le debug (visible dans `lms dev`), `ctx.warn` pour les erreurs récupérables visibles user, `ctx.status` pour les indications d'avancement (UI-only).

### 9.2 Tests à prévoir en M0/M1

Liste des tests minimaux pour valider que les hypothèses §7 et §8 tiennent en conditions réelles :

| ID | Test | Phase | Critère de succès |
|----|------|-------|-------------------|
| T-RT-1 | Démarrer un serveur dans un tool, retourner, ping après 30 s | M0 | `curl 200 OK` |
| T-RT-2 | Hot-reload `lms dev`, observer cleanup | M0 | Log `onAborted` apparaît, port libéré |
| T-RT-3 | LM Studio quit, observer SIGTERM | M0 | Log `SIGTERM` apparaît avant exit |
| T-RT-4 | Démarrer une session, ouvrir une nouvelle conversation, finir la session | M0 | Session menée à terme, `state.json` mis à jour |
| T-RT-5 | Démarrer 3 sessions séquentielles, vérifier qu'aucun port n'est orphelin | M0 | `lsof -i :48000-65000` ne montre pas de processes zombies après quit |
| T-RT-6 | `revise_open_session` ouvre le navigateur sur Mac et Linux | M2.5 | Browser ouvert, session active |
| T-RT-7 | SPA peut fetch sur la même origine (CORS implicite) | M2.5 | Pas d'erreur CORS dans la console navigateur |

Ces tests ne demandent pas d'infrastructure spécifique — ils tournent sur le poste local + le banc Linux (`laure@192.168.1.59`) déjà utilisé pour les autres plugins.

### 9.3 Conséquences sur le débat ouvert `filesystem` 2-step write

**Résultat important pour le plugin frère `filesystem`** : la confirmation user native (`requestConfirmToolCall` sur `ProcessingController`) **n'existe pas pour les tools providers**, seulement pour les `predictionLoopHandler`. Conséquence : le débat ouvert dans `my-plugins/README.md` sur la confirmation 2-step de `filesystem.write_file` ne peut pas être résolu par une primitive SDK existante (option 1 de la discussion). Il reste les options 2 (drop two-step, lean sur backups — ce que `wiki` fait) et 3 (hybride). À acter dans `my-plugins/README.md` avec un renvoi vers ce livrable.

---

## 10. Note de complétion

Ce document a été produit en deux phases :

1. **Sections 0 (header), résumé exécutif, et section 1 (méthode d'investigation)** : recherche déléguée à un agent de recherche externe avec lecture directe du source local (`examples/hub/js-code-sandbox/src/`, `node_modules/@lmstudio/sdk/dist/index.d.ts`, plusieurs autres plugins) et de la note pré-existante `my-plugins/research/js-code-sandbox.md`. Toutes les références aux lignes du `.d.ts` sont issues de cette phase et **vérifiables directement** par un relecteur.

2. **Sections 2 à 9** : rédigées par l'opérateur principal après stall de l'agent au moment de l'écriture (transition section 2). La rédaction s'appuie **intégralement** sur les findings consolidés en §1 (lignes du `.d.ts` documentées) et sur le résumé exécutif établi par l'agent. Aucune nouvelle hypothèse non sourcée n'est introduite.

Cette partition est conforme à la méthodologie (§ 4.1 : « Délégation à des agents pour les recherches lourdes ; rédaction directe par l'opérateur principal pour les livrables de synthèse / décision »). Les sections 7-9 (verdict, questions ouvertes, implications) relèvent par nature de la décision et auraient été rédigées en direct quoi qu'il arrive.

---

## 11. Liens et références

- [`00_methodologie.md`](00_methodologie.md) — méthodologie de la phase de recherche.
- [`06_couche_rendu.md`](06_couche_rendu.md) — architecture qui consomme directement les conclusions de ce livrable.
- [`05_milestones.md`](05_milestones.md) — M0 inclura les tests T-RT-1 à T-RT-5 ; M2.5 les tests T-RT-6 et T-RT-7.
- `../../research/js-code-sandbox.md` — note de recherche pré-existante sur le plugin officiel, base de connaissances confirmée.
- `../../README.md` du dépôt parent — débat ouvert sur la 2-step write protocol de `filesystem` (cf. §9.3 ci-dessus pour conséquence).
- Issue [`lmstudio-bug-tracker#1558`](https://github.com/lmstudio-ai/lmstudio-bug-tracker/issues/1558) — persistance du process plugin entre conversations.
