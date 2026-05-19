import { findTool, toolSchemas } from "./tools";

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ToolTrace = {
  name: string;
  arguments: unknown;
  result: unknown;
  ok: boolean;
  error?: string;
};

export type AgentTurnResult = {
  assistant: string;
  traces: ToolTrace[];
};

const DEFAULT_API = process.env.LM_STUDIO_API_URL ?? "http://127.0.0.1:1234/v1";
const MAX_TOOL_LOOPS = 6;

export async function listModels(apiBase = DEFAULT_API): Promise<string[]> {
  const res = await fetch(`${apiBase}/models`);
  if (!res.ok) throw new Error(`LM Studio /models HTTP ${res.status}`);
  const data = (await res.json()) as { data?: Array<{ id: string }> };
  return (data.data ?? []).map((m) => m.id);
}

async function chatCompletion(
  apiBase: string,
  model: string,
  messages: ChatMessage[],
): Promise<{ message: ChatMessage }> {
  const body = {
    model,
    messages,
    tools: toolSchemas(),
    tool_choice: "auto",
    temperature: 0.7,
    stream: false,
  };
  const res = await fetch(`${apiBase}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`LM Studio /chat/completions HTTP ${res.status}: ${text.slice(0, 500)}`);
  }
  const data = (await res.json()) as {
    choices: Array<{ message: ChatMessage }>;
  };
  if (!data.choices?.[0]?.message) throw new Error("LM Studio response missing choices[0].message");
  return { message: data.choices[0].message };
}

export async function runAgentTurn(
  messages: ChatMessage[],
  model: string,
  apiBase = DEFAULT_API,
): Promise<AgentTurnResult> {
  const traces: ToolTrace[] = [];

  for (let loop = 0; loop < MAX_TOOL_LOOPS; loop++) {
    const { message } = await chatCompletion(apiBase, model, messages);
    messages.push(message);

    if (message.role !== "assistant" || !message.tool_calls || message.tool_calls.length === 0) {
      return { assistant: message.role === "assistant" ? message.content ?? "" : "", traces };
    }

    for (const call of message.tool_calls) {
      const tool = findTool(call.function.name);
      let parsedArgs: unknown = null;
      let result: unknown = null;
      let ok = true;
      let error: string | undefined;

      try {
        parsedArgs = call.function.arguments ? JSON.parse(call.function.arguments) : {};
      } catch (e) {
        ok = false;
        error = `argument parse error: ${e instanceof Error ? e.message : String(e)}`;
      }

      if (ok) {
        if (!tool) {
          ok = false;
          error = `unknown tool: ${call.function.name}`;
        } else {
          try {
            result = await tool.execute(parsedArgs);
          } catch (e) {
            ok = false;
            error = e instanceof Error ? e.message : String(e);
          }
        }
      }

      traces.push({
        name: call.function.name,
        arguments: parsedArgs,
        result: ok ? result : null,
        ok,
        error,
      });

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: ok ? JSON.stringify(result) : JSON.stringify({ error }),
      });
    }
  }

  return {
    assistant:
      "[chat-lab] Agent loop hit MAX_TOOL_LOOPS without producing a final answer. Aborting.",
    traces,
  };
}
