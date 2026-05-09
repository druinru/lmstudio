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
      hint: `Folder where students' decks live. Layout: <root>/<eleve>/decks/<deck>/{cards.md,state.json}. Default: ${DEFAULT_REVISE_ROOT}`,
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
    "sessionMaxCards",
    "numeric",
    {
      displayName: "Maximum cards per session",
      hint: "Cap on cards proposed in a single review session. Lowers the chance a small model loses track of the chain.",
      slider: { min: 5, max: 100, step: 5 },
      int: true,
    },
    20,
  )
  .build();
