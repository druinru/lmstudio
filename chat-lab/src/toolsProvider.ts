import { tool, text, type ToolsProviderController } from "@lmstudio/sdk";
import { z } from "zod";
import { chat_lab } from "./chatLab";

export async function toolsProvider(_ctl: ToolsProviderController) {
  const chatLabTool = tool({
    name: "chat_lab",
    description: text`
      Open a chat sandbox in the user's default browser. The sandbox runs
      its OWN conversation with a LM Studio model and uses **hand-crafted
      tools** (get_current_time, roll_dice, generate_uuid, string_stats)
      that the inner LLM can call. **Blocks until the user clicks
      "Terminer"**.

      Use this to demonstrate or experiment with tool-calling behavior of
      a local model. The sandbox is independent: messages between the
      user and the inner LLM do NOT appear in this conversation.

      Returns a \`summary\` (model used, turn count, tools used) and the
      full \`transcript\` of the inner chat. Always cite \`summary\` to
      the user — the transcript is for your reference only.

      ⚠ Caveat: if LM Studio is configured with numParallelSessions=1
      (default), this tool may deadlock with the current outer
      conversation since both share the same model session. For reliable
      testing, develop standalone via \`node dist/test.js\` first.
    `,
    parameters: {
      system_prompt: z
        .string()
        .optional()
        .describe(
          "Optional system prompt for the inner LLM. If omitted, a default 'use tools when applicable' prompt is used.",
        ),
    },
    implementation: async (args, ctx) => {
      ctx.status("Démarrage du chat-lab et ouverture du navigateur…");
      try {
        const result = await chat_lab({
          systemPrompt: args.system_prompt,
        });
        ctx.status(
          `Session terminée — ${result.turn_count} tour(s), ${result.tool_calls_total} tool call(s).`,
        );
        return result;
      } catch (e) {
        return { error: e instanceof Error ? e.message : String(e) };
      }
    },
  });

  return [chatLabTool];
}
