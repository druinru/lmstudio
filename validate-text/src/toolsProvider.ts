import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import { searchCombined } from "./searchWeb";
import { runVerdict } from "./verdict";

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const wikiLang = config.get("wikiLang");
  const ddgRegion = config.get("ddgLang");
  const promptLang: "fr" | "en" = config.get("useEnglishPrompts") ? "en" : "fr";

  const validateText = tool({
    name: "validate_text",
    description: text`
      Fact-check d'UNE assertion factuelle contre Wikipédia + DuckDuckGo.
      Pas de navigateur, pas d'interface — retour direct dans le chat.
      Pipeline interne : DDG + Wikipédia → pré-check lexical → 1 appel LLM → verdict.
      Temps typique : 5-15 s sur un modèle 4B local.

      C'EST TON OUTIL DE PREMIER RECOURS pour toute affirmation vérifiable.
      Avant de répondre à partir de ta mémoire, demande-toi : est-ce une
      assertion factuelle (date, chiffre, nom, attribution, événement) ?
      Si oui → appelle ce tool. Ta mémoire peut être périmée ou hallucinée.

      QUAND APPELER (avec text = l'assertion atomique reformulée, PAS la question) :

        - Question « est-ce vrai que X ? » / « X est-il exact ? » / « X existe-t-il ? »
            user: « Est-ce vrai qu'Apple va sortir un Mac mini Neo ? »
              → validate_text({ text: "Apple va sortir un Mac mini Neo." })
            user: « La Tour Eiffel mesure 432 m ? »
              → validate_text({ text: "La Tour Eiffel mesure 432 mètres." })
            user: « C'est qui le PDG actuel d'Apple ? »
              → validate_text({ text: "Tim Cook est le PDG actuel d'Apple." })

        - Demande explicite de vérification (« vérifie », « source ? », « tu es sûr ? »)
          → text = l'assertion à vérifier (ta réponse précédente reformulée
            en assertion atomique, pas un paragraphe).

        - Fait précis : daté, chiffré, attribué (citation, doctrine), récent
          (post-cutoff). Réflexe par défaut : VÉRIFIE D'ABORD.

      QUAND NE PAS APPELER :
        - Raisonnement pur (2+2, logique, code, math).
        - Opinion subjective (« qu'en penses-tu »).
        - Génération créative (« écris un poème »).
        - Procédure (« comment faire X »).
        - Texte long (plusieurs assertions imbriquées) → utiliser le plugin
          validate_doc à la place (annotation + highlights inline).

      RETOUR :
        \`text_report\` : récap court à citer verbatim à l'utilisateur.
        \`verdict\`     : "confirmed" | "contradicted" | "inconclusive".
        \`evidence\`    : phrase courte extraite d'un snippet.
        \`source_url\`  : URL de la source.
        \`hits_count\`  : nombre de snippets utilisés.

      Une assertion = un appel. Pour vérifier N assertions, appelle N fois.
    `,
    parameters: {
      text: z
        .string()
        .min(8)
        .describe(
          "L'assertion atomique à vérifier (8 caractères minimum). " +
          "Pour une question utilisateur (« est-ce vrai que X »), reformule en assertion (« X. ») et passe-la ici. " +
          "Une seule assertion par appel — découpe si nécessaire.",
        ),
    },
    implementation: async (args, ctx) => {
      const claim = args.text.trim();
      ctx.status(`Recherche Wikipédia + DuckDuckGo…`);
      let hits;
      try {
        hits = await searchCombined(claim, { wikiLang, ddgRegion });
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        return { error: `Échec de la recherche web : ${message}` };
      }
      ctx.status(`${hits.length} snippet(s) trouvé(s) · verdict en cours…`);

      const loaded = await ctl.client.llm.listLoaded();
      if (loaded.length === 0) {
        return { error: "Aucun LLM chargé dans LM Studio — impossible de juger." };
      }
      const model = loaded[0];

      const result = await runVerdict(model, claim, { hits, lang: promptLang });

      const text_report = buildTextReport(claim, result);
      ctx.status(`Verdict : ${result.verdict}`);
      return {
        text_report,
        directive:
          "Cite text_report verbatim à l'utilisateur. Si verdict=inconclusive, propose de reformuler la requête ou de creuser sur un point précis.",
        verdict: result.verdict,
        evidence: result.evidence,
        source_url: result.source_url,
        hits_count: result.hits_count,
      };
    },
  });

  return [validateText];
}

function buildTextReport(claim: string, r: { verdict: string; evidence: string; source_url: string; hits_count: number }): string {
  const label = r.verdict === "confirmed" ? "✅ Confirmée"
              : r.verdict === "contradicted" ? "❌ Contredite"
              : "⚠️ Inconclusive";
  const lines = [
    `${label} — « ${claim} »`,
    r.evidence ? `Preuve : ${r.evidence}` : "",
    r.source_url ? `Source : ${r.source_url}` : "",
    `(${r.hits_count} snippet(s) consulté(s))`,
  ];
  return lines.filter(Boolean).join("\n");
}
