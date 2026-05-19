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
      hint: "Region code for DuckDuckGo HTML search (e.g. 'fr-fr', 'wt-wt' for international).",
    },
    "fr-fr",
  )
  .field(
    "useEnglishPrompts",
    "boolean",
    {
      displayName: "Use English system prompts",
      hint: "Small models often follow English instructions more reliably. The 'evidence' field stays in the snippet's original language regardless.",
    },
    true,
  )
  .build();
