import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "alwaysRedact",
    "stringArray",
    {
      displayName: "Always-redact terms",
      hint: "Strings that should be redacted in every call (e.g. your name, your address, an employer name, project codenames). Each term is matched literally and replaced with [CUSTOM_N].",
    },
    [],
  )
  .field(
    "detectInternationalPhones",
    "boolean",
    {
      displayName: "Detect international phone numbers",
      hint: "When enabled, also redact +CC… style international phone numbers (any country, not just France). Off by default — French-only detection is more precise.",
    },
    false,
  )
  .build();
