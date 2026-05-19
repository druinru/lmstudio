import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "corpusPath",
    "string",
    {
      displayName: "Corpus file (JSONL)",
      hint: "Absolute path of the JSONL file where verified citations live. Each line is a citation with at least: id, auteur, oeuvre, texte_fr, sources[]. Tilde (~) is expanded. Default: ~/citations/verified.jsonl",
    },
    "",
  )
  .field(
    "searchBackend",
    "string",
    {
      displayName: "Search backend",
      hint: "Which web-search backend to use. 'mAIsearch' calls the local Rust CLI (~/.cargo/bin/mAIsearch — supports SearXNG, DuckDuckGo, Brave, Tavily, Twitter, GitHub). 'duckduckgo' uses a simple HTML query directly (no setup). The fallback is duckduckgo if mAIsearch is missing.",
    },
    "mAIsearch",
  )
  .field(
    "fetchBackend",
    "string",
    {
      displayName: "Fetch backend",
      hint: "How to fetch a URL. 'mAIfetch' calls the local Rust CLI (handles auth sessions, YouTube, JS-heavy SPAs). 'http' uses plain HTTP (works for static pages only).",
    },
    "mAIfetch",
  )
  .field(
    "domainBlacklist",
    "string",
    {
      displayName: "Domain blacklist (comma-separated)",
      hint: "Hostnames whose results are dropped from search. Aimed at popular-citation-aggregator sites where formulations are unreliable (Babelio, Dicocitations…). Edit at will.",
    },
    "babelio.com,dicocitations.com,mon-poeme.fr,citation-celebre.com,evene.lefigaro.fr,linternaute.fr,abc-citations.com,pinterest.com,tiktok.com,youtube.com,facebook.com,instagram.com",
  )
  .field(
    "minSourcesForVerified",
    "numeric",
    {
      displayName: "Minimum sources to consider a citation verified",
      hint: "A citation must appear in at least this many DISTINCT hostnames before verify_concordance returns ok. Lower = more permissive, higher = more rigorous. 2 is the recommended floor.",
      slider: { min: 2, max: 5, step: 1 },
      int: true,
    },
    2,
  )
  .field(
    "fuzzyMatchThreshold",
    "numeric",
    {
      displayName: "Fuzzy match threshold (Levenshtein, normalized)",
      hint: "How much divergence between two formulations is still considered 'the same citation'. 0.0 = identical, 1.0 = anything matches. 0.18 (~18% divergence) tolerates accent / punctuation / minor translation differences.",
      slider: { min: 0.0, max: 0.5, step: 0.01 },
    },
    0.18,
  )
  .field(
    "maxFetchSize",
    "numeric",
    {
      displayName: "Max fetched source size (KB)",
      hint: "fetch_source truncates content past this size. Saves context for tools that ingest source text directly.",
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
      hint: "Per-URL timeout for mAIfetch / HTTP. JS-heavy SPAs may need 30-60s.",
      slider: { min: 5, max: 120, step: 5 },
      int: true,
    },
    30,
  )
  .build();
