import { chat_lab } from "./chatLab";

async function main() {
  console.log("[test] Calling chat_lab() — your browser should open shortly…");
  console.log("[test] Make sure LM Studio's local server is running on http://127.0.0.1:1234");
  console.log("[test] (Settings → Developer → Local Server → Start Server)");
  console.log("[test] Talk to the inner LLM, then click 'Terminer' to end.\n");

  const result = await chat_lab();

  console.log("\n[test] === FINAL RESULT ===");
  console.log("Model:", result.model);
  console.log("Turns:", result.turn_count);
  console.log("Total tool calls:", result.tool_calls_total);
  console.log("\nSummary:\n" + result.summary);
  console.log("\nTraces per turn:");
  result.traces_per_turn.forEach((traces, i) => {
    console.log(`  Turn ${i + 1}: ${traces.map((t) => t.name).join(", ") || "(no tools)"}`);
  });
}

main().catch((e) => {
  console.error("[test] Error:", e);
  process.exit(1);
});
