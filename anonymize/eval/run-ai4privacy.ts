// Local-only evaluation against the AI4Privacy pii-masking-400k FR subset.
// Reports precision/recall per detector type.
//
// IMPORTANT — licence : the AI4Privacy dataset is shared under a proprietary
// licence (academic / non-commercial, no redistribution, watermarked). This
// script reads files in ./datasets/ai4privacy-400k/ which is gitignored. It
// emits ONLY aggregate metrics. Do NOT commit individual samples, extracts,
// or per-row breakdowns derived from the data.
//
// Run: npm run eval:ai4privacy

import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import { detectAll, type Span, type SpanType } from "../src/detectors.ts";

type GoldSpan = { start: number; end: number; label: string; value: string };
type Sample = { source_text: string; locale: string; privacy_mask: GoldSpan[] };

// AI4Privacy label → our detector type. Unmapped labels are out-of-scope.
const LABEL_MAP: Record<string, SpanType> = {
  EMAIL: "EMAIL",
  TELEPHONENUM: "TEL",
  CREDITCARDNUMBER: "CB",
  SOCIALNUM: "NIR", // valid only on locale=="FR" (CH SOCIALNUM is AVS, not NIR)
};

const EVAL_TYPES: SpanType[] = ["EMAIL", "TEL", "CB", "NIR"];

const FILES = [
  "datasets/ai4privacy-400k/data/train/fr.jsonl",
  "datasets/ai4privacy-400k/data/validation/fr.jsonl",
];

type Counts = { tp: number; fp: number; fn: number };

function newCounts(): Record<SpanType, Counts> {
  const c = {} as Record<SpanType, Counts>;
  for (const t of EVAL_TYPES) c[t] = { tp: 0, fp: 0, fn: 0 };
  return c;
}

function overlap(a: { start: number; end: number }, b: { start: number; end: number }): boolean {
  return a.start < b.end && b.start < a.end;
}

function evaluateSample(sample: Sample, counts: Record<SpanType, Counts>, outOfScope: Record<string, number>) {
  const predicted: Span[] = detectAll(sample.source_text);
  const goldByType = new Map<SpanType, GoldSpan[]>();
  for (const t of EVAL_TYPES) goldByType.set(t, []);

  for (const g of sample.privacy_mask) {
    const mapped = LABEL_MAP[g.label];
    if (mapped) {
      goldByType.get(mapped)!.push(g);
    } else {
      outOfScope[g.label] = (outOfScope[g.label] ?? 0) + 1;
    }
  }

  // TP / FP from the predicted side.
  for (const p of predicted) {
    if (!EVAL_TYPES.includes(p.type)) continue;
    const matched = goldByType.get(p.type)!.some((g) => overlap(p, g));
    if (matched) counts[p.type].tp += 1;
    else counts[p.type].fp += 1;
  }

  // FN from the gold side: gold spans of an eval type with no overlapping pred of same type.
  for (const t of EVAL_TYPES) {
    for (const g of goldByType.get(t)!) {
      const found = predicted.some((p) => p.type === t && overlap(p, g));
      if (!found) counts[t].fn += 1;
    }
  }
}

async function processFile(path: string, counts: Record<SpanType, Counts>, outOfScope: Record<string, number>) {
  if (!existsSync(path)) {
    console.error(`Missing file: ${path}`);
    console.error("Run the AI4Privacy download first (see README). Skipping.");
    return 0;
  }
  let total = 0;
  let frCount = 0;
  const rl = createInterface({ input: createReadStream(path, { encoding: "utf-8" }), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line) continue;
    total += 1;
    const sample = JSON.parse(line) as Sample;
    if (sample.locale !== "FR") continue;
    frCount += 1;
    evaluateSample(sample, counts, outOfScope);
  }
  console.error(`  ${path}: ${frCount}/${total} FR samples evaluated`);
  return frCount;
}

function pct(n: number, d: number): string {
  if (d === 0) return "  n/a";
  return ((n / d) * 100).toFixed(2).padStart(5, " ") + "%";
}

function f1(p: number, r: number): string {
  if (p + r === 0) return "  n/a";
  return (((2 * p * r) / (p + r)) * 100).toFixed(2).padStart(5, " ") + "%";
}

async function main() {
  const counts = newCounts();
  const outOfScope: Record<string, number> = {};
  let totalFr = 0;

  console.error("Evaluating on FR-locale samples…");
  for (const f of FILES) {
    totalFr += await processFile(f, counts, outOfScope);
  }

  console.log("");
  console.log(`AI4Privacy pii-masking-400k — FR locale, ${totalFr} samples`);
  console.log("(metrics are span-overlap based; out-of-scope labels excluded from P/R)");
  console.log("");
  console.log("type    |   gold |  pred |    TP |   FP |   FN |   precision |   recall |     F1");
  console.log("--------+--------+-------+-------+------+------+-------------+----------+--------");
  for (const t of EVAL_TYPES) {
    const c = counts[t];
    const gold = c.tp + c.fn;
    const pred = c.tp + c.fp;
    const precision = pred === 0 ? 0 : c.tp / pred;
    const recall = gold === 0 ? 0 : c.tp / gold;
    console.log(
      `${t.padEnd(7)} | ${String(gold).padStart(6)} | ${String(pred).padStart(5)} | ` +
        `${String(c.tp).padStart(5)} | ${String(c.fp).padStart(4)} | ${String(c.fn).padStart(4)} | ` +
        `${pct(c.tp, pred)} | ${pct(c.tp, gold)} | ${f1(precision, recall)}`,
    );
  }

  console.log("");
  console.log("Out-of-scope gold labels (entities we don't claim to detect):");
  const sorted = Object.entries(outOfScope).sort((a, b) => b[1] - a[1]);
  for (const [label, n] of sorted.slice(0, 15)) {
    console.log(`  ${label.padEnd(20)} ${String(n).padStart(6)}`);
  }
  const totalOoS = sorted.reduce((s, [, n]) => s + n, 0);
  console.log(`  ${"(total)".padEnd(20)} ${String(totalOoS).padStart(6)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
