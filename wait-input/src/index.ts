import { type PluginContext } from "@lmstudio/sdk";
import { toolsProvider } from "./toolsProvider";

export { wait_input } from "./waitInput";
export type { Question, Answer, WaitInputResult, WaitInputOptions } from "./waitInput";

export async function main(context: PluginContext) {
  context.withToolsProvider(toolsProvider);
}
