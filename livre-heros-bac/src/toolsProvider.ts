import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { getConfigSchematics } from "./configSchematics";
import { getActiveServer, startWebServer } from "./web";
import { listSessions } from "./storage";

export async function toolsProvider(ctl: ToolsProviderController) {
  // getConfigSchematics() retourne la version rebuilt avec la liste de
  // modèles fetchée à l'init du plugin (cf. index.ts main()).
  const config = ctl.getPluginConfig(getConfigSchematics());

  function cfg() {
    const mode = (config.get("mode") || "remote").trim().toLowerCase();
    const isLocal = mode === "local";
    const host = (isLocal ? config.get("localHost") : config.get("remoteHost"))?.trim()
      || (isLocal ? "localhost:1234" : "192.0.2.1:1234");
    const model = (isLocal ? config.get("localModel") : config.get("remoteModel"))?.trim()
      || "qwen3-14b";
    return {
      host,
      model,
      temperature: config.get("temperature"),
      maxRetries: config.get("maxRetries"),
      mode: isLocal ? "local" : "remote",
    };
  }

  const launchWebTool = tool({
    name: "launch_livre_heros_web",
    description: text`
      Démarre un serveur HTTP local qui sert une page chat dans le
      navigateur — destiné aux testeurs qui n'ont pas accès à LM Studio
      ni à un terminal. Le navigateur s'ouvre automatiquement. Par
      défaut le serveur écoute uniquement sur 127.0.0.1 ; passer
      bind="lan" pour l'exposer sur le réseau local (sans auth — à
      réserver aux réseaux de confiance).

      Chaque navigateur ouvre sa propre session (UUID en localStorage),
      persistée sur disque dans ~/.livre-heros-bac/sessions/. Les sessions
      survivent aux rebuilds esbuild et aux fermetures de l'app : un
      testeur qui rafraîchit son onglet retrouve sa partie en cours.

      Le serveur s'auto-arrête après 30 min sans requête HTTP.

      USAGE : "lance la démo dans le navigateur", "démarre le serveur web
      livre-héros". Tu peux passer notion/sujet pour pré-régler les
      défauts, mais chaque session est libre de partir sur autre chose
      via son propre /start.
    `,
    parameters: {
      // Important : ne pas écrire « Défaut : config. » ici — les LLM lisent ça
      // comme « la valeur par défaut est la chaîne "config" » et passent
      // littéralement notion="config", ce qui filtre le corpus à vide
      // (bug observé sur la session 5be2aa…, 2026-05-18).
      notion: z.string().optional().describe("Slug de notion BO (liberte, justice, conscience…). Optionnel — si omis, la valeur est lue dans les paramètres du plugin (defaultNotion)."),
      sujet: z.string().optional().describe("Énoncé de dissertation. Optionnel — si omis, la valeur est lue dans les paramètres du plugin (defaultSujet)."),
      port: z.number().int().min(0).max(65535).optional().describe("Port d'écoute. Défaut : 7321."),
      bind: z.enum(["lan", "local"]).optional().describe("'lan' (0.0.0.0, accessible depuis tout le réseau local — pour testeurs sur d'autres machines) ou 'local' (127.0.0.1, ce poste uniquement — recommandé). Défaut : 'local'."),
    },
    implementation: async ({ notion, sujet, port, bind }) => {
      const c = cfg();
      const targetPort = port ?? 7321;

      // Step 0 — check if a standalone livre-heros server is already
      // running on the target port (typically started by the user via
      // `npm run server` to escape LM Studio's plugin lifecycle, which
      // kills in-process servers between user interactions).
      const isAlive = await (async () => {
        try {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 800);
          const res = await fetch(`http://127.0.0.1:${targetPort}/`, {
            signal: ctrl.signal,
          });
          clearTimeout(timer);
          return res.status === 200;
        } catch {
          return false;
        }
      })();

      if (isAlive) {
        const opener =
          process.platform === "darwin" ? "open"
            : process.platform === "win32" ? "start"
              : "xdg-open";
        const openUrl = sujet
          ? `http://127.0.0.1:${targetPort}/play?notion=${encodeURIComponent((notion ?? config.get("defaultNotion") ?? "liberte").trim().toLowerCase())}&sujet=${encodeURIComponent(sujet)}`
          : `http://127.0.0.1:${targetPort}/`;
        try {
          const { spawn } = await import("node:child_process");
          spawn(opener, [openUrl], { detached: true, stdio: "ignore" }).unref();
        } catch {
          /* ignore — user can open manually */
        }
        return {
          url_locale: `http://127.0.0.1:${targetPort}/`,
          mode: "reused-standalone",
          message:
            "Un serveur livre-heros tournait déjà sur ce port (lancé en standalone via `npm run server`). Navigateur ouvert dessus, on n'a rien spawned in-process.",
          notion_par_defaut: (notion ?? config.get("defaultNotion") ?? "liberte").trim().toLowerCase(),
          sujet_par_defaut: sujet ?? config.get("defaultSujet") ?? "La liberté est-elle l'absence de contrainte ?",
        };
      }


      // Pre-flight: verify the configured model is actually available on
      // the target LM Studio instance (local or remote). Without this,
      // the server starts fine but the very first chat completion call
      // returns a model-not-found or context-length error, and the
      // browser shows "TypeError: network error" with no obvious cause.
      try {
        let availableModels: string[] = [];
        if (c.mode === "local") {
          // Local: SDK gives us the LOADED models (in memory). More precise
          // than /v1/models which only shows DOWNLOADED.
          const loaded = await ctl.client.llm.listLoaded();
          availableModels = loaded.map((m) => m.identifier);
        } else {
          // Remote: query the OpenAI-compatible /v1/models endpoint on the
          // remote instance. This returns downloaded models — the actual
          // chat completion will JIT-load if needed.
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 3000);
          try {
            const res = await fetch(`http://${c.host}/v1/models`, { signal: ctrl.signal });
            clearTimeout(timer);
            if (res.ok) {
              const data = (await res.json()) as { data?: Array<{ id: string }> };
              availableModels = (data.data ?? []).map((m) => m.id);
            } else {
              throw new Error(`HTTP ${res.status}`);
            }
          } catch (e) {
            return {
              error: `Impossible de joindre le serveur LM Studio distant à http://${c.host}.`,
              configured_host: c.host,
              configured_model: c.model,
              reason: e instanceof Error ? e.message : String(e),
              fix: `Vérifie que LM Studio tourne sur ${c.host} avec son serveur HTTP activé (Settings → Developer → Local Server), et que le port est ouvert sur le LAN. Sinon, change vers mode "local" dans les settings du plugin.`,
              directive: "Cite l'erreur à l'élève et propose-lui les options de fix.",
            };
          }
        }

        if (!availableModels.includes(c.model)) {
          return {
            error: `Le modèle "${c.model}" n'est pas disponible sur ${c.mode === "local" ? "ce poste" : c.host}.`,
            mode: c.mode,
            configured_host: c.host,
            configured_model: c.model,
            available_models: availableModels,
            fix:
              availableModels.length === 0
                ? c.mode === "local"
                  ? `Aucun modèle n'est chargé localement. Charge un modèle dans LM Studio (UI ou \`lms load <id>\`).`
                  : `Aucun modèle n'est listé sur ${c.host}. Vérifie que LM Studio distant a au moins un modèle téléchargé.`
                : `Charge "${c.model}" sur ${c.mode === "local" ? "ce poste" : c.host}, OU change le modèle dans les settings du plugin (champ "${c.mode === "local" ? "Local — modèle narrateur" : "Remote — modèle narrateur"}"). Modèles disponibles : ${availableModels.join(", ")}.`,
            directive:
              "Cite l'erreur et la liste available_models à l'élève, puis propose-lui les options de fix.",
          };
        }
      } catch (e) {
        // Failed to introspect (network, permissions, SDK issue) — don't
        // block launch but log warning. The downstream call will surface
        // the real problem.
        console.warn(`[livre-heros] pre-flight check failed: ${e instanceof Error ? e.message : String(e)}`);
      }

      const defaultNotion = (notion ?? config.get("defaultNotion") ?? "liberte").trim().toLowerCase();
      const defaultSujet = sujet ?? config.get("defaultSujet") ?? "La liberté est-elle l'absence de contrainte ?";
      // S2 — défaut sur 127.0.0.1 : il faut passer bind="lan" explicitement
      // pour exposer le serveur sur le réseau. Avant, le défaut 0.0.0.0
      // ouvrait /admin et /api/corpus/* à tout le LAN sans auth.
      const bindHost = bind === "lan" ? "0.0.0.0" : "127.0.0.1";
      const storageDir = config.get("storageDir")?.trim() || undefined;
      // Bypass : si l'utilisateur a passé un sujet explicite, on ouvre direct
      // sur /play avec ces params (raccourci pour les itérations dev).
      // Sinon, on ouvre sur le catalogue où le parent choisit/ajoute.
      const openPath = sujet
        ? `/play?notion=${encodeURIComponent(defaultNotion)}&sujet=${encodeURIComponent(defaultSujet)}`
        : "/";
      const handle = await startWebServer({
        defaultNotion,
        defaultSujet,
        cfg: c,
        bindHost,
        port: port ?? 7321,
        openBrowser: true,
        openPath,
        storageDir,
      });
      return {
        url_locale: handle.url,
        urls_lan: handle.lanUrls,
        modele: `${c.mode} · ${c.host} · ${c.model}`,
        notion_par_defaut: defaultNotion,
        sujet_par_defaut: defaultSujet,
        mode_demarrage: sujet ? "bypass direct vers /play" : "catalogue de sujets",
        server_mode: "in-process",
        message: sujet
          ? "Navigateur ouvert directement sur la page de jeu (bypass catalogue car sujet fourni)."
          : "Navigateur ouvert sur le catalogue de sujets. Les parents peuvent choisir ou ajouter un sujet.",
        warning_about_lifecycle:
          "Ce serveur tourne IN-PROCESS dans le plugin LM Studio, et peut être tué brutalement par LM Studio entre tes interactions. Si tu vois 'TypeError: network error' dans le navigateur, c'est que ça a sauté. Pour une expérience stable, lance le serveur en standalone : `cd ~/Sources/LMStudio/my-plugins/livre-heros-bac && npm run server`. Une fois lancé, ce tool détectera ce serveur et le réutilisera automatiquement.",
      };
    },
  });

  const stopWebTool = tool({
    name: "stop_livre_heros_web",
    description: text`Arrête le serveur web livre-héros s'il tourne (n'efface pas les sessions sur disque).`,
    parameters: {},
    implementation: async () => {
      const s = getActiveServer();
      if (!s) return { stopped: false, message: "Aucun serveur actif." };
      await s.close();
      return { stopped: true };
    },
  });

  const listSessionsTool = tool({
    name: "list_livre_heros_sessions",
    description: text`
      Liste les sessions actives ou récentes (moins de 24h) dans
      ~/.livre-heros-bac/sessions/. Utile pour voir ce que les testeurs
      ont joué pendant la démo.
    `,
    parameters: {},
    implementation: async () => {
      return { sessions: listSessions() };
    },
  });

  const listLoadedModelsTool = tool({
    name: "list_loaded_models",
    description: text`
      Liste les modèles actuellement chargés en mémoire dans LM Studio
      (équivalent de \`lms ps\` en CLI). Utile pour vérifier ce qui est
      disponible avant de lancer la démo livre-héros, ou pour aider
      l'utilisateur à choisir un modèle dans les settings du plugin si
      le modèle configuré n'est pas chargé.
    `,
    parameters: {},
    implementation: async () => {
      try {
        const loaded = await ctl.client.llm.listLoaded();
        return {
          count: loaded.length,
          models: loaded.map((m) => ({
            identifier: m.identifier,
          })),
          configured_local_model: cfg().mode === "local" ? cfg().model : null,
          configured_remote_model: cfg().mode === "remote" ? cfg().model : null,
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [launchWebTool, stopWebTool, listSessionsTool, listLoadedModelsTool];
}
