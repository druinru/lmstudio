import * as http from "node:http";
import { spawn } from "node:child_process";
import type { AddressInfo } from "node:net";

export type AskUserOptions = {
  question: string;
  options: string[];
  allowFreeResponse?: boolean;
  timeoutMs?: number;
  title?: string;
  onProgress?: (event: ProgressEvent) => void;
};

export type ProgressEvent =
  | { kind: "selected"; option_index: number; option: string }
  | { kind: "free_selected" }
  | { kind: "free_typing"; length: number };

export type AskUserResult = {
  status: "submitted";
  summary: string;
  question: string;
  choice_kind: "option" | "free";
  choice_index: number | null;
  choice: string;
  url: string;
};

export async function ask_user(opts: AskUserOptions): Promise<AskUserResult> {
  if (!opts.question || typeof opts.question !== "string") {
    throw new Error("ask_user: 'question' must be a non-empty string");
  }
  if (!Array.isArray(opts.options) || opts.options.length < 2) {
    throw new Error("ask_user: 'options' must be an array of at least 2 strings");
  }
  for (const o of opts.options) {
    if (typeof o !== "string" || !o.trim()) {
      throw new Error("ask_user: every option must be a non-empty string");
    }
  }

  const question = opts.question;
  const options = opts.options;
  const allowFree = opts.allowFreeResponse ?? false;
  const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
  const title = opts.title ?? "ask_user — question";

  return new Promise<AskUserResult>((resolve, reject) => {
    let settled = false;
    const settle = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setTimeout(() => server.close(), 50);
      fn();
    };

    const server = http.createServer((req, res) => {
      const url = req.url ?? "/";

      if (req.method === "GET" && (url === "/" || url === "/index.html")) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildPage(title, question, options, allowFree));
        return;
      }

      if (req.method === "POST" && url === "/progress") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 16 * 1024) req.destroy();
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body) as { kind?: unknown; index?: unknown; length?: unknown };
            if (parsed.kind === "selected" && typeof parsed.index === "number") {
              const i = parsed.index;
              if (Number.isInteger(i) && i >= 0 && i < options.length) {
                opts.onProgress?.({ kind: "selected", option_index: i, option: options[i] });
              }
            } else if (parsed.kind === "free_selected") {
              opts.onProgress?.({ kind: "free_selected" });
            } else if (parsed.kind === "free_typing" && typeof parsed.length === "number") {
              opts.onProgress?.({ kind: "free_typing", length: parsed.length });
            }
          } catch {
            // ignore malformed progress pings
          }
          res.writeHead(204);
          res.end();
        });
        return;
      }

      if (req.method === "POST" && url === "/submit") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
          if (body.length > 64 * 1024) req.destroy();
        });
        req.on("end", () => {
          try {
            const parsed = JSON.parse(body) as {
              choice_kind?: unknown;
              choice_index?: unknown;
              free_text?: unknown;
            };
            const result = validateSubmission(parsed, options, allowFree, question);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true }));
            settle(() =>
              resolve({
                ...result,
                url: serverUrl,
              }),
            );
          } catch (e) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const timer = setTimeout(() => {
      settle(() => reject(new Error(`ask_user: timed out after ${timeoutMs}ms`)));
    }, timeoutMs);

    let serverUrl = "";
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address() as AddressInfo | null;
      if (!addr) {
        settle(() => reject(new Error("ask_user: failed to bind server")));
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

    server.on("error", (err) => {
      settle(() => reject(err));
    });
  });
}

function validateSubmission(
  parsed: { choice_kind?: unknown; choice_index?: unknown; free_text?: unknown },
  options: string[],
  allowFree: boolean,
  question: string,
): Omit<AskUserResult, "url"> {
  const kind = parsed.choice_kind;
  if (kind === "option") {
    const idx = parsed.choice_index;
    if (typeof idx !== "number" || !Number.isInteger(idx) || idx < 0 || idx >= options.length) {
      throw new Error("invalid choice_index");
    }
    const choice = options[idx];
    return {
      status: "submitted",
      summary: buildSummaryOption(question, choice),
      question,
      choice_kind: "option",
      choice_index: idx,
      choice,
    };
  }
  if (kind === "free") {
    if (!allowFree) throw new Error("free response not allowed for this question");
    const text = parsed.free_text;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("free_text must be a non-empty string");
    }
    const trimmed = text.trim();
    return {
      status: "submitted",
      summary: buildSummaryFree(question, trimmed),
      question,
      choice_kind: "free",
      choice_index: null,
      choice: trimmed,
    };
  }
  throw new Error("choice_kind must be 'option' or 'free'");
}

function buildSummaryOption(question: string, choice: string): string {
  return [
    "**L'utilisateur a SOUMIS sa réponse via le navigateur (formulaire fermé, ne lui redemande pas de cliquer) :**",
    "",
    `Question : ${question}`,
    `Choix : **${choice}** (option de la liste)`,
  ].join("\n");
}

function buildSummaryFree(question: string, text: string): string {
  return [
    "**L'utilisateur a SOUMIS une réponse libre via le navigateur (formulaire fermé, ne lui redemande pas de cliquer) :**",
    "",
    `Question : ${question}`,
    `Réponse libre : **${JSON.stringify(text)}**`,
  ].join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : c === '"' ? "&quot;" : "&#39;",
  );
}

function buildPage(
  title: string,
  question: string,
  options: string[],
  allowFree: boolean,
): string {
  // All untrusted strings (question, options) are baked in via JSON.stringify
  // and rendered to the DOM with textContent only — no innerHTML, no eval.
  const payload = JSON.stringify({ question, options, allowFree });
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root {
    --bg: #f7f5ef;
    --card: #ffffff;
    --ink: #1f1f1f;
    --muted: #6b6b6b;
    --line: #e5e1d6;
    --accent: #1565c0;
    --good: #2e7d32;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; min-height: 100%; background: var(--bg); color: var(--ink);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
  body { display: flex; flex-direction: column; align-items: center; padding: 32px 16px; }
  .card { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 28px; margin-bottom: 16px; }
  .question { font-size: 19px; font-weight: 600; margin: 0 0 20px 0; line-height: 1.4; }
  .options { display: flex; flex-direction: column; gap: 8px; }
  .option { display: flex; align-items: center; gap: 10px; padding: 12px 14px; border: 1px solid var(--line);
    border-radius: 8px; cursor: pointer; transition: background .12s, border-color .12s; font-size: 15px; }
  .option:hover { background: #fafaf6; }
  .option input { margin: 0; cursor: pointer; }
  .option.selected { border-color: var(--accent); background: #eaf2fb; }
  .free-row { display: flex; flex-direction: column; gap: 10px; padding: 12px 14px; border: 1px dashed var(--line);
    border-radius: 8px; }
  .free-row.selected { border-color: var(--accent); border-style: solid; background: #eaf2fb; }
  .free-row .head { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  .free-row textarea { width: 100%; min-height: 80px; padding: 10px; border: 1px solid var(--line);
    border-radius: 6px; font: inherit; font-size: 15px; resize: vertical; background: white; }
  .actions { width: 100%; max-width: 720px; }
  button.submit { width: 100%; padding: 14px; font: inherit; font-weight: 600; font-size: 15px;
    border: 0; border-radius: 8px; color: white; background: var(--ink); cursor: pointer; transition: opacity .15s; }
  button.submit:disabled { opacity: .35; cursor: not-allowed; }
  button.submit:not(:disabled):hover { opacity: .85; }
  .done { width: 100%; max-width: 720px; background: var(--card); border: 1px solid var(--line);
    border-radius: 12px; padding: 32px; text-align: center; }
  .done h2 { margin: 0 0 12px 0; color: var(--good); }
  .done p { margin: 0; color: var(--muted); font-size: 14px; }
</style>
</head>
<body>
<main id="app"></main>
<script>
"use strict";
const PAYLOAD = ${payload};
let selectedIndex = -1;     // -1 = nothing, -2 = free response
let freeText = "";
let submitting = false;
let done = false;

function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const k of Object.keys(attrs)) {
      if (k === "class") node.className = attrs[k];
      else if (k.startsWith("on") && typeof attrs[k] === "function") {
        node.addEventListener(k.slice(2), attrs[k]);
      } else node.setAttribute(k, String(attrs[k]));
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

function notifyProgress(event) {
  fetch("/progress", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(event),
  }).catch(() => {});
}

function render() {
  const app = document.getElementById("app");
  clear(app);

  if (done) {
    app.appendChild(el("div", { class: "done" },
      el("h2", null, "Réponse envoyée"),
      el("p", null, "Tu peux fermer cet onglet — le LLM a reçu ta réponse."),
    ));
    return;
  }

  const card = el("div", { class: "card" });
  card.appendChild(el("div", { class: "question" }, PAYLOAD.question));

  const opts = el("div", { class: "options" });
  PAYLOAD.options.forEach((opt, i) => {
    const isSel = selectedIndex === i;
    const row = el("label", { class: "option" + (isSel ? " selected" : "") });
    const input = el("input", {
      type: "radio",
      name: "ask",
      value: String(i),
      onchange: () => {
        selectedIndex = i;
        notifyProgress({ kind: "selected", index: i });
        render();
      },
    });
    if (isSel) input.setAttribute("checked", "checked");
    row.appendChild(input);
    row.appendChild(document.createTextNode(opt));
    opts.appendChild(row);
  });

  if (PAYLOAD.allowFree) {
    const isFree = selectedIndex === -2;
    const free = el("div", { class: "free-row" + (isFree ? " selected" : "") });
    const head = el("label", { class: "head" });
    const radio = el("input", {
      type: "radio",
      name: "ask",
      value: "free",
      onchange: () => {
        selectedIndex = -2;
        notifyProgress({ kind: "free_selected" });
        render();
        const ta = document.getElementById("free-ta");
        if (ta) ta.focus();
      },
    });
    if (isFree) radio.setAttribute("checked", "checked");
    head.appendChild(radio);
    head.appendChild(document.createTextNode("Autre — réponse libre"));
    free.appendChild(head);
    if (isFree) {
      const ta = el("textarea", {
        id: "free-ta",
        placeholder: "Tape ta réponse ici…",
        oninput: (e) => {
          freeText = e.target.value;
          notifyProgress({ kind: "free_typing", length: freeText.length });
          updateSubmitState();
        },
      });
      ta.value = freeText;
      free.appendChild(ta);
    }
    opts.appendChild(free);
  }

  card.appendChild(opts);
  app.appendChild(card);

  const btn = el("button", {
    id: "submit-btn",
    class: "submit",
    type: "button",
    onclick: submit,
  }, submitting ? "Envoi…" : "Envoyer ma réponse");
  app.appendChild(el("div", { class: "actions" }, btn));
  updateSubmitState();
}

function isReady() {
  if (submitting) return false;
  if (selectedIndex >= 0) return true;
  if (selectedIndex === -2 && freeText.trim().length > 0) return true;
  return false;
}

function updateSubmitState() {
  const btn = document.getElementById("submit-btn");
  if (!btn) return;
  if (isReady()) btn.removeAttribute("disabled");
  else btn.setAttribute("disabled", "disabled");
}

async function submit() {
  if (!isReady()) return;
  submitting = true;
  render();
  const payload = selectedIndex === -2
    ? { choice_kind: "free", free_text: freeText.trim() }
    : { choice_kind: "option", choice_index: selectedIndex };
  try {
    const res = await fetch("/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: "submit failed" }));
      submitting = false;
      alert("Erreur : " + (err.error || res.statusText));
      render();
      return;
    }
    done = true;
    submitting = false;
    render();
  } catch (e) {
    submitting = false;
    alert("Erreur réseau : " + e);
    render();
  }
}

render();
</script>
</body>
</html>
`;
}
