import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "allowedPaths",
    "stringArray",
    {
      displayName: "Allowed root paths",
      hint: "Absolute paths (~ allowed) under which .docx files can be read or written. If empty, all paths are refused — set at least one root.",
    },
    [],
  )
  .field(
    "defaultFontFamily",
    "string",
    {
      displayName: "Default font family",
      hint: "Font used for body text in generated .docx. 'Calibri' is Word's modern default; 'Times New Roman' for a classic look.",
    },
    "Calibri",
  )
  .field(
    "defaultFontSizePt",
    "numeric",
    {
      displayName: "Default font size (pt)",
      hint: "Body text size in points for generated .docx.",
      slider: { min: 8, max: 18, step: 1 },
      int: true,
    },
    11,
  )
  .field(
    "pageMargin",
    "select",
    {
      displayName: "Page margin",
      hint: "Margin preset applied to generated .docx. normal ≈ 2.54cm, narrow ≈ 1.27cm, wide ≈ 5.08cm.",
      options: [
        { value: "normal", displayName: "normal (2.54cm)" },
        { value: "narrow", displayName: "narrow (1.27cm)" },
        { value: "wide", displayName: "wide (5.08cm)" },
      ],
    },
    "normal",
  )
  .field(
    "preserveListStyles",
    "boolean",
    {
      displayName: "Preserve list styles",
      hint: "Keep bullet/numbered list formatting from the markdown source. Disable to render every list as bulleted.",
    },
    true,
  )
  .field(
    "maxFileSizeMb",
    "numeric",
    {
      displayName: "Max file size (MB)",
      hint: ".docx larger than this are refused on read. Generated files are not capped.",
      slider: { min: 1, max: 500, step: 1 },
      int: true,
    },
    50,
  )
  .field(
    "verboseLogging",
    "boolean",
    {
      displayName: "Verbose logging",
      hint: "Log each conversion to the plugin console.",
    },
    false,
  )
  .build();
