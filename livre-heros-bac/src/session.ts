import { randomUUID } from "node:crypto";
import { complete, streamComplete, type ChatMessage } from "./llm";
import { buildCorrectivePrompt, verify, type FaultyQuote } from "./verifier";
import type { Citation } from "./corpus";
import {
  appendTurn,
  loadSession as loadFromDisk,
  sessionExists,
  writeMeta,
  type SessionMeta,
} from "./storage";

export type SessionConfig = {
  host: string;
  model: string;
  temperature: number;
  maxRetries: number;
};

export type SessionState = {
  id: string;
  meta: SessionMeta;
  messages: ChatMessage[];
  corpus: Citation[];
  cfg: SessionConfig;
};

export type TurnResult = {
  content: string;
  attempts: Array<{ attempt: number; realFaulty: number }>;
  finalFaulty: FaultyQuote[];
  matched: number;
  totalQuotes: number;
};

const sessions = new Map<string, SessionState>();

export function createSession(args: {
  id?: string;
  systemPrompt: string;
  corpus: Citation[];
  notion: string;
  sujet: string;
  cfg: SessionConfig;
}): SessionState {
  const id = args.id ?? randomUUID().replace(/-/g, "").slice(0, 16);
  const meta: SessionMeta = {
    type: "meta",
    id,
    notion: args.notion,
    sujet: args.sujet,
    systemPrompt: args.systemPrompt,
    createdAt: Date.now(),
  };
  writeMeta(meta);
  const state: SessionState = {
    id,
    meta,
    messages: [{ role: "system", content: args.systemPrompt }],
    corpus: args.corpus,
    cfg: args.cfg,
  };
  sessions.set(id, state);
  return state;
}

export function resumeSession(args: {
  id: string;
  corpus: Citation[];
  cfg: SessionConfig;
}): SessionState | null {
  const loaded = loadFromDisk(args.id);
  if (!loaded) return null;
  const state: SessionState = {
    id: args.id,
    meta: loaded.meta,
    messages: loaded.messages,
    corpus: args.corpus,
    cfg: args.cfg,
  };
  sessions.set(args.id, state);
  return state;
}

export function getOrResume(args: {
  id: string;
  corpus: Citation[];
  cfg: SessionConfig;
}): SessionState | null {
  const cached = sessions.get(args.id);
  if (cached) {
    cached.cfg = args.cfg; // re-apply current cfg (mode/model/host may have changed)
    return cached;
  }
  if (!sessionExists(args.id)) return null;
  return resumeSession(args);
}

export function getSession(id: string): SessionState | null {
  return sessions.get(id) ?? null;
}

export function forgetSession(id: string): void {
  sessions.delete(id);
}

export type StreamEvent =
  | { kind: "attempt-start"; attempt: number }
  | { kind: "token"; tok: string }
  | { kind: "retry"; attempt: number; reasons: string[] }
  | { kind: "done"; result: TurnResult };

export async function runTurnStreaming(
  id: string,
  userMsg: string,
  onEvent: (e: StreamEvent) => void,
): Promise<TurnResult> {
  const s = sessions.get(id);
  if (!s) throw new Error(`Session ${id} introuvable en mémoire.`);
  const t0 = Date.now();

  s.messages.push({ role: "user", content: userMsg });
  appendTurn(id, { type: "turn", role: "user", content: userMsg, t: t0 });

  let attempt = 0;
  let content = "";
  let lastCheck: ReturnType<typeof verify> | null = null;
  const attempts: TurnResult["attempts"] = [];
  const workingMessages: ChatMessage[] = [...s.messages];

  while (true) {
    onEvent({ kind: "attempt-start", attempt: attempt + 1 });
    content = "";
    for await (const chunk of streamComplete(workingMessages, s.cfg)) {
      if (chunk.kind === "token") {
        content += chunk.tok;
        onEvent({ kind: "token", tok: chunk.tok });
      }
    }
    lastCheck = verify(content, s.corpus);
    const realFaulty = lastCheck.faulty;
    attempts.push({ attempt: attempt + 1, realFaulty: realFaulty.length });

    if (realFaulty.length === 0 || attempt >= s.cfg.maxRetries) break;

    const reasons = realFaulty.map((f) =>
      f.reason === "attribution_mismatch"
        ? `« ${f.quote.raw.slice(0, 60)}… » attribuée à ${f.attributedTo}, en réalité ${f.actualAuteur}`
        : `« ${f.quote.raw.slice(0, 60)}… » hors corpus`,
    );
    workingMessages.push({ role: "assistant", content });
    workingMessages.push({ role: "user", content: buildCorrectivePrompt(realFaulty) });
    attempt++;
    onEvent({ kind: "retry", attempt: attempt + 1, reasons });
  }

  s.messages.push({ role: "assistant", content });
  appendTurn(id, {
    type: "turn",
    role: "assistant",
    content,
    t: Date.now(),
    attempts,
    matched: lastCheck!.matched,
    totalQuotes: lastCheck!.total,
    faulty: lastCheck!.faulty.length,
    audits: lastCheck!.audits,
  });

  const result: TurnResult = {
    content,
    attempts,
    finalFaulty: lastCheck!.faulty,
    matched: lastCheck!.matched,
    totalQuotes: lastCheck!.total,
  };
  onEvent({ kind: "done", result });
  return result;
}

export async function runTurn(id: string, userMsg: string): Promise<TurnResult> {
  const s = sessions.get(id);
  if (!s) throw new Error(`Session ${id} introuvable en mémoire.`);
  const t0 = Date.now();

  s.messages.push({ role: "user", content: userMsg });
  appendTurn(id, { type: "turn", role: "user", content: userMsg, t: t0 });

  let attempt = 0;
  let content = "";
  let lastCheck: ReturnType<typeof verify> | null = null;
  const attempts: TurnResult["attempts"] = [];
  const workingMessages: ChatMessage[] = [...s.messages];

  while (true) {
    content = await complete(workingMessages, s.cfg);
    lastCheck = verify(content, s.corpus);
    const realFaulty = lastCheck.faulty;
    attempts.push({ attempt: attempt + 1, realFaulty: realFaulty.length });

    if (realFaulty.length === 0 || attempt >= s.cfg.maxRetries) break;

    workingMessages.push({ role: "assistant", content });
    workingMessages.push({ role: "user", content: buildCorrectivePrompt(realFaulty) });
    attempt++;
  }

  s.messages.push({ role: "assistant", content });
  appendTurn(id, {
    type: "turn",
    role: "assistant",
    content,
    t: Date.now(),
    attempts,
    matched: lastCheck!.matched,
    totalQuotes: lastCheck!.total,
    faulty: lastCheck!.faulty.length,
    audits: lastCheck!.audits,
  });

  return {
    content,
    attempts,
    finalFaulty: lastCheck!.faulty,
    matched: lastCheck!.matched,
    totalQuotes: lastCheck!.total,
  };
}
