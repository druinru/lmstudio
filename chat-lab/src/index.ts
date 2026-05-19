import { type PluginContext } from "@lmstudio/sdk";
import { toolsProvider } from "./toolsProvider";

export { chat_lab } from "./chatLab";
export type { ChatLabOptions, ChatLabResult } from "./chatLab";
export { TOOLS } from "./tools";
export type { Tool, ToolSchema } from "./tools";

export async function main(context: PluginContext) {
  context.withToolsProvider(toolsProvider);
}
