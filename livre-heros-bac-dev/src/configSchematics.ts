import { createConfigSchematics } from "@lmstudio/sdk";

export const configSchematics = createConfigSchematics()
  .field(
    "mode",
    "string",
    {
      displayName: "Mode d'inférence",
      hint: "'local' = utilise l'instance LM Studio de ce poste (localHost/localModel). 'remote' = appelle une instance distante (remoteHost/remoteModel). Tout autre valeur retombe sur 'remote'.",
    },
    "remote",
  )
  .field(
    "localHost",
    "string",
    {
      displayName: "Local — host:port",
      hint: "Instance LM Studio locale (typiquement localhost:1234).",
    },
    "localhost:1234",
  )
  .field(
    "localModel",
    "string",
    {
      displayName: "Local — modèle narrateur",
      hint: "ID du modèle chargé sur l'instance locale (ex: qwen3-14b, gpt-oss-20b).",
    },
    "qwen3-14b",
  )
  .field(
    "remoteHost",
    "string",
    {
      displayName: "Remote — host:port",
      hint: "Instance LM Studio distante qui exécute le modèle narrateur (ex: 192.168.1.232:1234).",
    },
    "192.168.1.232:1234",
  )
  .field(
    "remoteModel",
    "string",
    {
      displayName: "Remote — modèle narrateur",
      hint: "ID du modèle chargé côté remote (ex: qwen3-14b, qwen/qwen3.6-27b, openai/gpt-oss-120b). Privilégier un modèle déjà loadé.",
    },
    "qwen3-14b",
  )
  .field(
    "temperature",
    "numeric",
    {
      displayName: "Température narrateur",
      hint: "Créativité du narrateur. 0.85 marche bien pour la fiction interactive.",
      slider: { min: 0.0, max: 1.5, step: 0.05 },
    },
    0.85,
  )
  .field(
    "maxRetries",
    "numeric",
    {
      displayName: "Retries en cas de citation hallucinée",
      hint: "Nombre de tentatives correctives après une citation hors corpus. 2 = 3 essais max au total.",
      slider: { min: 0, max: 4, step: 1 },
      int: true,
    },
    2,
  )
  .field(
    "defaultNotion",
    "string",
    {
      displayName: "Notion par défaut",
      hint: "Slug de notion bac (liberte, conscience, devoir, etat, justice…). Filtre le corpus injecté.",
    },
    "liberte",
  )
  .field(
    "defaultSujet",
    "string",
    {
      displayName: "Sujet par défaut",
      hint: "Sujet de dissertation bac proposé si l'utilisateur ne précise rien.",
    },
    "La liberté est-elle l'absence de contrainte ?",
  )
  .field(
    "storageDir",
    "string",
    {
      displayName: "Dossier de persistance des sessions",
      hint: "Chemin absolu. Vide = ~/.livre-heros-bac/sessions/. Chaque session est un fichier JSONL append-only.",
    },
    "",
  )
  .build();
