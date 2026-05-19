import { createConfigSchematics } from "@lmstudio/sdk";
import { PHILO_BLACKLIST } from "./bo-data";

export const configSchematics = createConfigSchematics()
  .field(
    "corpusPath",
    "string",
    {
      displayName: "Corpus file (JSONL)",
      hint: "Absolute path of the JSONL of verified bac philo citations. Default: ~/philo-citations/verified.jsonl. Tilde (~) is expanded.",
    },
    "",
  )
  .field(
    "searchBackend",
    "string",
    {
      displayName: "Search backend",
      hint: "'mAIsearch' (local Rust CLI) or 'duckduckgo' (HTML fallback, no setup).",
    },
    "mAIsearch",
  )
  .field(
    "fetchBackend",
    "string",
    {
      displayName: "Fetch backend",
      hint: "'mAIfetch' (local Rust CLI, handles JS, auth) or 'http' (static HTML only).",
    },
    "mAIfetch",
  )
  .field(
    "extraBlacklist",
    "string",
    {
      displayName: "Additional domain blacklist",
      hint: "Comma-separated extra hostnames to filter out (in addition to the philo defaults: " + PHILO_BLACKLIST.slice(0, 4).join(", ") + "…).",
    },
    "",
  )
  .field(
    "minSourcesForVerified",
    "numeric",
    {
      displayName: "Minimum sources to verify",
      hint: "At least this many DISTINCT hostnames must attest a citation. 2 is the bac standard.",
      slider: { min: 2, max: 5, step: 1 },
      int: true,
    },
    2,
  )
  .field(
    "fuzzyMatchThreshold",
    "numeric",
    {
      displayName: "Fuzzy match threshold",
      hint: "Tolerance for translation variants / accents (Levenshtein, normalized). 0.18 is recommended.",
      slider: { min: 0.0, max: 0.5, step: 0.01 },
    },
    0.18,
  )
  .field(
    "maxFetchSize",
    "numeric",
    {
      displayName: "Max source size (KB)",
      hint: "Truncate fetched pages past this size.",
      slider: { min: 8, max: 512, step: 8 },
      int: true,
    },
    64,
  )
  .field(
    "fetchTimeoutSec",
    "numeric",
    {
      displayName: "Fetch timeout (seconds)",
      hint: "Per-URL timeout.",
      slider: { min: 5, max: 120, step: 5 },
      int: true,
    },
    30,
  )
  .build();
