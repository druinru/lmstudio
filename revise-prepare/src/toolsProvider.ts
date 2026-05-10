import * as path from "node:path";
import * as os from "node:os";
import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { configSchematics } from "./configSchematics";
import {
  fetchUrlSource,
  fetchWikiSource,
  makeTextSource,
  type Source,
} from "./search";
import { generateCards } from "./generate";
import {
  appendProposedCardsToDeck,
  createDeckWithProposedCards,
  deckExists,
  makeDeckSlug,
} from "./cardsWriter";
import { openValidationSession } from "./validateServer";

function expandHome(p: string): string {
  if (p.startsWith("~")) return path.join(os.homedir(), p.slice(1));
  return p;
}

const sourceSchema = z
  .object({
    kind: z.enum(["wiki", "url", "text"]).describe(
      "wiki = recherche Wikipédia (par défaut, query = topic) ; url = page web fournie par le parent ; text = texte collé par le parent.",
    ),
    value: z.string().optional().describe(
      "Pour kind=wiki : requête de recherche (optionnel, par défaut = topic). Pour kind=url : URL HTTP/HTTPS (obligatoire). Pour kind=text : texte intégral collé par le parent (obligatoire, minimum 100 caractères).",
    ),
  })
  .optional()
  .describe(
    "Source documentaire pour la génération. Si omis, utilise une recherche Wikipédia sur le topic.",
  );

async function resolveSource(
  topic: string,
  wikiLang: string,
  source: { kind: "wiki" | "url" | "text"; value?: string } | undefined,
): Promise<Source> {
  if (!source || source.kind === "wiki") {
    const query = (source?.value && source.value.trim()) || topic;
    return await fetchWikiSource(wikiLang, query);
  }
  if (source.kind === "url") {
    if (!source.value || !source.value.trim()) {
      throw new Error("source.kind=url requiert source.value (l'URL).");
    }
    return await fetchUrlSource(source.value.trim());
  }
  // text
  if (!source.value || source.value.trim().length < 100) {
    throw new Error("source.kind=text requiert source.value (texte d'au moins 100 caractères).");
  }
  return makeTextSource(source.value, topic);
}

export async function toolsProvider(ctl: ToolsProviderController) {
  const config = ctl.getPluginConfig(configSchematics);
  const revisePath = expandHome(config.get("revisePath"));
  const eleve = config.get("eleve");
  const defaultCount = config.get("defaultCardsCount");
  const maxCount = config.get("maxCardsCount");
  const wikiLang = config.get("wikiLang");

  const reviseprepCreateDeck = tool({
    name: "revise_prepare_create_deck",
    description: text`
      Crée un nouveau deck de révision pour l'élève "${eleve}", génère
      des cartes via le LLM, et ouvre une UI navigateur pour que le
      parent valide chaque carte avant qu'elles entrent dans la pile
      SRS.

      Pipeline complet en un seul appel :
        1. Recherche d'une source (Wikipédia par défaut, ou URL/texte
           fournis par le parent).
        2. Génération de N cartes via le LLM (toi-même ou un autre modèle
           chargé) à partir du contenu de la source.
        3. Écriture des cartes dans \`<revisePath>/<eleve>/decks/<slug>/cards.md\`
           avec validated:false et un champ source citant la sous-partie
           d'origine.
        4. Ouverture d'une page web locale pour la validation par le
           parent (Accepter / Rejeter / Éditer chaque carte).
        5. À la fin, les cartes acceptées passent validated:true et
           entrent dans la pile SRS du deck.

      L'appel BLOQUE jusqu'à ce que le parent termine la validation
      (clique « Terminer », ferme l'onglet, ou jusqu'au timeout 30 min).

      Quand le tool retourne :
        \`report\`   : récap destiné à l'élève/parent — cite-le verbatim.
        \`directive\`: consigne pour toi — applique-la, ne la cite pas.

      Le slug du deck est dérivé automatiquement du \`topic\` (par
      exemple « Les rois de France » → \`les-rois-de-france\`). Si un
      deck du même slug existe déjà, le tool refuse — utilise plutôt
      \`revise_prepare_add_cards\`.
    `,
    parameters: {
      topic: z.string().min(3).describe(
        "Sujet du deck en français lisible. Sert au prompt LLM ET de base pour le slug du deck. Ex : « Les rois de France de Hugues Capet à Louis XVI ».",
      ),
      count: z.number().int().min(1).max(maxCount).optional().describe(
        `Nombre de cartes à générer (1-${maxCount}, défaut ${defaultCount}).`,
      ),
      source: sourceSchema,
    },
    implementation: async (args, ctx) => {
      const count = args.count ?? defaultCount;
      const topic = args.topic.trim();
      ctx.status(`Recherche de la source pour « ${topic} »…`);
      try {
        const source = await resolveSource(topic, wikiLang, args.source);
        ctx.status(`Source : ${source.title} (${source.content.length} caractères). Génération de ${count} cartes…`);

        const loaded = await ctl.client.llm.listLoaded();
        if (loaded.length === 0) {
          return { error: "Aucun LLM chargé dans LM Studio — impossible de générer les cartes." };
        }
        const model = loaded[0];
        const gen = await generateCards(model, source, topic, count);
        if (gen.cards.length === 0) {
          const hint = gen.raw_response.includes("[")
            ? "Le JSON était présent mais malformé."
            : "Aucun tableau JSON détecté — le modèle a peut-être épuisé son budget de tokens en raisonnement avant d'écrire le tableau (essaie un modèle plus capable, ou réduis count).";
          return {
            error: `Le LLM n'a produit aucune carte exploitable. ${hint}`,
            raw_response_tail: gen.raw_response.slice(-1500),
          };
        }
        ctx.status(`${gen.cards.length} carte(s) générée(s). Écriture du deck…`);

        const slug = makeDeckSlug(topic);
        if (await deckExists(revisePath, eleve, slug)) {
          return {
            error: `Un deck du slug « ${slug} » existe déjà. Utilise revise_prepare_add_cards pour y ajouter des cartes, ou choisis un autre topic.`,
          };
        }
        const written = await createDeckWithProposedCards(
          revisePath,
          eleve,
          slug,
          topic,
          gen.cards,
          source,
        );
        ctx.status(`Deck créé. Ouverture de l'UI de validation…`);

        const result = await openValidationSession({
          revisePath,
          eleve,
          deck: slug,
          onProgress: (ev) => {
            if (ev.kind === "ready") {
              ctx.status(`Navigateur ouvert · ${ev.queue_size} carte(s) à valider.`);
            } else if (ev.kind === "decided") {
              ctx.status(`Carte ${ev.position}/${ev.total} ${ev.decision === "accept" ? "acceptée" : "rejetée"}${ev.edited ? " (modifiée)" : ""}.`);
            } else if (ev.kind === "complete") {
              ctx.status(`Validation terminée — ${ev.accepted} acceptée(s), ${ev.rejected} rejetée(s).`);
            } else if (ev.kind === "aborted") {
              ctx.status(`Validation interrompue (${ev.decided_count}/${ev.total} décidées).`);
            }
          },
        });

        return {
          ...result,
          cards_path: written.cards_path,
          source: { title: source.title, citation: source.citation },
          generated: gen.cards.length,
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseprepAddCards = tool({
    name: "revise_prepare_add_cards",
    description: text`
      Ajoute des cartes à un deck existant pour l'élève "${eleve}".
      Même pipeline que revise_prepare_create_deck (recherche →
      génération → écriture validated:false → UI de validation), mais
      append à un deck déjà présent au lieu de créer un nouveau dossier.

      Utilise ce tool quand l'élève dit « ajoute 5 cartes sur Henri IV
      au deck histoire » : le deck \`histoire\` existe déjà, on
      complète. Si le deck n'existe pas, le tool retourne une erreur —
      passe alors à \`revise_prepare_create_deck\`.

      L'appel BLOQUE jusqu'à fin de validation. \`report\`/\`directive\`
      mêmes conventions que revise_prepare_create_deck.
    `,
    parameters: {
      deck: z.string().min(1).describe(
        "Slug du deck existant (le nom du dossier sous decks/). Utilise revise_list_decks ou revise_find pour le résoudre si l'élève donne une formulation libre.",
      ),
      topic: z.string().min(3).describe(
        "Sujet précis des cartes à ajouter, en français lisible. Sert au prompt LLM. Ex : « Henri IV : édit de Nantes et conversion ».",
      ),
      count: z.number().int().min(1).max(maxCount).optional().describe(
        `Nombre de cartes à générer (1-${maxCount}, défaut ${defaultCount}).`,
      ),
      source: sourceSchema,
    },
    implementation: async (args, ctx) => {
      const count = args.count ?? defaultCount;
      const topic = args.topic.trim();
      try {
        if (!(await deckExists(revisePath, eleve, args.deck))) {
          return {
            error: `Le deck « ${args.deck} » n'existe pas pour l'élève « ${eleve} ». Utilise revise_prepare_create_deck pour le créer, ou revise_list_decks pour vérifier le nom.`,
          };
        }
        ctx.status(`Recherche de la source pour « ${topic} »…`);
        const source = await resolveSource(topic, wikiLang, args.source);
        ctx.status(`Source : ${source.title}. Génération de ${count} cartes…`);

        const loaded = await ctl.client.llm.listLoaded();
        if (loaded.length === 0) {
          return { error: "Aucun LLM chargé dans LM Studio — impossible de générer les cartes." };
        }
        const model = loaded[0];
        const gen = await generateCards(model, source, topic, count);
        if (gen.cards.length === 0) {
          const hint = gen.raw_response.includes("[")
            ? "Le JSON était présent mais malformé."
            : "Aucun tableau JSON détecté — le modèle a peut-être épuisé son budget de tokens en raisonnement avant d'écrire le tableau.";
          return {
            error: `Le LLM n'a produit aucune carte exploitable. ${hint}`,
            raw_response_tail: gen.raw_response.slice(-1500),
          };
        }
        ctx.status(`${gen.cards.length} carte(s) générée(s). Append au deck…`);
        const written = await appendProposedCardsToDeck(
          revisePath,
          eleve,
          args.deck,
          gen.cards,
          source,
        );
        ctx.status(`Cartes ajoutées. Ouverture de l'UI de validation…`);

        const result = await openValidationSession({
          revisePath,
          eleve,
          deck: args.deck,
          onProgress: (ev) => {
            if (ev.kind === "ready") {
              ctx.status(`Navigateur ouvert · ${ev.queue_size} carte(s) en attente.`);
            } else if (ev.kind === "decided") {
              ctx.status(`Carte ${ev.position}/${ev.total} ${ev.decision === "accept" ? "acceptée" : "rejetée"}${ev.edited ? " (modifiée)" : ""}.`);
            } else if (ev.kind === "complete") {
              ctx.status(`Validation terminée — ${ev.accepted} acceptée(s), ${ev.rejected} rejetée(s).`);
            } else if (ev.kind === "aborted") {
              ctx.status(`Validation interrompue (${ev.decided_count}/${ev.total}).`);
            }
          },
        });

        return {
          ...result,
          cards_path: written.cards_path,
          source: { title: source.title, citation: source.citation },
          generated: gen.cards.length,
        };
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  const reviseprepValidate = tool({
    name: "revise_prepare_validate",
    description: text`
      Ré-ouvre l'UI de validation sur les cartes en attente
      (validated:false) d'un deck existant. Sert quand le parent a
      fermé l'onglet sans tout valider, ou quand des cartes ont été
      générées mais pas encore revues.

      Pas de génération ici — juste l'UI navigateur sur les cartes
      déjà présentes en validated:false.

      L'appel BLOQUE jusqu'à fin de validation. \`report\` à citer
      verbatim, \`directive\` interne.
    `,
    parameters: {
      deck: z.string().min(1).describe("Slug du deck à valider."),
    },
    implementation: async (args, ctx) => {
      try {
        if (!(await deckExists(revisePath, eleve, args.deck))) {
          return { error: `Le deck « ${args.deck} » n'existe pas pour l'élève « ${eleve} ».` };
        }
        ctx.status(`Ouverture de l'UI de validation sur « ${args.deck} »…`);
        const result = await openValidationSession({
          revisePath,
          eleve,
          deck: args.deck,
          onProgress: (ev) => {
            if (ev.kind === "ready") {
              ctx.status(`Navigateur ouvert · ${ev.queue_size} carte(s) à valider.`);
            } else if (ev.kind === "decided") {
              ctx.status(`Carte ${ev.position}/${ev.total} ${ev.decision === "accept" ? "acceptée" : "rejetée"}${ev.edited ? " (modifiée)" : ""}.`);
            } else if (ev.kind === "complete") {
              ctx.status(`Validation terminée — ${ev.accepted} acceptée(s), ${ev.rejected} rejetée(s).`);
            } else if (ev.kind === "aborted") {
              ctx.status(`Validation interrompue (${ev.decided_count}/${ev.total}).`);
            }
          },
        });
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [reviseprepCreateDeck, reviseprepAddCards, reviseprepValidate];
}
