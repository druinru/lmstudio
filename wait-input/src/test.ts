import { wait_input } from "./waitInput";

async function main() {
  console.log("[test] Calling wait_input() — your browser should open shortly…");
  const result = await wait_input({
    onProgress: (ev) => {
      const tag = ev.last_change
        ? `${ev.last_change.id}=${ev.last_change.choice}`
        : "—";
      console.log(`[progress] ${ev.answered}/${ev.total} ${tag}`);
    },
  });
  console.log("[test] Got answers:");
  console.log(JSON.stringify(result, null, 2));
}

main().catch((e) => {
  console.error("[test] Error:", e);
  process.exit(1);
});
