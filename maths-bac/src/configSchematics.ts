import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field("corpusPath", "string", {
    displayName: "Corpus file (JSONL)",
    hint: "Local JSONL of verified bac-maths theorems/formulas. Default: ~/maths-bac/verified.jsonl",
  }, "")
  .field("searchBackend", "string", {
    displayName: "Search backend",
    hint: "'mAIsearch' (local Rust CLI) or 'duckduckgo' (no setup).",
  }, "mAIsearch")
  .field("fetchBackend", "string", {
    displayName: "Fetch backend",
    hint: "'mAIfetch' (local Rust CLI) or 'http' (no setup).",
  }, "mAIfetch")
  .field("extraBlacklist", "string", {
    displayName: "Additional blacklist (comma-separated)",
    hint: "Extra hostnames to filter out beyond the maths defaults.",
  }, "")
  .field("minSourcesForVerified", "numeric", {
    displayName: "Minimum sources to verify",
    hint: "Distinct hostnames required to attest a theorem/formula.",
    slider: { min: 2, max: 5, step: 1 }, int: true,
  }, 2)
  .field("fuzzyMatchThreshold", "numeric", {
    displayName: "Fuzzy match threshold (text)",
    hint: "Tolerance for textual statement variations (Levenshtein normalisée).",
    slider: { min: 0.0, max: 0.5, step: 0.01 },
  }, 0.18)
  .field("formulaFuzzyTolerance", "numeric", {
    displayName: "Fuzzy tolerance for formulas",
    hint: "Tolerance for formula variants after normalisation. 0.05 is strict.",
    slider: { min: 0.0, max: 0.2, step: 0.01 },
  }, 0.05)
  .field("maxFetchSize", "numeric", {
    displayName: "Max source size (KB)",
    hint: "Truncate fetched pages past this size.",
    slider: { min: 8, max: 512, step: 8 }, int: true,
  }, 64)
  .field("fetchTimeoutSec", "numeric", {
    displayName: "Fetch timeout (seconds)",
    hint: "Per-URL timeout.",
    slider: { min: 5, max: 120, step: 5 }, int: true,
  }, 30)
  .build();
