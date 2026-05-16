export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type CompleteOptions = {
  host: string;
  model: string;
  temperature: number;
  maxTokens?: number;
};

export async function complete(
  messages: ChatMessage[],
  opts: CompleteOptions,
): Promise<string> {
  const res = await fetch(`http://${opts.host}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: opts.model,
      messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens ?? 1024,
      stream: false,
    }),
  });
  if (!res.ok) throw new Error(`LM Studio ${opts.host} ${res.status}: ${await res.text()}`);
  const json = await res.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = json.choices?.[0]?.message?.content;
  if (!content) throw new Error(`LM Studio ${opts.host} returned empty content`);
  return content;
}

export type StreamChunk = { kind: "token"; tok: string } | { kind: "reasoning"; tok: string };

export async function* streamComplete(
  messages: ChatMessage[],
  opts: CompleteOptions,
): AsyncGenerator<StreamChunk, string, void> {
  const res = await fetch(`http://${opts.host}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      model: opts.model,
      messages,
      temperature: opts.temperature,
      max_tokens: opts.maxTokens ?? 1024,
      stream: true,
    }),
  });
  if (!res.ok || !res.body) {
    throw new Error(`LM Studio ${opts.host} ${res.status}: ${await res.text()}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let content = "";
  let evt = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line.startsWith("event:")) { evt = line.slice(6).trim(); continue; }
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return content;
      if (evt === "error") throw new Error(`LM Studio SSE error: ${data}`);
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta ?? {};
        if (delta.reasoning_content) yield { kind: "reasoning", tok: delta.reasoning_content };
        if (delta.content) {
          content += delta.content;
          yield { kind: "token", tok: delta.content };
        }
      } catch { /* ignore malformed chunks */ }
    }
  }
  if (!content) throw new Error(`LM Studio ${opts.host} streamed empty content`);
  return content;
}
