import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "sandboxPath",
    "string",
    {
      displayName: "Chemin du sandbox exos-maths",
      hint: "Chemin absolu vers ton clone local du sandbox exos-maths (le plugin spawn node sur ce dossier). À configurer obligatoirement avant utilisation.",
    },
    "",
  )
  .field(
    "lmstudioHost",
    "string",
    {
      displayName: "LM Studio host:port",
      hint: "Instance LM Studio qui sert le modèle curateur (OpenAI-compatible).",
    },
    "192.0.2.1:1234",
  )
  .field(
    "modele",
    "string",
    {
      displayName: "Modèle curateur",
      hint: "ID du modèle chargé sur l'instance LM Studio. Recommandé: openai/gpt-oss-20b (rapide), nousresearch/hermes-4-70b (qualité prod).",
    },
    "openai/gpt-oss-20b",
  )
  .field(
    "concurrency",
    "numeric",
    {
      displayName: "Concurrence",
      hint: "Nombre d'appels LLM simultanés. Sweet spot c=3 pour gpt-oss-20b. Forcer 1 pour les 70B.",
      slider: { min: 1, max: 8, step: 1 },
      int: true,
    },
    3,
  )
  .field(
    "timeoutMs",
    "numeric",
    {
      displayName: "Timeout (ms)",
      hint: "Timeout du spawn cli.mjs. Une fiche 6 exos avec gpt-oss-20b c=3 ≈ 14s.",
      slider: { min: 10000, max: 600000, step: 5000 },
      int: true,
    },
    120000,
  )
  .build();
