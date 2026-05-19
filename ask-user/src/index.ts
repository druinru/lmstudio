import { type PluginContext } from "@lmstudio/sdk";
import { toolsProvider } from "./toolsProvider";

export { ask_user } from "./askUser";
export type { AskUserOptions, AskUserResult, ProgressEvent } from "./askUser";

export async function main(context: PluginContext) {
  context.withToolsProvider(toolsProvider);
}
