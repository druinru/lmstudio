import { ask_user } from "./askUser";

async function main() {
  console.log("[test] Calling ask_user() — your browser should open shortly…");
  const result = await ask_user({
    question: "Quel langage préfères-tu pour écrire un parser ?",
    options: ["Rust", "Go", "TypeScript", "Python"],
    allowFreeResponse: true,
    onProgress: (ev) => {
      if (ev.kind === "selected") {
        console.log(`[progress] selected: [${ev.option_index}] ${ev.option}`);
      } else if (ev.kind === "free_selected") {
        console.log("[progress] free response selected");
      } else if (ev.kind === "free_typing") {
        console.log(`[progress] typing: ${ev.length} chars`);
      }
    },
  });
  console.log("[test] Got result:");
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error("[test] Error:", e);
  process.exit(1);
});
