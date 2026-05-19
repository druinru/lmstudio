import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";
import { listModels, runAgentTurn, type ChatMessage, type ToolTrace } from "./agent";
import { TOOLS } from "./tools";

export type ChatLabOptions = {
  systemPrompt?: string;
  model?: string;
  apiBase?: string;
  timeoutMs?: number;
  title?: string;
};

export type ChatLabResult = {
  status: "ended" | "abandoned" | "timeout";
  summary: string;
  model: string;
  turn_count: number;
  tool_calls_total: number;
  transcript: ChatMessage[];
  traces_per_turn: ToolTrace[][];
  url: string;
};

const DEFAULT_API_BASE = process.env.LM_STUDIO_API_URL ?? "http://127.0.0.1:1234/v1";

export async function chat_lab(opts: ChatLabOptions = {}): Promise<ChatLabResult> {
  const apiBase = opts.apiBase ?? DEFAULT_API_BASE;
  const timeoutMs = opts.timeoutMs ?? 30 * 60 * 1000;
  const title = opts.title ?? "chat-lab — sandbox tool-calling";

  let model = opts.model;
  if (!model) {
    const available = await listModels(apiBase);
    if (available.length === 0) {
      throw new Error(
        `chat-lab: no model loaded at ${apiBase}/models. Load a model in LM Studio first.`,
      );
    }
    model = available[0];
  }

  const systemPrompt =
    opts.systemPrompt ??
    "Tu es un assistant de test. Tu as accès à plusieurs outils utiles. " +
      "Quand l'utilisateur te demande quelque chose pour lequel un outil existe " +
      "(heure courante, lancer un dé, générer un UUID, statistiques sur un texte), " +
      "appelle cet outil au lieu d'inventer la réponse. Réponds toujours en français.";

  const messages: ChatMessage[] = [{ role: "system", content: systemPrompt }];
  const tracesPerTurn: ToolTrace[][] = [];

  return new Promise<ChatLabResult>((resolve, reject) => {
    let settled = false;
    let lastSeen = Date.now();
    let serverUrl = "";
    let timer: NodeJS.Timeout;
    let watchdog: NodeJS.Timeout;
    const HEARTBEAT_TIMEOUT_MS = 60 * 1000;

    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      setTimeout(() => server.close(), 50);
      fn();
    };

    const resolveWith = (status: ChatLabResult["status"]) => {
      const turnCount = tracesPerTurn.length;
      const toolCallsTotal = tracesPerTurn.reduce((acc, t) => acc + t.length, 0);
      resolve({
        status,
        summary: buildSummary(status, model!, turnCount, toolCallsTotal, tracesPerTurn),
        model: model!,
        turn_count: turnCount,
        tool_calls_total: toolCallsTotal,
        transcript: messages,
        traces_per_turn: tracesPerTurn,
        url: serverUrl,
      });
    };

    const server = http.createServer(async (req, res) => {
      const url = req.url ?? "/";
      lastSeen = Date.now();
      try {
        if (req.method === "GET" && (url === "/" || url === "/index.html")) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildPage(title, model!, TOOLS.map((t) => t.schema.function)));
          return;
        }

        if (req.method === "POST" && url === "/alive") {
          // Heartbeat — lastSeen already bumped above. Just ack.
          res.writeHead(204);
          res.end();
          return;
        }

        if (req.method === "POST" && url === "/chat") {
          const body = await readJson(req, 64 * 1024);
          const userMsg = (body as { message?: unknown }).message;
          if (typeof userMsg !== "string" || !userMsg.trim()) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "message must be a non-empty string" }));
            return;
          }
          messages.push({ role: "user", content: userMsg });
          const turn = await runAgentTurn(messages, model!, apiBase);
          tracesPerTurn.push(turn.traces);
          // Bump again at end since LLM round-trip can take >heartbeat threshold.
          lastSeen = Date.now();
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ assistant: turn.assistant, traces: turn.traces }));
          return;
        }

        if (req.method === "POST" && url === "/end") {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
          settle(() => resolveWith("ended"));
          return;
        }

        if (req.method === "POST" && url === "/abandoned") {
          // Fired by navigator.sendBeacon on pagehide. Body is empty.
          res.writeHead(204);
          res.end();
          settle(() => resolveWith("abandoned"));
          return;
        }

        res.writeHead(404);
        res.end();
      } catch (e) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
      }
    });

    timer = setTimeout(() => {
      settle(() => resolveWith("timeout"));
    }, timeoutMs);

    watchdog = setInterval(() => {
      if (Date.now() - lastSeen > HEARTBEAT_TIMEOUT_MS) {
        settle(() => resolveWith("abandoned"));
      }
    }, 10 * 1000);

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        settle(() => reject(new Error("chat-lab: failed to bind server")));
        return;
      }
      serverUrl = `http://127.0.0.1:${addr.port}/`;
      const opener =
        process.platform === "darwin"
          ? "open"
          : process.platform === "win32"
            ? "explorer"
            : "xdg-open";
      spawn(opener, [serverUrl], { detached: true, stdio: "ignore" }).unref();
    });

    server.on("error", (err) => settle(() => reject(err)));
  });
}

function readJson(req: http.IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk: Buffer) => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error("body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function buildSummary(
  status: ChatLabResult["status"],
  model: string,
  turnCount: number,
  toolCallsTotal: number,
  traces: ToolTrace[][],
): string {
  const flat = traces.flat();
  const byTool = new Map<string, number>();
  for (const t of flat) byTool.set(t.name, (byTool.get(t.name) ?? 0) + 1);
  const usage = Array.from(byTool.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([name, n]) => `${name} (${n}×)`)
    .join(", ");
  const headline =
    status === "ended"
      ? "**Session chat-lab terminée par l'utilisateur via le bouton 'Terminer' (page fermée) :**"
      : status === "abandoned"
        ? "**Session chat-lab interrompue — l'utilisateur a fermé la page sans cliquer 'Terminer' (transcript partiel disponible) :**"
        : "**Session chat-lab interrompue par timeout (durée maximale dépassée, transcript partiel disponible) :**";
  const lines = [
    headline,
    "",
    `- Modèle utilisé : \`${model}\``,
    `- Tours utilisateur : ${turnCount}`,
    `- Appels d'outils total : ${toolCallsTotal}`,
  ];
  if (usage) lines.push(`- Outils utilisés : ${usage}`);
  return lines.join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function buildPage(
  title: string,
  model: string,
  toolDefs: Array<{ name: string; description: string }>,
): string {
  const toolsJson = JSON.stringify(toolDefs);
  const modelJson = JSON.stringify(model);
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f7f5ef; --card: #ffffff; --ink: #1f1f1f; --muted: #6b6b6b;
    --line: #e5e1d6; --user: #eaf2fb; --assistant: #f4f1e6; --tool: #fff7e6;
    --accent: #1565c0; --good: #2e7d32; --warn: #c0392b;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
  body { display: flex; flex-direction: column; height: 100vh; }
  header { padding: 12px 20px; background: var(--card); border-bottom: 1px solid var(--line);
    display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
  header .title { font-size: 15px; font-weight: 600; }
  header .meta { font-size: 12px; color: var(--muted); font-family: ui-monospace, Menlo, monospace; }
  header .tools { font-size: 12px; color: var(--muted); margin-left: auto; }
  header .tools .label { color: var(--ink); font-weight: 600; }
  main { flex: 1; overflow-y: auto; padding: 20px; max-width: 920px; margin: 0 auto; width: 100%; }
  .msg { margin-bottom: 14px; padding: 12px 16px; border-radius: 10px; max-width: 85%; }
  .msg.user { background: var(--user); margin-left: auto; }
  .msg.assistant { background: var(--assistant); }
  .msg .role { font-size: 11px; color: var(--muted); text-transform: uppercase; letter-spacing: .05em; margin-bottom: 4px; }
  .msg .content { white-space: pre-wrap; line-height: 1.5; font-size: 15px; }
  .trace { background: var(--tool); border: 1px solid #f0d8a8; border-radius: 8px; padding: 8px 12px;
    margin: 6px 0; font-size: 13px; font-family: ui-monospace, Menlo, monospace; }
  .trace .head { font-weight: 600; color: #8a5a00; }
  .trace .args, .trace .result { white-space: pre-wrap; word-break: break-all; margin-top: 4px; }
  .trace.error { background: #fde8e6; border-color: #f4b9b3; }
  .trace.error .head { color: var(--warn); }
  footer { background: var(--card); border-top: 1px solid var(--line); padding: 12px 20px;
    display: flex; gap: 8px; align-items: stretch; max-width: 920px; margin: 0 auto; width: 100%; }
  textarea#input { flex: 1; min-height: 44px; max-height: 160px; padding: 10px 12px; border: 1px solid var(--line);
    border-radius: 8px; font: inherit; font-size: 15px; resize: vertical; }
  button { padding: 10px 16px; font: inherit; font-weight: 600; font-size: 14px; border: 0; border-radius: 8px;
    color: white; cursor: pointer; }
  button.send { background: var(--ink); }
  button.end { background: var(--warn); }
  button:disabled { opacity: .35; cursor: not-allowed; }
  button:not(:disabled):hover { opacity: .85; }
  .pending { font-style: italic; color: var(--muted); }
  .ended { padding: 24px; text-align: center; color: var(--good); font-size: 16px; font-weight: 600; }
</style>
</head>
<body>
<header>
  <span class="title">${escapeHtml(title)}</span>
  <span class="meta">model: ${escapeHtml(model)}</span>
  <span class="tools" id="tools-list"></span>
</header>
<main id="thread"></main>
<footer id="footer">
  <textarea id="input" placeholder="Ton message…  (Cmd/Ctrl+Enter pour envoyer)"></textarea>
  <button class="send" id="send">Envoyer</button>
  <button class="end" id="end">Terminer</button>
</footer>
<script>
"use strict";
const TOOLS = ${toolsJson};
const MODEL = ${modelJson};
let pending = false;
let ended = false;

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      if (k === "class") node.className = attrs[k];
      else if (k.startsWith("on") && typeof attrs[k] === "function") node.addEventListener(k.slice(2), attrs[k]);
      else node.setAttribute(k, String(attrs[k]));
    }
  }
  for (const c of children) {
    if (c == null || c === false) continue;
    if (typeof c === "string") node.appendChild(document.createTextNode(c));
    else node.appendChild(c);
  }
  return node;
}

function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

(function renderToolsList() {
  const node = document.getElementById("tools-list");
  node.appendChild(el("span", { class: "label" }, "Tools dispo : "));
  node.appendChild(document.createTextNode(TOOLS.map((t) => t.name).join(" · ")));
})();

function appendUser(text) {
  const thread = document.getElementById("thread");
  thread.appendChild(el("div", { class: "msg user" },
    el("div", { class: "role" }, "Toi"),
    el("div", { class: "content" }, text),
  ));
  thread.scrollTop = thread.scrollHeight;
}

function appendAssistant(text, traces) {
  const thread = document.getElementById("thread");
  const block = el("div", { class: "msg assistant" });
  block.appendChild(el("div", { class: "role" }, "Assistant"));
  if (traces && traces.length > 0) {
    for (const t of traces) {
      const tr = el("div", { class: "trace" + (t.ok ? "" : " error") });
      tr.appendChild(el("div", { class: "head" }, "🔧 " + t.name + (t.ok ? "" : " (erreur)")));
      tr.appendChild(el("div", { class: "args" }, "args: " + JSON.stringify(t.arguments)));
      tr.appendChild(el("div", { class: "result" },
        t.ok ? "result: " + JSON.stringify(t.result) : "error: " + (t.error || "?")));
      block.appendChild(tr);
    }
  }
  block.appendChild(el("div", { class: "content" }, text || "(réponse vide)"));
  thread.appendChild(block);
  thread.scrollTop = thread.scrollHeight;
}

function appendPending() {
  const thread = document.getElementById("thread");
  const node = el("div", { class: "msg assistant pending", id: "pending" },
    el("div", { class: "role" }, "Assistant"),
    el("div", { class: "content" }, "…en train de réfléchir / d'appeler des tools…"));
  thread.appendChild(node);
  thread.scrollTop = thread.scrollHeight;
}

function clearPending() {
  const p = document.getElementById("pending");
  if (p) p.remove();
}

async function send() {
  if (pending || ended) return;
  const input = document.getElementById("input");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  pending = true;
  document.getElementById("send").setAttribute("disabled", "disabled");
  appendUser(text);
  appendPending();
  try {
    const res = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: text }),
    });
    clearPending();
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "request failed" }));
      appendAssistant("[erreur] " + (err.error || res.statusText), []);
    } else {
      const data = await res.json();
      appendAssistant(data.assistant, data.traces || []);
    }
  } catch (e) {
    clearPending();
    appendAssistant("[erreur réseau] " + e, []);
  } finally {
    pending = false;
    if (!ended) document.getElementById("send").removeAttribute("disabled");
  }
}

async function endSession() {
  if (ended) return;
  ended = true;
  document.getElementById("send").setAttribute("disabled", "disabled");
  document.getElementById("end").setAttribute("disabled", "disabled");
  try {
    await fetch("/end", { method: "POST" });
  } catch {}
  clear(document.getElementById("footer"));
  document.getElementById("thread").appendChild(el("div", { class: "ended" },
    "Session terminée. Tu peux fermer cet onglet — le LLM externe a reçu le récap."));
}

document.getElementById("send").addEventListener("click", send);
document.getElementById("end").addEventListener("click", endSession);
document.getElementById("input").addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
    e.preventDefault();
    send();
  }
});

// Heartbeat: tells the server "page is still alive" every 10s. Server has a
// 60s watchdog; missed beats beyond that → server resolves with status:
// "abandoned" (covers force-quit, OS sleep, network loss).
const heartbeatId = setInterval(() => {
  if (ended) return;
  fetch("/alive", { method: "POST" }).catch(() => {});
}, 10 * 1000);

// Clean-close beacon: when the user closes the tab (Cmd+W, navigation, etc.),
// pagehide fires. sendBeacon is designed for unload — fire-and-forget,
// browsers honor it even mid-unload, unlike a normal fetch.
window.addEventListener("pagehide", () => {
  if (ended) return;
  try {
    navigator.sendBeacon("/abandoned");
  } catch {}
});

// Stop heartbeat when the page is unloading — avoids dangling intervals.
window.addEventListener("pagehide", () => clearInterval(heartbeatId));
</script>
</body>
</html>
`;
}
