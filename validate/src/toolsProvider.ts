import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { openValidationReport } from "./reportServer";

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const wikiLang = config.get("wikiLang");
  const ddgRegion = config.get("ddgLang");
  const concurrency = config.get("factCheckConcurrency");
  const maxClaimsPerRun = config.get("maxClaimsPerRun");

  const validateText = tool({
    name: "validate_text",
    description: text`
      Valide les assertions factuelles d'un texte produit par un LLM
      (synthèse, dissertation, fiche de révision, explication). Le
      pipeline est en deux temps :

        1. ANNOTATION : le LLM relit le texte et extrait chaque
           assertion vérifiable (citation verbatim, attribution
           doctrinale, fait historique, définition de concept), avec
           un niveau de confiance (high / medium / low).

        2. FACT-CHECK : pour chaque assertion medium/low, le plugin
           lance une recherche (Wikipédia + DuckDuckGo) et appelle de
           nouveau le LLM en mode juge pour décider du verdict :
           confirmed / contradicted / inconclusive, avec une URL.

      Le rapport s'ouvre dans le navigateur : le texte original est
      affiché avec des highlights colorés (vert = confirmé, ambre =
      inconclusive, rouge = contredit, bleu = haute confiance non
      vérifiée). Cliquer sur un highlight ouvre un panneau latéral
      avec le verdict, la preuve, et l'URL source.

      Quand utiliser ce tool :
        - L'élève demande « est-ce que ce que tu m'as dit est vrai ? »
          ou « vérifie tes affirmations ».
        - Le parent veut s'assurer qu'une fiche de révision n'est pas
          truffée d'hallucinations avant de la donner à l'élève.
        - Plus généralement, après toute synthèse non-triviale qui
          contient des citations, dates, ou attributions doctrinales.

      Modes d'entrée :
        - Si \`text\` est fourni → la validation démarre directement.
          PRÉFÈRE ce mode quand tu veux valider TA PROPRE réponse
          précédente : recopie-la dans cet argument.
        - Si \`text\` est omis → une page web s'ouvre avec un textarea
          pour que le parent/élève colle le texte à valider (utile
          pour valider du texte externe : un autre chat, un manuel
          scanné, un cours pris en photo).

      L'appel BLOQUE jusqu'à ce que l'utilisateur clique « Terminer »
      dans le navigateur (ou jusqu'au timeout de 30 minutes).

      Quand le tool retourne :
        \`text_report\` : récap chiffré pour l'élève — cite-le verbatim.
        \`directive\`   : consigne pour toi — applique-la, ne la cite pas.
        \`report\`      : structure complète (claims, verdicts, sources).

      Cap : ${maxClaimsPerRun} assertions vérifiées au maximum par run
      (les autres restent en haute confiance non vérifiée).
    `,
    parameters: {
      text: z
        .string()
        .min(30)
        .optional()
        .describe(
          "Texte à valider (minimum 30 caractères). Si omis, une page web s'ouvre avec un textarea pour que l'utilisateur colle le texte.",
        ),
      depth: z
        .enum(["quick", "full"])
        .optional()
        .describe(
          "quick = annotation seule (rapide, pas de recherche web). full = annotation + fact-check des assertions medium/low (lent mais utile). Default : full.",
        ),
    },
    implementation: async (args, ctx) => {
      const depth = args.depth ?? "full";
      ctx.status(`Préparation de la validation (mode ${depth})…`);
      try {
        const loaded = await ctl.client.llm.listLoaded();
        if (loaded.length === 0) {
          return { error: "Aucun LLM chargé dans LM Studio — impossible de valider." };
        }
        const model = loaded[0];
        const result = await openValidationReport({
          model,
          initialText: args.text ? args.text : null,
          wikiLang,
          ddgRegion,
          concurrency,
          maxClaimsPerRun,
          depth,
          onProgress: (ev) => {
            if (ev.kind === "ready") {
              ctx.status(
                ev.mode === "with-text"
                  ? `Navigateur ouvert · validation en cours en arrière-plan.`
                  : `Navigateur ouvert · en attente du texte à coller.`,
              );
            } else if (ev.kind === "annotating") {
              ctx.status("Extraction des assertions factuelles…");
            } else if (ev.kind === "fact-checking") {
              ctx.status(`Vérification ${ev.done}/${ev.total} · ${ev.current.slice(0, 60)}…`);
            } else if (ev.kind === "report-ready") {
              const c = ev.counts;
              ctx.status(`Rapport prêt — ${c.confirmed} confirmée(s), ${c.inconclusive} inconclusive(s), ${c.contradicted} contredite(s).`);
            } else if (ev.kind === "done") {
              ctx.status("Validation terminée.");
            } else if (ev.kind === "aborted") {
              ctx.status("Validation interrompue.");
            }
          },
        });
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [validateText];
}
