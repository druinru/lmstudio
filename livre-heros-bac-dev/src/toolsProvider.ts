import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { getActiveServer, startWebServer } from "./web";
import { listSessions } from "./storage";

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);

  function cfg() {
    const mode = (config.get("mode") || "remote").trim().toLowerCase();
    const isLocal = mode === "local";
    const host = (isLocal ? config.get("localHost") : config.get("remoteHost"))?.trim()
      || (isLocal ? "localhost:1234" : "192.168.1.232:1234");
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
      ni à un terminal. Le navigateur s'ouvre automatiquement, et l'URL
      est aussi accessible depuis le LAN si tu binds sur 0.0.0.0.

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
      notion: z.string().optional().describe("Notion par défaut pour les nouvelles sessions. Défaut : config."),
      sujet: z.string().optional().describe("Sujet par défaut pour les nouvelles sessions. Défaut : config."),
      port: z.number().int().min(0).max(65535).optional().describe("Port d'écoute. Défaut : 7321."),
      bind: z.enum(["lan", "local"]).optional().describe("'lan' (0.0.0.0) ou 'local' (127.0.0.1). Défaut : 'lan'."),
    },
    implementation: async ({ notion, sujet, port, bind }) => {
      const c = cfg();
      const defaultNotion = (notion ?? config.get("defaultNotion") ?? "liberte").trim().toLowerCase();
      const defaultSujet = sujet ?? config.get("defaultSujet") ?? "La liberté est-elle l'absence de contrainte ?";
      const bindHost = bind === "local" ? "127.0.0.1" : "0.0.0.0";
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
        message: sujet
          ? "Navigateur ouvert directement sur la page de jeu (bypass catalogue car sujet fourni)."
          : "Navigateur ouvert sur le catalogue de sujets. Les parents peuvent choisir ou ajouter un sujet.",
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

  return [launchWebTool, stopWebTool, listSessionsTool];
}
