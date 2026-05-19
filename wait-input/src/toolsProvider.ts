import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { wait_input } from "./waitInput";

export async function toolsProvider(_ctl: ToolsProviderController) {
  const waitInputTool = tool({
    name: "wait_input",
    description: text`
      Open a small QCM questionnaire in the user's default browser (4
      lambda questions, 4 options each) and **block until the user
      submits**. Returns every answer back to you.

      Use this when you need a quick interactive checkpoint with the user
      where the LLM should pause and wait for structured input rather
      than free-form chat. The tool only resolves once the user clicks
      "Envoyer mes réponses" in the browser.

      The result includes \`answers[]\` (one entry per question with
      \`id\`, \`question\`, \`choice_index\`, \`choice\`) and the total
      \`duration_ms\`.

      Do NOT call this tool back-to-back without showing the previous
      answers to the user first — it opens a new browser tab each time.
    `,
    parameters: {},
    implementation: async (_args, ctx) => {
      ctx.status("Lancement du serveur HTTP et ouverture du navigateur…");
      try {
        const result = await wait_input({
          onProgress: (ev) => {
            if (ev.last_change) {
              const shortQ =
                ev.last_change.question.split("—").pop()?.trim() ?? ev.last_change.question;
              ctx.status(
                `(${ev.answered}/${ev.total}) ${shortQ} → ${ev.last_change.choice}`,
              );
            } else {
              ctx.status(`En attente — ${ev.answered}/${ev.total} répondues…`);
            }
          },
        });
        ctx.status(`Réponses reçues (${result.answers.length} questions).`);
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [waitInputTool];
}
