import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "wikiLang",
    "string",
    {
      displayName: "Wikipedia language",
      hint: "Language code for Wikipedia fact-check lookups (e.g. 'fr', 'en'). The plugin queries https://<lang>.wikipedia.org for concept verification.",
    },
    "fr",
  )
  .field(
    "ddgLang",
    "string",
    {
      displayName: "DuckDuckGo region",
      hint: "Region code for DuckDuckGo HTML search (e.g. 'fr-fr', 'wt-wt' for international). Affects which results surface for citation lookups.",
    },
    "fr-fr",
  )
  .field(
    "factCheckConcurrency",
    "numeric",
    {
      displayName: "Fact-check concurrency",
      hint: "How many claims to verify in parallel. Higher = faster but heavier on the search backends. Keep modest to stay polite.",
      slider: { min: 1, max: 8, step: 1 },
      int: true,
    },
    3,
  )
  .field(
    "maxClaimsPerRun",
    "numeric",
    {
      displayName: "Max claims to fact-check",
      hint: "Hard cap on the number of medium/low-confidence claims actually checked against the web. Annotation always extracts everything; this caps the slow step.",
      slider: { min: 5, max: 30, step: 1 },
      int: true,
    },
    15,
  )
  .build();
