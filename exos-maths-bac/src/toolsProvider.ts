import { text, tool, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { CHAPITRES, curateFiche, type Chapitre } from "./engine";

const CHAPITRE_KEYS = ["suites", "derivation", "binomiale", "integrales"] as const;

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);

  function cfg() {
    const host = (config.get("lmstudioHost") || "192.0.2.1:1234").trim();
    return {
      baseUrl: `http://${host}/v1`,
      modele: (config.get("modele") || "openai/gpt-oss-20b").trim(),
      concurrency: config.get("concurrency") ?? 3,
      temperature: config.get("temperature") ?? 0.2,
      timeoutMs: config.get("timeoutMs") ?? 120000,
    };
  }

  const generer = tool({
    name: "generer_fiche_maths",
    description: text`
      Génère une fiche d'exercices de maths bac (terminale) sous forme de
      markdown prêt à afficher, en utilisant un pipeline hybride :
      générateur déterministe paramétrique (justesse mathématique garantie)
      + curateur LLM local (habillage pédagogique, énoncés contextualisés).

      Chapitres disponibles : "suites" (arithmétiques/géométriques, sommes,
      nature), "derivation" (monômes, polynômes, valeur en un point,
      tangente, points critiques), "binomiale" (P(X=k), P(X≥k), E/V,
      seuil), "integrales" (primitives, intégrale définie, condition
      initiale).

      Le résultat est un markdown complet (énoncés + corrigés + valeurs
      exactes). Aucune erreur arithmétique possible : si le LLM curateur
      altère un calcul, un garde-fou détecte et retombe sur un rendu
      déterministe pour l'exo concerné.

      USAGE typique : "fais-moi 6 exos sur la dérivation",
      "donne-moi une fiche d'intégrales niveau terminale".
    `,
    parameters: {
      chapitre: z
        .enum(CHAPITRE_KEYS)
        .describe("Chapitre. 'suites', 'derivation', 'binomiale' ou 'integrales'."),
      n: z
        .number()
        .int()
        .min(1)
        .max(20)
        .optional()
        .describe("Nombre d'exercices. Défaut : 6."),
      seed: z
        .number()
        .int()
        .optional()
        .describe(
          "Seed pour la reproductibilité. Par défaut, on tire au sort " +
            "pour que chaque appel produise une fiche différente.",
        ),
    },
    implementation: async ({ chapitre, n, seed }) => {
      const c = cfg();
      const effectiveSeed = seed ?? Math.floor(Math.random() * 1_000_000);
      const effectiveN = n ?? 6;

      const t0 = Date.now();
      const fiche = CHAPITRES[chapitre as Chapitre].genererFiche({
        n: effectiveN,
        seed: effectiveSeed,
      });
      const { markdown, stats } = await curateFiche(fiche, {
        chapitre,
        model: c.modele,
        baseUrl: c.baseUrl,
        concurrency: c.concurrency,
        temperature: c.temperature,
        // timeoutMs s'applique par appel chat dans le client.
      });
      const dt = (Date.now() - t0) / 1000;

      return {
        markdown,
        meta: {
          chapitre,
          n: effectiveN,
          seed: effectiveSeed,
          modele: c.modele,
          concurrency: c.concurrency,
          duree_secondes: Number(dt.toFixed(1)),
          curated: stats.curated,
          total: stats.exos,
          fallback: stats.fallback,
          tokens: stats.totalTokens,
          fallbackReasons: stats.fallbackReasons,
        },
        message:
          stats.fallback > 0
            ? `Fiche générée en ${dt.toFixed(1)}s. ${stats.curated}/${stats.exos} exos habillés par le LLM, ${stats.fallback} en rendu déterministe (garde-fou actif).`
            : `Fiche générée en ${dt.toFixed(1)}s. ${stats.curated}/${stats.exos} exos habillés, aucun fallback.`,
      };
    },
  });

  return [generer];
}
