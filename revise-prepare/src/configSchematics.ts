import * as path from "node:path";
import * as os from "node:os";
import { createConfigSchematics } from "@lmstudio/sdk";

const DEFAULT_REVISE_ROOT = path.join(os.homedir(), "Documents", "revise");

export const configSchematics = createConfigSchematics()
  .field(
    "revisePath",
    "string",
    {
      displayName: "Revise root path",
      hint: `Folder where students' decks live. Must match the revise plugin's setting. Layout: <root>/<eleve>/decks/<deck>/cards.md. Default: ${DEFAULT_REVISE_ROOT}`,
    },
    DEFAULT_REVISE_ROOT,
  )
  .field(
    "eleve",
    "string",
    {
      displayName: "Current student",
      hint: "Name of the student whose decks are active. Each student has their own subfolder under the revise root. Default: 'default' (single-student setup).",
    },
    "default",
  )
  .field(
    "defaultCardsCount",
    "numeric",
    {
      displayName: "Default cards per generation",
      hint: "How many cards to generate by default when the parent doesn't specify. Cap to avoid hammering the LLM with huge requests.",
      slider: { min: 5, max: 30, step: 1 },
      int: true,
    },
    10,
  )
  .field(
    "maxCardsCount",
    "numeric",
    {
      displayName: "Maximum cards per generation",
      hint: "Hard ceiling on the number of cards a single generation call will produce, even if the parent asks for more.",
      slider: { min: 10, max: 50, step: 5 },
      int: true,
    },
    25,
  )
  .field(
    "wikiLang",
    "string",
    {
      displayName: "Wikipedia language",
      hint: "Language code for Wikipedia search and fetch (e.g. 'fr', 'en'). The plugin queries https://<lang>.wikipedia.org for source material.",
    },
    "fr",
  )
  .build();
