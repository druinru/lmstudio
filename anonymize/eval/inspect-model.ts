// End-to-end smoke: detectWithModel on real text, all categories.
import { detectWithModel } from "../src/piiModel.ts";

async function main() {
  const text = "Jean Dupont habite à Lyon, 12 rue Garibaldi. Né le 12/03/1990.";
  console.log(`Text: ${text}\n`);

  const t0 = Date.now();
  const all = await detectWithModel(text, {
    detectNames: true,
    detectAddresses: true,
    detectDates: true,
    detectIdDocs: true,
  });
  console.log(`Detection (${Date.now() - t0} ms):`);
  for (const s of all) {
    const slice = text.slice(s.start, s.end);
    const ok = slice === s.value;
    console.log(`  [${s.type}] "${s.value}" @ ${s.start}-${s.end}  ${ok ? "✓" : "✗ MISMATCH source=" + JSON.stringify(slice)}`);
  }

  console.log("\nNames-only:");
  const namesOnly = await detectWithModel(text, { detectNames: true });
  for (const s of namesOnly) console.log(`  [${s.type}] "${s.value}"`);
}

main().catch((e) => { console.error(e); process.exit(1); });
