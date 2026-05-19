import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "lmstudioHost",
    "string",
    {
      displayName: "LM Studio host:port (curateur)",
      hint: "Instance LM Studio qui sert le modèle curateur (OpenAI-compatible). Peut être local (localhost:1234) ou distant (ex: 192.0.2.1:1234).",
    },
    "192.0.2.1:1234",
  )
  .field(
    "modele",
    "string",
    {
      displayName: "Modèle curateur",
      hint: "ID du modèle chargé sur l'instance LM Studio. Recommandé: openai/gpt-oss-20b (rapide, c=3 → ~13s pour 6 exos), nousresearch/hermes-4-70b (qualité prod, c=1 obligatoire).",
    },
    "openai/gpt-oss-20b",
  )
  .field(
    "concurrency",
    "numeric",
    {
      displayName: "Concurrence",
      hint: "Nombre d'appels LLM simultanés. Sweet spot c=3 pour gpt-oss-20b. Forcer 1 pour les modèles ≥30B (saturation côté LM Studio).",
      slider: { min: 1, max: 8, step: 1 },
      int: true,
    },
    3,
  )
  .field(
    "temperature",
    "numeric",
    {
      displayName: "Température curateur",
      hint: "Créativité du LLM curateur. 0.2 = recopiage fidèle (recommandé). Au-dessus de 0.5, plus de variété mais plus de fallbacks détectés par verify.",
      slider: { min: 0, max: 1, step: 0.05 },
    },
    0.2,
  )
  .field(
    "timeoutMs",
    "numeric",
    {
      displayName: "Timeout par appel LLM (ms)",
      hint: "Timeout d'un appel chat individuel. 120s couvre largement les modèles ≤70B.",
      slider: { min: 10000, max: 600000, step: 5000 },
      int: true,
    },
    120000,
  )
  .build();
