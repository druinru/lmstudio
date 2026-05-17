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
  .field(
    "detectPiiWithModel",
    "boolean",
    {
      displayName: "Detect PII with ML model (experimental)",
      hint: "Run a multilingual XLM-RoBERTa PII model alongside the regex detectors. First call downloads ~280 MB of weights. Slower than regex-only, but catches unstructured PII the regex can't: names, addresses, dates, ID documents. The sub-options below pick which categories are emitted.",
    },
    false,
  )
  .field(
    "modelDetectNames",
    "boolean",
    {
      displayName: "  · Names → [NOM_N]",
      hint: "Detect GIVENNAME/SURNAME from the model. Complements names passed by the host LLM via the `names` argument.",
    },
    true,
  )
  .field(
    "modelDetectAddresses",
    "boolean",
    {
      displayName: "  · Addresses → [ADDRESS_N]",
      hint: "Detect STREET, CITY, STATE, COUNTRY, BUILDINGNUM, ZIPCODE from the model. Introduces a new ADDRESS pseudonym type.",
    },
    false,
  )
  .field(
    "modelDetectDates",
    "boolean",
    {
      displayName: "  · Dates → [DATE_N]",
      hint: "Detect DATE and TIME from the model. Introduces a new DATE pseudonym type. Risk of over-redaction (any date in the text gets caught).",
    },
    false,
  )
  .field(
    "modelDetectIdDocs",
    "boolean",
    {
      displayName: "  · ID documents → [IDDOC_N]",
      hint: "Detect PASSPORTNUM, DRIVERLICENSENUM, IDCARDNUM from the model. Introduces a new IDDOC pseudonym type.",
    },
    false,
  )
  .build();
