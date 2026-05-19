// Client minimal LM Studio (OpenAI-compatible). fetch natif Node ≥18.

export interface ChatOpts {
  baseUrl?: string;
  model?: string;
  system?: string;
  user: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

export interface ChatResult {
  content: string;
  reasoning: string;
  finishReason?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  model?: string;
}

const DEFAULT_BASE = "http://192.0.2.1:1234/v1";
const DEFAULT_MODEL = "openai/gpt-oss-20b";

export async function chat({
  baseUrl = DEFAULT_BASE,
  model = DEFAULT_MODEL,
  system,
  user,
  maxTokens = 2000,
  temperature = 0.2,
  timeoutMs = 120000,
}: ChatOpts): Promise<ChatResult> {
  const messages: Array<{ role: string; content: string }> = [];
  if (system) messages.push({ role: "system", content: system });
  messages.push({ role: "user", content: user });

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);

  let resp: Response;
  try {
    resp = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature }),
      signal: ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status} ${resp.statusText} sur ${baseUrl}`);
  }
  const data: {
    choices?: Array<{
      message?: { content?: string; reasoning_content?: string };
      finish_reason?: string;
    }>;
    usage?: ChatResult["usage"];
    model?: string;
  } = await resp.json();
  const choice = data.choices?.[0];
  if (!choice) throw new Error("Réponse sans choix.");
  return {
    content: choice.message?.content ?? "",
    reasoning: choice.message?.reasoning_content ?? "",
    finishReason: choice.finish_reason,
    usage: data.usage,
    model: data.model,
  };
}
