import * as crypto from "node:crypto";

// OpenAI-compatible tool schema (LM Studio's API mirrors this).
export type ToolSchema = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ToolExecutor = (args: unknown) => unknown | Promise<unknown>;

export type Tool = {
  schema: ToolSchema;
  execute: ToolExecutor;
};

function makeTool(
  name: string,
  description: string,
  parameters: Record<string, unknown>,
  execute: ToolExecutor,
): Tool {
  return { schema: { type: "function", function: { name, description, parameters } }, execute };
}

export const TOOLS: Tool[] = [
  makeTool(
    "get_current_time",
    "Returns the current local time as an ISO 8601 string. Takes no arguments.",
    { type: "object", properties: {}, required: [] },
    () => ({ now: new Date().toISOString() }),
  ),

  makeTool(
    "roll_dice",
    "Roll a single fair die with the given number of sides and return the result.",
    {
      type: "object",
      properties: {
        sides: {
          type: "integer",
          minimum: 2,
          maximum: 1000,
          description: "Number of sides on the die (e.g. 6 for a standard cube).",
        },
      },
      required: ["sides"],
    },
    (args) => {
      const { sides } = args as { sides: number };
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) {
        throw new Error("sides must be an integer in [2, 1000]");
      }
      return { sides, result: Math.floor(Math.random() * sides) + 1 };
    },
  ),

  makeTool(
    "generate_uuid",
    "Generate a fresh random UUID v4. Takes no arguments.",
    { type: "object", properties: {}, required: [] },
    () => ({ uuid: crypto.randomUUID() }),
  ),

  makeTool(
    "string_stats",
    "Compute basic statistics about a string: total characters, words, and lines.",
    {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The string to analyze.",
        },
      },
      required: ["text"],
    },
    (args) => {
      const { text } = args as { text: string };
      if (typeof text !== "string") throw new Error("text must be a string");
      const chars = text.length;
      const words = text.trim().length === 0 ? 0 : text.trim().split(/\s+/).length;
      const lines = text === "" ? 0 : text.split(/\r?\n/).length;
      return { chars, words, lines };
    },
  ),
];

export function findTool(name: string): Tool | undefined {
  return TOOLS.find((t) => t.schema.function.name === name);
}

export function toolSchemas(): ToolSchema[] {
  return TOOLS.map((t) => t.schema);
}
