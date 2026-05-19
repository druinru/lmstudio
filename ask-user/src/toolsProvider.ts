import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { ask_user } from "./askUser";

export async function toolsProvider(_ctl: ToolsProviderController) {
  const askUserTool = tool({
    name: "ask_user",
    description: text`
      Open a small form in the user's default browser with **one question**
      you provide and a list of multiple-choice answers. **Blocks until the
      user submits**. Returns the chosen option (or a free-text answer if
      \`allow_free_response\` is true and the user picks "Autre").

      Use this when you need a clear interactive checkpoint with the user
      and free-form chat is ambiguous — picking a deck, confirming a
      destructive action, choosing a tone, asking a single rating
      question, etc. Do NOT use it to chat or for back-to-back questions
      (each call opens a new browser tab).

      The result includes a pre-formatted \`summary\` field that you can
      cite directly to the user. Always prefer citing \`summary\` over
      reconstructing from \`choice\` / \`choice_kind\` to avoid mistakes.

      Examples:
        ask_user({ question: "Quel deck veux-tu réviser ?",
                   options: ["Histoire", "Maths", "Anglais"] })
        ask_user({ question: "On continue ou on s'arrête ?",
                   options: ["Continue", "Pause"] })
        ask_user({ question: "Comment décrirais-tu ta journée ?",
                   options: ["Très bien", "Correct", "Difficile"],
                   allow_free_response: true })
    `,
    parameters: {
      question: z
        .string()
        .min(1)
        .describe("The single question to ask the user, in their language."),
      options: z
        .array(z.string().min(1))
        .min(2)
        .max(8)
        .describe(
          "Between 2 and 8 multiple-choice options. Each option is a short label (1-6 words).",
        ),
      allow_free_response: z
        .boolean()
        .optional()
        .describe(
          "If true, an extra 'Autre — réponse libre' option appears with a text area. Default false.",
        ),
    },
    implementation: async (args, ctx) => {
      ctx.status("Ouverture du navigateur…");
      try {
        const result = await ask_user({
          question: args.question,
          options: args.options,
          allowFreeResponse: args.allow_free_response ?? false,
          onProgress: (ev) => {
            if (ev.kind === "selected") {
              ctx.status(`Sélection : ${ev.option}`);
            } else if (ev.kind === "free_selected") {
              ctx.status("Réponse libre activée — saisie en cours…");
            } else if (ev.kind === "free_typing") {
              ctx.status(`Saisie libre (${ev.length} caractère(s))…`);
            }
          },
        });
        ctx.status(`Réponse soumise (${result.choice_kind}).`);
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [askUserTool];
}
