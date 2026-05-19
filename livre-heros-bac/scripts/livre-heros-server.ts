// Standalone HTTP server for the @zexigh/livre-heros-bac plugin.
//
// WHY a separate process? When the server runs in-process inside LM Studio's
// plugin host, the plugin process can be killed (SIGKILL by LM Studio's
// supervisor) between user interactions, taking the server down with it.
// Browser shows "TypeError: network error". Running the server as a
// standalone Node process detaches its lifecycle from LM Studio.
//
// USAGE — from the plugin source folder:
//   npm run server                              # uses default config
//   LH_HOST=192.168.1.232:1234 LH_MODEL=qwen3-14b npm run server
//   LH_PORT=7321 LH_BIND_HOST=0.0.0.0 npm run server   # LAN exposed
//
// Or via node directly:
//   node scripts/build/scripts/livre-heros-server.js
//
// The plugin's `launch_livre_heros_web` tool will detect this running
// server on its port and reuse it instead of spawning a new in-process one.

import { startWebServer } from "../src/web";

async function main() {
  const cfg = {
    host: process.env.LH_HOST ?? "localhost:1234",
    model: process.env.LH_MODEL ?? "qwen3-14b",
    temperature: Number(process.env.LH_TEMP ?? "0.85"),
    maxRetries: Number(process.env.LH_MAX_RETRIES ?? "2"),
  };

  const defaultNotion = (process.env.LH_NOTION ?? "liberte").trim().toLowerCase();
  const defaultSujet =
    process.env.LH_SUJET ?? "La liberté est-elle l'absence de contrainte ?";
  const bindHost = process.env.LH_BIND_HOST ?? "127.0.0.1";
  const port = Number(process.env.LH_PORT ?? "7321");
  const storageDir = process.env.LH_STORAGE_DIR || undefined;

  const handle = await startWebServer({
    defaultNotion,
    defaultSujet,
    cfg,
    bindHost,
    port,
    openBrowser: false,
    storageDir,
  });

  console.log("");
  console.log("===================== livre-heros server =====================");
  console.log("  URL local : " + handle.url);
  if (handle.lanUrls.length > 0) {
    console.log("  URL LAN   : " + handle.lanUrls.join(", "));
  }
  console.log("  LLM       : " + cfg.host + " · " + cfg.model);
  console.log("  Notion    : " + defaultNotion);
  console.log("  Sujet     : " + defaultSujet);
  console.log("");
  console.log("  Ctrl+C pour arrêter.");
  console.log("==============================================================");
  console.log("");

  // Ignore polite kill signals so an idle terminal close doesn't take us
  // down. Ctrl+C (SIGINT) remains the explicit shutdown signal.
  process.on("SIGTERM", () => {
    console.log("[livre-heros-server] SIGTERM received — ignoring");
  });
  process.on("SIGHUP", () => {
    console.log("[livre-heros-server] SIGHUP received — ignoring");
  });
  process.on("SIGINT", () => {
    console.log("\n[livre-heros-server] SIGINT — shutting down cleanly");
    handle.close().catch(() => {}).finally(() => process.exit(0));
  });
}

main().catch((err) => {
  console.error("[livre-heros-server] failed to start:", err);
  process.exit(1);
});
